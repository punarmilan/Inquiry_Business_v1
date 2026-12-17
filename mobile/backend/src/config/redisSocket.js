const { createClient } = require('redis');
const { createAdapter } = require('@socket.io/redis-adapter');
const env = require('./env');
const observability = require('./observability');

const parseBool = (value, fallback = false) => {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  return String(value).trim().toLowerCase() === 'true';
};

const parseBounded = (raw, name, fallback, min, max) => {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`Invalid ${name}: expected integer between ${min} and ${max}`);
  }
  return parsed;
};

const socketRedisConfig = (envVars = process.env) => {
  const explicitlySet = envVars.SOCKET_REDIS_ENABLED !== undefined && String(envVars.SOCKET_REDIS_ENABLED).trim() !== '';
  const enabled = explicitlySet
    ? parseBool(envVars.SOCKET_REDIS_ENABLED, false)
    : parseBool(envVars.REDIS_ENABLED, false);

  const host = String(envVars.SOCKET_REDIS_HOST || envVars.REDIS_HOST || '127.0.0.1').trim();
  const port = parseBounded(envVars.SOCKET_REDIS_PORT || envVars.REDIS_PORT, 'SOCKET_REDIS_PORT', 6379, 1, 65535);
  const database = parseBounded(envVars.SOCKET_REDIS_DATABASE || envVars.SOCKET_REDIS_DB || envVars.REDIS_DATABASE, 'SOCKET_REDIS_DB', 0, 0, 15);
  const password = String(envVars.SOCKET_REDIS_PASSWORD ?? envVars.REDIS_PASSWORD ?? '');
  const tls = parseBool(envVars.SOCKET_REDIS_TLS ?? envVars.REDIS_TLS, false);
  const connectTimeoutMs = parseBounded(envVars.SOCKET_REDIS_CONNECT_TIMEOUT_MS || envVars.REDIS_CONNECT_TIMEOUT_MS, 'SOCKET_REDIS_CONNECT_TIMEOUT_MS', 1500, 100, 10000);
  const namespace = String(envVars.SOCKET_REDIS_KEY || 'socket.io').trim();

  if (enabled) {
    if (password.length < 24) {
      throw new Error('Socket.IO Redis requires a password of at least 24 characters when enabled');
    }
    if (envVars.NODE_ENV === 'production' && !tls && !['redis', 'localhost', '127.0.0.1', '::1'].includes(host) && !host.startsWith('127.')) {
      throw new Error('Production remote Socket.IO Redis requires TLS');
    }
    // Enforce separation from dedicated rate-limit Redis DB/instance
    const rlEnabled = parseBool(envVars.RATE_LIMIT_REDIS_ENABLED ?? envVars.REDIS_ENABLED, false);
    if (rlEnabled) {
      const rlHost = String(envVars.RATE_LIMIT_REDIS_HOST || envVars.REDIS_HOST || '127.0.0.1').trim();
      const rlPort = parseBounded(envVars.RATE_LIMIT_REDIS_PORT || envVars.REDIS_PORT, 'RATE_LIMIT_REDIS_PORT', 6379, 1, 65535);
      const explicitRlDb = envVars.RATE_LIMIT_REDIS_DB ?? envVars.RATE_LIMIT_REDIS_DATABASE;
      const rlDb = explicitRlDb !== undefined && String(explicitRlDb).trim() !== ''
        ? parseBounded(explicitRlDb, 'RATE_LIMIT_REDIS_DB', 0, 0, 15)
        : (rlHost === String(envVars.REDIS_HOST || '127.0.0.1').trim() && rlPort === parseBounded(envVars.REDIS_PORT, 'REDIS_PORT', 6379, 1, 65535) ? 1 : 0);
      if (host === rlHost && port === rlPort && database === rlDb) {
        throw new Error('Socket.IO Redis adapter must remain separate from Redis rate-limit counters');
      }
    }
  }

  return { enabled, host, port, database, password, tls, connectTimeoutMs, namespace };
};

