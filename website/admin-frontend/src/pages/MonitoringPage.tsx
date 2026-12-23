import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import client from '@/api/client';
import { MonitoringToolLinks } from '@/components/MonitoringToolLinks';

const tabs = [
  ['system', 'System'],
  ['backend', 'Backend'],
  ['database', 'Database'],
  ['redis', 'Redis'],
  ['docker', 'Containers'],
  ['socket', 'Socket.IO'],
  ['capacity', 'Load & capacity'],
] as const;

const timeRanges = [
  ['15m', '15m'],
  ['30m', '30m'],
  ['1h', '1h'],
  ['6h', '6h'],
] as const;

type HealthState = 'Healthy' | 'Warning' | 'Critical' | 'Offline' | 'Disabled' | 'No Data' | 'Stale Data';
type Series = { label: string; points: { time: number; value: number }[] };
type Panel = { id: string; title: string; unit: string; series: Series[] };
type Snapshot = { updatedAt: string; range?: string; panels: Panel[] };

type ActiveAlert = {
  name: string;
  severity: string;
  state: string;
  alertmanagerState: string;
  service: string;
  instance: string;
  activeAt: string | null;
  summary: string;
};

type RuleSummary = {
  name: string;
  severity: string;
  state: string;
  health: string;
  firingCount: number;
};

type Overview = {
  updatedAt: string;
  collectorAgeSeconds: number | null;
  statuses: {
    overall: HealthState;
    host: HealthState;
    backend: HealthState;
    database: HealthState;
    redis: HealthState;
    socketAdapter: HealthState;
  };
  metrics: {
    backendTargetsUp: number | null;
    backendTargetsExpected: number | null;
    cpuPercent: number | null;
    memoryPercent: number | null;
    memoryUsedBytes: number | null;
    memoryTotalBytes: number | null;
    diskUsedPercent: number | null;
    diskFreeBytes: number | null;
    diskSizeBytes: number | null;
    apiP95Ms: number | null;
    successfulRps: number | null;
    mongoQueryP95Ms: number | null;
    poolCheckedOut: number | null;
    poolMax: number | null;
    cacheHitRatioPercent: number | null;
    activeSockets: number | null;
    activeUsers15m: number | null;
    activeBusinesses15m: number | null;
    activeAdmins15m: number | null;
    activeSessions: number | null;
  };
  alerts: {
    totalRules: number;
    firingCritical: number;
    firingWarning: number;
    alertmanagerConnected: boolean;
    active: ActiveAlert[];
    rules: RuleSummary[];
  };
};

const colors = ['#0d9488', '#6366f1', '#ea580c', '#db2777'];

const badgeClasses: Record<HealthState, string> = {
  Healthy: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  Warning: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  Critical: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30',
  Offline: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30',
  Disabled: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30',
  'No Data': 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300 border-zinc-500/30',
  'Stale Data': 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30',
};

