const mongoose = require('mongoose');
const env = require('./env');
const observability = require('./observability');
const { createDbMonitor } = require('./dbMonitor');

const dbMonitor = createDbMonitor({ serviceName: 'mobile-backend' });

let connectPromise = null;
let readinessPromise = null;
let shuttingDown = false;
let hasConnected = false;
let startupReady = true;

const setStartupReady = (value) => {
  startupReady = Boolean(value);
};

const isStartupReady = () => startupReady && !shuttingDown;

const markShuttingDown = () => {
  shuttingDown = true;
};

const isShuttingDown = () => shuttingDown;

const setShuttingDownForTest = (value) => {
  shuttingDown = Boolean(value);
};

const verifyDatabasePing = async (timeoutMs = env.healthCheckTimeoutMs) => {
  if (!mongoose.connection.db) {
    throw new Error('Database not connected');
  }
  const db = mongoose.connection.db;
  let timer;
  try {
    await Promise.race([
      db.admin().command({ ping: 1 }, { maxTimeMS: timeoutMs }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error('Database health check timed out'), { code: 50, name: 'MongoExecutionTimeoutError' })), timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

const connectDB = async ({ uri = env.mongoUri, pool = env.mongoPool } = {}) => {
  shuttingDown = false;
  mongoose.set('strictQuery', true);
  dbMonitor.attachConnection(mongoose.connection, { maxPoolSize: pool.maxPoolSize });

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (connectPromise) {
    return connectPromise;
  }

  const options = {
    autoIndex: false,
    autoCreate: false,
    ...(observability.enabled ? { monitorCommands: true } : {}),
    maxPoolSize: pool.maxPoolSize,
    minPoolSize: pool.minPoolSize,
    maxConnecting: pool.maxConnecting,
    maxIdleTimeMS: pool.maxIdleTimeMS,
    waitQueueTimeoutMS: pool.waitQueueTimeoutMS,
    connectTimeoutMS: pool.connectTimeoutMS,
    serverSelectionTimeoutMS: pool.serverSelectionTimeoutMS,
    socketTimeoutMS: pool.socketTimeoutMS,
  };

  connectPromise = (async () => {
    try {
      const pending = mongoose.connect(uri, options);
      queueMicrotask(() => dbMonitor.attachClient(mongoose.connection.getClient?.()));
      await pending;
      observability.instrumentMongo(mongoose.connection.getClient?.());
      dbMonitor.attachClient(mongoose.connection.getClient?.());
      await verifyDatabasePing(Math.min(env.healthCheckTimeoutMs, pool.serverSelectionTimeoutMS));
      if (process.env.MONGO_PREWARM_POOL !== 'false' && pool.minPoolSize > 1 && mongoose.connection.db) {
        const target = Math.min(pool.minPoolSize, pool.maxPoolSize, 32);
        const timeoutMs = Math.min(env.healthCheckTimeoutMs, pool.serverSelectionTimeoutMS);
        const admin = mongoose.connection.db.admin();
        await Promise.allSettled(Array.from({ length: target }, () => admin.command({ ping: 1 }, { maxTimeMS: timeoutMs })));
      }
      hasConnected = true;
      dbMonitor.setAvailable(true, 'startup_verified');
      console.log(`MongoDB connected: ${mongoose.connection.name} (maxPoolSize=${pool.maxPoolSize}, minPoolSize=${pool.minPoolSize})`);
      return mongoose.connection;
    } catch (error) {
      dbMonitor.setAvailable(false, error?.name || 'connect_failed');
      // Clean up any partial socket state if startup verification failed.
      if (mongoose.connection.readyState !== 0) {
        await mongoose.connection.close(true).catch(() => {});
      }
      throw error;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
};

const disconnectDB = async ({ force = false } = {}) => {
  hasConnected = false;
  if (connectPromise) {
    await connectPromise.catch(() => {});
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close(force);
  }
  dbMonitor.setAvailable(false, 'shutdown');
};

const checkDatabaseReady = async ({ timeoutMs = env.healthCheckTimeoutMs } = {}) => {
  if (shuttingDown) {
    return { ok: false, reason: 'shutting_down', latencyMs: 0 };
  }
  if (!startupReady) {
    return { ok: false, reason: 'starting', latencyMs: 0 };
  }
  if ((mongoose.connection.readyState !== 1 && !hasConnected) || !mongoose.connection.db) {
    dbMonitor.setAvailable(false, 'disconnected');
    return { ok: false, reason: 'disconnected', latencyMs: 0 };
  }
  if (readinessPromise) {
    return readinessPromise;
  }
  const startedAt = performance.now();
  readinessPromise = (async () => {
    try {
      await verifyDatabasePing(timeoutMs);
      dbMonitor.setAvailable(true, 'readiness_ping');
      return { ok: true, reason: 'ok', latencyMs: Number((performance.now() - startedAt).toFixed(2)) };
    } catch (error) {
      if (error?.code === 50 || /timed out/i.test(error?.message || '')) {
        dbMonitor.recordOperationTimeout();
      }
      dbMonitor.setAvailable(false, 'readiness_failed');
      return { ok: false, reason: 'unavailable', latencyMs: Number((performance.now() - startedAt).toFixed(2)) };
    } finally {
      readinessPromise = null;
    }
  })();
  return readinessPromise;
};

module.exports = connectDB;
module.exports.connectDB = connectDB;
module.exports.disconnectDB = disconnectDB;
module.exports.checkDatabaseReady = checkDatabaseReady;
module.exports.verifyDatabasePing = verifyDatabasePing;
module.exports.markShuttingDown = markShuttingDown;
module.exports.isShuttingDown = isShuttingDown;
module.exports.setStartupReady = setStartupReady;
module.exports.isStartupReady = isStartupReady;
module.exports.setShuttingDownForTest = setShuttingDownForTest;
module.exports.dbMonitor = dbMonitor;
