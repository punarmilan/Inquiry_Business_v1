const { monitorEventLoopDelay } = require('node:perf_hooks');
const crypto = require('node:crypto');
const percentile = (a, p) => [...a].sort((x,y) => x-y)[Math.max(0, Math.ceil(a.length*p)-1)] || 0;
const normalize = raw => {
  const path = String(raw).split('?')[0].replace(/\b[a-f0-9]{24}\b/gi, ':id').replace(/\/\d+(?=\/|$)/g, '/:number');
  return path.length < 160 && /^\/(health|ready|auth|users|offers|businesses|services|notifications|chats|ui|hyperlocal|dashboard|transactions|wallet|payments|subscriptions|categories|cities)(\/|$)/.test(path) ? path : 'other';
};
function createMonitor(dbMonitor, key, socketCount = () => 0) {
  const lag = monitorEventLoopDelay({ resolution: 20 }); lag.enable();
  const routes = new Map(); let active = 0, total = 0, lastTotal = 0, lastAt = performance.now(), lastCpu = process.cpuUsage();
  const authHash = crypto.createHash('sha256').update('Bearer ' + key).digest();
  const middleware = (req, res, next) => {
    if (req.url.split('?')[0] === '/__internal/metrics') {
      const local = ['127.0.0.1','::ffff:127.0.0.1','::1'].includes(req.socket.remoteAddress);
      const supplied = crypto.createHash('sha256').update(req.headers.authorization || '').digest();
      if (!local || !crypto.timingSafeEqual(authHash, supplied)) { res.writeHead(404); res.end(); return; }
      res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type','application/json'); res.end(JSON.stringify(snapshot())); return;
    }
    active++; const start = performance.now(); let ended = false;
    const done = () => {
      if (ended) return; ended = true; active--; total++;
      let label = req.method + ' ' + normalize(req.originalUrl || req.url);
      if (!routes.has(label) && routes.size >= 100) label = 'OTHER';
      if (!routes.has(label)) routes.set(label, { count: 0, statuses: {}, durations: [], durationMsTotal: 0 });
      const row = routes.get(label), ms = performance.now()-start;
      row.count++; row.durationMsTotal += ms; row.statuses[res.writableFinished ? res.statusCode : 499] = (row.statuses[res.writableFinished ? res.statusCode : 499] || 0)+1;
      if (row.durations.length === 4096) row.durations.shift(); row.durations.push(ms);
    };
    res.once('finish',done); res.once('close',done); next();
  };
  function snapshot() {
    const now = performance.now(), cpu = process.cpuUsage(), elapsed = now-lastAt;
    const out = { at: new Date().toISOString(), http: { total, active, intervalRps: (total-lastTotal)/(elapsed/1000), routes: Object.fromEntries([...routes].map(([k,v]) => [k, { count:v.count,statuses:v.statuses,durationMsTotal:v.durationMsTotal,retainedSamples:v.durations.length,p50Ms:percentile(v.durations,.5),p95Ms:percentile(v.durations,.95),p99Ms:percentile(v.durations,.99) }])) }, db: dbMonitor.getMetrics(), cpuOneCorePercent: ((cpu.user-lastCpu.user)+(cpu.system-lastCpu.system))/1000/elapsed*100, eventLoop: { meanMs: Number.isFinite(lag.mean) ? lag.mean/1e6 : 0, p99Ms:lag.percentile(99)/1e6,maxMs:lag.max/1e6 }, sockets: socketCount() };
    lastAt=now; lastTotal=total; lastCpu=cpu; lag.reset(); return out;
  }
  return { middleware, snapshot, close: () => lag.disable() };
}
module.exports = { createMonitor, normalize };
