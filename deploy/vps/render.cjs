// Run in a clean CI checkout after npm ci --prefix mobile/frontend.
// No environment files or credentials are read. Compose interpolates on the host.
const fs = require('node:fs');
const yaml = require('../../mobile/frontend/node_modules/yaml');
const read = path => fs.readFileSync(path, 'utf8');
const write = (path, data) => fs.writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });

const stage = process.argv[2];
if (!['staging', 'production'].includes(stage)) throw Error('Specify staging or production');
const domain = stage === 'staging' ? 'staging.inquiry.business' : 'inquiry.business';
const project = 'ie-' + stage;
const enableOllama = process.env.ENABLE_OLLAMA === 'true';
const enableMonitoring = stage === 'production' || process.env.ENABLE_STAGING_MONITORING === 'true';
const mobileReplicas = Number(process.env.MOBILE_REPLICAS || (stage === 'staging' ? 1 : 2));
const webReplicas = Number(process.env.WEB_REPLICAS || 1);

const base = yaml.parse(read('docker-compose.yml'));
const mon = yaml.parse(read('docker-compose.monitoring.yml'));
const s = base.services;
const required = key => '${' + key + ':?required}';
const privateDir = '/etc/inquiry/' + stage;

delete s.mongodb;
delete base.volumes['mongo-data'];
if (stage === 'staging' && process.env.STAGING_USE_ATLAS !== 'true') {
  s['staging-mongodb'] = {
    image: 'mongo:7',
    restart: 'unless-stopped',
    init: true,
    mem_limit: '384m',
    cpus: 0.25,
    command: ['mongod', '--wiredTigerCacheSizeGB', '0.25'],
    environment: {
      MONGO_INITDB_ROOT_USERNAME: 'staging_admin',
      MONGO_INITDB_ROOT_PASSWORD: required('STAGING_MONGO_PASSWORD'),
      MONGO_INITDB_DATABASE: 'inquiryexperts_staging',
    },
    healthcheck: {
      test: ['CMD-SHELL', 'mongosh --quiet -u "$$MONGO_INITDB_ROOT_USERNAME" -p "$$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --eval "db.adminCommand(\'ping\').ok" | grep -q 1'],
      interval: '10s',
      timeout: '10s',
      retries: 12,
      start_period: '30s',
    },
    volumes: ['staging-mongo-data-v2:/data/db'],
    logging: { driver: 'local', options: { 'max-size': '10m', 'max-file': '3' } },
    networks: ['inquiryexperts-net'],
  };
  base.volumes['staging-mongo-data-v2'] = {};
  for (const backend of ['mobile-backend', 'website-backend']) {
    s[backend].depends_on['staging-mongodb'] = { condition: 'service_healthy' };
  }
}
if (!enableOllama) {
  delete s.ollama;
  delete s['ollama-model'];
  delete base.volumes['ollama-data'];
}

if (enableMonitoring) {
  Object.assign(base.volumes, mon.volumes);
  Object.assign(base.networks, mon.networks);
  delete base.networks['monitoring-private'].name;
}
base.name = project;
write('environment', stage + '\n');

for (const [name, extra] of Object.entries(mon.services)) {
  if (!enableMonitoring && !s[name]) continue;
  if (!s[name]) s[name] = extra;
  else {
    const app = s[name];
    if (enableMonitoring) {
      app.networks.push(...extra.networks);
      if (extra.volumes) app.volumes = extra.volumes;
    }
    if (extra.environment) {
      app.environment = Object.fromEntries(app.environment.map(line => {
        const i = line.indexOf('=');
        return [line.slice(0, i), line.slice(i + 1)];
      }));
      Object.assign(app.environment, {
        MONITORING_ENABLED: enableMonitoring ? 'true' : 'false',
        ...(enableMonitoring ? { MONITORING_METRICS_TOKEN: required('MONITORING_METRICS_TOKEN') } : {}),
        REDIS_PASSWORD: required('REDIS_PASSWORD'),
        RATE_LIMIT_REDIS_PASSWORD: required('RATE_LIMIT_REDIS_PASSWORD'),
        TRUST_PROXY: '1',
        REDIS_ENABLED: 'true',
        RATE_LIMIT_REDIS_ENABLED: 'true',
        SOCKET_REDIS_ENABLED: 'true',
        ...(stage === 'staging' ? { CACHE_NAMESPACE: required('CACHE_NAMESPACE') } : {}),
        CORS_ORIGIN: required(name === 'mobile-backend' ? 'MOBILE_CORS_ORIGIN' : 'WEB_CORS_ORIGIN'),
      });
      if (enableMonitoring && extra.environment.MONITORING_PROMETHEUS_URL) {
        Object.assign(app.environment, extra.environment, {
          MONITORING_ENABLED: 'true',
          MONITORING_METRICS_TOKEN: required('MONITORING_METRICS_TOKEN'),
        });
      }
      if (name === 'mobile-backend' && !enableOllama) {
        app.environment.OLLAMA_BASE_URL = required('OLLAMA_BASE_URL');
      }
    }
  }
}

