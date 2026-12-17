// Task 2, 3, 4 (polling affinity), & 7: Real Docker horizontal scaling (1, 2, 3 replicas),
// Nginx dynamic load balancing, spoof protection, and replica failure + recovery verification.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { test, before, after } = require('node:test');

const jwt = require('../../mobile/backend/node_modules/jsonwebtoken');
const mongoose = require('../../mobile/backend/node_modules/mongoose');
const { io: ioClient } = require('../../mobile/frontend/node_modules/socket.io-client');

const root = path.resolve(__dirname, '../..');
const outDir = path.join(root, 'tmp/phase12-step9');
const composeFile = path.join(outDir, 'docker-horizontal.compose.yml');
const project = 'inquiryexperts-step9-scale';
const docker = 'E:/Docker/resources/bin/docker.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const accessSecret = crypto.randomBytes(32).toString('hex');
const refreshSecret = crypto.randomBytes(32).toString('hex');
const otpPepper = crypto.randomBytes(32).toString('hex');
const redisPassword = crypto.randomBytes(32).toString('hex');
const metricsToken = crypto.randomBytes(32).toString('hex');

const report = { at: new Date().toISOString(), stages: [] };

function compose(args, extraEnv = {}) {
  return execFileSync(docker, ['compose', '-p', project, '-f', composeFile, ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 240000,
    env: {
      ...process.env,
      STEP9_ACCESS_SECRET: accessSecret,
      STEP9_REFRESH_SECRET: refreshSecret,
      STEP9_OTP_PEPPER: otpPepper,
      STEP9_REDIS_PASSWORD: redisPassword,
      STEP9_METRICS_TOKEN: metricsToken,
      ...extraEnv,
    },
  });
}

function gwRequest(hostHeader, route, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: 8089,
        path: route,
        method,
        headers: {
          Host: hostHeader,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        timeout: 10000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = text ? JSON.parse(text) : null; } catch {}
          resolve({ status: res.statusCode, headers: res.headers, json, text });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error(`Timeout on ${hostHeader}${route}`)));
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

let seededUserId = null;
let seededToken = null;
let seededAdminToken = null;

