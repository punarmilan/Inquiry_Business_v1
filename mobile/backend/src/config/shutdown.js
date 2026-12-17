const createGracefulShutdown = ({
  serviceName,
  httpServer,
  io = null,
  markShuttingDown,
  disconnectDB,
  timeoutMs = 10000,
  logger = console,
  onExit = (code) => process.exit(code),
}) => {
  let shutdownPromise = null;

  const closeServers = () =>
    new Promise((resolve) => {
      let settled = false;
      let idleSweep = null;
      const done = () => {
        if (idleSweep) {
          clearInterval(idleSweep);
          idleSweep = null;
        }
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      try {
        if (typeof httpServer?.closeIdleConnections === 'function') {
          idleSweep = setInterval(() => httpServer.closeIdleConnections(), 50);
          idleSweep.unref?.();
        }
        if (io && typeof io.close === 'function') {
          const maybePromise = io.close(done);
          if (maybePromise && typeof maybePromise.then === 'function') {
            maybePromise.then(done, done);
          }
          httpServer?.closeIdleConnections?.();
          return;
        }
        if (httpServer && typeof httpServer.close === 'function') {
          httpServer.close(done);
          httpServer.closeIdleConnections?.();
          return;
        }
        done();
      } catch (_error) {
        done();
      }
    });

  const shutdown = (signal = 'SIGTERM') => {
    if (shutdownPromise) {
      logger.info?.(`[shutdown:${serviceName}] duplicate signal ${signal} ignored while shutdown is already in progress`);
      return shutdownPromise;
    }

    logger.info?.(`[shutdown:${serviceName}] received ${signal}, marking not ready and draining requests (timeout=${timeoutMs}ms)`);
    markShuttingDown?.();

    shutdownPromise = (async () => {
      let timer;
      let timedOut = false;
      try {
        const deadline = new Promise((resolve) => {
          timer = setTimeout(() => {
            timedOut = true;
            resolve('timeout');
          }, timeoutMs);
        });

        await Promise.race([closeServers().then(() => 'closed'), deadline]);
        clearTimeout(timer);

        if (timedOut) {
          logger.warn?.(`[shutdown:${serviceName}] drain deadline (${timeoutMs}ms) exceeded; forcing connection closure`);
          httpServer?.closeAllConnections?.();
          await Promise.race([
            disconnectDB({ force: true }).catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, 1500)),
          ]);
          onExit(1);
          return 1;
        }

        await disconnectDB({ force: false });
        logger.info?.(`[shutdown:${serviceName}] graceful shutdown complete`);
        onExit(0);
        return 0;
      } catch (error) {
        clearTimeout(timer);
        logger.error?.(`[shutdown:${serviceName}] error during shutdown:`, error?.message || error);
        await disconnectDB({ force: true }).catch(() => {});
        onExit(1);
        return 1;
      }
    })();

    return shutdownPromise;
  };

  const registerSignals = (targetProcess = process) => {
    const onSigTerm = () => { void shutdown('SIGTERM'); };
    const onSigInt = () => { void shutdown('SIGINT'); };
    targetProcess.on('SIGTERM', onSigTerm);
    targetProcess.on('SIGINT', onSigInt);
    return () => {
      targetProcess.off('SIGTERM', onSigTerm);
      targetProcess.off('SIGINT', onSigInt);
    };
  };

  return { shutdown, registerSignals };
};

module.exports = { createGracefulShutdown };
