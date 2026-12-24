const fs = require('node:fs');
const path = require('node:path');

const RANGE_SECONDS = {
  '15m': { seconds: 900, step: '30', label: 'Last 15 minutes' },
  '30m': { seconds: 1800, step: '60', label: 'Last 30 minutes' },
  '1h': { seconds: 3600, step: '60', label: 'Last 1 hour' },
  '6h': { seconds: 21600, step: '300', label: 'Last 6 hours' },
};

const definitions = {
  system: [
    'System overview',
    [
      ['Replicas available', 'up{job="backends"}', 'count'],
      ['Request rate', 'sum by(service)(rate(inquiry_http_requests_total[5m]))', 'req/s'],
      ['Host CPU', 'inquiry_windows_host_cpu_ratio*100 or inquiry_docker_vm_cpu_ratio*100', '%'],
      ['Firing alerts', 'count(ALERTS{alertstate="firing"}) or vector(0)', 'count'],
    ],
  ],
  backend: [
    'Backend performance',
    [
      ['p95 latency', 'histogram_quantile(.95,sum by(le,service)(rate(inquiry_http_duration_seconds_bucket[5m])))', 'seconds'],
      ['Resident memory', 'inquiry_process_resident_memory_bytes', 'bytes'],
      ['Process CPU', 'sum by(service,instance)(rate(inquiry_process_cpu_seconds_total[5m]))*100', '%'],
      ['Active requests', 'inquiry_http_active_requests', 'count'],
      ['Event-loop p99 lag', 'inquiry_nodejs_eventloop_lag_p99_seconds', 'seconds'],
      ['429 / 503 responses', 'sum by(service,status)(rate(inquiry_http_requests_total{status=~"429|503"}[5m]))', 'req/s'],
    ],
  ],
  database: [
    'Database',
    [
      ['Database availability', 'inquiry_mongo_available', '0/1'],
      ['Mongo / Atlas query p95', 'histogram_quantile(.95,sum by(le,operation)(rate(inquiry_mongo_command_duration_seconds_bucket[5m])))', 'seconds'],
      ['Checked-out connections', 'inquiry_mongo_pool_checked_out', 'count'],
      ['Pool waiters', 'inquiry_mongo_pool_waiters', 'count'],
      ['Database storage (dbStats)', 'inquiry_mongodb_storage_bytes or inquiry_mongo_db_storage_bytes', 'bytes'],
    ],
  ],
  redis: [
    'Redis',
    [
      ['Role enabled (0=Disabled, 1=Enabled)', 'inquiry_redis_enabled', '0/1'],
      ['Role availability', 'inquiry_redis_available', '0/1'],
      ['Cache hits', 'rate(inquiry_cache_hits_total[5m])', 'hits/s'],
      ['Cache misses', 'rate(inquiry_cache_misses_total[5m])', 'misses/s'],
      ['Rate-limit decisions', 'sum by(policy,outcome)(rate(inquiry_rate_limit_decisions_total[5m]))', 'ops/s'],
      ['Redis memory', 'inquiry_redis_instance_memory_used_bytes', 'bytes'],
    ],
  ],
  docker: [
    'Containers & gateway',
    [
      ['Container health', 'inquiry_container_healthy', '0/1'],
      ['Container / process CPU', 'inquiry_container_cpu_percent or (sum by(service,instance)(rate(inquiry_process_cpu_seconds_total[5m]))*100)', '% of core'],
      ['Container / process memory', 'inquiry_container_memory_bytes or inquiry_process_resident_memory_bytes', 'bytes'],
      ['Gateway availability', 'inquiry_nginx_available', '0/1'],
      ['Gateway active connections', 'inquiry_nginx_active_connections', 'count'],
      ['Upstream failures', 'sum by(replica)(rate(inquiry_nginx_upstream_responses_total{status=~"5.."}[5m]))', 'req/s'],
    ],
  ],
  socket: [
    'Socket.IO',
    [
      ['Active sockets', 'inquiry_socket_connections', 'count'],
      ['Adapter availability', 'inquiry_socket_adapter_available', '0/1'],
      ['Chat deliveries & errors', 'sum by(service,outcome)(rate(inquiry_socket_events_total{event="send_message"}[5m]))', 'events/s'],
      ['Connect & disconnect rate', 'sum by(service,event,outcome)(rate(inquiry_socket_events_total{event=~"connect|disconnect|auth"}[5m]))', 'events/s'],
      ['Adapter reconnects', 'rate(inquiry_socket_adapter_reconnects_total[5m])', 'events/s'],
    ],
  ],
  capacity: [
    'Load & capacity',
    [
      ['REAL active users & businesses', 'inquiry_active_authenticated_users or inquiry_active_business_accounts or inquiry_active_sessions', 'users'],
      ['LIVE virtual users (k6)', 'inquiry_load_virtual_users', 'users'],
      ['LIVE semantic failures', 'rate(inquiry_load_semantic_failures_total[1m])', 'failures/s'],
      ['HISTORICAL successful RPS', 'inquiry_historical_benchmark_successful_rps', 'req/s'],
      ['HISTORICAL p95 latency', 'inquiry_historical_benchmark_core_p95_seconds', 'seconds'],
    ],
  ],
};

