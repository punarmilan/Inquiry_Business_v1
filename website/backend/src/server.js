const app = require('./app');
const connectDB = require('./config/db');
const { disconnectDB, markShuttingDown, setStartupReady } = require('./config/db');
const { createGracefulShutdown } = require('./config/shutdown');
const env = require('./config/env');
const redisCache = require('./config/redis');
const redisRateLimit = require('./config/redisRateLimit');

const start = async () => {
  try {
    env.assertProductionReadiness();
    setStartupReady(false);
    await connectDB();
    await Promise.allSettled([redisCache.start(), redisRateLimit.start()]);
    setStartupReady(true);
    const server = app.listen(env.port, () => {
      console.log(`InquiryExperts web-backend listening on port ${env.port}`);
    });
    server.requestTimeout = 120000;
    server.headersTimeout = 15000;
    server.keepAliveTimeout = 5000;

    const { registerSignals } = createGracefulShutdown({
      serviceName: 'website-backend',
      httpServer: server,
      markShuttingDown,
      disconnectDB: async (options) => {
        app.locals.burstGuard?.close?.();
        require('./config/observability').close();
        await redisCache.close();
        await redisRateLimit.close();
        await disconnectDB(options);
      },
      timeoutMs: env.shutdownTimeoutMs,
    });
    registerSignals();
  } catch (error) {
    console.error('Failed to start server:', error);
    await disconnectDB({ force: true }).catch(() => {});
    process.exit(1);
  }
};

start();
