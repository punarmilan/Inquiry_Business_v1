const express = require('express');
const { requireAdminAuth, requireAdminRole } = require('../middleware/auth');
const service = require('../services/monitoringService');

function createMonitoringRouter({ auth = [requireAdminAuth, requireAdminRole('admin', 'super-admin')], read = service.readDashboard, readOverview = service.readOverview } = {}) {
  const router = express.Router();
  router.use(auth);
  router.use((_q, s, next) => {
    s.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.get('/', (_q, s) => s.json({ success: true, dashboards: service.catalog }));

  router.get('/overview', async (q, s) => {
    if (Object.keys(q.query).length) {
      return s.status(400).json({ success: false, error: { message: 'Query parameters are not supported' } });
    }
    try {
      const overview = await readOverview();
      return s.json({ success: true, ...overview });
    } catch (err) {
      if (err?.code === 'MONITORING_DISABLED') {
        return s.status(503).json({ success: false, error: { code: 'MONITORING_DISABLED', message: 'External monitoring is disabled on this environment.' } });
      }
      return s.status(503).json({ success: false, error: { message: 'Monitoring is unavailable. Please try again later.' } });
    }
  });

  router.get('/:dashboard', async (q, s) => {
    const queryKeys = Object.keys(q.query);
    if (queryKeys.some((k) => k !== 'range')) {
      return s.status(400).json({ success: false, error: { message: 'Query parameters are not supported' } });
    }
    const range = typeof q.query.range === 'string' ? q.query.range : '30m';
    if (q.query.range !== undefined && !Object.hasOwn(service.RANGE_SECONDS, range)) {
      return s.status(400).json({ success: false, error: { message: 'Unsupported time range' } });
    }
    try {
      const data = await read(q.params.dashboard, { range });
      if (!data) return s.status(404).json({ success: false, error: { message: 'Dashboard not found' } });
      return s.json({ success: true, ...data });
    } catch (err) {
      if (err?.code === 'MONITORING_DISABLED') {
        return s.status(503).json({ success: false, error: { code: 'MONITORING_DISABLED', message: 'External monitoring is disabled on this environment.' } });
      }
      return s.status(503).json({ success: false, error: { message: 'Monitoring is unavailable. Please try again later.' } });
    }
  });

  return router;
}

module.exports = createMonitoringRouter();
module.exports.createMonitoringRouter = createMonitoringRouter;
