const http = require('http');
const { Server } = require('socket.io');
const app = require('./app');
const connectDB = require('./config/db');
const { disconnectDB, markShuttingDown, setStartupReady } = require('./config/db');
const { createGracefulShutdown } = require('./config/shutdown');
const env = require('./config/env');
const redisCache = require('./config/redis');
const redisRateLimit = require('./config/redisRateLimit');
const redisSocket = require('./config/redisSocket');
const { attachSocket } = require('./socket');
const { ensureDefaultCategories } = require('./services/categoryService');
const { ensureChatIndexes } = require('./services/chatService');
const { ensureGeoIndexes } = require('./services/geoIndexService');

const start = async () => {
  try {
    env.assertProductionReadiness();
    setStartupReady(false);
    await connectDB();
    if (env.nodeEnv !== 'production') {
      await ensureGeoIndexes();
    }
    await Promise.allSettled([redisCache.start(), redisRateLimit.start()]);
    await ensureChatIndexes();
    await ensureDefaultCategories();

    if (process.env.WARM_STARTUP_CACHE !== 'false') {
      const uiRuntimeService = require('./services/uiRuntimeService');
      const { listCategories } = require('./services/categoryService');
      await Promise.race([
        Promise.allSettled([
          uiRuntimeService.getRuntime({ campaignVersion: 1 }),
          listCategories(),
        ]),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]).catch(() => {});
    }

    const httpServer = http.createServer(app);
    const io = new Server(httpServer, {
      cors: env.corsOrigin === '*' ? { origin: '*' } : { origin: env.corsOrigin.split(',').map((o) => o.trim()) },
    });
    await redisSocket.attach(io);
    attachSocket(io);
    app.set('io', io);

    httpServer.requestTimeout = 120000;
    httpServer.headersTimeout = 15000;
    httpServer.keepAliveTimeout = 5000;

    const { registerSignals } = createGracefulShutdown({
      serviceName: 'mobile-backend',
      httpServer,
      io,
      markShuttingDown,
      disconnectDB: async (options) => {
        app.locals.burstGuard?.close?.();
        require('./config/observability').close();
        await redisSocket.close();
        await redisCache.close();
        await redisRateLimit.close();
        await disconnectDB(options);
      },
      timeoutMs: env.shutdownTimeoutMs,
    });
    registerSignals();

    setStartupReady(true);
    httpServer.listen(env.port, '0.0.0.0', () => {
      console.log(`InquiryExperts backend listening on 0.0.0.0:${env.port}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    await disconnectDB({ force: true }).catch(() => {});
    process.exit(1);
  }
};

start();
