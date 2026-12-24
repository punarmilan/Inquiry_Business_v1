import Constants from 'expo-constants';
import type {
  AccountType,
  AccountTypeChange,
  CategoryMeta,
  EmployerKind,
  Gender,
  JobCategory,
  KycProfile,
  WalletProfile,
  WalletTransaction,
} from '../types';
import type {
  Business,
  City,
  Offer,
  OfferTemplate,
  PaginatedResponse,
  Plan,
  PlanOfferInquiry,
  ServiceBooking,
  ServiceCategory,
  ServiceProvider,
  Subscription,
} from '../types/hyperlocal';
import type { OfferCardDesign } from '../config/offerCardDesigner';
import type { OfferSticker } from '../config/offerStickers';
import type { UIRuntimeFetchOptions, UIRuntimeHTTPResponse } from '../types/dynamicUI';
import { UI_RENDERER_VERSION } from '../types/dynamicUI';
import {
  buildStagingOtpHeaders,
  clearStagingTesterSession,
  isAllowedStagingApiOrigin,
  normalizeStagingIdentifier,
  saveStagingTesterSession,
  type StagingTesterSession,
} from './stagingTesterStorage';

const API_PORT = 5000;

// Last resort only: used for production builds. Local dev should use the Expo host.
const FALLBACK_API_BASE_URL = 'https://api.inquiry.business';

const isTunnelHost = (host: string) =>
  host.endsWith('.exp.direct') || host.endsWith('.ngrok.io') || host.endsWith('.loca.lt');

const parseHostUri = (hostUri: string) => {
  const uri = hostUri.includes('://') ? hostUri : `http://${hostUri}`;
  try {
    const parsed = new URL(uri);
    return parsed.hostname;
  } catch {
    return undefined;
  }
};

const deriveApiBaseUrl = (): string => {
  const explicitApiBaseUrl = (Constants.expoConfig as any)?.extra?.apiBaseUrl;
  if (typeof explicitApiBaseUrl === 'string') {
    try {
      const url = new URL(explicitApiBaseUrl);
      const local = /^(?:localhost|127\.|0\.0\.0\.0$|\[?::1\]?$|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(url.hostname);
      if (!url.username && !url.password && !url.search && !url.hash
        && (url.protocol === 'https:' || (__DEV__ && url.protocol === 'http:')) && (__DEV__ || !local)) {
        return url.toString().replace(/\/$/, '');
      }
    } catch { /* An invalid origin must not redirect authenticated requests. */ }
  }
  // Release bundles must never discover an API from stale Metro/LAN metadata.
  if (!__DEV__) return FALLBACK_API_BASE_URL;

  const hostUri =
    Constants.expoConfig?.hostUri ||
    (Constants.manifest as any)?.debuggerHost ||
    (Constants as any).manifest2?.hostUri;

  const host = hostUri ? parseHostUri(hostUri) : undefined;
  if (host && !isTunnelHost(host)) {
    return `http://${host}:${API_PORT}`;
  }

  return FALLBACK_API_BASE_URL;
};

export const API_BASE_URL = deriveApiBaseUrl();

// Dev-only safety net: a device connected over USB can reach this machine via
// `localhost` (through `adb reverse tcp:5000 tcp:5000`) even when the Wi-Fi
// LAN route to the Metro-discovered host is broken — e.g. router AP/client
// isolation, which lets the JS bundle load fine via Metro's own automatic
// reverse tunnel on 8081 but leaves this custom API port unreachable over
// Wi-Fi. Only ever engages for that LAN host in dev builds; production's
// hardcoded HTTPS fallback URL is never affected.
export const isLanDevHost = __DEV__ && /^http:\/\/\d{1,3}(\.\d{1,3}){3}:\d+$/.test(API_BASE_URL);
export const LOCALHOST_API_BASE_URL = `http://localhost:${API_PORT}`;
let useLocalhostFallback = false;
export const preferLocalhostApi = () => { useLocalhostFallback = true; };

export class ApiRequestError extends Error {
  status: number;
  code?: string;
  details?: { path: string; message: string }[];
  retryAfterSeconds?: number;

  constructor(status: number, message: string, code?: string, details?: { path: string; message: string }[], retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  accessToken?: string;
  extraHeaders?: Record<string, string>;
  query?: object;
  silent?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}

const toQueryString = (query?: RequestOptions['query']) => {
  if (!query) return '';
  const params = new URLSearchParams();
  Object.entries(query as Record<string, string | number | boolean | undefined>).forEach(([key, value]) => {
    if (value !== undefined) params.set(key, String(value));
  });
  const qs = params.toString();
  return qs ? `?${qs}` : '';
};

// The access token is short-lived (15 min server-side) by design — kept in sync with
// AppContext's `tokens` state via setAuthTokens/setAuthHandlers so `request()` can silently
// refresh it and retry on expiry, without every call site that threads accessToken through
// explicitly needing to know about it. Without this, any screen that takes the user a few
// minutes to use (Wallet setup, KYC, ...) hit a raw "token expired" error mid-flow.
let currentTokens: TokenPair | null = null;
let onTokensRefreshed: ((tokens: TokenPair) => void) | null = null;
let onAuthExpired: (() => void) | null = null;
let refreshInFlight: { source: TokenPair; promise: Promise<TokenPair> } | null = null;
let onRequestStart: (() => void) | null = null;
let onRequestEnd: (() => void) | null = null;

const TERMINAL_REFRESH_ERROR_CODES = new Set([
  'REFRESH_TOKEN_INVALID',
  'REFRESH_TOKEN_INVALID_TYPE',
  'REFRESH_TOKEN_REVOKED',
  'USER_INACTIVE',
]);

export const setAuthTokens = (tokens: TokenPair | null) => {
  currentTokens = tokens;
};

export const setAuthHandlers = (handlers: {
  onTokensRefreshed?: (tokens: TokenPair) => void;
  onAuthExpired?: () => void;
}) => {
  onTokensRefreshed = handlers.onTokensRefreshed ?? null;
  onAuthExpired = handlers.onAuthExpired ?? null;
};

export const setRequestLifecycleHandlers = (handlers: {
  onRequestStart?: () => void;
  onRequestEnd?: () => void;
}) => {
  onRequestStart = handlers.onRequestStart ?? null;
  onRequestEnd = handlers.onRequestEnd ?? null;
};

// Lets a caller read back whatever the current pair is after an await, in case a silent
// refresh (see refreshAccessToken below) rotated it mid-request.
export const getAuthTokens = () => currentTokens;

/** Public UI metadata transport. Deliberately bypasses auth refresh/loading hooks
 * and the JSON-only request path, because HTTP 304 has no JSON response body. */
export async function fetchUIRuntime({ locale, cityId, etag, signal, timeoutMs = 8000 }: UIRuntimeFetchOptions): Promise<UIRuntimeHTTPResponse> {
  if (etag && !/^(?:W\/)?"[^"\r\n]{1,256}"$/.test(etag)) throw new ApiRequestError(0, 'Invalid UI cache validator', 'UI_RUNTIME_INVALID');
  if (signal?.aborted) throw new ApiRequestError(0, 'UI request aborted', 'UI_RUNTIME_ABORTED');
  const controller = new AbortController();
  let rejectAbort: (error: Error) => void = () => undefined;
  const aborted = new Promise<never>((_resolve, reject) => { rejectAbort = reject; });
  const abort = () => { controller.abort(); rejectAbort(new ApiRequestError(0, 'UI request aborted', 'UI_RUNTIME_ABORTED')); };
  signal?.addEventListener('abort', abort);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const operation = async (): Promise<UIRuntimeHTTPResponse> => {
      const init: RequestInit = { method: 'GET', cache: 'no-cache', signal: controller.signal, headers: { Accept: 'application/json', ...(etag ? { 'If-None-Match': etag } : {}) } };
      let response: Response;
      try { response = await fetch(buildUrl(useLocalhostFallback ? LOCALHOST_API_BASE_URL : API_BASE_URL, '/ui/runtime', { rendererVersion: UI_RENDERER_VERSION, locale, campaignVersion: 1, cityId }), init); }
      catch (error) {
        if (!isLanDevHost || useLocalhostFallback || controller.signal.aborted) throw error;
        response = await fetch(buildUrl(LOCALHOST_API_BASE_URL, '/ui/runtime', { rendererVersion: UI_RENDERER_VERSION, locale, campaignVersion: 1, cityId }), init);
        useLocalhostFallback = true;
      }
      const age = Number(response.headers.get('Age'));
      const metadata = { etag: response.headers.get('ETag'), serverDate: response.headers.get('Date'), serverAgeMs: Number.isFinite(age) && age >= 0 ? age * 1000 : 0 };
      if (response.status === 304) return { status: 304, ...metadata };
      if (response.status !== 200) throw new ApiRequestError(response.status, 'UI configuration is unavailable', 'UI_RUNTIME_HTTP_ERROR');
      if (Number(response.headers.get('Content-Length')) > 256 * 1024) throw new ApiRequestError(0, 'UI response is too large', 'UI_RUNTIME_INVALID');
      const text = await response.text();
      if (text.length > 256 * 1024) throw new ApiRequestError(0, 'UI response is too large', 'UI_RUNTIME_INVALID');
      return { status: 200, body: JSON.parse(text), ...metadata };
    };
    return await Promise.race([operation(), aborted, new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new ApiRequestError(0, 'UI request timed out', 'UI_RUNTIME_TIMEOUT')); }, timeoutMs);
    })]);
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