const catalog = Object.entries(definitions).map(([id, [title]]) => ({ id, title }));
definitions.system[1].push(['Active alert details', 'ALERTS{alertstate="firing"}', 'firing']);

function readDevDatasourceUser() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../tmp/phase12-step10/private/datasources.yml'), 'utf8'));
    return raw?.datasources?.[0]?.basicAuthUser || null;
  } catch {
    return null;
  }
}

function monitoringDisabledError(message = 'External monitoring is disabled on this environment') {
  const err = Error(message);
  err.code = 'MONITORING_DISABLED';
  return err;
}

function configuration() {
  if (process.env.MONITORING_ENABLED === 'false') {
    throw monitoringDisabledError();
  }
  const production = process.env.NODE_ENV === 'production';
  const url = process.env.MONITORING_PROMETHEUS_URL || (!production ? 'http://127.0.0.1:9095' : null);
  const file = process.env.MONITORING_PROMETHEUS_PASSWORD_FILE || (!production ? path.resolve(__dirname, '../../../../tmp/phase12-step10/private/prometheus-password') : null);
  const user = process.env.MONITORING_PROMETHEUS_USER || (!production ? readDevDatasourceUser() : null);
  const alertFile = process.env.MONITORING_ALERTMANAGER_PASSWORD_FILE || (!production ? path.resolve(__dirname, '../../../../tmp/phase12-step10/private/alertmanager-password') : null);
  if (!url || !file || !user) throw monitoringDisabledError('Monitoring not configured');
  const target = new URL(url);
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || target.search || target.hash) {
    throw Error('Invalid monitoring configuration');
  }
  const password = fs.readFileSync(file, 'utf8').trim();
  const alertUser = process.env.MONITORING_ALERTMANAGER_USER || user;
  const alertPassword = alertFile && fs.existsSync(alertFile) ? fs.readFileSync(alertFile, 'utf8').trim() : password;
  return {
    url: target.origin,
    alertmanagerUrl: process.env.MONITORING_ALERTMANAGER_URL || (!production ? 'http://127.0.0.1:9096' : null),
    user,
    password,
    alertUser,
    alertPassword,
  };
}

async function fetchBoundedJson(url, headers, fetcher) {
  const r = await fetcher(url, { headers, signal: AbortSignal.timeout(3000) });
  if (!r.ok) throw Error('Monitoring unavailable');
  if (Number(r.headers?.get('content-length') || 0) > 1048576) throw Error('Monitoring response too large');
  const reader = r.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1048576) throw Error('Monitoring response too large');
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const formatSeriesLabel = (metric) =>
  ['alertname', 'severity', 'service', 'instance', 'role', 'replica', 'status', 'event', 'outcome', 'operation', 'window', 'kind', 'run']
    .map((k) => String(metric?.[k] || '').slice(0, 100))
    .filter(Boolean)
    .join(' · ') || 'Total';

