// Generates isolated local rate-limit Redis fixture configuration; never reads application .env files.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '../..');
const step5PassFile = path.join(root, 'tmp/phase12-step5/private/redis-password');
const out = path.join(root, 'tmp/phase12-step7');
const privateDir = path.join(out, 'private');

fs.mkdirSync(privateDir, { recursive: true });
fs.writeFileSync(path.join(out, '.gitignore'), 'private/\n*.log\n');

const passwordFile = path.join(privateDir, 'redis-password');
let password;
if (fs.existsSync(step5PassFile)) {
  password = fs.readFileSync(step5PassFile, 'utf8').trim();
} else if (fs.existsSync(passwordFile)) {
  password = fs.readFileSync(passwordFile, 'utf8').trim();
} else {
  password = crypto.randomBytes(32).toString('hex');
}
if (!/^[a-f0-9]{64}$/.test(password)) {
  throw new Error('Existing Redis fixture password format invalid');
}
fs.writeFileSync(passwordFile, password);

const confFile = path.join(privateDir, 'redis-ratelimit.conf');
fs.writeFileSync(
  confFile,
  [
    'bind 0.0.0.0',
    'protected-mode yes',
    'port 6379',
    'maxmemory 64mb',
    'maxmemory-policy noeviction',
    'save ""',
    'appendonly no',
    'loglevel warning',
    `requirepass ${password}`,
    '',
  ].join('\n')
);

const composeFile = path.join(out, 'redis-ratelimit.compose.yml');
fs.writeFileSync(
  composeFile,
  `services:
  redis-ratelimit:
    image: redis:8.4.10-alpine@sha256:0c0e8ac24792a847348f32f0f319315f450ce05b497cc5ca73aaaa60021e3b45
    command: ["redis-server", "/run/ratelimit/redis-ratelimit.conf"]
    ports: ["127.0.0.1:6397:6379"]
    volumes:
      - ./private/redis-ratelimit.conf:/run/ratelimit/redis-ratelimit.conf:ro
      - ./private/redis-password:/run/ratelimit/password:ro
    healthcheck:
      test: ["CMD-SHELL", "REDISCLI_AUTH=\\\"$$(cat /run/ratelimit/password)\\\" redis-cli ping | grep -qx PONG"]
      interval: 10s
      timeout: 3s
      retries: 3
    mem_limit: 96m
    cpus: 0.5
    labels:
      inquiryexperts.fixture: phase12-step7
`
);

console.log('Isolated Step 7 rate-limit Redis fixture configuration ready');