const buildUrl = (base: string, path: string, query?: RequestOptions['query']) => `${base}${path}${toQueryString(query)}`;

const rawFetch = async (path: string, options: RequestOptions) => {
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) abort();
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, options.timeoutMs || ((options.method || 'GET') === 'GET' ? 15000 : 90000));
  const init = { signal: controller.signal, method: options.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(options.extraHeaders || {}), ...(options.accessToken ? { Authorization: 'Bearer ' + options.accessToken } : {}) },
    body: options.body ? JSON.stringify(options.body) : undefined };
  try {
    const primaryBase = useLocalhostFallback ? LOCALHOST_API_BASE_URL : API_BASE_URL;
    try {
      const res = await fetch(buildUrl(primaryBase, path, options.query), init);
      const data = await res.json().catch((error) => { if (controller.signal.aborted) throw error; return {}; });
      return { res, data };
    } catch (error) {
      if (controller.signal.aborted || !isLanDevHost || useLocalhostFallback) throw error;
      const res = await fetch(buildUrl(LOCALHOST_API_BASE_URL, path, options.query), init);
      const data = await res.json().catch((error) => { if (controller.signal.aborted) throw error; return {}; });
      useLocalhostFallback = true;
      return { res, data };
    }
  } catch (error) {
    if (timedOut) throw new ApiRequestError(408, 'Request timed out. Please try again.', 'REQUEST_TIMEOUT');
    throw error;
  } finally {
    clearTimeout(timer); options.signal?.removeEventListener('abort', abort);
  }
};

const refreshAccessToken = async (): Promise<TokenPair> => {
  const tokensAtStart = currentTokens;
  if (!tokensAtStart?.refreshToken) {
    throw new ApiRequestError(401, 'Session expired', 'AUTH_TOKEN_INVALID');
  }
  if (refreshInFlight?.source === tokensAtStart) {
    return refreshInFlight.promise;
  }

  // Concurrent requests that all 401 at once share one refresh call instead of each
  // racing to rotate the refresh token (the server revokes it on every use).
  const promise = (async () => {
    const { res, data } = await rawFetch('/auth/refresh', {
      method: 'POST',
      body: { refreshToken: tokensAtStart.refreshToken },
    });
    if (!res.ok || data.success === false) {
      throw new ApiRequestError(res.status, data.error?.message ?? 'Session expired', data.error?.code ?? data.code);
    }
    // A manual/automatic logout or a subsequent login may have replaced the
    // session while this refresh request was in flight. Never let the old
    // refresh response re-authenticate that newer session.
    if (currentTokens !== tokensAtStart) {
      throw new ApiRequestError(409, 'Authentication session changed', 'AUTH_SESSION_CHANGED');
    }
    const tokens: TokenPair = { accessToken: data.accessToken, refreshToken: data.refreshToken };
    currentTokens = tokens;
    onTokensRefreshed?.(tokens);
    return tokens;
  })().finally(() => {
    if (refreshInFlight?.source === tokensAtStart) {
      refreshInFlight = null;
    }
  });
  refreshInFlight = { source: tokensAtStart, promise };
  return promise;
};

// Reads the server's Retry-After hint (seconds) from a 429 response so callers
// can back off instead of hammering a limited endpoint. Falls back to the
// structured `details.retryAfterSeconds` our backend also sends.
const parseRetryAfterSeconds = (header: string | null | undefined, details: unknown): number | undefined => {
  const fromHeader = header != null ? Number.parseInt(header, 10) : NaN;
  if (Number.isFinite(fromHeader) && fromHeader >= 0) return fromHeader;
  const fromDetails =
    typeof details === 'object' && details !== null
      ? (details as { retryAfterSeconds?: unknown }).retryAfterSeconds
      : undefined;
  return typeof fromDetails === 'number' && Number.isFinite(fromDetails) && fromDetails >= 0
    ? fromDetails
    : undefined;
};

