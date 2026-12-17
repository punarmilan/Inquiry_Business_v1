'use strict';
const { createHash } = require('node:crypto');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha256 = value => createHash('sha256').update(String(value)).digest('hex');

const INCR_LUA = `
local current = redis.call('INCRBY', KEYS[1], ARGV[1])
if current == tonumber(ARGV[1]) then
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
local pttl = redis.call('PTTL', KEYS[1])
if pttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
  pttl = tonumber(ARGV[2])
end
return { current, pttl }
`;

const DECR_LUA = `
local current = redis.call('DECRBY', KEYS[1], ARGV[1])
if current <= 0 then
  redis.call('DEL', KEYS[1])
  return 0
end
return current
`;

function rateLimitConfig(env = process.env) {
  const boolean = (name, hasExplicit, explicitVal, fallback) => {
    const raw = hasExplicit ? explicitVal : undefined;
    if (raw === undefined || raw === '') return fallback;
    if (!['true', 'false'].includes(raw)) throw Error('Invalid ' + name);
    return raw === 'true';
  };
  const integer = (raw, name, fallback, min, max) => {
    if (raw === undefined || raw === '') return fallback;
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(+raw) || +raw < min || +raw > max) throw Error('Invalid ' + name);
    return +raw;
  };

  const cacheEnabled = boolean('REDIS_ENABLED', env.REDIS_ENABLED !== undefined, env.REDIS_ENABLED, false);
  const enabled = boolean('RATE_LIMIT_REDIS_ENABLED', env.RATE_LIMIT_REDIS_ENABLED !== undefined, env.RATE_LIMIT_REDIS_ENABLED, cacheEnabled);
  const namespace = env.RATE_LIMIT_NAMESPACE || ((env.CACHE_NAMESPACE || 'inquiryexperts-' + (env.NODE_ENV || 'development')) + ':rl');
  if (!/^[a-zA-Z0-9_:-]{1,80}$/.test(namespace)) throw Error('Invalid RATE_LIMIT_NAMESPACE');

  const cacheHost = env.REDIS_HOST || 'redis';
  const host = env.RATE_LIMIT_REDIS_HOST || cacheHost;
  if (!/^[a-zA-Z0-9.:-]{1,253}$/.test(host)) throw Error('Invalid RATE_LIMIT_REDIS_HOST');

  const cachePort = integer(env.REDIS_PORT, 'REDIS_PORT', 6379, 1, 65535);
  const defaultPort = env.RATE_LIMIT_REDIS_HOST && env.RATE_LIMIT_REDIS_HOST !== cacheHost ? 6379 : cachePort;
  const port = integer(env.RATE_LIMIT_REDIS_PORT, 'RATE_LIMIT_REDIS_PORT', defaultPort, 1, 65535);

  // Isolate rate-limit keys onto a separate database when sharing a Redis endpoint.
  const sameEndpoint = host === cacheHost && port === cachePort;
  const database = integer(env.RATE_LIMIT_REDIS_DB, 'RATE_LIMIT_REDIS_DB', sameEndpoint ? 1 : 0, 0, 15);
  const password = env.RATE_LIMIT_REDIS_PASSWORD !== undefined ? env.RATE_LIMIT_REDIS_PASSWORD : env.REDIS_PASSWORD;
  if (enabled && (!password || password.length < 24)) {
    throw Error('RATE_LIMIT_REDIS_PASSWORD (or REDIS_PASSWORD) must contain at least 24 characters');
  }

  const cacheTls = boolean('REDIS_TLS', env.REDIS_TLS !== undefined, env.REDIS_TLS, false);
  const tls = boolean('RATE_LIMIT_REDIS_TLS', env.RATE_LIMIT_REDIS_TLS !== undefined, env.RATE_LIMIT_REDIS_TLS, cacheTls);
  if (enabled && env.NODE_ENV === 'production' && !tls && !['redis', 'redis-ratelimit', '127.0.0.1', 'localhost', '::1'].includes(host)) {
    throw Error('Remote production rate-limit Redis requires TLS');
  }

  return {
    enabled,
    namespace,
    host,
    port,
    database,
    password,
    tls,
    timeoutMs: integer(env.RATE_LIMIT_REDIS_TIMEOUT_MS, 'RATE_LIMIT_REDIS_TIMEOUT_MS', 150, 20, 2000),
    connectMs: integer(env.RATE_LIMIT_REDIS_CONNECT_TIMEOUT_MS, 'RATE_LIMIT_REDIS_CONNECT_TIMEOUT_MS', 750, 100, 5000),
    maxFallbackEntries: integer(env.RATE_LIMIT_FALLBACK_MAX_KEYS, 'RATE_LIMIT_FALLBACK_MAX_KEYS', 20000, 100, 200000),
  };
}

