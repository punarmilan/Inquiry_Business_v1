import React, { createContext, useContext, useState, useMemo, useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { translations, Language, TranslationKey } from '../i18n/translations';
import { getThemeMode, getThemeRevision, subscribeToThemeRevision, setThemeMode as applyThemeMode, type ThemeMode } from '../theme';
import { AccountType, CategoryMeta, EmployerProfile, Gender, KycProfile, User, WalletProfile, WorkerProfile } from '../types';
import type { Business } from '../types/hyperlocal';
import {
  BackendUser,
  BackendNotification,
  TokenPair,
  AuthIdentifier,
  ApiRequestError,
  listCategories as apiListCategories,
  loginWithPassword as apiLoginWithPassword,
  oauthLogin as apiOauthLogin,
  oauthRegister as apiOauthRegister,
  OAuthProvider,
  sendOtp as apiSendOtp,
  toCategoryMeta,
  verifyOtp as apiVerifyOtp,
  updateProfile as apiUpdateProfile,
  requestAccountTypeChange as apiRequestAccountTypeChange,
  cancelAccountTypeChangeRequest as apiCancelAccountTypeChangeRequest,
  getProfile as apiGetProfile,
  deleteAccount as apiDeleteAccount,
  listMyBusinesses as apiListMyBusinesses,
  addWalletMoney as apiAddWalletMoney,
  withdrawWalletMoney as apiWithdrawWalletMoney,
  listNotifications as apiListNotifications,
  markNotificationRead as apiMarkNotificationRead,
  markAllNotificationsRead as apiMarkAllNotificationsRead,
  logoutSession as apiLogoutSession,
  setAuthTokens,
  setAuthHandlers,
  getAuthTokens,
} from '../services/api';
import { categories as fallbackCategories, categoryGroups as fallbackCategoryGroups } from '../data/categories';
import { RemoteSettings, fetchRemoteSettings } from '../services/settings';
import { connectSocket, disconnectSocket, getSocket } from '../services/socket';
import { clearSessionTokens, loadSessionTokens, saveSessionTokens } from '../services/sessionStorage';

// expo-notifications throws just from being imported under plain Expo Go on Android
// (SDK 53+) — its remote-push setup runs as a module-level side effect with no opt-out.
// `StoreClient` covers both Expo Go and a real expo-dev-client build, so the extra
// `expoVersion` check is what narrows it down to "actually Expo Go" specifically.
const isExpoGo =
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient && Constants.expoVersion != null;

type NotificationsModule = typeof import('expo-notifications');
// eslint-disable-next-line @typescript-eslint/no-var-requires -- must be a lazy require, not a
// static import, so Expo Go never evaluates this module at all.
const Notifications: NotificationsModule | null = isExpoGo ? null : require('expo-notifications');

// Foreground display config — without this, a notification received while the app is open
// never shows a banner (silently dropped). No remote/Expo-push token setup here: that needs
// an EAS project id this app doesn't have configured yet. This only covers notifications
// triggered locally (see the `notification:new` socket listener below), which is enough
// while the app process is alive but not while it's fully closed/killed.
if (Notifications) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });

  if (Platform.OS === 'android') {
    Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.HIGH,
    }).catch(() => {});
  }
}

type ProfilePayload = {
  name: string;
  avatar?: string;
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
  workerProfile?: WorkerProfile;
  employerProfile?: EmployerProfile;
  kyc?: KycProfile;
  wallet?: WalletProfile;
  location?: { latitude: number; longitude: number; label: string };
};

const toUser = (backendUser: BackendUser): User => ({
  id: backendUser._id,
  name: backendUser.name ?? '',
  phone: backendUser.phone,
  avatar: backendUser.photoUrl || undefined,
  email: backendUser.email || undefined,
  role: backendUser.role,
  accountType: backendUser.accountType,
  dateOfBirth: backendUser.dateOfBirth || undefined,
  gender: backendUser.gender,
  languages: backendUser.languages,
  education: backendUser.education || undefined,
  currentAddress: backendUser.currentAddress || undefined,
  workerProfile: backendUser.workerProfile,
  employerProfile: backendUser.employerProfile,
  kyc: backendUser.kyc,
  wallet: backendUser.wallet,
  accountTypeChange: backendUser.accountTypeChange,
  verified: backendUser.aadhaarVerification?.isVerified ?? false,
  rating: backendUser.ratingAverage,
  jobsPosted: backendUser.jobsPostedCount,
  jobsCompleted: backendUser.jobsCompletedCount,
  location: backendUser.location?.coordinates
    ? {
        longitude: backendUser.location.coordinates[0],
        latitude: backendUser.location.coordinates[1],
        label: backendUser.location.address ?? '',
      }
    : undefined,
});