export async function request<T>(path: string, options: RequestOptions = {}, isRetry = false): Promise<T> {
  if (!isRetry && !options.silent) onRequestStart?.();
  try {
  const { res, data } = await rawFetch(path, options);

  if (!res.ok || data.success === false) {
    const code = data.error?.code ?? data.code;
    const errorMessage = typeof data.error === 'string' ? data.error : data.error?.message;
    const isExpiredAccessToken =
      res.status === 401 &&
      !!options.accessToken &&
      !isRetry &&
      ['AUTH_TOKEN_INVALID', 'AUTH_TOKEN_MISSING', 'AUTH_TOKEN_INVALID_TYPE'].includes(code);

    if (isExpiredAccessToken) {
      const authStateAtRequest = currentTokens;
      try {
        const fresh = await refreshAccessToken();
        return request<T>(path, { ...options, accessToken: fresh.accessToken }, true);
      } catch (refreshError) {
        // Only force a logout when the server actually rejected the refresh token (expired,
        // revoked, or user deactivated) — a network blip while refreshing shouldn't sign
        // someone out, just surface the original error and let them retry.
        if (
          refreshError instanceof ApiRequestError &&
          refreshError.status === 401 &&
          !!refreshError.code &&
          TERMINAL_REFRESH_ERROR_CODES.has(refreshError.code) &&
          authStateAtRequest &&
          currentTokens === authStateAtRequest
        ) {
          onAuthExpired?.();
        }
      }
    }

    throw new ApiRequestError(
      res.status,
      errorMessage ?? data.message ?? 'Something went wrong',
      code,
      data.error?.details,
      parseRetryAfterSeconds(res.headers?.get?.('Retry-After'), data.error?.details)
    );
  }

  return data as T;
  } finally {
    if (!isRetry && !options.silent) onRequestEnd?.();
  }
}

