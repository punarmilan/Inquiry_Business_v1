'use strict';
const { createHash, randomUUID } = require('node:crypto');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const digest = value => createHash('sha256').update(value).digest('hex');
function canonical(value, depth = 0) {
  if (depth > 12) throw Error('Cache key nesting exceeds limit');
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(Object.is(value, -0) ? 0 : value);
  if (Array.isArray(value)) return '[' + value.map(v => canonical(v, depth + 1)).join(',') + ']';
  if (value && Object.getPrototypeOf(value) === Object.prototype) return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k], depth + 1)).join(',') + '}';
  throw Error('Invalid cache key parameter');
}
function config(env = process.env) {
  const boolean = (name, fallback) => {
    if (env[name] === undefined || env[name] === '') return fallback;
    if (!['true', 'false'].includes(env[name])) throw Error('Invalid ' + name);
    return env[name] === 'true';
  };
  const integer = (name, fallback, min, max) => {
    if (env[name] === undefined || env[name] === '') return fallback;
    if (!/^\d+$/.test(env[name]) || !Number.isSafeInteger(+env[name]) || +env[name] < min || +env[name] > max) throw Error('Invalid ' + name);
    return +env[name];
  };
  const enabled = boolean('REDIS_ENABLED', false), bypass = boolean('CACHE_BYPASS', false);
  const namespace = env.CACHE_NAMESPACE || 'inquiryexperts-' + (env.NODE_ENV || 'development');
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(namespace)) throw Error('Invalid CACHE_NAMESPACE');
  const host = env.REDIS_HOST || 'redis';
  if (!/^[a-zA-Z0-9.:-]{1,253}$/.test(host)) throw Error('Invalid REDIS_HOST');
  if (enabled && (!env.REDIS_PASSWORD || env.REDIS_PASSWORD.length < 24)) throw Error('REDIS_PASSWORD must contain at least 24 characters');
  const tls = boolean('REDIS_TLS', false);
  if (enabled && env.NODE_ENV === 'production' && !tls && !['redis', '127.0.0.1', 'localhost', '::1'].includes(host)) throw Error('Remote production Redis requires TLS');
  return { enabled, bypass, namespace, host, tls, password: env.REDIS_PASSWORD,
    port: integer('REDIS_PORT', 6379, 1, 65535), database: integer('REDIS_DB', 0, 0, 15),
    timeoutMs: integer('REDIS_COMMAND_TIMEOUT_MS', 250, 20, 2000), connectMs: integer('REDIS_CONNECT_TIMEOUT_MS', 750, 100, 5000),
    maxBytes: integer('CACHE_MAX_ENTRY_BYTES', 262144, 1024, 1048576),
    concurrency: integer('CACHE_DB_CONCURRENCY', 16, 1, 64), queue: integer('CACHE_DB_QUEUE', 32, 0, 128),
    waitMs: integer('CACHE_DB_WAIT_MS', 250, 20, 2000) };
}
function createCache({ createClient, configuration, logger = console }) {
  const cfg = configuration;
  let client, starting, closing = false, circuitUntil = 0, active = 0, timer;
  const flights = new Map(), waiting = [];
  const counters = Object.fromEntries(['hits','misses','errors','connectionErrors','corrupt','oversize','fallbacks','fills','invalidations','invalidationFailures','coalesced','lockContended','backpressure','readMs','writeMs','readCalls','writeCalls'].map(k => [k, 0]));
  let server = { usedMemoryBytes: 0, maxMemoryBytes: 0, evictedKeys: 0, expiredKeys: 0 };
  const available = () => cfg.enabled && !cfg.bypass && !closing && client?.isReady && Date.now() >= circuitUntil;
  const fail = () => { counters.errors++; circuitUntil = Date.now() + 1000; };
  async function command(fn, type = 'read') {
    if (!available()) return { ok: false };
    const start = performance.now();
    try { return { ok: true, value: await fn(client) }; }
    catch (_) { fail(); return { ok: false }; }
    finally { counters[type + 'Ms'] += performance.now() - start; counters[type + 'Calls']++; }
  }
  async function start() {
    if (!cfg.enabled || closing) return false;
    if (starting) return starting;
    client = createClient({ socket: { host: cfg.host, port: cfg.port, tls: cfg.tls, connectTimeout: cfg.connectMs,
      reconnectStrategy: retries => closing ? false : Math.min(30000, 100 * 2 ** Math.min(retries, 8)) + Math.floor(Math.random() * 100) },
      password: cfg.password, database: cfg.database, disableOfflineQueue: true, commandsQueueMaxLength: 128,
      commandOptions: { timeout: cfg.timeoutMs, rejectInFlight: true }, disableClientInfo: true });
    client.on('error', () => { counters.connectionErrors++; }); // Never log Redis URLs, credentials or reply contents.
    client.on('ready', () => { circuitUntil = 0; });
    starting = client.connect().then(() => true).catch(() => false);
    timer = setInterval(() => { void poll(); }, 15000); timer.unref?.();
    // A failed optional dependency never holds application startup open.
    return Promise.race([starting, sleep(cfg.connectMs + 50).then(() => false)]);
  }
  async function close() {
    closing = true; clearInterval(timer);
    if (client?.isOpen) {
      await Promise.race([client.close().catch(() => {}), sleep(cfg.timeoutMs + 50)]);
      client.destroy(); // close() sets isOpen=false before the socket has necessarily drained.
    }
  }
  function key(scope, dimensions) {
    if (!/^[a-z][a-z0-9-]{0,47}$/.test(scope)) throw Error('Invalid cache namespace');
    const normalized = canonical(dimensions);
    if (Buffer.byteLength(normalized) > 16384) throw Error('Cache key parameters exceed limit');
    return cfg.namespace + ':api1:schema1:' + scope + ':' + digest(normalized);
  }
  async function get(cacheKey) {
    const result = await command(c => c.get(cacheKey));
    if (!result.ok || result.value === null) { counters.misses++; return { hit: false }; }
    try {
      if (Buffer.byteLength(result.value) > cfg.maxBytes) throw Error();
      const envelope = JSON.parse(result.value);
      if (envelope.schema !== 1 || !Number.isFinite(envelope.until) || Date.now() >= envelope.until || !Object.hasOwn(envelope, 'value')
        || envelope.checksum !== digest(JSON.stringify(envelope.value))) throw Error();
      counters.hits++; return { hit: true, value: envelope.value };
    } catch (_) { counters.corrupt++; counters.misses++; await command(c => c.unlink(cacheKey), 'write'); return { hit: false }; }
  }
  async function set(cacheKey, value, ttlMs) {
    if (!Number.isFinite(ttlMs) || ttlMs < 1 || ttlMs > 3600000) return false;
    let json;
    const ttl = Math.max(1, Math.floor(ttlMs * (0.9 + Math.random() * 0.1))); // Only shorten freshness bounds.
    try { json = JSON.stringify({ schema: 1, until: Date.now() + ttl, value, checksum: digest(JSON.stringify(value)) }); }
    catch (_) { return false; }
    if (Buffer.byteLength(json) > cfg.maxBytes) { counters.oversize++; return false; }
    return (await command(c => c.set(cacheKey, json, { PX: ttl }), 'write')).ok;
  }
  async function invalidate(cacheKey) {
    const result = await command(c => c.unlink(cacheKey), 'write');
    counters[result.ok ? 'invalidations' : 'invalidationFailures']++;
    return result.ok;
  }
  async function boundedLoad(load) {
    if (active >= cfg.concurrency) {
      if (waiting.length >= cfg.queue) { counters.backpressure++; throw Object.assign(Error('Catalog temporarily busy'), { statusCode: 503, code: 'CACHE_BACKPRESSURE' }); }
      await new Promise((resolve, reject) => {
        const waiter = { resolve, timer: null };
        waiter.timer = setTimeout(() => {
          const i = waiting.indexOf(waiter); if (i !== -1) waiting.splice(i, 1);
          counters.backpressure++; reject(Object.assign(Error('Catalog temporarily busy'), { statusCode: 503, code: 'CACHE_BACKPRESSURE' }));
        }, cfg.waitMs); waiting.push(waiter);
      });
    } else active++;
    counters.fallbacks++;
    try { return await load(); }
    finally {
      const waiter = waiting.shift();
      if (waiter) { clearTimeout(waiter.timer); waiter.resolve(); } else active--;
    }
  }
  // version() is an authoritative MongoDB read. Null means unsafe/in-flight: bypass.
  async function remember({ scope, dimensions, ttlMs, version, load }) {
    if (!cfg.enabled || cfg.bypass) return load();
    const initial = version ? await version() : 'immutable';
    if (initial === null) return boundedLoad(load);
    const cacheKey = key(scope, { dimensions, epoch: initial });
    const cached = await get(cacheKey);
    if (cached.hit && (!version || await version() === initial)) return cached.value;
    if (flights.has(cacheKey)) {
      counters.coalesced++;
      const shared = await flights.get(cacheKey).catch(() => null);
      const next = await get(cacheKey);
      if (next.hit && (!version || await version() === initial)) return next.value;
      // Reuse the already-loaded in-flight value across Redis outages/circuit breaks
      // instead of re-executing boundedLoad for every coalesced follower.
      if (shared && (!version || await version() === initial)) return shared.value;
      return boundedLoad(load);
    }
    const fill = (async () => {
      const token = randomUUID(), lockKey = cacheKey + ':lock';
      const lock = await command(c => c.set(lockKey, token, { NX: true, PX: 2000 }), 'write');
      const owned = lock.ok && lock.value === 'OK';
      if (lock.ok && !owned) {
        counters.lockContended++;
        for (let i = 0; i < 3; i++) {
          await sleep(20 + Math.floor(Math.random() * 20));
          const next = await get(cacheKey);
          if (next.hit && (!version || await version() === initial)) return { value: next.value };
        }
      }
      try {
        const value = await boundedLoad(load);
        if (owned && (!version || await version() === initial)) {
          // A timed-out/expired owner must not overwrite a newer owner's fill.
          let json;
          const ttl = Math.max(1, Math.floor(ttlMs * (0.9 + Math.random() * .1)));
          try { json = JSON.stringify({ schema: 1, until: Date.now() + ttl, value, checksum: digest(JSON.stringify(value)) }); } catch (_) { return { value }; }
          if (Buffer.byteLength(json) <= cfg.maxBytes && ttl <= 3600000) {
            const result = await command(c => c.eval("if redis.call('GET',KEYS[1]) == ARGV[1] then redis.call('SET',KEYS[2],ARGV[2],'PX',ARGV[3]); return 1 else return 0 end", { keys: [lockKey, cacheKey], arguments: [token, json, String(ttl)] }), 'write');
            if (result.ok && result.value === 1) counters.fills++;
          } else counters.oversize++;
        }
        return { value };
      } finally {
        if (owned) await command(c => c.eval("if redis.call('GET',KEYS[1]) == ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end", { keys: [lockKey], arguments: [token] }), 'write');
      }
    })();
    flights.set(cacheKey, fill);
    try { return (await fill).value; } finally { flights.delete(cacheKey); }
  }
  async function poll() {
    const result = await command(c => c.info());
    if (!result.ok) return;
    const values = Object.fromEntries(result.value.split('\r\n').filter(l => /^[a-z_]+:\d+$/.test(l)).map(l => l.split(':')));
    server = { usedMemoryBytes: +values.used_memory || 0, maxMemoryBytes: +values.maxmemory || 0,
      evictedKeys: +values.evicted_keys || 0, expiredKeys: +values.expired_keys || 0 };
  }
  function metrics() { return { enabled: cfg.enabled, bypass: cfg.bypass, available: !!available(), ...counters,
    hitRatio: counters.hits / (counters.hits + counters.misses || 1), activeLoads: active, queuedLoads: waiting.length, flights: flights.size, server }; }
  return { start, close, key, get, set, invalidate, remember, metrics, poll,
    markInvalidation: ok => { counters[ok ? 'invalidations' : 'invalidationFailures']++; },
    configuration: { enabled: cfg.enabled, bypass: cfg.bypass } };
}
// A durable fence is committed BEFORE the catalog write, then closed AFTER success.
// Crashed/failed writes leave pending > 0: readers safely bypass until operator reconciliation.
// Redis restarts/eviction cannot erase this guard; old fills retain an unreachable epoch.
function createCatalogFence({ connection, cache }) {
  const collection = () => connection().collection('cache_epochs');
  const id = scope => 'cache-schema1:' + scope;
  async function version(scope) {
    const state = await collection().findOne({ _id: id(scope) }, { projection: { token: 1, pending: 1 }, maxTimeMS: 2000 });
    return !state ? 'initial' : state.pending === 0 && typeof state.token === 'string' ? state.token : null;
  }
  function plugin(schema, scope) {
    const states = new WeakMap();
    const begin = async function () {
      const token = randomUUID();
      try {
        await collection().updateOne({ _id: id(scope) }, { $inc: { pending: 1 }, $set: { token } }, { upsert: true, maxTimeMS: 2000, writeConcern: { w: 'majority', j: true, wtimeout: 2000 } });
      } catch (error) { cache.markInvalidation(false); throw error; }
      states.set(this, { session: this.$session?.() || this.getOptions?.().session });
    };
    const finish = async function () {
      const state = states.get(this); states.delete(this);
      if (!state || state.session) { if (state) cache.markInvalidation(false); return; } // Never clear a fence before a surrounding transaction commits.
      try {
        await collection().updateOne({ _id: id(scope), pending: { $gt: 0 } }, { $inc: { pending: -1 }, $set: { token: randomUUID() } }, { maxTimeMS: 2000, writeConcern: { w: 'majority', j: true, wtimeout: 2000 } });
        cache.markInvalidation(true);
      } catch (_) { cache.markInvalidation(false); /* A persisted pending fence remains fail-closed; the committed business write is preserved. */ }
    };
    schema.pre('save', begin); schema.post('save', finish);
    for (const op of ['updateOne','updateMany','replaceOne','findOneAndUpdate','findOneAndReplace','findOneAndDelete','deleteMany']) {
      schema.pre(op, { query: true, document: false }, begin); schema.post(op, { query: true, document: false }, finish);
    }
    schema.pre('deleteOne', { query: true, document: true }, begin); schema.post('deleteOne', { query: true, document: true }, finish);
    for (const op of ['insertMany','bulkWrite']) {
      schema.pre(op, function (next, _documents, options) {
        begin.call(this).then(() => { if (options?.session) states.set(this, { session: options.session }); next(); }, next);
      });
      schema.post(op, finish);
    }
  }
  return { plugin, version, remember: (scope, dimensions, load, ttlMs = 30000) => cache.remember({ scope, dimensions, load, ttlMs, version: () => version(scope) }) };
}
module.exports = {
  config,
  canonical,
  createCache,
  createCatalogFence,
  ...require('./rateLimit.cjs'),
  ...require('./burstGuard.cjs'),
};
