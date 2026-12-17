const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
require('./env');

const resolveMonitoringConfig = () => {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const explicitlySet = process.env.MONITORING_ENABLED !== undefined && String(process.env.MONITORING_ENABLED).trim() !== '';
  let enabled = process.env.MONITORING_ENABLED === 'true';
  let token = process.env.MONITORING_METRICS_TOKEN;

  // Automatically enable private loopback metrics in local development when the local
  // Step 10 metrics token file exists (never in test or production unless explicitly configured).
  if (nodeEnv !== 'production' && nodeEnv !== 'test' && (!explicitlySet || enabled)) {
    const devTokenFile = path.resolve(__dirname, '../../../../tmp/phase12-step10/private/metrics-token');
    if ((!token || token.length < 32) && fs.existsSync(devTokenFile)) {
      token = fs.readFileSync(devTokenFile, 'utf8').trim();
    }
    if (!explicitlySet && typeof token === 'string' && token.length >= 32) {
      enabled = true;
    }
  }
  return { enabled, token };
};

const { enabled, token } = resolveMonitoringConfig();
const { createObservability } = require('@inquiryexperts/cache-core/observability.cjs');
const client = enabled ? require('@prometheus-io/client') : null;

const obs = createObservability({
  enabled,
  client,
  token,
  service: 'mobile-backend',
  providers: {
    database: () => require('./db').dbMonitor.getMetrics(),
    readiness: () => ({ ready: require('./db').isStartupReady() }),
    cache: () => require('./redis').metrics(),
    rateLimiter: () => require('./redisRateLimit').metrics(),
    socketAdapter: () => require('./redisSocket').metrics(),
  },
});

if (!obs.enabled) {
  module.exports = {
    ...obs,
    recordAuthenticatedActor: () => {},
  };
} else {
  const ACTOR_WINDOW_MS = 15 * 60 * 1000;
  const MAX_TRACKED_ACTORS = 20000;
  const recentActors = new Map();
  let cachedSessions = null;
  let cachedStorage = null;
  let polling = false;

  const pruneActors = (now = Date.now()) => {
    for (const [key, entry] of recentActors) {
      if (now - entry.seenAt > ACTOR_WINDOW_MS) recentActors.delete(key);
    }
  };

  const recordAuthenticatedActor = (actorId, category = 'user', isSyntheticLoad = false) => {
    if (!actorId || isSyntheticLoad) return;
    const now = Date.now();
    const hash = crypto.createHash('sha256').update(`mobile:${String(actorId)}`).digest('hex').slice(0, 24);
    if (!recentActors.has(hash) && recentActors.size >= MAX_TRACKED_ACTORS) {
      pruneActors(now);
      if (recentActors.size >= MAX_TRACKED_ACTORS) {
        const oldest = recentActors.keys().next().value;
        if (oldest) recentActors.delete(oldest);
      }
    }
    const prev = recentActors.get(hash);
    recentActors.set(hash, {
      seenAt: now,
      category: category === 'business' || prev?.category === 'business' ? 'business' : category,
    });
  };

  const refreshAsyncDatabaseSnapshots = async () => {
    if (polling) return;
    const mongoose = require('mongoose');
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) return;
    polling = true;
    try {
      const RefreshToken = require('../models/RefreshToken');
      const [stats, sessions] = await Promise.all([
        mongoose.connection.db.command({ dbStats: 1, scale: 1 }, { maxTimeMS: 1500 }).catch(() => null),
        RefreshToken.countDocuments({ revokedAt: null, expiresAt: { $gt: new Date() } }).maxTimeMS(1000).catch(() => null),
      ]);
      if (stats && Number.isFinite(Number(stats.dataSize))) {
        cachedStorage = {
          data: Number(stats.dataSize) || 0,
          storage: Number(stats.storageSize) || 0,
          indexes: Number(stats.indexSize) || 0,
        };
      }
      if (Number.isFinite(sessions)) {
        cachedSessions = sessions;
      }
    } finally {
      polling = false;
    }
  };

  const timer = setInterval(() => void refreshAsyncDatabaseSnapshots(), 60000);
  timer.unref();
  setTimeout(() => void refreshAsyncDatabaseSnapshots(), 2000).unref();

  const activeUsersGauge = new client.Gauge({
    name: 'inquiry_active_authenticated_users',
    help: 'Distinct verified real users active in the last 15 minutes (excludes k6 synthetic load)',
    labelNames: ['window'],
    registers: [obs.registry],
    collect() {
      pruneActors();
      this.set({ window: '15m' }, recentActors.size);
    },
  });

  new client.Gauge({
    name: 'inquiry_active_business_accounts',
    help: 'Distinct verified provider/business accounts active in the last 15 minutes (excludes k6 synthetic load)',
    labelNames: ['window'],
    registers: [obs.registry],
    collect() {
      pruneActors();
      let count = 0;
      for (const entry of recentActors.values()) {
        if (entry.category === 'business') count += 1;
      }
      this.set({ window: '15m' }, count);
    },
  });

  new client.Gauge({
    name: 'inquiry_active_sessions',
    help: 'Unexpired non-revoked real application refresh sessions in MongoDB (60s cached)',
    labelNames: ['window'],
    registers: [obs.registry],
    collect() {
      if (cachedSessions !== null) this.set({ window: 'active_refresh_tokens' }, cachedSessions);
    },
  });

  new client.Gauge({
    name: 'inquiry_mongo_db_storage_bytes',
    help: 'Read-only aggregate MongoDB dbStats bytes (data, storage, indexes) refreshed every 60s',
    labelNames: ['kind'],
    registers: [obs.registry],
    collect() {
      if (!cachedStorage) return;
      this.set({ kind: 'data' }, cachedStorage.data);
      this.set({ kind: 'storage' }, cachedStorage.storage);
      this.set({ kind: 'indexes' }, cachedStorage.indexes);
    },
  });

  void activeUsersGauge;

  const originalClose = obs.close;
  module.exports = {
    ...obs,
    recordAuthenticatedActor,
    close() {
      clearInterval(timer);
      recentActors.clear();
      cachedSessions = null;
      cachedStorage = null;
      return originalClose();
    },
  };
}