async function readDashboard(id, { config = configuration, fetcher = fetch, now = Date.now(), range = '30m' } = {}) {
  if (!Object.hasOwn(definitions, id)) return null;
  const windowSpec = RANGE_SECONDS[range] || RANGE_SECONDS['30m'];
  const c = config();
  const end = Math.floor(now / 1000);
  const start = end - windowSpec.seconds;
  const headers = { authorization: 'Basic ' + Buffer.from(c.user + ':' + c.password).toString('base64') };
  const maxPoints = range === '6h' ? 73 : range === '1h' ? 61 : 31;

  const panels = await Promise.all(
    definitions[id][1].map(async ([title, query, unit], index) => {
      const url = new URL('/api/v1/query_range', c.url);
      url.search = new URLSearchParams({ query, start: String(start), end: String(end), step: windowSpec.step }).toString();
      const body = await fetchBoundedJson(url, headers, fetcher);
      if (body.status !== 'success' || body.data?.resultType !== 'matrix') throw Error('Monitoring unavailable');
      const series = body.data.result.slice(0, 20).map((row) => ({
        label: formatSeriesLabel(row.metric),
        points: (row.values || [])
          .slice(-maxPoints)
          .map(([time, value]) => ({ time: Number(time), value: Number(value) }))
          .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.value)),
      }));
      return { id: String(index), title, unit, series };
    })
  );
  return { dashboard: id, title: definitions[id][0], range: Object.hasOwn(RANGE_SECONDS, range) ? range : '30m', updatedAt: new Date(now).toISOString(), panels };
}

const parseSingleVector = (body) => {
  const rows = body?.data?.result;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const val = Number(rows[0]?.value?.[1]);
  return Number.isFinite(val) ? val : null;
};