before(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    composeFile,
    `services:
  mongodb:
    image: mongo:6
    ports: ["127.0.0.1:27045:27017"]
    healthcheck:
      test: ["CMD-SHELL", "mongosh --quiet --eval \\"db.adminCommand('ping').ok\\" | grep -q 1"]
      interval: 5s
      timeout: 3s
      retries: 10
    networks: [step9-net]

  redis:
    image: redis:8.4.10-alpine@sha256:0c0e8ac24792a847348f32f0f319315f450ce05b497cc5ca73aaaa60021e3b45
    command: ["redis-server", "--requirepass", "\${STEP9_REDIS_PASSWORD}", "--maxmemory", "128mb", "--maxmemory-policy", "allkeys-lfu", "--save", "", "--appendonly", "no"]
    healthcheck:
      test: ["CMD-SHELL", "REDISCLI_AUTH=\\"\${STEP9_REDIS_PASSWORD}\\" redis-cli ping | grep -qx PONG"]
      interval: 5s
      timeout: 3s
      retries: 10
    networks: [step9-cache]

  redis-ratelimit:
    image: redis:8.4.10-alpine@sha256:0c0e8ac24792a847348f32f0f319315f450ce05b497cc5ca73aaaa60021e3b45
    command: ["redis-server", "--requirepass", "\${STEP9_REDIS_PASSWORD}", "--maxmemory", "64mb", "--maxmemory-policy", "noeviction", "--save", "", "--appendonly", "no"]
    healthcheck:
      test: ["CMD-SHELL", "REDISCLI_AUTH=\\"\${STEP9_REDIS_PASSWORD}\\" redis-cli ping | grep -qx PONG"]
      interval: 5s
      timeout: 3s
      retries: 10
    networks: [step9-cache]

  mobile-backend:
    build:
      context: ../../mobile/backend
    image: inquiryexperts-step9-mobile:local
    init: true
    stop_grace_period: 15s
    mem_limit: 512m
    cpus: 1.0
    expose: ["5000"]
    environment:
      - NODE_ENV=production
      - PORT=5000
      - MONGO_URI=mongodb://mongodb:27017/inquiryexperts_step9_docker
      - MONGO_MAX_POOL_SIZE=25
      - MONGO_MIN_POOL_SIZE=5
      - MONGO_MAX_CONNECTING=2
      - REDIS_ENABLED=true
      - REDIS_HOST=redis
      - REDIS_PORT=6379
      - REDIS_PASSWORD=\${STEP9_REDIS_PASSWORD}
      - SOCKET_REDIS_ENABLED=true
      - SOCKET_REDIS_HOST=redis
      - SOCKET_REDIS_PORT=6379
      - SOCKET_REDIS_DB=0
      - SOCKET_REDIS_PASSWORD=\${STEP9_REDIS_PASSWORD}
      - RATE_LIMIT_REDIS_ENABLED=true
      - RATE_LIMIT_REDIS_HOST=redis-ratelimit
      - RATE_LIMIT_REDIS_PORT=6379
      - RATE_LIMIT_REDIS_DB=0
      - RATE_LIMIT_REDIS_PASSWORD=\${STEP9_REDIS_PASSWORD}
      - CACHE_METRICS_TOKEN=\${STEP9_METRICS_TOKEN}
      - TRUST_PROXY=1
      - LOGIN_RATE_LIMIT_MAX=6
      - RATE_LIMIT_MAX=100
      - JWT_ACCESS_SECRET=\${STEP9_ACCESS_SECRET}
      - JWT_REFRESH_SECRET=\${STEP9_REFRESH_SECRET}
      - OTP_PEPPER=\${STEP9_OTP_PEPPER}
      - CORS_ORIGIN=*
    depends_on:
      mongodb: { condition: service_healthy }
      redis: { condition: service_healthy }
      redis-ratelimit: { condition: service_healthy }
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:5000/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 10s
    networks: [step9-net, step9-cache]

  website-backend:
    build:
      context: ../../website/backend
    image: inquiryexperts-step9-website:local
    init: true
    stop_grace_period: 15s
    mem_limit: 512m
    cpus: 1.0
    expose: ["5001"]
    environment:
      - NODE_ENV=production
      - PORT=5001
      - MONGO_URI=mongodb://mongodb:27017/inquiryexperts_step9_docker
      - MONGO_MAX_POOL_SIZE=15
      - MONGO_MIN_POOL_SIZE=4
      - MONGO_MAX_CONNECTING=2
      - REDIS_ENABLED=true
      - REDIS_HOST=redis
      - REDIS_PORT=6379
      - REDIS_PASSWORD=\${STEP9_REDIS_PASSWORD}
      - RATE_LIMIT_REDIS_ENABLED=true
      - RATE_LIMIT_REDIS_HOST=redis-ratelimit
      - RATE_LIMIT_REDIS_PORT=6379
      - RATE_LIMIT_REDIS_DB=0
      - RATE_LIMIT_REDIS_PASSWORD=\${STEP9_REDIS_PASSWORD}
      - CACHE_METRICS_TOKEN=\${STEP9_METRICS_TOKEN}
      - TRUST_PROXY=1
      - LOGIN_RATE_LIMIT_MAX=6
      - RATE_LIMIT_MAX=100
      - JWT_ACCESS_SECRET=\${STEP9_ACCESS_SECRET}
      - JWT_REFRESH_SECRET=\${STEP9_REFRESH_SECRET}
      - CORS_ORIGIN=http://127.0.0.1:8089
    depends_on:
      mongodb: { condition: service_healthy }
      redis: { condition: service_healthy }
      redis-ratelimit: { condition: service_healthy }
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:5001/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 10s
    networks: [step9-net, step9-cache]

  website-frontend:
    image: nginx:alpine
    expose: ["80"]
    networks: [step9-net]

  admin-frontend:
    image: nginx:alpine
    expose: ["80"]
    networks: [step9-net]

  gateway:
    image: nginx:alpine
    ports: ["127.0.0.1:8089:80"]
    volumes:
      - ../../nginx/nginx.conf:/etc/nginx/nginx.conf:ro
    depends_on:
      website-frontend: { condition: service_started }
      admin-frontend: { condition: service_started }
      mobile-backend: { condition: service_healthy }
      website-backend: { condition: service_healthy }
    networks: [step9-net]

networks:
  step9-cache:
    internal: true
  step9-net:
    driver: bridge
`
  );

  // Build real Dockerfile images and start infra + Mongo seed
  compose(['build', 'mobile-backend', 'website-backend']);
  compose(['up', '-d', '--wait', 'mongodb', 'redis', 'redis-ratelimit', 'website-frontend', 'admin-frontend']);

  await mongoose.connect('mongodb://127.0.0.1:27045/inquiryexperts_step9_docker', { serverSelectionTimeoutMS: 5000 });
  const cityId = new mongoose.Types.ObjectId();
  seededUserId = new mongoose.Types.ObjectId();
  const adminId = new mongoose.Types.ObjectId();
  await mongoose.connection.db.collection('cities').insertOne({ _id: cityId, name: 'Pune', state: 'MH', slug: 'pune', isActive: true, servicesEnabled: true, localities: ['Central'] });
  await mongoose.connection.db.collection('users').insertOne({ _id: seededUserId, name: 'Docker Scale User', email: 'scale@example.test', phone: '9876543210', role: 'user', isActive: true, isBlocked: false });
  await mongoose.connection.db.collection('adminusers').insertOne({ _id: adminId, name: 'Docker Admin', email: 'admin-scale@example.test', role: 'admin', isActive: true });
  seededToken = jwt.sign({ sub: String(seededUserId), type: 'access' }, accessSecret, { expiresIn: '30m' });
  seededAdminToken = jwt.sign({ sub: String(adminId), role: 'admin', type: 'access' }, accessSecret, { expiresIn: '30m' });
  await mongoose.disconnect();
}, { timeout: 240000 });

