'use strict';
const { monitorEventLoopDelay } = require('node:perf_hooks');

function createBurstGuard({
  maxInFlight = 0,
  maxEventLoopLagMs = 0,
  retryAfterSeconds = 1,
} = {}) {
  let active = 0;
  let peakActive = 0;
  let shedTotal = 0;
  let histogram;
  if (maxEventLoopLagMs > 0) {
    histogram = monitorEventLoopDelay({ resolution: 20 });
    histogram.enable();
  }

  const middleware = (req, res, next) => {
    // Health, readiness, internal monitoring, and Razorpay webhooks bypass shed checks.
    if (
      req.path === '/health' ||
      req.path === '/health/ready' ||
      req.path === '/ready' ||
      req.path.startsWith('/internal/') ||
      req.path === '/payments/webhook'
    ) {
      return next();
    }

    const overInFlight = maxInFlight > 0 && active >= maxInFlight;
    const loopMeanMs = histogram ? histogram.mean / 1e6 : 0;
    const overLoop = maxEventLoopLagMs > 0 && loopMeanMs > maxEventLoopLagMs;

    if (overInFlight || overLoop) {
      shedTotal += 1;
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(503).json({
        success: false,
        error: {
          code: 'SERVER_BUSY',
          message: 'Server is temporarily busy. Please retry shortly.',
        },
      });
    }

    active += 1;
    if (active > peakActive) peakActive = active;
    let settled = false;
    const release = () => {
      if (!settled) {
        settled = true;
        active = Math.max(0, active - 1);
      }
    };
    res.once('finish', release);
    res.once('close', release);
    return next();
  };

  return {
    middleware,
    metrics: () => ({
      maxInFlight,
      maxEventLoopLagMs,
      activeRequests: active,
      peakActiveRequests: peakActive,
      shedTotal,
      eventLoopMeanMs: histogram ? +(histogram.mean / 1e6).toFixed(2) : 0,
    }),
    close: () => histogram?.disable?.(),
  };
}

module.exports = { createBurstGuard };
