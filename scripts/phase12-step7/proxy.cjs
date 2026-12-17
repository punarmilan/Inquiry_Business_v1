// Local multi-instance HTTP round-robin reverse proxy (simulates Nginx upstream + proxy_set_header X-Forwarded-For $remote_addr).
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const listenPort = Number(process.argv[2] || process.env.PROXY_PORT || 5140);
const targetsRaw = (process.argv[3] || process.env.PROXY_TARGETS || '5142,5143').split(',').map((p) => Number(p.trim()));
const root = path.resolve(__dirname, '../..');
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tmp/phase12-step4/private/fixture.json'), 'utf8'));
const authHash = crypto.createHash('sha256').update('Bearer ' + fixture.metricsKey).digest();

const agent = new http.Agent({ keepAlive: true, maxSockets: 1024, maxFreeSockets: 128 });
let nextIdx = 0;
let totalProxied = 0;

function fetchUpstreamMetrics(port, authHeader) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: '/__internal/metrics', method: 'GET', agent, headers: { Authorization: authHeader } },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          if (res.statusCode !== 200) return reject(new Error(`Metrics ${port} HTTP ${res.statusCode}`));
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        });
      }
    );
    req.setTimeout(3000, () => req.destroy(new Error('Metrics timeout')));
    req.on('error', reject);
    req.end();
  });
}

const server = http.createServer(async (req, res) => {
  if (req.url.split('?')[0] === '/__internal/metrics') {
    const supplied = crypto.createHash('sha256').update(req.headers.authorization || '').digest();
    if (!crypto.timingSafeEqual(authHash, supplied)) {
      res.writeHead(404);
      res.end();
      return;
    }
    try {
      const instances = await Promise.all(targetsRaw.map((p) => fetchUpstreamMetrics(p, req.headers.authorization)));
      const aggregated = {
        at: new Date().toISOString(),
        proxyTotal: totalProxied,
        instances,
        http: {
          total: instances.reduce((s, m) => s + (m.http?.total || 0), 0),
          active: instances.reduce((s, m) => s + (m.http?.active || 0), 0),
          intervalRps: instances.reduce((s, m) => s + (m.http?.intervalRps || 0), 0),
        },
        db: {
          activeConnections: instances.reduce((s, m) => s + (m.db?.activeConnections || 0), 0),
          maxPoolSize: instances.reduce((s, m) => s + (m.db?.maxPoolSize || 0), 0),
        },
        cpuOneCorePercent: instances.reduce((s, m) => s + (m.cpuOneCorePercent || 0), 0),
        eventLoop: {
          p99Ms: Math.max(...instances.map((m) => m.eventLoop?.p99Ms || 0)),
          maxMs: Math.max(...instances.map((m) => m.eventLoop?.maxMs || 0)),
        },
        rateLimiter: {
          totals: {
            redisHits: instances.reduce((s, m) => s + (m.rateLimiter?.totals?.redisHits || 0), 0),
            redisBlocked: instances.reduce((s, m) => s + (m.rateLimiter?.totals?.redisBlocked || 0), 0),
            fallbackHits: instances.reduce((s, m) => s + (m.rateLimiter?.totals?.fallbackHits || 0), 0),
            fallbackBlocked: instances.reduce((s, m) => s + (m.rateLimiter?.totals?.fallbackBlocked || 0), 0),
            failClosed: instances.reduce((s, m) => s + (m.rateLimiter?.totals?.failClosed || 0), 0),
          },
        },
      };
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(aggregated));
    } catch (err) {
      res.writeHead(502);
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  const targetPort = targetsRaw[nextIdx++ % targetsRaw.length];
  totalProxied++;

  // Match hardened nginx/nginx.conf: overwrite X-Forwarded-For with immediate socket remote IP
  const rawAddr = (req.socket.remoteAddress || '127.0.0.1').replace(/^::ffff:/, '');
  const headers = { ...req.headers };
  headers['x-real-ip'] = rawAddr;
  headers['x-forwarded-for'] = rawAddr;
  headers['x-forwarded-proto'] = 'http';

  const upstreamReq = http.request(
    {
      host: '127.0.0.1',
      port: targetPort,
      path: req.url,
      method: req.method,
      headers,
      agent,
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    }
  );
  upstreamReq.setTimeout(30000, () => upstreamReq.destroy(new Error('Upstream timeout')));
  upstreamReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, message: 'Bad Gateway', detail: err.message }));
    } else {
      res.destroy();
    }
  });
  req.pipe(upstreamReq);
});

server.requestTimeout = 30000;
server.keepAliveTimeout = 10000;
server.listen(listenPort, '127.0.0.1', () => {
  console.log(JSON.stringify({ proxyReady: true, listenPort, targets: targetsRaw }));
});

const shutdown = () => {
  agent.destroy();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
};
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