const toApiProfile = (profile: ProfilePayload) => ({
  name: profile.name,
  photoUrl: profile.avatar,
  email: profile.email,
  password: profile.password,
  accountType: profile.accountType,
  termsAccepted: profile.termsAccepted,
  termsAcceptedAt: profile.termsAcceptedAt,
  dateOfBirth: profile.dateOfBirth,
  gender: profile.gender,
  languages: profile.languages,
  education: profile.education,
  currentAddress: profile.currentAddress,
  workerProfile: profile.workerProfile,
  employerProfile: profile.employerProfile,
  kyc: profile.kyc,
  wallet: profile.wallet,
  location: profile.location
    ? { latitude: profile.location.latitude, longitude: profile.location.longitude, address: profile.location.label }
    : undefined,
});

interface AppContextValue {
  language: Language;
  setLanguage: (lang: Language) => void;
  themeMode: ThemeMode;
  themeRevision: number;
  setThemeMode: (mode: ThemeMode) => void;
  t: (key: TranslationKey) => string;

  isAuthenticated: boolean;
  isBootstrapping: boolean;
  needsRegistration: boolean;
  currentUser: User | null;
  /** The phone number or email the current OTP flow (send/resend/verify) is for. */
  authIdentifierValue: string;
  authIdentifierType: 'phone' | 'email';
  authIntent: 'login' | 'register';
  /** Transient in-memory staging OTP hint; never persisted or placed in navigation params. */
  stagingOtpHint: { otp: string; identifier: string; intent: 'login' | 'register'; expiresAtMs: number } | null;
  otpCooldownSeconds: number;
  stagingOtpNotice: string | null;
  clearStagingOtpHint: () => void;
  accessToken: string | null;
  businesses: Business[];
  businessAccessLoading: boolean;
  hasApprovedBusiness: boolean;
  refreshBusinesses: () => Promise<void>;

  loginWithPassword: (identifier: AuthIdentifier, password: string) => Promise<void>;
  loginWithOAuth: (provider: OAuthProvider, token: string) => Promise<void>;
  registerWithOAuth: (provider: OAuthProvider, token: string, phone: string, email: string, accountType: AccountType) => Promise<void>;
  requestOtp: (identifier: AuthIdentifier) => Promise<{
    demoOtp?: string;
    expiresInSeconds?: number;
    cooldownSeconds?: number;
    stagingOtpAuthorized?: boolean;
    stagingOtpNotice?: string;
  }>;
  startRegistration: (phone: string, profile: ProfilePayload) => Promise<{
    demoOtp?: string;
    expiresInSeconds?: number;
    cooldownSeconds?: number;
    stagingOtpAuthorized?: boolean;
    stagingOtpNotice?: string;
  }>;
  resendOtp: () => Promise<{
    demoOtp?: string;
    expiresInSeconds?: number;
    cooldownSeconds?: number;
    stagingOtpAuthorized?: boolean;
    stagingOtpNotice?: string;
  }>;
  confirmOtp: (otp: string) => Promise<void>;
  updateProfile: (profile: ProfilePayload) => Promise<void>;
  refreshProfile: () => Promise<void>;
  requestAccountTypeChange: (requestedType: AccountType) => Promise<void>;
  cancelAccountTypeChangeRequest: () => Promise<void>;
  addWalletMoney: (amount: number) => Promise<void>;
  withdrawWalletMoney: (amount: number) => Promise<void>;
  deleteAccount: () => Promise<void>;
  logout: () => void;

  remoteSettings: RemoteSettings;
  categories: CategoryMeta[];
  categoryGroups: { key: string; name: string }[];
  refreshCategories: () => Promise<void>;
  shouldShowAnnouncement: boolean;
  dismissAnnouncement: () => void;

  /** Set once right after a successful OTP verify, cleared when the greeting is dismissed. */
  welcome: { name: string; isNewUser: boolean } | null;
  dismissWelcome: () => void;

  notifications: BackendNotification[];
  unreadNotificationCount: number;
  notificationError: string | null;
  fetchNotifications: () => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);
