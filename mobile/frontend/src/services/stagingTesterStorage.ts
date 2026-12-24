import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { buildStagingOtpProofMessage, bytesToHex, hmacSha256Hex } from '../utils/stagingHmac';

const STORAGE_KEY = 'inquiryexperts_staging_otp_tester_v1';
const APPROVED_STAGING_ORIGIN = 'https://api.staging.inquiry.business';

export interface StagingTesterSession {
  sessionId: string;
  deviceId: string;
  sessionSecret: string;
  allowedIdentifiers: string[];
  expiresAt: string;
  apiOrigin: string;
}

let inMemoryWebSession: StagingTesterSession | null = null;
let nonceCounter = 0;

const parseOrigin = (rawUrl: string): string | null => {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
    return parsed.origin;
  } catch {
    return null;
  }
};

/**
 * Strictly allows sending staging tester credentials ONLY to the staging API origin.
 * Production (https://api.inquiry.business) and any unexpected origin always return false.
 */
export const isAllowedStagingApiOrigin = (apiBaseUrl: string): boolean => {
  const origin = parseOrigin(apiBaseUrl);
  if (!origin) return false;
  if (origin === APPROVED_STAGING_ORIGIN) return true;
  if (__DEV__) {
    try {
      const parsed = new URL(origin);
      const isLocalDev =
        parsed.protocol === 'http:' &&
        /^(?:localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)$/i.test(
          parsed.hostname
        );
      return isLocalDev;
    } catch {
      return false;
    }
  }
  return false;
};

export const normalizeStagingIdentifier = (raw: string): string => {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (value.includes('@')) return value.toLowerCase();
  const compact = value.replace(/[\s\-()]/g, '');
  if (/^\+91\d{10}$/.test(compact)) return compact;
  if (/^\d{10}$/.test(compact)) return `+91${compact}`;
  if (/^91\d{10}$/.test(compact)) return `+${compact}`;
  return compact;
};

export const saveStagingTesterSession = async (
  apiBaseUrl: string,
  session: Omit<StagingTesterSession, 'apiOrigin'>
): Promise<void> => {
  if (!isAllowedStagingApiOrigin(apiBaseUrl)) {
    throw new Error('Staging tester credentials can only be saved for the staging API.');
  }
  const apiOrigin = parseOrigin(apiBaseUrl)!;
  const payload: StagingTesterSession = {
    sessionId: session.sessionId,
    deviceId: session.deviceId,
    sessionSecret: session.sessionSecret,
    allowedIdentifiers: session.allowedIdentifiers.map(normalizeStagingIdentifier).filter(Boolean),
    expiresAt: session.expiresAt,
    apiOrigin,
  };
  if (Platform.OS === 'web') {
    // Keep strictly in-memory on web; never store credentials in unencrypted AsyncStorage.
    inMemoryWebSession = payload;
    return;
  }
  await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(payload));
};

export const clearStagingTesterSession = async (): Promise<void> => {
  inMemoryWebSession = null;
  if (Platform.OS === 'web') return;
  await SecureStore.deleteItemAsync(STORAGE_KEY).catch(() => {});
};

export const loadStagingTesterSession = async (apiBaseUrl: string): Promise<StagingTesterSession | null> => {
  if (!isAllowedStagingApiOrigin(apiBaseUrl)) return null;
  const currentOrigin = parseOrigin(apiBaseUrl);
  if (!currentOrigin) return null;

  let parsed: StagingTesterSession | null = null;
  if (Platform.OS === 'web') {
    parsed = inMemoryWebSession;
  } else {
    const raw = await SecureStore.getItemAsync(STORAGE_KEY).catch(() => null);
    if (!raw) return null;
    try {
      parsed = JSON.parse(raw) as StagingTesterSession;
    } catch {
      await clearStagingTesterSession();
      return null;
    }
  }

  if (
    !parsed ||
    !parsed.sessionId ||
    !parsed.deviceId ||
    !parsed.sessionSecret ||
    !parsed.expiresAt ||
    parsed.apiOrigin !== currentOrigin
  ) {
    return null;
  }
  if (Date.parse(parsed.expiresAt) <= Date.now()) {
    await clearStagingTesterSession();
    return null;
  }
  return parsed;
};

const createRequestNonce = (session: StagingTesterSession): string => {
  const cryptoObj = (globalThis as unknown as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } }).crypto;
  if (cryptoObj?.getRandomValues) {
    const buf = new Uint8Array(16);
    cryptoObj.getRandomValues(buf);
    return bytesToHex(buf);
  }
  nonceCounter += 1;
  const perfNow = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0;
  return hmacSha256Hex(
    session.sessionSecret,
    `nonce-v1\n${session.sessionId}\n${Date.now()}\n${nonceCounter}\n${perfNow}`
  ).slice(0, 32);
};

export const buildStagingOtpHeaders = async (params: {
  apiBaseUrl: string;
  method: string;
  routePath: string;
  intent?: 'login' | 'register' | '';
  identifier?: string;
  onlyIfIdentifierAllowed?: boolean;
}): Promise<Record<string, string> | null> => {
  if (!isAllowedStagingApiOrigin(params.apiBaseUrl)) return null;
  const session = await loadStagingTesterSession(params.apiBaseUrl);
  if (!session) return null;

  const normalizedId = params.identifier ? normalizeStagingIdentifier(params.identifier) : '';
  if (params.onlyIfIdentifierAllowed && (!normalizedId || !session.allowedIdentifiers.includes(normalizedId))) {
    return null;
  }

  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = createRequestNonce(session);
  const message = buildStagingOtpProofMessage({
    method: params.method,
    routePath: params.routePath,
    timestamp,
    nonce,
    deviceId: session.deviceId,
    intent: params.intent || '',
    identifier: normalizedId,
  });
  const signature = hmacSha256Hex(session.sessionSecret, message);

  return {
    'X-Staging-Otp-Session': session.sessionId,
    'X-Staging-Otp-Device': session.deviceId,
    'X-Staging-Otp-Timestamp': timestamp,
    'X-Staging-Otp-Nonce': nonce,
    'X-Staging-Otp-Signature': signature,
  };
};
