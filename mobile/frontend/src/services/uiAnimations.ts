import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AnimationObject } from 'lottie-react-native';
import { API_BASE_URL, LOCALHOST_API_BASE_URL, isLanDevHost, preferLocalhostApi } from './api';
import { normalizeUIAnimationEasings, parseUIAnimation } from '../utils/uiAnimation';
import { jsonBytes } from '../utils/dynamicUI';
import { UI_RENDERER_VERSION, type UIAssetMetadata } from '../types/dynamicUI';
import { getUICity } from './uiCampaignLocation';
import { UI_ANIMATION_CACHE_MAX_BYTES, UI_ANIMATION_RESPONSE_MAX_BYTES, UI_ANIMATION_TIMEOUT_MS } from '../utils/uiAnimationLimits';

const key = `inquiryexperts_lottie_v2:${encodeURIComponent(API_BASE_URL)}`;
const MAX_MEMORY_CACHE_ENTRIES = 8;
const memoryCache = new Map<string, AnimationObject>();
const requests = new Map<string, Promise<AnimationObject>>();
let newestWrite = 0;
let writes = Promise.resolve();

function getCachedAnimation(identity: string): AnimationObject | undefined {
  const cached = memoryCache.get(identity);
  if (!cached) return undefined;
  // Refresh insertion order for simple LRU eviction.
  memoryCache.delete(identity);
  memoryCache.set(identity, cached);
  return cached;
}

function rememberAnimation(identity: string, animation: AnimationObject, sizeBytes: number) {
  if (sizeBytes > UI_ANIMATION_CACHE_MAX_BYTES) return;
  memoryCache.delete(identity);
  memoryCache.set(identity, animation);
  while (memoryCache.size > MAX_MEMORY_CACHE_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest === undefined) break;
    memoryCache.delete(oldest);
  }
}

export function loadUIAnimation(asset: UIAssetMetadata): Promise<AnimationObject> {
  const identity = `${asset.id}:${asset.sha256}`;
  if (requests.has(identity)) return requests.get(identity)!;
  const inMemory = getCachedAnimation(identity);
  if (inMemory) return Promise.resolve(inMemory);
  const promise = (async () => {
    let storageTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const raw = await Promise.race([AsyncStorage.getItem(key), new Promise<null>((resolve) => { storageTimer = setTimeout(() => resolve(null), 500); })]);
      const rawBytes = raw ? jsonBytes(raw) : 0;
      if (raw && rawBytes <= UI_ANIMATION_CACHE_MAX_BYTES) {
        const cache = JSON.parse(raw);
        if (cache.id === asset.id && cache.sha256 === asset.sha256) {
          const parsed = normalizeUIAnimationEasings(parseUIAnimation(cache.animation));
          rememberAnimation(identity, parsed, rawBytes);
          return parsed;
        }
      }
    } catch { /* A missing or corrupt asset cache must not break the screen. */ }
    finally { if (storageTimer) clearTimeout(storageTimer); }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const fetchAsset = async () => {
        const cityId = getUICity();
        const query = `?campaignVersion=1&rendererVersion=${UI_RENDERER_VERSION}${cityId ? `&cityId=${encodeURIComponent(cityId)}` : ''}`;
        const reqInit: RequestInit = { signal: controller.signal, cache: 'no-store', headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' } };
        const doFetch = async (base: string, extraHeaders?: Record<string, string>) =>
          fetch(`${base}/ui/assets/${asset.id}${query}`, extraHeaders ? { ...reqInit, headers: { ...reqInit.headers, ...extraHeaders } } : reqInit);
        let baseUrl = API_BASE_URL;
        let response: Response;
        try { response = await doFetch(baseUrl); }
        catch (error) {
          if (!isLanDevHost || controller.signal.aborted) throw error;
          baseUrl = LOCALHOST_API_BASE_URL;
          response = await doFetch(baseUrl);
          preferLocalhostApi();
        }
        // Android OkHttp may replay a stale ETag and get an empty 304 when our JS cache missed.
        if (response.status === 304) {
          response = await doFetch(baseUrl, { 'If-None-Match': '', 'If-Modified-Since': '' });
        }
        if (response.status !== 200 || Number(response.headers.get('Content-Length')) > UI_ANIMATION_RESPONSE_MAX_BYTES) throw new Error('Animation unavailable');
        const raw = await response.text();
        if (jsonBytes(raw) > UI_ANIMATION_RESPONSE_MAX_BYTES) throw new Error('Animation too large');
        const payload = JSON.parse(raw);
        if (payload.success !== true || payload.asset?.id !== asset.id || payload.asset?.sha256 !== asset.sha256) throw new Error('Animation identity mismatch');
        return normalizeUIAnimationEasings(parseUIAnimation(payload.asset.animation));
      };
      const animation = await Promise.race([fetchAsset(), new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error('Animation timed out')); }, UI_ANIMATION_TIMEOUT_MS);
      })]);
      const ticket = ++newestWrite;
      const cached = JSON.stringify({ id: asset.id, sha256: asset.sha256, animation });
      const cachedBytes = jsonBytes(cached);
      if (cachedBytes <= UI_ANIMATION_CACHE_MAX_BYTES) {
        rememberAnimation(identity, animation, cachedBytes);
        writes = writes.then(async () => { if (ticket === newestWrite) await AsyncStorage.setItem(key, cached); }).catch(() => undefined);
      }
      return animation;
    } finally { if (timer) clearTimeout(timer); }
  })().finally(() => requests.delete(identity));
  requests.set(identity, promise);
  return promise;
}