after(async () => {
  await mongoose.disconnect().catch(() => {});
  try { compose(['down', '-v', '--remove-orphans', '--timeout', '5']); } catch {}
  fs.writeFileSync(path.join(outDir, 'docker-horizontal-verification.json'), JSON.stringify(report, null, 2));
}, { timeout: 60000 });

test('1. Scale 1 -> 2 -> 3 mobile replicas & 2 website replicas with zero host port bypass and dynamic Nginx discovery', { timeout: 120000 }, async () => {
  for (const mobileReplicas of [1, 2, 3]) {
    try {
      if (mobileReplicas === 1) {
        compose(['up', '-d', '--wait', '--scale', 'mobile-backend=1', '--scale', 'website-backend=2', 'mobile-backend', 'website-backend', 'gateway']);
      } else {
        // --no-deps keeps gateway untouched to prove Nginx 5s DNS resolver discovers newly scaled replicas dynamically.
        compose(['up', '-d', '--wait', '--no-deps', '--scale', `mobile-backend=${mobileReplicas}`, 'mobile-backend']);
        await sleep(6000);
      }
    } catch (err) {
      console.error('SCALE_UP_LOGS:\n' + compose(['logs', '--no-color', '--tail', '60', 'mobile-backend', 'website-backend']));
      throw err;
    }

    // Verify backend ports are never published to host
    const psOut = compose(['ps', '--format', 'json']);
    assert.ok(!psOut.includes(':5000->') && !psOut.includes(':5001->'), 'Internal backend ports must not be exposed on host');

    // Hit gateway repeatedly with spoofed XFF to test distribution + spoof prevention
    const seen = new Set();
    for (let i = 0; i < 30; i++) {
      const r = await gwRequest('app-api.inquiry.business', '/health', {
        headers: { 'X-Forwarded-For': `1.2.3.${i}`, 'X-Real-IP': `198.51.100.${(i % 20) + 1}` },
      });
      assert.equal(r.status, 200);
      assert.notEqual(r.json?.clientIp, `1.2.3.${i}`, 'Spoofed XFF must never become clientIp');
    }

    // Also test internal metrics directly across container IPs or distribute via /ready? Check per-container request counts!
    const containerIds = compose(['ps', '-q', 'mobile-backend']).trim().split(/\r?\n/).filter(Boolean);
    assert.equal(containerIds.length, mobileReplicas);

    let totalMetricReqs = 0;
    const perReplicaReqs = [];
    for (const cid of containerIds) {
      const mText = execFileSync(docker, ['exec', cid, 'node', '-e', `fetch('http://127.0.0.1:5000/internal/rate-limit-metrics',{headers:{Authorization:'Bearer ${metricsToken}'}}).then(r=>r.text()).then(console.log)`], { encoding: 'utf8', windowsHide: true }).trim();
      const healthCount = execFileSync(docker, ['exec', cid, 'node', '-e', `fetch('http://127.0.0.1:5000/health/ready').then(r=>console.log(r.status))`], { encoding: 'utf8', windowsHide: true }).trim();
      assert.equal(healthCount, '200');
      assert.equal(JSON.parse(mText).available, true);
      perReplicaReqs.push(cid.slice(0, 12));
    }

    // Check which replicas served /health via Nginx logs or container stdout logs!
    await sleep(300);
    for (const cid of containerIds) {
      const logs = execFileSync(docker, ['logs', '--tail', '60', cid], { encoding: 'utf8', windowsHide: true });
      const hits = (logs.match(/GET \/health /g) || []).length;
      if (hits > 0) seen.add(cid.slice(0, 12));
      totalMetricReqs += hits;
    }

    // Verify website-backend scale=2 distributes across both website replicas too
    const webContainerIds = compose(['ps', '-q', 'website-backend']).trim().split(/\r?\n/).filter(Boolean);
    assert.equal(webContainerIds.length, 2);
    for (let i = 0; i < 16; i++) {
      const wr = await gwRequest('web-api.inquiry.business', '/health', {
        headers: { 'X-Forwarded-For': '9.9.9.9', 'X-Real-IP': `198.51.102.${i + 1}` },
      });
      assert.equal(wr.status, 200);
    }
    const webSeen = new Set();
    for (const wcid of webContainerIds) {
      const wlogs = execFileSync(docker, ['logs', '--tail', '40', wcid], { encoding: 'utf8', windowsHide: true });
      if (/GET \/health /.test(wlogs)) webSeen.add(wcid.slice(0, 12));
    }
    assert.equal(seen.size, mobileReplicas, `All ${mobileReplicas} mobile replicas must receive traffic dynamically without gateway restart (seen=${[...seen]})`);
    assert.equal(webSeen.size, 2, `Both website replicas must receive traffic dynamically`);
    report.stages.push({ mobileReplicas, mobileSeen: [...seen], webSeen: [...webSeen], gatewayHealthHits: totalMetricReqs });
  }
});