const LANGUAGE_STORAGE_KEY = 'inquiryexperts_lang';
const LEGACY_LANGUAGE_STORAGE_KEY = 'kaamsaathi_lang';
const THEME_STORAGE_KEY = 'inquiryexperts_theme';
const isLanguage = (value: string | null): value is Language => value === 'en' || value === 'hi';
const isThemeMode = (value: string | null): value is ThemeMode => value === 'light' || value === 'dark';

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Notify existing theme consumers without remounting navigation or changing auth state.
  const themeRevision = useSyncExternalStore(subscribeToThemeRevision, getThemeRevision, getThemeRevision);
  const [language, setLanguageState] = useState<Language>('en');
  const [themeMode, setThemeModeState] = useState<ThemeMode>(getThemeMode);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  // True only until the stored-session restore attempt (below) finishes — RootNavigator
  // holds on a splash screen for this rather than flashing the login screen on every cold
  // start before flipping to Main once a saved session turns out to still be valid.
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [needsRegistration, setNeedsRegistration] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authIdentifierValue, setAuthIdentifierValue] = useState('');
  const [authIdentifierType, setAuthIdentifierType] = useState<'phone' | 'email'>('phone');
  const [authIntent, setAuthIntent] = useState<'login' | 'register'>('login');
  const [stagingOtpHint, setStagingOtpHint] = useState<{
    otp: string;
    identifier: string;
    intent: 'login' | 'register';
    expiresAtMs: number;
  } | null>(null);
  const [otpCooldownSeconds, setOtpCooldownSeconds] = useState(30);
  const [stagingOtpNotice, setStagingOtpNotice] = useState<string | null>(null);
  const resendInFlightRef = useRef(false);
  const [tokens, setTokens] = useState<TokenPair | null>(null);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [businessAccessLoading, setBusinessAccessLoading] = useState(false);
  const [pendingRegistrationProfile, setPendingRegistrationProfile] = useState<ProfilePayload | null>(null);
  const [remoteSettings, setRemoteSettings] = useState<RemoteSettings>({});
  const [categories, setCategories] = useState<CategoryMeta[]>(fallbackCategories);
  const [announcementSeen, setAnnouncementSeen] = useState(true);
  const [welcome, setWelcome] = useState<{ name: string; isNewUser: boolean } | null>(null);
  const [notifications, setNotifications] = useState<BackendNotification[]>([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [notificationError, setNotificationError] = useState<string | null>(null);

  useEffect(() => {
    fetchRemoteSettings().then(setRemoteSettings);
  }, []);

  const refreshCategories = useCallback(async () => {
    try {
      const res = await apiListCategories();
      // The backend can return a successful response with a missing/null
      // categories payload while it is warming up or when no categories exist.
      // Keep the app on the local fallback instead of crashing during boot.
      const mapped = Array.isArray(res.categories) ? res.categories.map(toCategoryMeta) : [];
      setCategories(mapped.length ? mapped : fallbackCategories);
    } catch {
      setCategories(fallbackCategories);
    }
  }, []);

  useEffect(() => {
    refreshCategories();
  }, [refreshCategories]);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
    AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, lang).catch(() => {});
    AsyncStorage.removeItem(LEGACY_LANGUAGE_STORAGE_KEY).catch(() => {});
  }, []);

  // Apply to the style runtime first so the re-render this triggers already
  // resolves every themed style sheet against the new palette.
  const setThemeMode = useCallback((mode: ThemeMode) => {
    applyThemeMode(mode);
    setThemeModeState(mode);
    AsyncStorage.setItem(THEME_STORAGE_KEY, mode).catch(() => {});
  }, []);

  const t = useCallback(
    (key: TranslationKey) => {
      const selected = translations[language] as Partial<Record<TranslationKey, string>>;
      return selected[key] || translations.en[key];
    },
    [language]
  );

  const loginWithPassword = useCallback(async (identifier: AuthIdentifier, password: string) => {
    setAuthIdentifierValue(identifier.phone ?? identifier.email ?? '');
    setAuthIdentifierType(identifier.email ? 'email' : 'phone');
    setPendingRegistrationProfile(null);
    const res = await apiLoginWithPassword(identifier, password);
    const nextTokens = { accessToken: res.accessToken, refreshToken: res.refreshToken };
    setAuthTokens(nextTokens);
    setTokens(nextTokens);
    const user = toUser(res.user);
    setCurrentUser(user);
    try {
      connectSocket(res.accessToken);
    } catch {
      // Chat is secondary; password login should not depend on socket connection.
    }
    setNeedsRegistration(false);
    setIsAuthenticated(true);
    setAnnouncementSeen(false);
    setWelcome({ name: user.name, isNewUser: false });
  }, []);

  const loginWithOAuth = useCallback(async (provider: OAuthProvider, token: string) => {
    setPendingRegistrationProfile(null);
    const res = await apiOauthLogin(provider, token);
    setAuthIdentifierValue(res.user.email || '');
    setAuthIdentifierType('email');
    const nextTokens = { accessToken: res.accessToken, refreshToken: res.refreshToken };
    setAuthTokens(nextTokens);
    setTokens(nextTokens);
    const user = toUser(res.user);
    setCurrentUser(user);
    try {
      connectSocket(res.accessToken);
    } catch {
      // Chat is secondary; OAuth login should not depend on socket connection.
    }
    setNeedsRegistration(false);
    setIsAuthenticated(true);
    setAnnouncementSeen(false);
    setWelcome({ name: user.name, isNewUser: false });
  }, []);

  const registerWithOAuth = useCallback(async (provider: OAuthProvider, token: string, phone: string, email: string, accountType: AccountType) => {
    setPendingRegistrationProfile(null);
    const res = await apiOauthRegister(provider, token, phone, email, accountType);
    setAuthIdentifierValue(phone);
    setAuthIdentifierType('phone');
    const nextTokens = { accessToken: res.accessToken, refreshToken: res.refreshToken };
    setAuthTokens(nextTokens);
    setTokens(nextTokens);
    const user = toUser(res.user);
    setCurrentUser(user);
    try {
      connectSocket(res.accessToken);
    } catch {
      // Chat is secondary; OAuth registration should not depend on socket connection.
    }
    setNeedsRegistration(false);
    setIsAuthenticated(true);
    setAnnouncementSeen(false);
    setWelcome({ name: user.name, isNewUser: true });
  }, []);

  const clearStagingOtpHint = useCallback(() => {
    setStagingOtpHint(null);
    setStagingOtpNotice(null);
  }, []);

  const applyOtpSendResult = useCallback(
    (
      identifierStr: string,
      intent: 'login' | 'register',
      res: {
        otp?: string;
        expiresInSeconds?: number;
        cooldownSeconds?: number;
        stagingOtpAuthorized?: boolean;
        stagingOtpNotice?: string;
      }
    ) => {
      const expiresInSeconds =
        typeof res.expiresInSeconds === 'number' && res.expiresInSeconds > 0 ? res.expiresInSeconds : 300;
      const cooldownSeconds =
        typeof res.cooldownSeconds === 'number' && res.cooldownSeconds >= 0 ? res.cooldownSeconds : 30;
      setOtpCooldownSeconds(cooldownSeconds);
      setStagingOtpNotice(res.stagingOtpNotice || null);
      if (res.otp) {
        setStagingOtpHint({
          otp: res.otp,
          identifier: identifierStr,
          intent,
          expiresAtMs: Date.now() + expiresInSeconds * 1000,
        });
      } else {
        setStagingOtpHint(null);
      }
      return {
        demoOtp: res.otp,
        expiresInSeconds,
        cooldownSeconds,
        stagingOtpAuthorized: res.stagingOtpAuthorized,
        stagingOtpNotice: res.stagingOtpNotice,
      };
    },
    []
  );

  const requestOtp = useCallback(
    async (identifier: AuthIdentifier) => {
      const identifierStr = identifier.phone ?? identifier.email ?? '';
      setAuthIdentifierValue(identifierStr);
      setAuthIdentifierType(identifier.email ? 'email' : 'phone');
      setAuthIntent('login');
      setPendingRegistrationProfile(null);
      clearStagingOtpHint();
      const res = await apiSendOtp(identifier, 'login');
      return applyOtpSendResult(identifierStr, 'login', res);
    },
    [applyOtpSendResult, clearStagingOtpHint]
  );

  const startRegistration = useCallback(
    async (phone: string, profile: ProfilePayload) => {
      setAuthIdentifierValue(phone);
      setAuthIdentifierType('phone');
      setAuthIntent('register');
      setPendingRegistrationProfile(profile);
      clearStagingOtpHint();
      const res = await apiSendOtp({ phone }, 'register');
      return applyOtpSendResult(phone, 'register', res);
    },
    [applyOtpSendResult, clearStagingOtpHint]
  );

  const resendOtp = useCallback(async () => {
    if (resendInFlightRef.current) {
      throw new Error('OTP resend is already in progress.');
    }
    const intent: 'login' | 'register' = pendingRegistrationProfile ? 'register' : authIntent;
    if (!authIdentifierValue) {
      throw new Error('Missing phone number or email for OTP resend.');
    }
    if (authIdentifierType === 'email' && intent === 'register') {
      throw new Error('Registration requires a phone number.');
    }
    resendInFlightRef.current = true;
    // Clear any previously displayed OTP immediately; replace only after authorized delivery.
    clearStagingOtpHint();
    try {
      const identifier: AuthIdentifier =
        authIdentifierType === 'email' ? { email: authIdentifierValue } : { phone: authIdentifierValue };
      const res = await apiSendOtp(identifier, intent);
      return applyOtpSendResult(authIdentifierValue, intent, res);
    } finally {
      resendInFlightRef.current = false;
    }
  }, [applyOtpSendResult, authIdentifierType, authIdentifierValue, authIntent, clearStagingOtpHint, pendingRegistrationProfile]);

  const confirmOtp = useCallback(
    async (otp: string) => {
      const isNewUser = !!pendingRegistrationProfile;
      const intent: 'login' | 'register' = isNewUser ? 'register' : authIntent;
      const identifier: AuthIdentifier =
        authIdentifierType === 'email' ? { email: authIdentifierValue } : { phone: authIdentifierValue };
      const res = await apiVerifyOtp(identifier, otp, intent);
      clearStagingOtpHint();
      const nextTokens = { accessToken: res.accessToken, refreshToken: res.refreshToken };
      setAuthTokens(nextTokens);
      setTokens(nextTokens);

      let user = toUser(res.user);
      setCurrentUser(user);
      try {
        connectSocket(res.accessToken);
      } catch {
        // Chat is secondary; OTP success should not depend on socket connection.
      }

      if (pendingRegistrationProfile) {
        const profileRes = await apiUpdateProfile(res.accessToken, toApiProfile(pendingRegistrationProfile));
        user = toUser(profileRes.user);
        setCurrentUser(user);
        setPendingRegistrationProfile(null);
      }

      setAuthIntent('login');
      setNeedsRegistration(false);
      setIsAuthenticated(true);
      setAnnouncementSeen(false);
      // Read from `user` rather than state — setCurrentUser hasn't flushed yet.
      setWelcome({ name: user.name, isNewUser });
    },
    [authIdentifierValue, authIdentifierType, authIntent, clearStagingOtpHint, pendingRegistrationProfile]
  );

  const updateProfile = useCallback(
    async (profile: ProfilePayload) => {
      if (!tokens) throw new Error('Not authenticated');
      const res = await apiUpdateProfile(tokens.accessToken, toApiProfile(profile));
      setCurrentUser(toUser(res.user));
    },
    [tokens]
  );

  const requestAccountTypeChange = useCallback(
    async (requestedType: AccountType) => {
      if (!tokens) throw new Error('Not authenticated');
      const res = await apiRequestAccountTypeChange(tokens.accessToken, requestedType);
      setCurrentUser(toUser(res.user));
    },
    [tokens]
  );

  const cancelAccountTypeChangeRequest = useCallback(async () => {
    if (!tokens) throw new Error('Not authenticated');
    const res = await apiCancelAccountTypeChangeRequest(tokens.accessToken);
    setCurrentUser(toUser(res.user));
  }, [tokens]);

  // KYC/wallet approvals happen server-side (an admin acting outside the app), so without
  // this, currentUser silently goes stale until the user's next profile edit or re-login.
  const refreshProfile = useCallback(async () => {
    if (!tokens) return;
    try {
      const res = await apiGetProfile(tokens.accessToken);
      setCurrentUser(toUser(res.user));
    } catch {
      // best-effort — keep whatever we already have rather than blocking the screen
    }
  }, [tokens]);

  const businessRefresh = useRef<{ token: string; promise: Promise<void>; controller: AbortController } | null>(null);
  const liveBusinessToken = useRef<string | null>(null);
  liveBusinessToken.current = tokens?.accessToken || null;
  const refreshBusinesses = useCallback((): Promise<void> => {
    if (!tokens) { setBusinesses([]); setBusinessAccessLoading(false); return Promise.resolve(); }
    if (businessRefresh.current?.token === tokens.accessToken) return businessRefresh.current.promise;
    businessRefresh.current?.controller.abort();
    const controller = new AbortController();
    const token = tokens.accessToken;
    setBusinessAccessLoading(true);
    const promise = (async () => {
      try {
        const res = await apiListMyBusinesses(token, controller.signal);
        if (!controller.signal.aborted && liveBusinessToken.current === token) setBusinesses(Array.isArray(res.data) ? res.data : []);
      } catch { /* Keep the last valid access state on transient failure. */ }
      finally {
        if (businessRefresh.current?.controller === controller) businessRefresh.current = null;
        if (!controller.signal.aborted && liveBusinessToken.current === token) setBusinessAccessLoading(false);
      }
    })();
    businessRefresh.current = { token, promise, controller };
    return promise;
  }, [tokens]);
  useEffect(() => {
    const token = tokens?.accessToken;
    return () => { const pending = businessRefresh.current; if (pending && pending.token === token) pending.controller.abort(); };
  }, [tokens?.accessToken]);

  useEffect(() => {
    refreshBusinesses();
  }, [refreshBusinesses]);

  useEffect(() => {
    if (!tokens) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshBusinesses();
    });
    return () => subscription.remove();
  }, [tokens, refreshBusinesses]);

  const fetchNotificationsInFlight = useRef(false);
  const notificationRetryAt = useRef(0);

  const fetchNotifications = useCallback(async () => {
    if (!tokens) {
      setNotifications([]);
      setUnreadNotificationCount(0);
      setNotificationError(null);
      return;
    }
    // Block repeated taps/focus events while a request is pending, and respect
    // the server's Retry-After cooldown after a real 429 instead of hammering it.
    if (fetchNotificationsInFlight.current) return;
    if (Date.now() < notificationRetryAt.current) return;
    fetchNotificationsInFlight.current = true;
    setNotificationError(null);
    try {
      const res = await apiListNotifications(tokens.accessToken, { limit: 50 });
      if (!Array.isArray(res.data)) {
        setNotifications([]);
        setUnreadNotificationCount(0);
        setNotificationError('Could not load notifications.');
        return;
      }
      setNotifications(res.data);
      setUnreadNotificationCount(Number.isFinite(res.unreadCount) ? Math.max(0, res.unreadCount) : 0);
      notificationRetryAt.current = 0;
    } catch (error) {
      const retryAfterSeconds = error instanceof ApiRequestError ? error.retryAfterSeconds : undefined;
      if (error instanceof ApiRequestError && error.status === 429 && typeof retryAfterSeconds === 'number') {
        notificationRetryAt.current = Date.now() + retryAfterSeconds * 1000;
        setNotificationError(`Too many requests. Try again in ${retryAfterSeconds}s.`);
      } else {
        notificationRetryAt.current = 0;
        setNotificationError(error instanceof Error ? error.message : 'Could not load notifications.');
      }
    } finally {
      fetchNotificationsInFlight.current = false;
    }
  }, [tokens]);

  const markNotificationRead = useCallback(
    async (notificationId: string) => {
      if (!tokens) return;
      setNotifications((prev) =>
        prev.map((n) => (n._id === notificationId ? { ...n, read: true } : n))
      );
      setUnreadNotificationCount((prev) => Math.max(0, prev - 1));
      try {
        await apiMarkNotificationRead(tokens.accessToken, notificationId);
      } catch (error) {
        setNotificationError(error instanceof Error ? error.message : 'Could not update notification.');
      }
    },
    [tokens]
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (!tokens) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadNotificationCount(0);
    try {
      await apiMarkAllNotificationsRead(tokens.accessToken);
    } catch (error) {
      setNotificationError(error instanceof Error ? error.message : 'Could not update notifications.');
    }
  }, [tokens]);

  // Fetch on login + push new ones in live via the same per-user socket room chat already
  // uses (`user:{userId}`, see mobile/backend/src/socket/index.js). Also fires a local OS
  // notification so it's visible even if the user isn't looking at the app right now.
  useEffect(() => {
    if (!tokens) {
      setNotifications([]);
      setUnreadNotificationCount(0);
      return;
    }

    Notifications?.requestPermissionsAsync().catch(() => {});
    fetchNotifications();

    const socket = getSocket();
    if (!socket) return;

    const onNewNotification = (notification: BackendNotification) => {
      setNotifications((prev) => [notification, ...prev]);
      setUnreadNotificationCount((prev) => prev + 1);
      if (notification.type === 'business_approved' || notification.type === 'business_rejected') {
        refreshBusinesses();
      }
      Notifications?.scheduleNotificationAsync({
        content: { title: notification.title, body: notification.body, data: notification.data },
        trigger: null,
      }).catch(() => {});
    };

    socket.on('notification:new', onNewNotification);
    return () => {
      socket.off('notification:new', onNewNotification);
    };
  }, [tokens, fetchNotifications, refreshBusinesses]);

  const addWalletMoney = useCallback(
    async (amount: number) => {
      if (!tokens) throw new Error('Not authenticated');
      const res = await apiAddWalletMoney(tokens.accessToken, amount);
      setCurrentUser(toUser(res.user));
    },
    [tokens]
  );

  const withdrawWalletMoney = useCallback(
    async (amount: number) => {
      if (!tokens) throw new Error('Not authenticated');
      const res = await apiWithdrawWalletMoney(tokens.accessToken, amount);
      setCurrentUser(toUser(res.user));
    },
    [tokens]
  );

  const clearLocalSession = useCallback(() => {
    setAuthTokens(null);
    clearSessionTokens().catch(() => {});
    disconnectSocket();
    setIsAuthenticated(false);
    setNeedsRegistration(false);
    setCurrentUser(null);
    setAuthIdentifierValue('');
    setAuthIdentifierType('phone');
    setAuthIntent('login');
    setStagingOtpHint(null);
    setStagingOtpNotice(null);
    setOtpCooldownSeconds(30);
    setTokens(null);
    setBusinesses([]);
    setBusinessAccessLoading(false);
    setNotifications([]);
    setUnreadNotificationCount(0);
    setNotificationError(null);
    setPendingRegistrationProfile(null);
    setAnnouncementSeen(true);
    setWelcome(null);
  }, []);

  const logout = useCallback(() => {
    // Clear the API client's module-level session before any pending request can
    // refresh or restore the old credentials. The persistence write below is
    // intentionally synchronous from the auth flow's perspective as well.
    const refreshToken = getAuthTokens()?.refreshToken;
    if (refreshToken) apiLogoutSession(refreshToken).catch(() => {});
    clearLocalSession();
  }, [clearLocalSession]);

  const deleteAccount = useCallback(async () => {
    if (!tokens) throw new Error('Not authenticated');
    await apiDeleteAccount(tokens.accessToken);
    clearLocalSession();
  }, [tokens, clearLocalSession]);

  // Keeps api.ts's module-level token copy in sync so request() can silently refresh an
  // expired access token and retry, mid-request, without every call site needing to care.
  useEffect(() => {
    setAuthTokens(tokens);
  }, [tokens]);

  useEffect(() => {
    setAuthHandlers({
      onTokensRefreshed: (fresh) => {
        setTokens(fresh);
        connectSocket(fresh.accessToken);
      },
      onAuthExpired: () => logout(),
    });
  }, [logout]);

  // Persists whatever's needed to skip the login screen on the next cold start. Guarded on
  // isBootstrapping so this can't fire with the initial `tokens=null` and wipe out a
  // still-unread saved session before the restore effect below gets a chance to read it.
  useEffect(() => {
    if (isBootstrapping) return;
    if (tokens) {
      saveSessionTokens(tokens).catch(() => {});
    } else {
      clearSessionTokens().catch(() => {});
    }
  }, [tokens, isBootstrapping]);

  // Runs once on mount: if a session was saved from a previous app launch, restore it
  // instead of forcing the user to log in again every time the app is closed and reopened.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [parsed, savedLanguage, legacyLanguage, savedTheme] = await Promise.all([
          loadSessionTokens(),
          AsyncStorage.getItem(LANGUAGE_STORAGE_KEY),
          AsyncStorage.getItem(LEGACY_LANGUAGE_STORAGE_KEY),
          AsyncStorage.getItem(THEME_STORAGE_KEY),
        ]);
        if (!cancelled && isThemeMode(savedTheme)) {
          applyThemeMode(savedTheme);
          setThemeModeState(savedTheme);
        }
        const effectiveLanguage = savedLanguage ?? legacyLanguage;
        if (!cancelled && isLanguage(effectiveLanguage)) {
          setLanguageState(effectiveLanguage);
          if (!savedLanguage && legacyLanguage) {
            AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, legacyLanguage).catch(() => {});
            AsyncStorage.removeItem(LEGACY_LANGUAGE_STORAGE_KEY).catch(() => {});
          }
        }
        if (!parsed || cancelled) return;
        setAuthTokens(parsed);

        const res = await apiGetProfile(parsed.accessToken);
        if (cancelled) return;

        // request() may have silently rotated the token pair mid-call (see
        // refreshAccessToken in api.ts) if the saved access token had expired while the
        // app was closed — read back whichever pair is now authoritative, not the
        // possibly-stale one we started with.
        setTokens(getAuthTokens() ?? parsed);
        setCurrentUser(toUser(res.user));
        try {
          connectSocket((getAuthTokens() ?? parsed).accessToken);
        } catch {
          // Chat is secondary; restoring a session should not depend on socket connection.
        }
        setIsAuthenticated(true);
      } catch {
        // Nothing restorable (never logged in, or the refresh token itself has expired) —
        // clear anything stale so we don't keep retrying it on every future launch.
        setAuthTokens(null);
        await clearSessionTokens().catch(() => {});
      } finally {
        if (!cancelled) setIsBootstrapping(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dismissAnnouncement = useCallback(() => {
    setAnnouncementSeen(true);
  }, []);

  const dismissWelcome = useCallback(() => {
    setWelcome(null);
  }, []);

  // Queued behind the welcome greeting so the two never stack on top of each other.
  const shouldShowAnnouncement =
    !announcementSeen && !welcome && !!remoteSettings['mobile.loginAnnouncement']?.enabled;
  const categoryGroups = fallbackCategoryGroups;
  const hasApprovedBusiness = businesses.some(
    (business) => business.isActive && business.verificationStatus === 'verified'
  );

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      themeMode,
      themeRevision,
      setThemeMode,
      t,
      isAuthenticated,
      isBootstrapping,
      needsRegistration,
      currentUser,
      authIdentifierValue,
      authIdentifierType,
      authIntent,
      stagingOtpHint,
      otpCooldownSeconds,
      stagingOtpNotice,
      clearStagingOtpHint,
      accessToken: tokens?.accessToken ?? null,
      businesses,
      businessAccessLoading,
      hasApprovedBusiness,
      refreshBusinesses,
      loginWithPassword,
      loginWithOAuth,
      registerWithOAuth,
      requestOtp,
      startRegistration,
      resendOtp,
      confirmOtp,
      updateProfile,
      refreshProfile,
      requestAccountTypeChange,
      cancelAccountTypeChangeRequest,
      addWalletMoney,
      withdrawWalletMoney,
      deleteAccount,
      logout,
      remoteSettings,
      categories,
      categoryGroups,
      refreshCategories,
      shouldShowAnnouncement,
      dismissAnnouncement,
      welcome,
      dismissWelcome,
      notifications,
      unreadNotificationCount,
      notificationError,
      fetchNotifications,
      markNotificationRead,
      markAllNotificationsRead,
    }),
    [
      language,
      setLanguage,
      themeMode,
      themeRevision,
      setThemeMode,
      t,
      isAuthenticated,
      isBootstrapping,
      needsRegistration,
      currentUser,
      authIdentifierValue,
      authIdentifierType,
      authIntent,
      stagingOtpHint,
      otpCooldownSeconds,
      stagingOtpNotice,
      clearStagingOtpHint,
      tokens,
      businesses,
      businessAccessLoading,
      hasApprovedBusiness,
      refreshBusinesses,
      loginWithPassword,
      loginWithOAuth,
      registerWithOAuth,
      requestOtp,
      startRegistration,
      resendOtp,
      confirmOtp,
      updateProfile,
      refreshProfile,
      requestAccountTypeChange,
      cancelAccountTypeChangeRequest,
      addWalletMoney,
      withdrawWalletMoney,
      deleteAccount,
      logout,
      remoteSettings,
      categories,
      categoryGroups,
      refreshCategories,
      shouldShowAnnouncement,
      dismissAnnouncement,
      welcome,
      dismissWelcome,
      notifications,
      unreadNotificationCount,
      notificationError,
      fetchNotifications,
      markNotificationRead,
      markAllNotificationsRead,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
};