if (enableMonitoring) {
  s['website-backend'].environment.MONITORING_ALERTMANAGER_URL = 'http://alertmanager:9093';
}
s.redis.environment = { REDIS_PASSWORD: required('REDIS_PASSWORD') };
s['redis-ratelimit'].environment = { REDIS_PASSWORD: required('RATE_LIMIT_REDIS_PASSWORD') };
for (const name of ['mobile-backend', 'website-backend', 'website-frontend', 'admin-frontend']) {
  const app = s[name];
  delete app.build;
  delete app.profiles;
  app.image = required(name.toUpperCase().replaceAll('-', '_') + '_IMAGE');
  if (name.endsWith('backend') && stage === 'staging') {
    app.mem_limit = '384m';
  }
  if (name.endsWith('frontend')) {
    app.mem_limit = stage === 'staging' ? '64m' : '128m';
    app.cpus = 0.25;
    app.healthcheck = { test: ['CMD', 'wget', '-q', '-O', '/dev/null', 'http://127.0.0.1/'], interval: '15s', timeout: '5s', retries: 3 };
  }
}

if (stage === 'staging') {
  s.redis.mem_limit = '128m';
  s['redis-ratelimit'].mem_limit = '96m';
}

s.gateway.image = required('GATEWAY_IMAGE');
s.gateway.mem_limit = stage === 'staging' ? '128m' : '256m';
s.gateway.cpus = 0.5;
s.gateway.volumes = ['./gateway.vps.conf:/etc/nginx/nginx.conf:ro'];
s.gateway.healthcheck = { test: ['CMD', 'wget', '-q', '-O', '/dev/null', 'http://127.0.0.1:8082/nginx_status'], interval: '15s', timeout: '5s', retries: 3 };

if (enableOllama) {
  s.ollama.image = s['ollama-model'].image = required('OLLAMA_IMAGE');
  delete s.ollama.profiles;
  delete s['ollama-model'].profiles;
}

if (enableMonitoring) {
  s.prometheus.mem_limit = '512m';
  s.grafana.mem_limit = '256m';
  if (stage === 'production') {
    s.grafana.environment.GF_SERVER_ROOT_URL = 'https://monitor.inquiry.business';
  }
  s['metrics-collector'].image = s['mobile-backend'].image;
  s['metrics-collector'].volumes.push(privateDir + '/ratelimit-password:/run/secrets/ratelimit-password:ro');
  s.alertmanager.volumes.push(privateDir + '/notify-url:/run/secrets/notify-url:ro');
}

for (const [name, app] of Object.entries(s)) {
  delete app.profiles;
  if (!['gateway', 'grafana'].includes(name)) delete app.ports;
  if (name !== 'ollama-model') app.restart = 'unless-stopped';
  app.logging ??= { driver: 'local', options: { 'max-size': '10m', 'max-file': '3' } };
  if (app.volumes) {
    app.volumes = app.volumes
      .map(v => v.replace('./tmp/phase12-step10/private', privateDir).replace('./tmp/phase12-step10/runtime', privateDir + '/runtime'))
      .filter(v => !v.includes(':/discovery:'));
  }
}

s.gateway.ports = [stage === 'staging' ? '127.0.0.1:8089:80' : '127.0.0.1:8088:80'];
if (stage === 'staging') {
  base.networks['staging-edge'] = { external: true, name: 'ie-staging-edge' };
  s.gateway.networks.push('staging-edge');
}

for (const [service, count] of [['mobile-backend', mobileReplicas], ['website-backend', webReplicas]]) {
  s[service].deploy = { replicas: count };
}