class RateLimiterUnavailableError extends Error {
  constructor(message = 'Security rate limiter temporarily unavailable. Please try again shortly.') {
    super(message);
    this.name = 'RateLimiterUnavailableError';
    this.statusCode = 503;
    this.code = 'RATE_LIMITER_UNAVAILABLE';
  }
}

function createRateLimitService({ createClient, configuration }) {
  const cfg = configuration;
  let client;
  let starting;
  let closing = false;
  let circuitUntil = 0;

  const fallbackStore = new Map();
  const policyStats = new Map();
  const counters = {
    redisHits: 0,
    redisErrors: 0,
    connectionErrors: 0,
    fallbackAllowed: 0,
    fallbackBlocked: 0,
    failClosed503: 0,
  };

  const ensurePolicyStat = (policy) => {
    let stat = policyStats.get(policy);
    if (!stat) {
      stat = { allowed: 0, blocked429: 0, failClosed503: 0, fallbackAllowed: 0, fallbackBlocked: 0 };
      policyStats.set(policy, stat);
    }
    return stat;
  };

  const available = () => cfg.enabled && !closing && Boolean(client?.isReady) && Date.now() >= circuitUntil;
  const tripCircuit = () => {
    counters.redisErrors++;
    circuitUntil = Date.now() + 1000;
  };

  async function start() {
    if (!cfg.enabled || closing) return false;
    if (starting) return starting;
    client = createClient({
      socket: {
        host: cfg.host,
        port: cfg.port,
        tls: cfg.tls,
        connectTimeout: cfg.connectMs,
        reconnectStrategy: (retries) => closing ? false : Math.min(30000, 100 * 2 ** Math.min(retries, 8)) + Math.floor(Math.random() * 100),
      },
      password: cfg.password,
      database: cfg.database,
      disableOfflineQueue: true,
      commandsQueueMaxLength: 256,
      commandOptions: { timeout: cfg.timeoutMs, rejectInFlight: true },
      disableClientInfo: true,
    });
    client.on('error', () => { counters.connectionErrors++; });
    client.on('ready', () => { circuitUntil = 0; });
    starting = client.connect().then(() => true).catch(() => false);
    return Promise.race([starting, sleep(cfg.connectMs + 50).then(() => false)]);
  }

  async function close() {
    closing = true;
    fallbackStore.clear();
    if (client?.isOpen) {
      await Promise.race([client.close().catch(() => {}), sleep(cfg.timeoutMs + 50)]);
      client.destroy();
    }
  }

  // Sweep expired local fallback keys periodically so offline outage state never leaks RAM.
  const sweepTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of fallbackStore) {
      if (entry.resetAt <= now) fallbackStore.delete(k);
    }
  }, 30000);
  sweepTimer.unref?.();

  function hashedKey(policy, rawKey) {
    return `${cfg.namespace}:rl1:${policy}:${sha256(rawKey)}`;
  }

  function localIncrement(redisKey, windowMs) {
    const now = Date.now();
    let entry = fallbackStore.get(redisKey);
    if (!entry || entry.resetAt <= now) {
      if (!entry && fallbackStore.size >= cfg.maxFallbackEntries) {
        // Evict oldest key first (FIFO on insertion order) to bound heap usage.
        const oldestKey = fallbackStore.keys().next().value;
        if (oldestKey !== undefined) fallbackStore.delete(oldestKey);
      }
      entry = { hits: 0, resetAt: now + windowMs };
    }
    entry.hits += 1;
    // Refresh insertion order for LRU behavior under outage pressure.
    fallbackStore.delete(redisKey);
    fallbackStore.set(redisKey, entry);
    return { totalHits: entry.hits, resetTime: new Date(entry.resetAt) };
  }

  function localDecrement(redisKey) {
    const entry = fallbackStore.get(redisKey);
    if (!entry) return;
    entry.hits = Math.max(0, entry.hits - 1);
    if (entry.hits === 0) fallbackStore.delete(redisKey);
  }

  async function incrementPolicy(policy, rawKey, { windowMs, limit, failureMode = 'controlled' }) {
    const redisKey = hashedKey(policy, rawKey);
    const stat = ensurePolicyStat(policy);

    if (cfg.enabled) {
      if (available()) {
        try {
          const [totalHits, pttl] = await client.eval(INCR_LUA, {
            keys: [redisKey],
            arguments: ['1', String(windowMs)],
          });
          counters.redisHits++;
          const hits = Number(totalHits);
          const resetMs = Math.max(1, Number(pttl) || windowMs);
          if (hits > limit) stat.blocked429++;
          else stat.allowed++;
          return { totalHits: hits, resetTime: new Date(Date.now() + resetMs), effectiveLimit: limit, source: 'redis' };
        } catch (_) {
          tripCircuit();
        }
      }

      // Redis is enabled in configuration but currently unreachable/failing.
      if (failureMode === 'fail-closed') {
        counters.failClosed503++;
        stat.failClosed503++;
        throw new RateLimiterUnavailableError();
      }

      const fallbackRatio = failureMode === 'restrictive' ? 0.25 : 0.5;
      const effectiveLimit = Math.max(1, Math.ceil(limit * fallbackRatio));
      const local = localIncrement(redisKey, windowMs);
      if (local.totalHits > effectiveLimit) {
        counters.fallbackBlocked++;
        stat.fallbackBlocked++;
        stat.blocked429++;
      } else {
        counters.fallbackAllowed++;
        stat.fallbackAllowed++;
        stat.allowed++;
      }
      return { ...local, effectiveLimit, source: 'fallback-' + failureMode };
    }

    // Distributed mode disabled (development / unit test): bounded in-process counter at full configured quota.
    const local = localIncrement(redisKey, windowMs);
    if (local.totalHits > limit) stat.blocked429++;
    else stat.allowed++;
    return { ...local, effectiveLimit: limit, source: 'local' };
  }

  async function decrementPolicy(policy, rawKey) {
    const redisKey = hashedKey(policy, rawKey);
    localDecrement(redisKey);
    if (available()) {
      try {
        await client.eval(DECR_LUA, { keys: [redisKey], arguments: ['1'] });
      } catch (_) {
        tripCircuit();
      }
    }
  }

  async function resetPolicyKey(policy, rawKey) {
    const redisKey = hashedKey(policy, rawKey);
    fallbackStore.delete(redisKey);
    if (available()) {
      try {
        await client.unlink(redisKey);
      } catch (_) {
        tripCircuit();
      }
    }
  }

  function createStore({ policy, limit, windowMs, failureMode = 'controlled' }) {
    let configuredWindowMs = windowMs;
    const configuredLimit = limit;
    return {
      localKeys: !cfg.enabled,
      prefix: policy,
      init(options) {
        if (options?.windowMs) configuredWindowMs = options.windowMs;
      },
      async increment(key) {
        const res = await incrementPolicy(policy, key, {
          windowMs: configuredWindowMs,
          limit: configuredLimit,
          failureMode,
        });
        // express-rate-limit compares res.totalHits > static limit(req). When in restricted
        // fallback mode, scale returned hits cleanly if fallback quota was tightened so the
        // HTTP 429 trigger enforces the exact tighter emergency limit without changing global config.
        if (res.effectiveLimit < configuredLimit && res.totalHits > res.effectiveLimit) {
          return { totalHits: configuredLimit + 1, resetTime: res.resetTime };
        }
        return { totalHits: res.totalHits, resetTime: res.resetTime };
      },
      async decrement(key) {
        await decrementPolicy(policy, key);
      },
      async resetKey(key) {
        await resetPolicyKey(policy, key);
      },
    };
  }

  async function consume(policy, rawKey, { limit, windowMs, failureMode = 'controlled' }) {
    try {
      const res = await incrementPolicy(policy, rawKey, { limit, windowMs, failureMode });
      const activeLimit = res.effectiveLimit;
      const allowed = res.totalHits <= activeLimit;
      return {
        allowed,
        remaining: Math.max(0, activeLimit - res.totalHits),
        limit: activeLimit,
        resetAt: res.resetTime.toISOString(),
        retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((res.resetTime.getTime() - Date.now()) / 1000)),
        source: res.source,
      };
    } catch (error) {
      if (error instanceof RateLimiterUnavailableError) {
        return { allowed: false, failClosed: true, retryAfterSeconds: 5, source: 'fail-closed' };
      }
      throw error;
    }
  }

  function metrics() {
    return {
      enabled: cfg.enabled,
      available: available(),
      host: cfg.host,
      port: cfg.port,
      database: cfg.database,
      namespace: cfg.namespace,
      totals: {
        ...counters,
        activeFallbackKeys: fallbackStore.size,
        maxFallbackEntries: cfg.maxFallbackEntries,
      },
      policies: Object.fromEntries(policyStats.entries()),
    };
  }

  return {
    start,
    close,
    hashedKey,
    createStore,
    consume,
    metrics,
    RateLimiterUnavailableError,
    configuration: { enabled: cfg.enabled, database: cfg.database, namespace: cfg.namespace, timeoutMs: cfg.timeoutMs },
  };
}

module.exports = {
  rateLimitConfig,
  createRateLimitService,
  RateLimiterUnavailableError,
};