const createSocketRedisService = (configuration = socketRedisConfig(process.env)) => {
  let pubClient = null;
  let subClient = null;
  let attached = false;
  let starting = null;
  const stats = {
    enabled: configuration.enabled,
    available: false,
    pubReady: false,
    subReady: false,
    host: configuration.host,
    port: configuration.port,
    database: configuration.database,
    errors: 0,
    reconnects: 0,
    lastError: null,
  };

  const updateAvailability = () => {
    stats.available = Boolean(stats.pubReady && stats.subReady);
  };

  const buildClient = () =>
    createClient({
      socket: {
        host: configuration.host,
        port: configuration.port,
        tls: configuration.tls || undefined,
        connectTimeout: configuration.connectTimeoutMs,
        reconnectStrategy: (retries) => Math.min(1000, Math.max(50, retries * 100)),
      },
      database: configuration.database,
      password: configuration.password || undefined,
      disableOfflineQueue: true,
    });

  const attachListeners = (client, role) => {
    client.on('ready', () => {
      if (role === 'pub') stats.pubReady = true;
      else stats.subReady = true;
      updateAvailability();
    });
    client.on('end', () => {
      if (role === 'pub') stats.pubReady = false;
      else stats.subReady = false;
      updateAvailability();
    });
    client.on('reconnecting', () => {
      stats.reconnects += 1;
      if (role === 'pub') stats.pubReady = false;
      else stats.subReady = false;
      updateAvailability();
    });
    client.on('error', (err) => {
      stats.errors += 1;
      stats.lastError = err?.message || 'socket_redis_error';
      if (role === 'pub') stats.pubReady = false;
      else stats.subReady = false;
      updateAvailability();
    });
  };

  const attach = async (io) => {
    if (!configuration.enabled || !io) {
      return { attached: false, enabled: configuration.enabled };
    }
    if (attached) {
      return { attached: true, enabled: true, available: stats.available };
    }
    if (starting) {
      return starting;
    }

    starting = (async () => {
      pubClient = buildClient();
      subClient = pubClient.duplicate();
      attachListeners(pubClient, 'pub');
      attachListeners(subClient, 'sub');

      try {
        await Promise.race([
          Promise.all([pubClient.connect(), subClient.connect()]),
          new Promise((_, reject) => {
            const t = setTimeout(() => reject(new Error('Socket.IO Redis connect timeout')), configuration.connectTimeoutMs + 500);
            t.unref?.();
          }),
        ]);
        stats.pubReady = pubClient.isReady;
        stats.subReady = subClient.isReady;
        updateAvailability();
      } catch (err) {
        stats.errors += 1;
        stats.lastError = err?.message || 'socket_redis_connect_failed';
        updateAvailability();
        // Attach resilient clients anyway only if connected, else let background reconnect keep trying
        // or warn cleanly without crashing startup in degraded single-node fallback.
        console.warn?.(`[socket-redis] initial connect degraded (${stats.lastError}); Socket.IO adapter will continue in degraded/reconnecting state`);
      }

      if (pubClient.isOpen && subClient.isOpen) {
        // Guard publish/subscribe promises because @socket.io/redis-adapter calls pubClient.publish()
        // without attaching a .catch() handler, which crashes Node on ClientOfflineError during outages.
        const rawPublish = pubClient.publish.bind(pubClient);
        pubClient.publish = (...args) => {
          if (!pubClient.isReady) {
            stats.errors += 1;
            observability.socketEvent('adapter_publish', 'error');
            return Promise.resolve(0);
          }
          return rawPublish(...args).then(value => { observability.socketEvent('adapter_publish'); return value; }).catch((err) => {
            observability.socketEvent('adapter_publish', 'error');
            stats.errors += 1;
            stats.lastError = err?.message || 'socket_publish_failed';
            return 0;
          });
        };
        io.adapter(createAdapter(pubClient, subClient, { key: configuration.namespace }));
        attached = true;
      }
      return { attached, enabled: true, available: stats.available };
    })().finally(() => {
      starting = null;
    });

    return starting;
  };

  const close = async () => {
    attached = false;
    stats.pubReady = false;
    stats.subReady = false;
    updateAvailability();
    const clients = [subClient, pubClient].filter(Boolean);
    subClient = null;
    pubClient = null;
    await Promise.all(
      clients.map((client) =>
        Promise.race([
          client.isOpen ? client.quit().catch(() => client.destroy()) : Promise.resolve(),
          new Promise((resolve) => {
            const t = setTimeout(() => {
              try { client.destroy(); } catch {}
              resolve();
            }, 1500);
            t.unref?.();
          }),
        ])
      )
    );
  };

  return {
    attach,
    close,
    metrics: () => ({
      ...stats,
      pubReady: Boolean(pubClient?.isReady),
      subReady: Boolean(subClient?.isReady),
      available: Boolean(pubClient?.isReady && subClient?.isReady),
    }),
  };
};

let singleton = null;
const getSingleton = () => {
  if (!singleton) {
    singleton = createSocketRedisService(socketRedisConfig(process.env));
  }
  return singleton;
};

module.exports = {
  socketRedisConfig,
  createSocketRedisService,
  attach: (io) => getSingleton().attach(io),
  close: () => (singleton ? singleton.close() : Promise.resolve()),
  metrics: () => (singleton ? singleton.metrics() : { enabled: Boolean(env.nodeEnv && process.env.SOCKET_REDIS_ENABLED === 'true'), available: false }),
};