export interface BackendUser {
  _id: string;
  name?: string;
  phone: string;
  photoUrl?: string;
  email?: string;
  role?: 'user' | 'staff' | 'worker' | 'admin' | 'superadmin';
  accountType?: AccountType;
  dateOfBirth?: string;
  gender?: Gender;
  languages?: string[];
  education?: string;
  currentAddress?: string;
  workerProfile?: {
    skills?: string[];
    experienceYears?: number;
    preferredWorkCategories?: JobCategory[];
    workRadiusKm?: number;
  };
  employerProfile?: {
    kind?: EmployerKind;
    companyName?: string;
    gstNumber?: string;
    officeAddress?: string;
    companyLogoUrl?: string;
    companyVerificationRequested?: boolean;
  };
  kyc?: KycProfile;
  wallet?: WalletProfile;
  accountTypeChange?: AccountTypeChange;
  location?: {
    type: 'Point';
    coordinates?: [number, number];
    address?: string;
  };
  ratingAverage: number;
  ratingCount: number;
  jobsCompletedCount: number;
  jobsPostedCount: number;
  aadhaarVerification?: { isVerified: boolean };
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface BackendCategory {
  _id: string;
  key: string;
  name: string;
  groupKey: string;
  groupName: string;
  icon: string;
  color: string;
  kycDocumentLabel?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export const toCategoryMeta = (category: BackendCategory): CategoryMeta => ({
  key: category.key,
  label: category.name,
  groupKey: category.groupKey,
  groupName: category.groupName,
  icon: category.icon,
  color: category.color,
  kycDocumentLabel: category.kycDocumentLabel,
  sortOrder: category.sortOrder,
  isActive: category.isActive,
});

export const listCategories = () =>
  request<{ success: true; categories: BackendCategory[] }>('/categories');

export interface BackendAd {
  _id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  ctaLabel: string;
  ctaUrl: string;
  targetAccountType: AccountType | 'all';
  isActive: boolean;
  sortOrder: number;
}

export const listAds = (accountType?: AccountType) =>
  request<{ success: true; ads: BackendAd[] }>('/ads', { query: { accountType } });

export const listAdminCategories = (accessToken: string, includeInactive = true) =>
  request<{ success: true; categories: BackendCategory[] }>('/admin/categories', {
    accessToken,
    query: { includeInactive },
  });

export const createAdminCategory = (accessToken: string, category: Omit<CategoryMeta, 'labelKey'>) =>
  request<{ success: true; category: BackendCategory }>('/admin/categories', {
    method: 'POST',
    accessToken,
    body: {
      key: category.key,
      name: category.label,
      groupKey: category.groupKey,
      groupName: category.groupName,
      icon: category.icon,
      color: category.color,
      kycDocumentLabel: category.kycDocumentLabel,
      sortOrder: category.sortOrder,
      isActive: category.isActive,
    },
  });

export const updateAdminCategory = (accessToken: string, key: string, category: Partial<Omit<CategoryMeta, 'key' | 'labelKey'>>) =>
  request<{ success: true; category: BackendCategory }>(`/admin/categories/${key}`, {
    method: 'PUT',
    accessToken,
    body: {
      ...(category.label !== undefined ? { name: category.label } : {}),
      ...(category.groupKey !== undefined ? { groupKey: category.groupKey } : {}),
      ...(category.groupName !== undefined ? { groupName: category.groupName } : {}),
      ...(category.icon !== undefined ? { icon: category.icon } : {}),
      ...(category.color !== undefined ? { color: category.color } : {}),
      ...(category.kycDocumentLabel !== undefined ? { kycDocumentLabel: category.kycDocumentLabel } : {}),
      ...(category.sortOrder !== undefined ? { sortOrder: category.sortOrder } : {}),
      ...(category.isActive !== undefined ? { isActive: category.isActive } : {}),
    },
  });

// Exactly one of phone/email — email-based OTP is only for logging into an existing account
// (accounts are always created phone-first), see authController.sendOtp/verifyOtp.
export type AuthIdentifier = { phone: string; email?: undefined } | { phone?: undefined; email: string };

export const sendOtp = async (identifier: AuthIdentifier, intent: 'login' | 'register' = 'login') => {
  const rawIdentifier = identifier.email ?? identifier.phone ?? '';
  const extraHeaders = await buildStagingOtpHeaders({
    apiBaseUrl: API_BASE_URL,
    method: 'POST',
    routePath: '/auth/send-otp',
    intent,
    identifier: normalizeStagingIdentifier(rawIdentifier),
    onlyIfIdentifierAllowed: true,
  });
  return request<{
    success: true;
    otp?: string;
    stagingOtpAuthorized?: boolean;
    stagingOtpNotice?: string;
    expiresInSeconds?: number;
    cooldownSeconds?: number;
    message: string;
  }>('/auth/send-otp', {
    method: 'POST',
    body: { ...identifier, intent },
    ...(extraHeaders ? { extraHeaders } : {}),
  });
};

export const enrollStagingOtpTester = async (enrollmentCode: string): Promise<StagingTesterSession> => {
  if (!isAllowedStagingApiOrigin(API_BASE_URL)) {
    throw new ApiRequestError(404, 'Staging tester enrollment is not available on this host.', 'ROUTE_NOT_FOUND');
  }
  const res = await request<{
    success: true;
    sessionId: string;
    deviceId: string;
    sessionSecret: string;
    allowedIdentifiers: string[];
    expiresAt: string;
    expiresInSeconds: number;
  }>('/auth/staging-otp/enroll', {
    method: 'POST',
    body: { enrollmentCode },
    silent: true,
  });
  await saveStagingTesterSession(API_BASE_URL, {
    sessionId: res.sessionId,
    deviceId: res.deviceId,
    sessionSecret: res.sessionSecret,
    allowedIdentifiers: res.allowedIdentifiers,
    expiresAt: res.expiresAt,
  });
  return {
    sessionId: res.sessionId,
    deviceId: res.deviceId,
    sessionSecret: res.sessionSecret,
    allowedIdentifiers: res.allowedIdentifiers,
    expiresAt: res.expiresAt,
    apiOrigin: new URL(API_BASE_URL).origin,
  };
};

export const checkStagingOtpTesterStatus = async () => {
  if (!isAllowedStagingApiOrigin(API_BASE_URL)) {
    throw new ApiRequestError(404, 'Staging tester access is not available on this host.', 'ROUTE_NOT_FOUND');
  }
  const extraHeaders = await buildStagingOtpHeaders({
    apiBaseUrl: API_BASE_URL,
    method: 'POST',
    routePath: '/auth/staging-otp/status',
  });
  if (!extraHeaders) {
    throw new ApiRequestError(401, 'No active staging tester session on this device.', 'STAGING_TESTER_UNAUTHORIZED');
  }
  try {
    return await request<{
      success: true;
      active: boolean;
      allowedIdentifiers: string[];
      expiresAt: string;
      remainingSeconds: number;
    }>('/auth/staging-otp/status', {
      method: 'POST',
      body: {},
      extraHeaders,
      silent: true,
    });
  } catch (err) {
    if (err instanceof ApiRequestError && (err.status === 401 || err.status === 404)) {
      await clearStagingTesterSession();
    }
    throw err;
  }
};

export const logoutStagingOtpTester = async () => {
  if (!isAllowedStagingApiOrigin(API_BASE_URL)) {
    await clearStagingTesterSession();
    return;
  }
  const extraHeaders = await buildStagingOtpHeaders({
    apiBaseUrl: API_BASE_URL,
    method: 'POST',
    routePath: '/auth/staging-otp/logout',
  });
  try {
    if (extraHeaders) {
      await request<{ success: true; revoked: boolean }>('/auth/staging-otp/logout', {
        method: 'POST',
        body: {},
        extraHeaders,
        silent: true,
      });
    }
  } finally {
    await clearStagingTesterSession();
  }
};

export const verifyOtp = (identifier: AuthIdentifier, otp: string, intent: 'login' | 'register' = 'login') =>
  request<{ success: true; user: BackendUser; isNewUser: boolean } & TokenPair>('/auth/verify-otp', {
    method: 'POST',
    body: { ...identifier, otp, intent },
  });

export const logoutSession = (refreshToken: string) =>
  request<{ success: true; message: string }>('/auth/logout', {
    method: 'POST',
    body: { refreshToken },
  });

export const loginWithPassword = (identifier: AuthIdentifier, password: string) =>
  request<{ success: true; user: BackendUser; isNewUser: false } & TokenPair>('/auth/login', {
    method: 'POST',
    body: { ...identifier, password },
  });

export type OAuthProvider = 'google' | 'facebook';

// Only logs into an existing account (the one whose profile has this email attached) —
// same rule as email-based OTP login, see authController.oauthLogin.
export const oauthLogin = (provider: OAuthProvider, token: string) =>
  request<{ success: true; user: BackendUser; isNewUser: false } & TokenPair>('/auth/oauth', {
    method: 'POST',
    body: { provider, token },
  });

// Creates a new account directly from a verified Google/Facebook profile — no OTP round-trip,
// see authController.oauthRegister. Phone is required but NOT verified at this step.
export const oauthRegister = (provider: OAuthProvider, token: string, phone: string, email: string, accountType: AccountType) =>
  request<{ success: true; user: BackendUser; isNewUser: true } & TokenPair>('/auth/oauth-register', {
    method: 'POST',
    body: { provider, token, phone, email, accountType, termsAccepted: true },
  });

export const getProfile = (accessToken: string) =>
  request<{ success: true; user: BackendUser }>('/users/profile', {
    accessToken,
  });

export const updateProfile = (
  accessToken: string,
  profile: {
    name: string;
    photoUrl?: string;
    email?: string;
    password?: string;
    accountType?: AccountType;
    termsAccepted?: boolean;
    termsAcceptedAt?: string;
    dateOfBirth?: string;
    gender?: Gender;
    languages?: string[];
    education?: string;
    currentAddress?: string;
    workerProfile?: {
      skills?: string[];
      experienceYears?: number;
      preferredWorkCategories?: JobCategory[];
      workRadiusKm?: number;
    };
    employerProfile?: {
      kind?: EmployerKind;
      companyName?: string;
      gstNumber?: string;
      officeAddress?: string;
      companyLogoUrl?: string;
      companyVerificationRequested?: boolean;
    };
    kyc?: {
      aadhaarCardUrl?: string;
      selfieUrl?: string;
      drivingLicenseUrl?: string;
      categoryDocuments?: KycProfile['categoryDocuments'];
    };
    wallet?: {
      upiId?: string;
      bankAccountNumber?: string;
      bankAccountHolderName?: string;
      ifscCode?: string;
      panNumber?: string;
    };
    location?: { latitude: number; longitude: number; address: string };
  }
) =>
  request<{ success: true; user: BackendUser }>('/users/profile', {
    method: 'PUT',
    accessToken,
    body: {
      name: profile.name,
      ...(profile.photoUrl !== undefined ? { photoUrl: profile.photoUrl } : {}),
      ...(profile.email ? { email: profile.email } : {}),
      ...(profile.password ? { password: profile.password } : {}),
      ...(profile.accountType ? { accountType: profile.accountType } : {}),
      ...(profile.termsAccepted !== undefined ? { termsAccepted: profile.termsAccepted } : {}),
      ...(profile.termsAcceptedAt ? { termsAcceptedAt: profile.termsAcceptedAt } : {}),
      ...(profile.dateOfBirth ? { dateOfBirth: profile.dateOfBirth } : {}),
      ...(profile.gender ? { gender: profile.gender } : {}),
      ...(profile.languages ? { languages: profile.languages } : {}),
      ...(profile.education ? { education: profile.education } : {}),
      ...(profile.currentAddress !== undefined ? { currentAddress: profile.currentAddress } : {}),
      ...(profile.workerProfile ? { workerProfile: profile.workerProfile } : {}),
      ...(profile.employerProfile ? { employerProfile: profile.employerProfile } : {}),
      ...(profile.kyc ? { kyc: profile.kyc } : {}),
      ...(profile.wallet ? { wallet: profile.wallet } : {}),
      ...(profile.location
        ? {
            location: {
              lat: profile.location.latitude,
              lng: profile.location.longitude,
              address: profile.location.address,
            },
          }
        : {}),
    },
  });

export const requestAccountTypeChange = (accessToken: string, requestedType: AccountType) =>
  request<{ success: true; user: BackendUser }>('/users/account-type/request', {
    method: 'POST',
    accessToken,
    body: { requestedType },
  });

export const cancelAccountTypeChangeRequest = (accessToken: string) =>
  request<{ success: true; user: BackendUser }>('/users/account-type/request', {
    method: 'DELETE',
    accessToken,
  });

export const deleteAccount = (accessToken: string) =>
  request<{ success: true; message: string }>('/users/profile', {
    method: 'DELETE',
    accessToken,
  });

// ---- Wallet ----

export const addWalletMoney = (accessToken: string, amount: number) =>
  request<{ success: true; user: BackendUser; transaction: WalletTransaction }>('/users/wallet/add-money', {
    method: 'POST',
    accessToken,
    body: { amount },
  });

export const withdrawWalletMoney = (accessToken: string, amount: number) =>
  request<{ success: true; user: BackendUser; transaction: WalletTransaction }>('/users/wallet/withdraw', {
    method: 'POST',
    accessToken,
    body: { amount },
  });

export const listWalletTransactions = (accessToken: string, query: { page?: number; limit?: number } = {}) =>
  request<{ success: true; data: WalletTransaction[]; pagination: PaginationMeta }>('/users/wallet/transactions', {
    accessToken,
    query,
  });

export interface PublicProfileReview {
  _id: string;
  score: number;
  comment?: string;
  createdAt: string;
  raterName?: string;
  raterPhotoUrl?: string;
}

export interface PublicProfile {
  _id: string;
  name?: string;
  photoUrl?: string;
  accountType?: AccountType;
  skills: string[];
  experienceYears?: number;
  isKycVerified: boolean;
  ratingAverage: number;
  ratingCount: number;
  jobsCompletedCount: number;
  memberSince: string;
  reviews: PublicProfileReview[];
}

export const getPublicProfile = (accessToken: string, userId: string) =>
  request<{ success: true; profile: PublicProfile }>(`/users/${userId}/profile`, { accessToken });

// ---- Jobs ----

export interface BackendJobApplicant {
  userId: BackendUser;
  status: 'applied' | 'accepted' | 'rejected' | 'cancelled';
  appliedAt: string;
  updatedAt: string;
}

export interface BackendJob {
  _id: string;
  postedBy: BackendUser;
  category: string;
  categoryGroup?: string;
  title: string;
  description: string;
  location: { type: 'Point'; coordinates: [number, number]; address: string };
  duration: number;
  payAmount: number;
  peopleNeeded: number;
  status: 'open' | 'in-progress' | 'completed' | 'cancelled';
  applicants: BackendJobApplicant[];
  acceptedApplicant?: BackendUser;
  workerOtp?: {
    code?: string;
    verifiedAt?: string;
    verifiedBy?: string;
  };
  scheduledFor: string;
  endAt?: string;
  suggestedMinimumPrice?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export interface CreateJobPayload {
  category: string;
  title: string;
  description: string;
  location: { lat: number; lng: number; address: string };
  city?: string;
  area?: string;
  duration: number;
  payAmount: number;
  peopleNeeded: number;
  scheduledFor: string;
}

export interface PriceSuggestion {
  suggestedMinimum: number;
  currency: string;
  source: string;
}

export const getPriceSuggestion = (
  accessToken: string,
  query: { city?: string; area?: string; category?: string; durationMinutes: number }
) =>
  request<{ success: true; data: PriceSuggestion }>('/jobs/price-suggestion', {
    method: 'POST',
    accessToken,
    body: query,
  });

export const createJob = (accessToken: string, payload: CreateJobPayload) =>
  request<{ success: true; job: BackendJob }>('/jobs', {
    method: 'POST',
    accessToken,
    body: payload,
  });

export interface ListJobsQuery {
  category?: string;
  categoryGroup?: string;
  status?: string;
  mine?: boolean;
  applied?: boolean;
  search?: string;
  lat?: number;
  lng?: number;
  distanceKm?: number;
  payMin?: number;
  payMax?: number;
  date?: string;
  page?: number;
  limit?: number;
}

export const listJobs = (accessToken: string, query: ListJobsQuery = {}) =>
  request<{ success: true; data: BackendJob[]; pagination: PaginationMeta }>('/jobs', {
    accessToken,
    query,
  });

export const getJob = (accessToken: string, jobId: string) =>
  request<{ success: true; job: BackendJob }>(`/jobs/${jobId}`, { accessToken });

export const updateJob = (accessToken: string, jobId: string, payload: Partial<CreateJobPayload>) =>
  request<{ success: true; job: BackendJob }>(`/jobs/${jobId}`, {
    method: 'PUT',
    accessToken,
    body: payload,
  });

export const deleteJob = (accessToken: string, jobId: string) =>
  request<{ success: true; message: string }>(`/jobs/${jobId}`, {
    method: 'DELETE',
    accessToken,
  });

export const applyToJob = (accessToken: string, jobId: string) =>
  request<{ success: true; job: BackendJob }>(`/jobs/${jobId}/apply`, {
    method: 'POST',
    accessToken,
  });

export const cancelAcceptedApplication = (accessToken: string, jobId: string) =>
  request<{ success: true; job: BackendJob }>(`/jobs/${jobId}/application/cancel`, {
    method: 'POST',
    accessToken,
  });

export const getCallInfo = (accessToken: string, jobId: string) =>
  request<{ success: true; name: string; phone: string }>(`/jobs/${jobId}/call-info`, {
    accessToken,
  });

export interface JobLocationShare {
  userId: string;
  latitude: number;
  longitude: number;
  accuracy?: number;
  heading?: number;
  speed?: number;
  updatedAt: string;
}

export const getJobLocations = (accessToken: string, jobId: string) =>
  request<{ success: true; data: JobLocationShare[] }>(`/jobs/${jobId}/location`, {
    accessToken,
  });

export const getServiceBookingLocations = (accessToken: string, bookingId: string) =>
  request<{ success: true; data: JobLocationShare[] }>(`/services/bookings/${bookingId}/location`, {
    accessToken,
  });

export const acceptApplicant = (accessToken: string, jobId: string, userId: string) =>
  request<{ success: true; job: BackendJob }>(`/jobs/${jobId}/applicants/${userId}/accept`, {
    method: 'POST',
    accessToken,
  });

export const rejectApplicant = (accessToken: string, jobId: string, userId: string) =>
  request<{ success: true; job: BackendJob }>(`/jobs/${jobId}/applicants/${userId}/reject`, {
    method: 'POST',
    accessToken,
  });

export const completeJob = (accessToken: string, jobId: string) =>
  request<{ success: true; job: BackendJob }>(`/jobs/${jobId}/complete`, {
    method: 'POST',
    accessToken,
  });

export const getJobChat = (accessToken: string, jobId: string, applicantId?: string) =>
  request<{ success: true; chat: BackendChat | null }>(`/jobs/${jobId}/chat`, {
    accessToken,
    query: applicantId ? { applicantId } : undefined,
  });

export const verifyWorkerOtp = (accessToken: string, jobId: string, otp: string) =>
  request<{ success: true; job: BackendJob }>(`/jobs/${jobId}/worker-otp/verify`, {
    method: 'POST',
    accessToken,
    body: { otp },
  });

// ---- Chat ----

export interface BackendChat {
  _id: string;
  job: { _id: string; title: string; status: string } | string | null;
  booking?: { _id: string; bookingNumber: string; status: string } | string | null;
  poster: BackendUser | string;
  applicant: BackendUser | string;
  otherUser?: BackendUser;
  unreadCount: number | { poster: number; applicant: number };
  lastMessage: string;
  lastMessageAt: string;
  lastMessageSender?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BackendMessage {
  _id: string;
  chat: string;
  sender: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export const listThreads = (accessToken: string, query: { page?: number; limit?: number } = {}) =>
  request<{ success: true; data: BackendChat[]; pagination: PaginationMeta }>('/chats', {
    accessToken,
    query,
  });

export const getThreadMessages = (
  accessToken: string,
  chatId: string,
  query: { before?: string; page?: number; limit?: number } = {}
) =>
  request<{ success: true; data: BackendMessage[]; pagination: PaginationMeta }>(`/chats/${chatId}/messages`, {
    accessToken,
    query,
  });

export const sendMessage = (accessToken: string, chatId: string, text: string) =>
  request<{ success: true; message: BackendMessage }>(`/chats/${chatId}/messages`, {
    method: 'POST',
    accessToken,
    body: { text },
  });

export const markThreadRead = (accessToken: string, chatId: string) =>
  request<{ success: true; chat: BackendChat }>(`/chats/${chatId}/read`, {
    method: 'POST',
    accessToken,
  });

// ---- AI Assistant ----

export interface BackendAiChatMessage {
  _id: string;
  user: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  updatedAt: string;
}

export const getAiChatMessages = (accessToken: string, query: { limit?: number } = {}) =>
  request<{ success: true; data: BackendAiChatMessage[] }>('/ai-chat', {
    accessToken,
    query,
  });

export const sendAiChatMessage = (accessToken: string, text: string) =>
  request<{ success: true; message: BackendAiChatMessage; messages: BackendAiChatMessage[] }>('/ai-chat', {
    method: 'POST',
    accessToken,
    body: { text },
  });

// ---- Places (location search) ----

export interface PlaceSuggestion {
  placeId: string;
  text: string;
  mainText: string;
  secondaryText: string;
}

export const placesAutocomplete = (
  accessToken: string,
  query: { input: string; lat?: number; lng?: number; sessionToken?: string }
) =>
  request<{ success: true; data: PlaceSuggestion[] }>('/places/autocomplete', {
    accessToken,
    query,
  });

export const getPlaceLocation = (accessToken: string, placeId: string, sessionToken?: string) =>
  request<{ success: true; location: { latitude: number; longitude: number; address: string } }>(
    `/places/${placeId}`,
    {
      accessToken,
      query: sessionToken ? { sessionToken } : undefined,
    }
  );

// ---- Reports ----

export const REPORT_REASONS = [
  'Spam / Fake job',
  'Spam / Fake offer',
  'Fraud / Scam',
  'Abusive behavior',
  'Unsafe behavior',
  'Incorrect information',
  'Payment issue',
  'Harassment',
  'Other',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export interface BackendReport {
  _id: string;
  targetType: 'job' | 'user' | 'business' | 'offer' | 'service_booking';
  targetId: string;
  reporterId: string;
  reason: string;
  description: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
}

export const submitReport = (
  accessToken: string,
  payload: { targetType: 'job' | 'user' | 'business' | 'offer' | 'service_booking'; targetId: string; reason: ReportReason; description?: string }
) =>
  request<{ success: true; report: BackendReport }>('/reports', {
    method: 'POST',
    accessToken,
    body: payload,
  });

// ---- Notifications ----

export interface BackendNotification {
  _id: string;
  type:
    | 'application_accepted'
    | 'application_rejected'
    | 'new_application'
    | 'new_message'
    | 'nearby_featured_offer'
    | 'offer_expiring'
    | 'offer_approved'
    | 'offer_rejected'
    | 'business_approved'
    | 'business_rejected'
    | 'offer_milestone'
    | 'plan_expiring'
    | 'booking_confirmed'
    | 'worker_assigned'
    | 'worker_arriving'
    | 'booking_completed'
    | 'payment_update'
    | 'provider_booking_request'
    | 'provider_booking_closed'
    | 'provider_booking_status';
  title: string;
  body: string;
  data: {
    jobId?: string;
    chatId?: string;
    otherUserId?: string;
    otherUserName?: string;
    otherUserAvatar?: string;
    offerId?: string;
    businessId?: string;
    bookingId?: string;
    paymentId?: string;
  };
  read: boolean;
  createdAt: string;
}

export const listNotifications = (accessToken: string, query: { page?: number; limit?: number } = {}) =>
  request<{ success: true; data: BackendNotification[]; unreadCount: number; pagination: PaginationMeta }>(
    '/notifications',
    { accessToken, query }
  );

export const markNotificationRead = (accessToken: string, notificationId: string) =>
  request<{ success: true; notification: BackendNotification }>(`/notifications/${notificationId}/read`, {
    method: 'POST',
    accessToken,
  });

export const markAllNotificationsRead = (accessToken: string) =>
  request<{ success: true }>('/notifications/read-all', {
    method: 'POST',
    accessToken,
  });

// ---- Hyperlocal offers + company-managed services ----

export type Coordinates = { latitude: number; longitude: number };

export const listSupportedCities = (feature?: 'offers' | 'services') =>
  request<{ success: true; data: City[] }>('/cities', { query: { feature } });

export const getCityAvailability = (query: { cityId?: string; latitude?: number; longitude?: number }) =>
  request<{
    success: true;
    city: City | null;
    supported: boolean;
    offersAvailable: boolean;
    servicesAvailable: boolean;
    comingSoon: boolean;
    message: string;
    availableCities: City[];
  }>('/cities/availability', { query });

export const listNearbyOffers = (query: Coordinates & {
  cursor?: string;
  paginationMode?: 'cursor';
  cityId?: string;
  radiusKm?: number;
  category?: string;
  search?: string;
  page?: number;
  limit?: number;
}) =>
  request<{ success: true; radiusKm: number; comingSoon: boolean; availableCities: City[] } & PaginatedResponse<Offer>>(
    '/offers/nearby',
    { query }
  );

export type HomeShowcaseBanner = { imageUrl: string; title: string; subtitle: string; buttonText: string };
export const getHomeShowcase = (query: Coordinates & { cityId?: string; radiusKm?: number }) =>
  request<{ success: true; configured: boolean; banner: HomeShowcaseBanner | null; trendingOffers: Offer[] }>(
    '/offers/home-showcase', { query, silent: true }
  );

export const listOfferTemplates = (category?: string) =>
  request<{ success: true; data: OfferTemplate[] }>('/offer-templates', { query: category ? { category } : undefined });

export const getOfferTemplate = (templateId: string) =>
  request<{ success: true; template: OfferTemplate }>(`/offer-templates/${templateId}`);

export const listTemplateStickers = () =>
  request<{ success: true; data: OfferSticker[] }>('/stickers');

export const getOfferDetails = (offerId: string, coordinates?: Coordinates) =>
  request<{ success: true; offer: Offer }>(`/offers/${offerId}`, { query: coordinates });

export interface CursorResponse<T> { success: true; data: T[]; pagination: { hasMore: boolean; nextCursor: string | null; limit: number } }
export const historyPage = <T>(path: string, accessToken?: string, cursor?: string, signal?: AbortSignal, filters: object = {}) =>
  request<CursorResponse<T>>(path, { accessToken, signal, query: { ...filters, paginationMode: 'cursor', cursor, limit: 20 }, silent: true });

// Compatibility for small selectors/entitlement consumers that need the full set.
// Each request is bounded; repeated cursors fail instead of silently truncating.
async function allCursorPages<T>(path: string, accessToken?: string, signal?: AbortSignal) {
  const data: T[] = []; const seen = new Set<string>(); let cursor: string | undefined;
  do {
    const page = await historyPage<T>(path, accessToken, cursor, signal);
    data.push(...page.data);
    cursor = page.pagination.nextCursor || undefined;
    if (cursor && seen.has(cursor)) throw new Error('Repeated pagination cursor');
    if (cursor) seen.add(cursor);
  } while (cursor);
  return { success: true as const, data };
}
async function allBusinessOffers(businessId: string) {
  let cursor: string | undefined; const offers: Offer[] = []; const seen = new Set<string>();
  let response: { success: true; business: Business; offers: Offer[]; pagination: { nextCursor: string | null } };
  do {
    response = await request(`/businesses/${businessId}`, { query: { cursor, limit: 20 } });
    offers.push(...response.offers); cursor = response.pagination.nextCursor || undefined;
    if (cursor && seen.has(cursor)) throw new Error('Repeated pagination cursor');
    if (cursor) seen.add(cursor);
  } while (cursor);
  return { ...response!, offers };
}

export const listSavedOffers = (accessToken: string) =>
  allCursorPages<Offer>('/offers/saved', accessToken);

export const toggleSavedOffer = (accessToken: string, offerId: string) =>
  request<{ success: true; saved: boolean }>(`/offers/${offerId}/save`, { method: 'POST', accessToken });

export const recordOfferEvent = (offerId: string, event: 'impression' | 'view' | 'business_profile_visit' | 'share' | 'call' | 'whatsapp' | 'directions') =>
  request<void>(`/offers/${offerId}/analytics`, { method: 'POST', body: { event } });

export const listMyOffers = (accessToken: string, cursor?: string) =>
  request<{ success: true; data: Offer[]; pagination: { nextCursor: string | null } }>('/offers/mine', { accessToken, query: { cursor, limit: 20 } });

export type OfferPayload = {
  businessId: string; title: string; description: string; category: string; originalPrice: number; offerPrice: number;
  discountPercentage: number; imageUrls: string[]; startsAt: string; expiresAt: string; address: string; locality?: string;
  addressDetails?: { houseNo?: string; streetAddress?: string; area?: string; city?: string };
  latitude: number; longitude: number; phone?: string; whatsapp?: string; terms?: string; cardDesign?: OfferCardDesign;
};

export const createOffer = (accessToken: string, payload: OfferPayload) =>
  request<{ success: true; offer: Offer }>('/offers', { method: 'POST', accessToken, body: payload });

export const updateOffer = (accessToken: string, offerId: string, payload: Omit<OfferPayload, 'businessId'>) =>
  request<{ success: true; offer: Offer }>(`/offers/${offerId}`, { method: 'PUT', accessToken, body: payload });

export const deleteOffer = (accessToken: string, offerId: string) =>
  request<{ success: true; message: string }>(`/offers/${offerId}`, { method: 'DELETE', accessToken });

export const listMyBusinesses = (accessToken: string, signal?: AbortSignal) =>
  allCursorPages<Business>('/businesses/mine', accessToken, signal);

export const getBusinessDetails = (businessId: string) =>
  allBusinessOffers(businessId);

export const createBusiness = (accessToken: string, payload: {
  name: string; cityId: string; category: string; description?: string; logoUrl?: string; coverImageUrl?: string;
  address: string; locality?: string; addressDetails?: { houseNo?: string; streetAddress?: string; area?: string; city?: string }; latitude: number; longitude: number; phone: string; whatsapp?: string;
  email?: string; website?: string;
}) => request<{ success: true; business: Business }>('/businesses', { method: 'POST', accessToken, body: payload });

export const updateBusiness = (accessToken: string, businessId: string, payload: {
  name?: string; cityId?: string; category?: string; description?: string; logoUrl?: string; coverImageUrl?: string;
  address?: string; locality?: string; addressDetails?: { houseNo?: string; streetAddress?: string; area?: string; city?: string }; latitude?: number; longitude?: number; phone?: string; whatsapp?: string;
  email?: string; website?: string;
}) => request<{ success: true; business: Business }>(`/businesses/${businessId}`, { method: 'PUT', accessToken, body: payload });

export const listPlans = () => request<{ success: true; data: Plan[]; purchasesOnHold?: boolean }>('/plans');

export const listMySubscriptions = (accessToken: string) =>
  allCursorPages<Subscription>('/subscriptions/mine', accessToken);

// Absolute URL for a backend path, on whichever host the app is currently using
// (needed to open a backend-served page, e.g. Razorpay checkout, in the browser).
export const apiUrl = (path: string) => buildUrl(useLocalhostFallback ? LOCALHOST_API_BASE_URL : API_BASE_URL, path);

// Shared shape for every endpoint that hands back a payable (or already-paid)
// order: subscription-orders, service-orders, and retry.
export interface PaymentOrderResponse {
  success: true;
  payment: { _id: string; orderId: string; amount: number; status: BackendPayment['status'] };
  // Present when paid online (Razorpay): pass straight to RazorpayCheckout.open()
  // (native, in-app — no browser). `key`/`order_id` map to this SDK's own field names.
  razorpay?: { keyId: string; orderId: string };
  // Hosted browser checkout page for this same order. Unused by the app today
  // (kept only as a possible fallback) — prefer `razorpay` above.
  checkout?: { path: string };
  // Present when the backend falls back to the manual, admin-verified flow.
  paymentInstructions?: { mode: string; message: string };
  // Present when a free (₹0) plan activates immediately without payment.
  activated?: boolean;
  subscription?: { _id: string; startsAt: string; endsAt: string } | null;
  // Present on a retry that discovered the payment had already cleared.
  alreadyPaid?: boolean;
}

export interface SettlementResponse {
  success: true;
  payment: { _id: string; orderId: string; amount: number; status: BackendPayment['status'] };
  subscription: { _id: string; startsAt: string; endsAt: string } | null;
  booking?: { _id: string; paymentStatus: string } | null;
  activated: boolean;
}

// The methods offered before checkout opens. Razorpay's checkout then shows only the chosen one.
export type PaymentMethod = 'upi' | 'card' | 'netbanking';

export const createSubscriptionOrder = (accessToken: string, planId: string, businessId: string, method?: PaymentMethod) =>
  request<PaymentOrderResponse>('/payments/subscription-orders', {
    method: 'POST',
    accessToken,
    body: { planId, businessId, ...(method ? { method } : {}) },
  });

// Asks the backend to confirm a Razorpay payment with Razorpay itself. Call it when
// the user comes back from checkout; the backend activates the plan/booking only if paid.
export const syncPayment = (accessToken: string, paymentId: string) =>
  request<SettlementResponse>(`/payments/${paymentId}/sync`, { method: 'POST', accessToken });

// Called right after RazorpayCheckout.open() (native SDK) resolves successfully.
// The three fields are only ever produced by Razorpay itself; the backend
// independently re-verifies the signature and re-confirms with Razorpay before
// marking anything paid — this is not a "trust the client" call.
export const verifyRazorpayPayment = (
  accessToken: string,
  paymentId: string,
  result: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }
) =>
  request<SettlementResponse>(`/payments/${paymentId}/razorpay-verify`, { method: 'POST', accessToken, body: result });

export const createServicePaymentOrder = (accessToken: string, bookingId: string, method?: PaymentMethod) =>
  request<PaymentOrderResponse>('/payments/service-orders', {
    method: 'POST',
    accessToken,
    body: { bookingId, ...(method ? { method } : {}) },
  });

// Re-derives a fresh payable order from a failed/cancelled/expired payment's own
// stored booking/plan — settles first (never re-charges a payment that actually
// cleared), then, only if genuinely unpaid, closes out the old attempt and mints a new one.
export const retryPayment = (accessToken: string, paymentId: string, method?: PaymentMethod) =>
  request<PaymentOrderResponse>(`/payments/${paymentId}/retry`, {
    method: 'POST',
    accessToken,
    body: method ? { method } : {},
  });

// Cheap, read-only status check (no gateway call) for pending-payment recovery on app open.
export const getPaymentStatus = (accessToken: string, paymentId: string) =>
  request<{ success: true; payment: BackendPayment }>(`/payments/${paymentId}/status`, { accessToken });

export const listServiceCategories = (cityId: string) =>
  request<{ success: true; data: ServiceCategory[]; city?: City; availableAreas?: string[]; comingSoon: boolean; message?: string; availableCities?: City[] }>(
    '/services/categories',
    { query: { cityId } }
  );

export interface BackendPayment {
  _id: string;
  orderId: string;
  type: 'subscription' | 'service' | 'promotion' | 'refund';
  amount: number;
  currency: 'INR';
  status: 'created' | 'pending_verification' | 'verified' | 'failed' | 'refunded' | 'cancelled' | 'expired';
  provider?: 'razorpay' | 'manual';
  createdAt: string;
  verifiedAt?: string | null;
  failureReason?: string;
  metadata?: { preferredMethod?: PaymentMethod };
  plan?: { name?: string; code?: string } | string | null;
  business?: { name?: string } | string | null;
  booking?: { _id: string; bookingNumber?: string; category?: { name?: string } | string; worker?: { name?: string } | string } | string | null;
}

export const listMyPayments = (accessToken: string) =>
  request<{ success: true; data: BackendPayment[] }>('/payments/mine', { accessToken });

export interface CreateInquiryPayload {
  inquiryType?: 'subscription_plan' | 'offer_posting' | 'featured_offer';
  businessId: string;
  planId?: string | null;
  offerId?: string | null;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  whatsapp?: string;
  note?: string;
  idempotencyKey?: string;
}

export const createInquiry = (accessToken: string, payload: CreateInquiryPayload) =>
  request<{ success: true; deduplicated?: boolean; inquiry: PlanOfferInquiry }>('/inquiries', {
    method: 'POST',
    accessToken,
    body: payload,
  });

export const listMyInquiries = (
  accessToken: string,
  query: { businessId?: string; status?: string; limit?: number; cursor?: string } = {}
) =>
  request<{ success: true; data: PlanOfferInquiry[]; pagination: { hasMore: boolean; nextCursor: string | null; limit: number } }>(
    '/inquiries/mine',
    { accessToken, query: { paginationMode: 'cursor', limit: 20, ...query }, silent: true }
  );

export const getMyInquiry = (accessToken: string, inquiryId: string) =>
  request<{ success: true; inquiry: PlanOfferInquiry }>(`/inquiries/${inquiryId}`, { accessToken });

export const listServiceProviders = (cityId: string, categoryId?: string, locality = '') =>
  request<{ success: true; data: ServiceProvider[] }>('/services/providers', {
    query: { cityId, categoryId: categoryId || undefined, locality: locality || undefined },
  });

export const createServiceBooking = (accessToken: string, payload: {
  cityId: string; categoryId: string; workerId?: string; address: string; locality?: string; addressDetails?: { houseNo?: string; streetAddress?: string; area?: string; city?: string }; latitude: number; longitude: number;
  scheduleType: 'now' | 'later'; scheduledFor: string; problemDescription?: string;
}) => request<{ success: true; booking: ServiceBooking }>('/services/bookings', { method: 'POST', accessToken, body: payload });

export const listMyBookings = (accessToken: string, page = 1) =>
  request<{ success: true } & PaginatedResponse<ServiceBooking>>('/services/bookings', { accessToken, query: { page, limit: 30 } });

export const getServiceBooking = (accessToken: string, bookingId: string) =>
  request<{ success: true; booking: ServiceBooking }>(`/services/bookings/${bookingId}`, { accessToken });

export const cancelServiceBooking = (accessToken: string, bookingId: string, reason: string) =>
  request<{ success: true; booking: ServiceBooking }>(`/services/bookings/${bookingId}/cancel`, { method: 'POST', accessToken, body: { reason } });

export const rateServiceBooking = (accessToken: string, bookingId: string, stars: number, review = '') =>
  request<{ success: true; booking: ServiceBooking }>(`/services/bookings/${bookingId}/rating`, { method: 'POST', accessToken, body: { stars, review } });

export const openBookingChat = (accessToken: string, bookingId: string) =>
  request<{ success: true; chat: BackendChat }>(`/services/bookings/${bookingId}/chat`, { method: 'POST', accessToken });