function StatusBadge({ status }: { status: HealthState }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${badgeClasses[status]}`}>
      {status}
    </span>
  );
}

const formatBytesGiB = (bytes: number | null) =>
  bytes === null ? 'No Data' : `${(bytes / 1073741824).toFixed(2)} GiB`;

const formatNumber = (val: number | null, suffix = '', digits = 1) =>
  val === null ? 'No Data' : `${val.toLocaleString(undefined, { maximumFractionDigits: digits })}${suffix}`;

function Trend({ series }: { series: Series[] }) {
  const values = series.flatMap((s) => s.points.map((p) => p.value));
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const times = series.flatMap((s) => s.points.map((p) => p.time));
  const start = Math.min(...times);
  const end = Math.max(...times);
  return (
    <svg role="img" aria-label="Metric trend over selected time window" viewBox="0 0 400 100" className="mt-4 h-28 w-full">
      {series.map((s, i) => (
        <polyline
          key={i}
          fill="none"
          stroke={colors[i % colors.length]}
          strokeWidth="2"
          points={s.points.map((p) => `${((p.time - start) / Math.max(1, end - start)) * 398 + 1},${98 - ((p.value - min) / Math.max(1e-9, max - min)) * 96}`).join(' ')}
        />
      ))}
    </svg>
  );
}

function Freshness({ series }: { series: Series[] }) {
  const latest = Math.max(...series.flatMap((s) => s.points.map((p) => p.time)));
  if (!Number.isFinite(latest)) return null;
  const stale = Date.now() / 1000 - latest > 90;
  return (
    <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
      <span>Last sample {new Date(latest * 1000).toLocaleTimeString()}</span>
      {stale && <StatusBadge status="Stale Data" />}
    </p>
  );
}

export function MonitoringPage() {
  const [tab, setTab] = useState<(typeof tabs)[number][0]>('system');
  const [range, setRange] = useState<(typeof timeRanges)[number][0]>('30m');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [showAllRules, setShowAllRules] = useState(false);

  const overviewQuery = useQuery({
    queryKey: ['system-monitoring-overview'],
    queryFn: async ({ signal }) => (await client.get<Overview>('/monitoring/overview', { signal })).data,
    refetchInterval: autoRefresh ? 30000 : false,
    refetchIntervalInBackground: false,
    retry: false,
  });

  const panelQuery = useQuery({
    queryKey: ['system-monitoring', tab, range],
    queryFn: async ({ signal }) => (await client.get<Snapshot>(`/monitoring/${tab}?range=${range}`, { signal })).data,
    refetchInterval: autoRefresh ? 30000 : false,
    refetchIntervalInBackground: false,
    retry: false,
  });

  const isFetching = overviewQuery.isFetching || panelQuery.isFetching;
  const refreshAll = () => {
    void overviewQuery.refetch();
    void panelQuery.refetch();
  };

  const isDisabledError = (err: unknown) =>
    (err as { response?: { data?: { error?: { code?: string } } } } | null)?.response?.data?.error?.code === 'MONITORING_DISABLED';
  const monitoringDisabled = isDisabledError(overviewQuery.error) || isDisabledError(panelQuery.error);
  const ov = overviewQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold">System Monitoring</h1>
            {ov && <StatusBadge status={ov.statuses.overall} />}
          </div>
          <p className="text-sm text-muted-foreground">
            {timeRanges.find(([r]) => r === range)?.[1] ?? range} window ·{' '}
            {autoRefresh ? 'refreshes every 30s' : 'auto-refresh paused'}
            {ov?.updatedAt ? ` · Last updated ${new Date(ov.updatedAt).toLocaleTimeString()}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Time range" className="inline-flex rounded-lg border bg-card p-0.5">
            {timeRanges.map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setRange(value)}
                aria-pressed={range === value}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${range === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setAutoRefresh((prev) => !prev)}
            aria-pressed={autoRefresh}
            className="rounded-lg border bg-card px-3 py-1.5 text-xs font-medium"
          >
            {autoRefresh ? 'Auto-refresh: On' : 'Auto-refresh: Off'}
          </button>
          <button
            type="button"
            className="rounded-lg border bg-card px-4 py-1.5 text-sm font-medium disabled:opacity-50"
            disabled={isFetching}
            onClick={refreshAll}
          >
            {isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      <MonitoringToolLinks disabled={monitoringDisabled} />

      {ov && (
        <section aria-label="System health and live summary" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
            <div className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Backend Replicas</span>
                <StatusBadge status={ov.statuses.backend} />
              </div>
              <p className="mt-2 text-lg font-semibold">
                {ov.metrics.backendTargetsUp === null
                  ? 'No Data'
                  : `${ov.metrics.backendTargetsUp} / ${ov.metrics.backendTargetsExpected ?? ov.metrics.backendTargetsUp} up`}
              </p>
              <p className="text-xs text-muted-foreground">
                p95: {formatNumber(ov.metrics.apiP95Ms, ' ms')} · {formatNumber(ov.metrics.successfulRps, ' req/s', 2)}
              </p>
            </div>

            <div className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Database (MongoDB)</span>
                <StatusBadge status={ov.statuses.database} />
              </div>
              <p className="mt-2 text-lg font-semibold">
                {ov.metrics.mongoQueryP95Ms === null ? (ov.statuses.database === 'Healthy' ? 'Connected' : ov.statuses.database) : `${ov.metrics.mongoQueryP95Ms} ms p95`}
              </p>
              <p className="text-xs text-muted-foreground">
                Pool: {ov.metrics.poolCheckedOut === null ? 'No Data' : `${ov.metrics.poolCheckedOut}/${ov.metrics.poolMax ?? '?'} checked out`}
              </p>
            </div>

            <div className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Redis</span>
                <StatusBadge status={ov.statuses.redis} />
              </div>
              <p className="mt-2 text-lg font-semibold">
                {ov.statuses.redis === 'Disabled'
                  ? 'Disabled'
                  : ov.metrics.cacheHitRatioPercent === null
                    ? ov.statuses.redis
                    : `${ov.metrics.cacheHitRatioPercent}% hit`}
              </p>
              <p className="text-xs text-muted-foreground">
                {ov.statuses.redis === 'Disabled' ? 'Redis disabled' : 'Cache & distributed rate-limit'}
              </p>
            </div>

            <div className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Host CPU & RAM</span>
                <StatusBadge status={ov.statuses.host} />
              </div>
              <p className="mt-2 text-lg font-semibold">
                {formatNumber(ov.metrics.cpuPercent, '%')} CPU · {formatNumber(ov.metrics.memoryPercent, '%')} RAM
              </p>
              <p className="text-xs text-muted-foreground">
                {formatBytesGiB(ov.metrics.memoryUsedBytes)} / {formatBytesGiB(ov.metrics.memoryTotalBytes)}
              </p>
            </div>

            <div className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Host Disk</span>
                <StatusBadge status={ov.metrics.diskUsedPercent === null ? 'No Data' : ov.metrics.diskUsedPercent >= 95 ? 'Critical' : ov.metrics.diskUsedPercent >= 85 ? 'Warning' : 'Healthy'} />
              </div>
              <p className="mt-2 text-lg font-semibold">{formatNumber(ov.metrics.diskUsedPercent, '% used')}</p>
              <p className="text-xs text-muted-foreground">
                {formatBytesGiB(ov.metrics.diskFreeBytes)} free of {formatBytesGiB(ov.metrics.diskSizeBytes)}
              </p>
            </div>

            <div className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Alerts ({ov.alerts.totalRules} rules)</span>
                <StatusBadge status={ov.alerts.firingCritical > 0 ? 'Critical' : ov.alerts.firingWarning > 0 ? 'Warning' : 'Healthy'} />
              </div>
              <p className="mt-2 text-lg font-semibold">
                {ov.alerts.firingCritical} Critical · {ov.alerts.firingWarning} Warning
              </p>
              <p className="text-xs text-muted-foreground">
                Alertmanager: {ov.alerts.alertmanagerConnected ? 'Connected' : 'Unavailable'}
              </p>
            </div>
          </div>

          <div className="rounded-xl border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Live Application Users & Connections</h2>
              <span className="text-xs text-muted-foreground">
                15-minute sliding window of verified JWT requests · excludes k6 synthetic load & historical benchmarks
              </span>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <p className="text-xs text-muted-foreground">Active Users (15m)</p>
                <p className="text-lg font-semibold">{formatNumber(ov.metrics.activeUsers15m, '', 0)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Active Business Accounts (15m)</p>
                <p className="text-lg font-semibold">{formatNumber(ov.metrics.activeBusinesses15m, '', 0)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Active Sessions (Tokens)</p>
                <p className="text-lg font-semibold">{formatNumber(ov.metrics.activeSessions, '', 0)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Active WebSockets</p>
                <p className="text-lg font-semibold">{formatNumber(ov.metrics.activeSockets, '', 0)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Socket Adapter</p>
                <div className="mt-1"><StatusBadge status={ov.statuses.socketAdapter} /></div>
              </div>
            </div>
          </div>
        </section>
      )}

      <div role="tablist" aria-label="Monitoring dashboards" className="flex flex-wrap gap-2">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`rounded-lg border px-4 py-2 text-sm ${tab === id ? 'bg-primary text-primary-foreground' : 'bg-card'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {panelQuery.isPending && <p role="status">Loading monitoring…</p>}
      {monitoringDisabled && (
        <div role="status" className="rounded-xl border bg-card p-5 text-sm">
          <p className="font-medium">External monitoring is disabled on this environment.</p>
          <p className="mt-1 text-muted-foreground">Enable MONITORING_ENABLED with Prometheus, Grafana, and Alertmanager credentials to view live telemetry.</p>
        </div>
      )}
      {!monitoringDisabled && (panelQuery.isError || overviewQuery.isError) && panelQuery.isError && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-card p-5">
          <p>Monitoring is unavailable. Check that the monitoring services are running, then retry.</p>
          <button className="mt-3 underline" onClick={refreshAll}>Retry</button>
        </div>
      )}

      {tab === 'system' && ov && (
        <section aria-label="Active alerts and rule evaluation" className="rounded-xl border bg-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold">Alertmanager & Rule Status ({ov.alerts.totalRules} rules)</h2>
              <p className="text-xs text-muted-foreground">
                Active alerts appear below with severity, instance, and activation time. Resolved history clears after Prometheus/Alertmanager retention.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAllRules((v) => !v)}
              className="rounded-lg border px-3 py-1 text-xs font-medium"
            >
              {showAllRules ? `Hide all ${ov.alerts.totalRules} rules` : `Show all ${ov.alerts.totalRules} rules`}
            </button>
          </div>

          {ov.alerts.active.length === 0 ? (
            <p className="text-sm text-emerald-700 dark:text-emerald-300">No active alerts firing.</p>
          ) : (
            <ul className="space-y-2">
              {ov.alerts.active.map((a, idx) => (
                <li key={`${a.name}-${a.instance}-${idx}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <StatusBadge status={a.severity === 'critical' ? 'Critical' : 'Warning'} />
                      <span className="font-semibold">{a.name}</span>
                      {(a.service || a.instance) && (
                        <span className="text-xs text-muted-foreground">
                          {[a.service, a.instance].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">{a.summary}</p>
                  </div>
                  <div className="text-right text-xs text-muted-foreground">
                    <p>Alertmanager: {a.alertmanagerState}</p>
                    {a.activeAt && <p>Since {new Date(a.activeAt).toLocaleTimeString()}</p>}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {showAllRules && (
            <div className="grid gap-2 pt-2 sm:grid-cols-2 lg:grid-cols-3">
              {ov.alerts.rules.map((r) => (
                <div key={r.name} className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs">
                  <span className="truncate font-medium">{r.name}</span>
                  <StatusBadge status={r.state === 'firing' ? (r.severity === 'critical' ? 'Critical' : 'Warning') : 'Healthy'} />
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {!panelQuery.isError && panelQuery.data && (
        <>
          <p className="text-xs text-muted-foreground">
            Updated {new Date(panelQuery.data.updatedAt).toLocaleTimeString()}. Missing or disabled telemetry is labeled explicitly — never shown as zero or healthy. Historical benchmark panels are not live capacity.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {panelQuery.data.panels.map((panel) => {
              const hasPoints = panel.series.some((s) => s.points.length > 0);
              const isRedisDisabledPanel =
                tab === 'redis' &&
                ov?.statuses.redis === 'Disabled' &&
                !hasPoints &&
                !panel.title.includes('Role enabled');
              return (
                <section key={panel.id} className="min-w-0 rounded-xl border bg-card p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="font-semibold">{panel.title}</h2>
                      <p className="text-xs text-muted-foreground">{panel.unit}</p>
                    </div>
                    {!hasPoints && <StatusBadge status={isRedisDisabledPanel ? 'Disabled' : 'No Data'} />}
                  </div>
                  {hasPoints ? (
                    <>
                      <Trend series={panel.series} />
                      <Freshness series={panel.series} />
                      <ul className="mt-3 max-h-36 space-y-1 overflow-auto text-xs">
                        {panel.series.map((s, i) => (
                          <li key={i} className="flex justify-between gap-3">
                            <span className="truncate" style={{ color: colors[i % colors.length] }}>
                              {s.label}
                            </span>
                            <span>
                              {s.points.at(-1)?.value.toLocaleString(undefined, { maximumFractionDigits: 3 }) ?? 'No Data'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p className="py-10 text-center text-sm text-muted-foreground">
                      {isRedisDisabledPanel ? 'Redis disabled in current environment (REDIS_ENABLED=false).' : 'No data available in selected window.'}
                    </p>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