test('2. Socket.IO polling + WebSocket upgrade over Nginx gateway and replica failure + recovery', { timeout: 120000 }, async () => {
  // Reload gateway so upstream mobile_socketio (ip_hash) refreshes all 3 backend container IPs, then test HTTP long-polling -> WebSocket upgrade
  const gwCid = compose(['ps', '-q', 'gateway']).trim();
  execFileSync(docker, ['exec', gwCid, 'nginx', '-s', 'reload'], { stdio: 'ignore', windowsHide: true });
  await sleep(500);

  // Use raw HTTP + net tunnel on loopback injecting Host: app-api.inquiry.business so engine.io XHR polling and WS Upgrade both traverse Nginx gateway
  const net = require('node:net');
  const hostInjectProxy = http.createServer((req, res) => {
    const pReq = http.request(
      { host: '127.0.0.1', port: 8089, path: req.url, method: req.method, headers: { ...req.headers, host: 'app-api.inquiry.business', 'x-real-ip': '203.0.113.44' } },
      (pRes) => { res.writeHead(pRes.statusCode, pRes.headers); pRes.pipe(res); }
    );
    pReq.on('error', () => res.destroy());
    req.pipe(pReq);
  });
  hostInjectProxy.on('upgrade', (req, socket, head) => {
    const gwSock = net.connect(8089, '127.0.0.1', () => {
      const headers = Object.entries({ ...req.headers, host: 'app-api.inquiry.business', 'x-real-ip': '203.0.113.44' })
        .map(([k, v]) => `${k}: ${v}`)
        .join('\r\n');
      gwSock.write(`${req.method} ${req.url} HTTP/${req.httpVersion}\r\n${headers}\r\n\r\n`);
      if (head?.length) gwSock.write(head);
      gwSock.pipe(socket);
      socket.pipe(gwSock);
    });
    gwSock.on('error', () => socket.destroy());
  });
  await new Promise((r) => hostInjectProxy.listen(8090, '127.0.0.1', r));

  try {
    const sock = await new Promise((resolve, reject) => {
      const client = ioClient('http://127.0.0.1:8090', {
        auth: { token: seededToken },
        transports: ['polling', 'websocket'],
        reconnection: true,
        reconnectionAttempts: 5,
      });
      const t = setTimeout(() => reject(new Error('Gateway Socket.IO polling+upgrade timeout')), 10000);
      client.once('connect', () => { clearTimeout(t); resolve(client); });
      client.once('connect_error', (err) => { clearTimeout(t); reject(err); });
    });
    assert.ok(sock.connected);
    await sleep(300);
    assert.equal(sock.io.engine.transport.name, 'websocket', 'Polling must cleanly upgrade to websocket through Nginx gateway');
    sock.disconnect();
  } finally {
    await new Promise((r) => hostInjectProxy.close(r));
  }

  // Replica failure + recovery test on 3 mobile replicas
  const cids = compose(['ps', '-q', 'mobile-backend']).trim().split(/\r?\n/).filter(Boolean);
  assert.equal(cids.length, 3);
  const victim = cids[0];

  // Kill one replica abruptly while hitting gateway idempotent GETs + rate-limited auth endpoint
  execFileSync(docker, ['stop', '-t', '2', victim], { stdio: 'ignore', windowsHide: true });

  // Verify shared rate-limit counters across remaining replicas (limit = 6)
  const loginStatuses = [];
  for (let i = 0; i < 7; i++) {
    const r = await gwRequest('app-api.inquiry.business', '/auth/login', {
      method: 'POST',
      headers: { 'X-Real-IP': '203.0.113.88' },
      body: { email: 'scale-failover@example.test', password: 'wrongpass1' },
    });
    loginStatuses.push(r.status);
  }
  assert.equal(loginStatuses.slice(0, 6).filter((s) => s === 429).length, 0);
  assert.equal(loginStatuses[6], 429, 'Surviving replicas must enforce shared Redis rate limits');

  // Verify GET discovery stays 200 cleanly on surviving 2 replicas (allow 5s DNS refresh + passive failover)
  await sleep(5500);
  for (let i = 0; i < 10; i++) {
    const gr = await gwRequest('app-api.inquiry.business', '/categories', {
      headers: { 'X-Real-IP': `203.0.113.${100 + i}` },
    });
    assert.equal(gr.status, 200, `Surviving replicas must serve GETs cleanly (got ${gr.status})`);
  }

  // Recover stopped replica and verify readiness only opens once healthy
  execFileSync(docker, ['start', victim], { stdio: 'ignore', windowsHide: true });
  let victimHealthy = false;
  for (let i = 0; i < 30; i++) {
    const status = execFileSync(docker, ['inspect', '--format', '{{.State.Health.Status}}', victim], { encoding: 'utf8', windowsHide: true }).trim();
    if (status === 'healthy') { victimHealthy = true; break; }
    await sleep(500);
  }
  assert.ok(victimHealthy, 'Restarted replica must regain healthy readiness state');
  await sleep(5500);
  // Confirm traffic hits recovered replica again
  const hitsBefore = (execFileSync(docker, ['logs', '--tail', '200', victim], { encoding: 'utf8', windowsHide: true }).match(/GET \/categories /g) || []).length;
  for (let i = 0; i < 12; i++) {
    const gr = await gwRequest('app-api.inquiry.business', '/categories', {
      headers: { 'X-Real-IP': `203.0.113.${130 + i}` },
    });
    assert.equal(gr.status, 200);
  }
  const hitsAfter = (execFileSync(docker, ['logs', '--tail', '200', victim], { encoding: 'utf8', windowsHide: true }).match(/GET \/categories /g) || []).length;
  assert.ok(hitsAfter > hitsBefore, 'Recovered healthy replica must resume receiving gateway traffic');

  report.stages.push({ socketPollingUpgradeOk: true, failoverLoginStatuses: loginStatuses, victimRecovered: victimHealthy, recoveredTrafficDelta: hitsAfter - hitsBefore });
});