if (enableMonitoring) {
  const prom = JSON.parse(read('monitoring/prometheus.yml'));
  prom.alerting.alertmanagers[0].basic_auth.username = 'monitoring-alert';
  prom.scrape_configs.find(j => j.job_name === 'prometheus').basic_auth.username = 'monitoring-prom';
  const job = prom.scrape_configs.find(j => j.job_name === 'backends');
  delete job.file_sd_configs;
  job.static_configs = [];

  for (const [service, count, port] of [['mobile-backend', mobileReplicas, 5000], ['website-backend', webReplicas, 5001]]) {
    for (let i = 1; i <= count; i++) {
      const instance = service + '-' + i;
      job.static_configs.push({ targets: [project + '-' + instance + ':' + port], labels: { service, instance, platform: 'linux_container' } });
    }
  }

  write('prometheus.vps.yml', prom);
  s.prometheus.volumes[0] = './prometheus.vps.yml:/etc/prometheus/prometheus.yml:ro';

  const am = JSON.parse(read('monitoring/alertmanager.yml'));
  am.route.receiver = 'oncall';
  am.receivers = [{ name: 'oncall', webhook_configs: [{ url_file: '/run/secrets/notify-url', send_resolved: true }] }];
  write('alertmanager.vps.yml', am);
  s.alertmanager.volumes[0] = './alertmanager.vps.yml:/etc/alertmanager/alertmanager.yml:ro';

  const collector = read('monitoring/collector-server.cjs').replace("const secretFile='/run/secrets/redis-password'", "const secretFile=role==='ratelimit'?'/run/secrets/ratelimit-password':'/run/secrets/redis-password'");
  if (!collector.includes('/run/secrets/ratelimit-password')) throw Error('Collector contract changed');
  write('collector.vps.cjs', collector);
  s['metrics-collector'].volumes[0] = './collector.vps.cjs:/source/monitoring/collector-server.cjs:ro';
}

let gateway = read('nginx/nginx.conf')
  .replaceAll(/ [\w.]*smartdial\.online/g, '')
  .replaceAll('inquiry.business', domain)
  .replaceAll('X-Forwarded-Proto $scheme', 'X-Forwarded-Proto https')
  .replaceAll('X-Forwarded-Proto $forwarded_proto', 'X-Forwarded-Proto https')
  .replace('ip_hash;', 'zone sockets 64k;\n        ip_hash;')
  .replace('mobile-backend:5000 max_fails', 'mobile-backend:5000 resolve max_fails')
  .replaceAll('location ^~ /internal/ { return 404; }', 'location ~* ^/(?:__)?internal(?:/|$) { return 404; }');
if (stage === 'staging') {
  const marker = `server_name ${domain} _;\n\n        location / {`;
  if (!gateway.includes(marker)) throw Error('Staging server block marker not found in gateway template');
  gateway = gateway.replace(marker, `server_name ${domain} _;

        location ~* ^/(?:api|webapi)/(?:__)?internal(?:/|$) { return 404; }
        location ~* ^/(?:__)?internal(?:/|$) { return 404; }

        location = /__staging_otp {
            access_log off;
            default_type application/json;
            return 200 '{"ok":true,"sink":"staging-test"}';
        }

        location /api/ {
            set $staging_mobile_upstream http://mobile-backend:5000;
            rewrite ^/api/(.*)$ /$1 break;
            proxy_pass $staging_mobile_upstream;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection $connection_upgrade;
            proxy_set_header Host $host;
            proxy_cache_bypass $http_upgrade;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $remote_addr;
            proxy_set_header X-Forwarded-Proto https;
            proxy_connect_timeout 5s;
            proxy_send_timeout 30s;
            proxy_read_timeout 60s;
        }

        location /webapi/ {
            set $staging_web_upstream http://website-backend:5001;
            rewrite ^/webapi/(.*)$ /$1 break;
            proxy_pass $staging_web_upstream;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection $connection_upgrade;
            proxy_set_header Host $host;
            proxy_cache_bypass $http_upgrade;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $remote_addr;
            proxy_set_header X-Forwarded-Proto https;
            proxy_connect_timeout 5s;
            proxy_send_timeout 30s;
            proxy_read_timeout 60s;
        }

        location / {`);
}
write('gateway.vps.conf', gateway);
write('compose.vps.json', base);
