// Run in a clean CI checkout after npm ci --prefix mobile/frontend.
// No environment files or credentials are read. Compose interpolates on the host.
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('../../mobile/frontend/node_modules/yaml');
const read = p => fs.readFileSync(p, 'utf8');
const write = (p, data) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
};

const stage = process.argv[2];
if (!['staging', 'production'].includes(stage)) throw Error('Specify staging or production');
const domain = stage === 'staging' ? 'staging.inquiry.business' : 'inquiry.business';
const project = 'ie-' + stage;
const enableOllama = process.env.ENABLE_OLLAMA === 'true';
// Monitoring is mandatory for production and rendered for staging qualification by default.
// Pass ENABLE_STAGING_MONITORING=false or ENABLE_PRODUCTION_MONITORING=false only to override explicitly.
const enableMonitoring = stage === 'production'
  ? process.env.ENABLE_PRODUCTION_MONITORING !== 'false'
  : process.env.ENABLE_STAGING_MONITORING !== 'false';
const enableWebhook = process.env.ENABLE_ALERTMANAGER_WEBHOOK === 'true';
const mobileReplicas = Number(process.env.MOBILE_REPLICAS || (stage === 'staging' ? 1 : 2));
const webReplicas = Number(process.env.WEB_REPLICAS || 1);
const grafanaPort = stage === 'staging' ? 3006 : 3005;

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
      if (name === 'mobile-backend') {
        app.environment.APP_ENV = stage;
        if (stage === 'staging') {
          app.environment.STAGING_OTP_DISPLAY_ENABLED = '${STAGING_OTP_DISPLAY_ENABLED:-false}';
          app.environment.STAGING_OTP_DISPLAY_KEY = '${STAGING_OTP_DISPLAY_KEY:-}';
          app.environment.STAGING_OTP_ALLOWED_IDENTIFIERS = '${STAGING_OTP_ALLOWED_IDENTIFIERS:-}';
        }
        if (!enableOllama) {
          app.environment.OLLAMA_BASE_URL = required('OLLAMA_BASE_URL');
        }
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
  // Measured Linux VPS profile: Grafana 13.4.0 binary is 480.6 MiB inside a 2.02 GB image;
  // 512m / 0.75 vCPU / GOMEMLIMIT=300MiB avoids GC storms & startup throttling (peak 349 MiB, 0 OOM).
  // Total monitoring limits: 256 + 512 + 64 + 96 = 928 MiB (1.25 vCPU burst cap; ~4% idle CPU).
  s.prometheus.mem_limit = '256m';
  s.prometheus.cpus = 0.25;
  s.prometheus.environment = { GOMEMLIMIT: '176MiB' };
  s.prometheus.command = [
    '--config.file=/etc/prometheus/prometheus.yml',
    '--web.config.file=/run/secrets/prometheus-web.yml',
    '--storage.tsdb.path=/prometheus',
    '--storage.tsdb.retention.time=${PROMETHEUS_RETENTION:-3d}',
    '--storage.tsdb.retention.size=${PROMETHEUS_RETENTION_SIZE:-512MB}',
    '--storage.tsdb.wal-segment-size=16MB',
    '--web.max-connections=32',
    '--query.max-concurrency=4',
    '--query.timeout=15s',
  ];
  s.prometheus.healthcheck = {
    ...s.prometheus.healthcheck,
    interval: '15s',
    timeout: '5s',
    retries: 5,
    start_period: '30s',
  };
  s.prometheus.networks = ['monitoring-private'];

  s.grafana.mem_limit = '512m';
  s.grafana.cpus = 0.75;
  Object.assign(s.grafana.environment, {
    GOMEMLIMIT: '300MiB',
    GF_UNIFIED_ALERTING_ENABLED: 'false',
    GF_ALERTING_ENABLED: 'false',
    GF_METRICS_ENABLED: 'false',
    GF_LOG_LEVEL: 'warn',
    GF_DATABASE_CACHE_MODE: 'private',
    GF_ANALYTICS_CHECK_FOR_PLUGIN_UPDATES: 'false',
    GF_PLUGINS_PREINSTALL_DISABLED: 'true',
    GF_SNAPSHOTS_ENABLED: 'false',
    GF_PUBLIC_DASHBOARDS_ENABLED: 'false',
    GF_RECORDING_RULES_ENABLED: 'false',
    GF_LIVE_ENABLED: 'false',
    GF_SERVER_ROOT_URL: '${GRAFANA_ROOT_URL:-http://127.0.0.1:' + grafanaPort + '}',
  });
  s.grafana.healthcheck = {
    test: ['CMD-SHELL', 'wget -q -O /dev/null http://127.0.0.1:3000/api/health'],
    interval: '15s',
    timeout: '5s',
    retries: 6,
    start_period: '90s',
  };
  s.grafana.ports = ['127.0.0.1:' + grafanaPort + ':3000'];

  s.alertmanager.mem_limit = '64m';
  s.alertmanager.cpus = 0.1;
  s.alertmanager.environment = { GOMEMLIMIT: '40MiB' };
  s.alertmanager.command = [
    '--config.file=/etc/alertmanager/alertmanager.yml',
    '--web.config.file=/run/secrets/alertmanager-web.yml',
    '--storage.path=/alertmanager',
    '--data.retention=24h',
  ];
  s.alertmanager.healthcheck = {
    ...s.alertmanager.healthcheck,
    interval: '15s',
    timeout: '5s',
    retries: 5,
    start_period: '20s',
  };
  s.alertmanager.networks = enableWebhook ? ['monitoring-private', 'monitoring-access'] : ['monitoring-private'];
  if (enableWebhook) {
    s.alertmanager.volumes.push(privateDir + '/notify-url:/run/secrets/notify-url:ro');
  }

  const healthTargets = [];
  for (let i = 1; i <= mobileReplicas; i++) {
    healthTargets.push({ service: 'mobile-backend', replica: 'mobile-backend-' + i, url: 'http://' + project + '-mobile-backend-' + i + ':5000/health/ready' });
  }
  for (let i = 1; i <= webReplicas; i++) {
    healthTargets.push({ service: 'website-backend', replica: 'website-backend-' + i, url: 'http://' + project + '-website-backend-' + i + ':5001/health/ready' });
  }
  healthTargets.push({ service: 'gateway', replica: 'gateway-1', url: 'http://gateway:8082/nginx_status' });

  s['metrics-collector'].image = s['mobile-backend'].image;
  s['metrics-collector'].mem_limit = '96m';
  s['metrics-collector'].cpus = 0.15;
  s['metrics-collector'].healthcheck = {
    ...s['metrics-collector'].healthcheck,
    interval: '15s',
    timeout: '5s',
    retries: 5,
    start_period: '20s',
  };
  Object.assign(s['metrics-collector'].environment, {
    COLLECTOR_POLL_MS: '30000',
    RATE_LIMIT_REDIS_PASSWORD_FILE: '/run/secrets/ratelimit-password',
    EXPECTED_MOBILE_REPLICAS: String(mobileReplicas),
    EXPECTED_WEB_REPLICAS: String(webReplicas),
    HEALTH_TARGETS_JSON: JSON.stringify(healthTargets),
  });
  s['metrics-collector'].volumes.push(privateDir + '/ratelimit-password:/run/secrets/ratelimit-password:ro');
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
  prom.global.scrape_interval = '30s';
  prom.global.evaluation_interval = '30s';
  prom.global.scrape_timeout = '5s';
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

  // Adapt alerts for Linux containers (no Windows collector, no file_sd discovery).
  const alertDoc = JSON.parse(read('monitoring/alerts.yml'));
  const group = alertDoc.groups[0];
  group.interval = '30s';
  const rewriteExpr = expr => expr
    .replaceAll('inquiry_windows_host_cpu_ratio', 'inquiry_docker_vm_cpu_ratio')
    .replaceAll('inquiry_windows_host_memory_used_bytes', 'inquiry_docker_vm_memory_used_bytes')
    .replaceAll('inquiry_windows_host_memory_total_bytes', 'inquiry_docker_vm_memory_total_bytes')
    .replaceAll('inquiry_windows_filesystem_available_bytes', 'inquiry_docker_vm_filesystem_available_bytes')
    .replaceAll('inquiry_windows_filesystem_size_bytes', 'inquiry_docker_vm_filesystem_size_bytes')
    .replaceAll('inquiry_windows_collector_last_success_unixtime', 'inquiry_docker_vm_collector_last_success_unixtime');
  group.rules = group.rules
    .filter(r => r.alert !== 'ReplicaDiscoveryStale')
    .map(r => {
      const updated = { ...r, expr: rewriteExpr(r.expr) };
      if (r.alert === 'MonitoringCollectorStale') {
        updated.expr = 'absent(inquiry_docker_vm_collector_last_success_unixtime) or (time()-inquiry_docker_vm_collector_last_success_unixtime > 90)';
        updated.for = '1m';
      }
      if (!enableWebhook) {
        updated.annotations = { ...updated.annotations, description: 'Inspect the System Monitoring dashboard, Alertmanager, or Grafana; configure ENABLE_ALERTMANAGER_WEBHOOK=true for external paging.' };
      } else {
        updated.annotations = { ...updated.annotations, description: 'Inspect the System Monitoring dashboard or Grafana and follow the incident runbook.' };
      }
      return updated;
    });
  const backendMemLimitBytes = stage === 'staging' ? 288 * 1048576 : 384 * 1048576;
  const linuxRule = (alert, expr, severity, duration, summary) => ({
    alert,
    expr,
    for: duration,
    labels: { severity, system: 'inquiryexperts' },
    annotations: { summary, description: 'Inspect the matching System Monitoring tab and container logs.' },
  });
  group.rules.push(
    linuxRule('RedisInstanceDown', 'inquiry_redis_instance_available == 0', 'critical', '1m', 'Redis instance {{ $labels.role }} is unreachable'),
    linuxRule('RedisMemoryHigh', 'inquiry_redis_instance_memory_used_bytes / clamp_min(inquiry_redis_instance_memory_limit_bytes,1) > 0.85', 'warning', '2m', 'Redis {{ $labels.role }} memory above 85%'),
    linuxRule('GatewayUnavailable', 'inquiry_nginx_available == 0', 'critical', '1m', 'Nginx gateway status endpoint is unreachable'),
    linuxRule('ServiceUnhealthy', 'inquiry_container_healthy == 0', 'critical', '1m', 'Service {{ $labels.replica }} health probe failed'),
    linuxRule('HostHighIoWaitWarning', 'inquiry_docker_vm_cpu_iowait_ratio > 0.2', 'warning', '3m', 'Linux host I/O wait above 20%'),
    linuxRule('HostMemoryPressureWarning', 'inquiry_docker_vm_memory_pressure_some_avg10 > 10', 'warning', '2m', 'Linux host memory pressure (PSI some avg10) above 10'),
    linuxRule('BackendProcessMemoryWarning', 'inquiry_process_resident_memory_bytes > ' + backendMemLimitBytes, 'warning', '2m', 'Backend {{ $labels.instance }} RSS approaching container limit')
  );
  write('alerts.vps.yml', alertDoc);
  s.prometheus.volumes[1] = './alerts.vps.yml:/etc/prometheus/alerts.yml:ro';

  const am = JSON.parse(read('monitoring/alertmanager.yml'));
  if (enableWebhook) {
    am.route.receiver = 'oncall';
    am.receivers = [{ name: 'oncall', webhook_configs: [{ url_file: '/run/secrets/notify-url', send_resolved: true }] }];
  } else {
    am.route.receiver = 'local-only';
    am.receivers = [{ name: 'local-only' }];
  }
  write('alertmanager.vps.yml', am);
  s.alertmanager.volumes[0] = './alertmanager.vps.yml:/etc/alertmanager/alertmanager.yml:ro';

  const collector = read('monitoring/collector-server.cjs');
  if (!collector.includes('RATE_LIMIT_REDIS_PASSWORD_FILE')) throw Error('Collector contract changed');
  write('collector.vps.cjs', collector);
  s['metrics-collector'].volumes[0] = './collector.vps.cjs:/source/monitoring/collector-server.cjs:ro';

  // Render Linux-compatible Grafana dashboards (keeping monitoring/grafana untouched for Windows dev tests).
  write('grafana-vps/provider.yml', read('monitoring/grafana/provider.yml'));
  const rewriteDashboard = txt => txt
    .replaceAll('"refresh": "5s"', '"refresh": "30s"')
    .replaceAll('inquiry_windows_host_cpu_ratio', 'inquiry_docker_vm_cpu_ratio')
    .replaceAll('inquiry_windows_host_memory_used_bytes', 'inquiry_docker_vm_memory_used_bytes')
    .replaceAll('inquiry_windows_host_memory_total_bytes', 'inquiry_docker_vm_memory_total_bytes')
    .replaceAll('inquiry_windows_filesystem_available_bytes', 'inquiry_docker_vm_filesystem_available_bytes')
    .replaceAll('inquiry_windows_filesystem_size_bytes', 'inquiry_docker_vm_filesystem_size_bytes')
    .replaceAll('inquiry_windows_collector_last_success_unixtime', 'inquiry_docker_vm_collector_last_success_unixtime')
    .replaceAll('inquiry_mongodb_storage_bytes', '(inquiry_mongodb_storage_bytes or inquiry_mongo_db_storage_bytes)')
    .replaceAll('inquiry_container_cpu_percent', '(inquiry_container_cpu_percent or (sum by(service,instance)(rate(inquiry_process_cpu_seconds_total[5m]))*100))')
    .replaceAll('inquiry_container_memory_bytes', '(inquiry_container_memory_bytes or inquiry_process_resident_memory_bytes)')
    .replaceAll('Windows host CPU', 'Linux host CPU')
    .replaceAll('Windows physical memory used', 'Linux memory used (excl. reclaimable)')
    .replaceAll('Windows workspace disk free', 'Host filesystem free')
    .replaceAll('Docker VM memory (separate from Windows)', 'Linux host memory used (excl. reclaimable)')
    .replaceAll('Docker VM filesystem free', 'Linux host filesystem free')
    .replaceAll('LIVE Windows CPU', 'LIVE Linux host CPU');
  for (const file of fs.readdirSync('monitoring/grafana/dashboards')) {
    if (!file.endsWith('.json')) continue;
    write('grafana-vps/dashboards/' + file, rewriteDashboard(read('monitoring/grafana/dashboards/' + file)));
  }
  s.grafana.volumes = s.grafana.volumes.map(v => v
    .replace('./monitoring/grafana/provider.yml', './grafana-vps/provider.yml')
    .replace('./monitoring/grafana/dashboards', './grafana-vps/dashboards'));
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
            client_max_body_size 4k;
            limit_except POST { deny all; }
            set $staging_otp_upstream http://staging-otp-receiver:8455;
            rewrite ^/__staging_otp$ /webhook break;
            proxy_pass $staging_otp_upstream;
            proxy_http_version 1.1;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header Authorization $http_authorization;
            proxy_set_header Content-Type $content_type;
            proxy_connect_timeout 3s;
            proxy_send_timeout 5s;
            proxy_read_timeout 5s;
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