async function readOverview({ config = configuration, fetcher = fetch, now = Date.now() } = {}) {
  const c = config();
  const headers = { authorization: 'Basic ' + Buffer.from(c.user + ':' + c.password).toString('base64') };
  const alertHeaders = { authorization: 'Basic ' + Buffer.from((c.alertUser || c.user) + ':' + (c.alertPassword || c.password)).toString('base64') };
  const instant = async (query) => {
    const url = new URL('/api/v1/query', c.url);
    url.search = new URLSearchParams({ query }).toString();
    const body = await fetchBoundedJson(url, headers, fetcher);
    if (body.status !== 'success') throw Error('Monitoring unavailable');
    return body;
  };

  const [
    upSum,
    expectedSum,
    cpuRatio,
    memUsed,
    memTotal,
    diskAvail,
    diskSize,
    apiP95,
    succRps,
    mongoAvail,
    mongoP95,
    poolCheckedOut,
    poolMax,
    redisEnabledCache,
    redisEnabledRl,
    redisAvailCache,
    redisAvailRl,
    cacheHitRatio,
    socketConns,
    socketRedisEnabled,
    socketAdapterAvail,
    activeUsers,
    activeBusinesses,
    activeAdmins,
    activeSessions,
    collectorTs,
    rulesPayload,
    amAlerts,
  ] = await Promise.all([
    instant('sum(up{job="backends"})'),
    instant('sum(inquiry_expected_replicas)'),
    instant('inquiry_windows_host_cpu_ratio * 100 or inquiry_docker_vm_cpu_ratio * 100'),
    instant('inquiry_windows_host_memory_used_bytes or inquiry_docker_vm_memory_used_bytes or (inquiry_docker_vm_memory_total_bytes - inquiry_docker_vm_memory_free_bytes)'),
    instant('inquiry_windows_host_memory_total_bytes or inquiry_docker_vm_memory_total_bytes'),
    instant('inquiry_windows_filesystem_available_bytes or inquiry_docker_vm_filesystem_available_bytes'),
    instant('inquiry_windows_filesystem_size_bytes or inquiry_docker_vm_filesystem_size_bytes'),
    instant('histogram_quantile(.95,sum by(le)(rate(inquiry_http_duration_seconds_bucket[5m])))'),
    instant('sum(rate(inquiry_http_requests_total{status=~"[23].."}[5m]))'),
    instant('min(inquiry_mongo_available)'),
    instant('histogram_quantile(.95,sum by(le)(rate(inquiry_mongo_command_duration_seconds_bucket[5m])))'),
    instant('sum(inquiry_mongo_pool_checked_out)'),
    instant('sum(inquiry_mongo_pool_max)'),
    instant('max(inquiry_redis_enabled{role="cache"})'),
    instant('max(inquiry_redis_enabled{role="ratelimit"})'),
    instant('min(inquiry_redis_available{role="cache"})'),
    instant('min(inquiry_redis_available{role="ratelimit"})'),
    instant('sum(rate(inquiry_cache_hits_total[5m])) / clamp_min(sum(rate(inquiry_cache_hits_total[5m]) + rate(inquiry_cache_misses_total[5m])), 0.001)'),
    instant('sum(inquiry_socket_connections)'),
    instant('max(inquiry_redis_enabled{role="socket"})'),
    instant('min(inquiry_socket_adapter_available{service="mobile-backend"})'),
    instant('sum(inquiry_active_authenticated_users)'),
    instant('sum(inquiry_active_business_accounts)'),
    instant('sum(inquiry_active_authenticated_admins)'),
    instant('max(inquiry_active_sessions)'),
    instant('inquiry_windows_collector_last_success_unixtime or inquiry_docker_vm_collector_last_success_unixtime'),
    fetchBoundedJson(new URL('/api/v1/rules?type=alert', c.url), headers, fetcher),
    c.alertmanagerUrl
      ? fetchBoundedJson(new URL('/api/v2/alerts', c.alertmanagerUrl), alertHeaders, fetcher).catch(() => null)
      : Promise.resolve(null),
  ]);

  const rules = (rulesPayload?.data?.groups || []).flatMap((g) => g.rules || []).slice(0, 64);
  const amMap = new Map();
  if (Array.isArray(amAlerts)) {
    for (const a of amAlerts) {
      if (a?.labels?.alertname) amMap.set(a.labels.alertname, a.status?.state || 'active');
    }
  }

  const activeAlerts = [];
  const ruleSummaries = rules.map((r) => {
    const firingList = Array.isArray(r.alerts) ? r.alerts.filter((a) => a.state === 'firing') : [];
    for (const a of firingList.slice(0, 10)) {
      activeAlerts.push({
        name: String(r.name || ''),
        severity: String(a.labels?.severity || r.labels?.severity || 'warning'),
        state: 'firing',
        alertmanagerState: amMap.get(r.name) || 'unverified',
        service: String(a.labels?.service || ''),
        instance: String(a.labels?.instance || ''),
        activeAt: a.activeAt || null,
        summary: String(a.annotations?.summary || r.name || ''),
      });
    }
    return {
      name: String(r.name || ''),
      severity: String(r.labels?.severity || 'warning'),
      state: String(r.state || 'inactive'),
      health: String(r.health || 'unknown'),
      firingCount: firingList.length,
    };
  });

  const upVal = parseSingleVector(upSum);
  const expVal = parseSingleVector(expectedSum);
  const cpuVal = parseSingleVector(cpuRatio);
  const memUsedVal = parseSingleVector(memUsed);
  const memTotalVal = parseSingleVector(memTotal);
  const diskAvailVal = parseSingleVector(diskAvail);
  const diskSizeVal = parseSingleVector(diskSize);
  const apiP95Val = parseSingleVector(apiP95);
  const succRpsVal = parseSingleVector(succRps);
  const mongoVal = parseSingleVector(mongoAvail);
  const mongoP95Val = parseSingleVector(mongoP95);
  const poolCheckedVal = parseSingleVector(poolCheckedOut);
  const poolMaxVal = parseSingleVector(poolMax);
  const rEnCache = parseSingleVector(redisEnabledCache);
  const rEnRl = parseSingleVector(redisEnabledRl);
  const rAvCache = parseSingleVector(redisAvailCache);
  const rAvRl = parseSingleVector(redisAvailRl);
  const hitVal = parseSingleVector(cacheHitRatio);
  const socketVal = parseSingleVector(socketConns);
  const sEn = parseSingleVector(socketRedisEnabled);
  const sAv = parseSingleVector(socketAdapterAvail);
  const collectorUnix = parseSingleVector(collectorTs);
  const collectorAgeSec = collectorUnix !== null ? Math.max(0, Math.round(now / 1000 - collectorUnix)) : null;

  const backendStatus =
    upVal === null ? 'No Data' : upVal === 0 ? 'Offline' : expVal !== null && upVal < expVal ? 'Warning' : 'Healthy';
  const databaseStatus = mongoVal === null ? 'No Data' : mongoVal >= 1 ? 'Healthy' : 'Offline';
  const redisStatus =
    rEnCache === null && rEnRl === null
      ? 'No Data'
      : rEnCache === 0 && rEnRl === 0
        ? 'Disabled'
        : rAvCache === 1 || rAvRl === 1
          ? rAvCache === 0 || rAvRl === 0
            ? 'Warning'
            : 'Healthy'
          : 'Offline';
  const socketAdapterStatus =
    sEn === null ? 'No Data' : sEn === 0 ? 'Disabled' : sAv === 1 ? 'Healthy' : 'Offline';

  const firingCritical = activeAlerts.filter((a) => a.severity === 'critical').length;
  const firingWarning = activeAlerts.filter((a) => a.severity !== 'critical').length;
  const hostStatus =
    collectorAgeSec === null
      ? 'No Data'
      : collectorAgeSec > 90
        ? 'Stale Data'
        : firingCritical > 0
          ? 'Critical'
          : firingWarning > 0
            ? 'Warning'
            : 'Healthy';

  const overallStatus =
    backendStatus === 'Offline' || databaseStatus === 'Offline' || firingCritical > 0
      ? 'Critical'
      : hostStatus === 'Stale Data' || backendStatus === 'Warning' || firingWarning > 0
        ? 'Warning'
        : backendStatus === 'No Data' && hostStatus === 'No Data'
          ? 'No Data'
          : 'Healthy';

  const memPct = memUsedVal !== null && memTotalVal ? Number(((memUsedVal / memTotalVal) * 100).toFixed(1)) : null;
  const diskUsedPct = diskAvailVal !== null && diskSizeVal ? Number((((diskSizeVal - diskAvailVal) / diskSizeVal) * 100).toFixed(1)) : null;

  return {
    updatedAt: new Date(now).toISOString(),
    collectorAgeSeconds: collectorAgeSec,
    statuses: {
      overall: overallStatus,
      host: hostStatus,
      backend: backendStatus,
      database: databaseStatus,
      redis: redisStatus,
      socketAdapter: socketAdapterStatus,
    },
    metrics: {
      backendTargetsUp: upVal,
      backendTargetsExpected: expVal,
      cpuPercent: cpuVal !== null ? Number(cpuVal.toFixed(1)) : null,
      memoryPercent: memPct,
      memoryUsedBytes: memUsedVal,
      memoryTotalBytes: memTotalVal,
      diskUsedPercent: diskUsedPct,
      diskFreeBytes: diskAvailVal,
      diskSizeBytes: diskSizeVal,
      apiP95Ms: apiP95Val !== null && Number.isFinite(apiP95Val) ? Number((apiP95Val * 1000).toFixed(1)) : null,
      successfulRps: succRpsVal !== null ? Number(succRpsVal.toFixed(3)) : null,
      mongoQueryP95Ms: mongoP95Val !== null && Number.isFinite(mongoP95Val) ? Number((mongoP95Val * 1000).toFixed(1)) : null,
      poolCheckedOut: poolCheckedVal,
      poolMax: poolMaxVal,
      cacheHitRatioPercent:
        rEnCache === 0
          ? null
          : hitVal !== null && Number.isFinite(hitVal)
            ? Number((hitVal * 100).toFixed(1))
            : null,
      activeSockets: socketVal,
      activeUsers15m: parseSingleVector(activeUsers),
      activeBusinesses15m: parseSingleVector(activeBusinesses),
      activeAdmins15m: parseSingleVector(activeAdmins),
      activeSessions: parseSingleVector(activeSessions),
    },
    alerts: {
      totalRules: ruleSummaries.length,
      firingCritical,
      firingWarning,
      alertmanagerConnected: Array.isArray(amAlerts),
      active: activeAlerts,
      rules: ruleSummaries,
    },
  };
}

module.exports = { catalog, readDashboard, readOverview, RANGE_SECONDS };
