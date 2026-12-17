# Local monitoring operations

16 December 2026. These commands operate the disposable local Step 10 monitoring project. They do not start the application's production service definitions or deploy anything. Read the [verification report](PHASE12A_STEP10_MONITORING_OBSERVABILITY_REPORT.md) for the incomplete items.

## Step 10B test workspace

`C:/InquiryExperts-TestWorkspace` contains retained timestamped synthetic databases, logs, TEMP/TMP, temporary npm cache, production frontend outputs and browser screenshots. Source, original evidence and private configuration stay on E:. Latest evidence index: `tmp/phase12-step10/step10b-verification-summary.json`. Do not delete retained test evidence as routine cleanup.

The storage runner `scripts/phase12-step10/storage-verification.cjs` executes sequentially with two-second disk sampling, 180-second stage deadlines and C: 8 GiB / E: 2 GiB reserves plus per-stage growth allowances. Modes: default (regressions/builds/types), `--cache-only`, `--extras` (pagination/admin), `--more` (controllers/pools/cached UI), `--sockets`, `--browser`. Do not repeat already successful runs just to reproduce counts. Redis modes require the isolated local cached Redis fixtures.

For a necessary socket rerun, set `STEP10_SYNTHETIC_DBPATH` explicitly to the retained synthetic clone's `mongo` directory inside C:/InquiryExperts-TestWorkspace before invoking `--sockets`. The mode rejects a path outside that workspace and reuses existing E: fixture credentials without regeneration. Never substitute production data. Dedicated test ports must be free before running fixtures.

Admin Vite supports `INQUIRY_TEST_CACHE_DIR` for the isolated browser server; normal behavior is unchanged when unset. The C: `k6` subdirectory is reserved, not proof of a completed k6 stage. Future k6 runs need explicit summary/log paths plus TMP/TEMP directed to C:. Historical benchmark evidence was not moved. The five-client native comparison is a separate Node experiment, not k6 qualification.

Docker storage remains on E:. Temporary output redirection does not redirect Docker layer/volume storage. Read the latest report's per-stage budgets and remaining build/load blockers before starting further verification.

## Start

Use PowerShell with Docker Desktop running:

```powershell
Set-Location -LiteralPath 'E:\Worknai Projects\InquiryExperts'
node monitoring/setup.cjs
node monitoring/generate.cjs
node monitoring/local.cjs validate
node monitoring/local.cjs start
node monitoring/local.cjs status
```

The images must already exist locally. The helper uses `--no-build --pull never --no-deps` and starts only Prometheus, Grafana, Alertmanager and the private collector. Setup needs the retained isolated Step 4 fixture metadata and Step 5 Redis fixture password; it never reads a production database. It generates private local credentials without printing them and pins the existing local collector runtime image ID. It preserves existing password files; it currently rewrites local monitoring environment/configuration defaults when rerun. Review deliberate local configuration edits before running setup again.

At least 600 MiB free workspace disk is required by the lightweight startup helper. This is a minimum refusal guard, not a guarantee that a monitoring session fits. Allow substantially more space for TSDB/WAL, SQLite, Docker logs, builds and application tests. The Step 10 workstation had approximately 0.7 GiB remaining; full builds/load suites were not authorized within that space. Do not prune images, delete fixtures or drop databases as a workaround.

Run host telemetry in a second terminal:

```powershell
Set-Location -LiteralPath 'E:\Worknai Projects\InquiryExperts'
node monitoring/host-agent.cjs
```

Use Ctrl+C to stop it. For a bounded diagnostic session use `node monitoring/host-agent.cjs --duration=120`; `--once` takes one snapshot but cannot produce a meaningful first CPU-rate sample. The agent's Docker Desktop named-pipe access stays on Windows; no Docker socket is mounted into any monitoring container. Only fixed read-only Engine API operations are used. Run it under an account allowed to read the local Docker engine. Do not give an untrusted script access to that engine.

## Open the UIs

| UI | Local URL | Account |
|---|---|---|
| Grafana | http://127.0.0.1:3005 | `MONITORING_GRAFANA_USER` (private config) |
| Prometheus | http://127.0.0.1:9095 | `MONITORING_PROMETHEUS_USER` (private config) |
| Alertmanager | http://127.0.0.1:9096 | `MONITORING_ALERTMANAGER_USER` (private config) |

Retrieve local credentials privately in your editor from `tmp/phase12-step10/private/grafana-password`, `prometheus-password`, and `alertmanager-password` (or `monitoring.env` for service usernames). Do not print, share, commit or screenshot passwords, tokens, private environment files or datasource provisioning files. These paths are git-ignored. Regenerate credentials only as a deliberate local rotation, then regenerate dependent provisioning and restart affected monitoring services. Changing an already initialized Grafana administrator password requires Grafana's password-management procedure; changing its bootstrap file alone is insufficient.

Loopback UI access uses a separate bridge because Docker Desktop did not publish host ports on an exclusively internal network. Backend scrapes and the exporter use the internal monitoring network. None of these UIs is configured for public Internet access or production TLS.

Grafana → Dashboards → InquiryExperts contains seven dashboards. `No data` means unavailable telemetry. It does not mean zero failures, healthy services or zero users. Backend charts are empty in the monitoring-only project. HISTORICAL charts contain explicitly labeled Step 9 native benchmark summaries; they are not live load or current capacity.

## Backend replicas

Both applications implement `/internal/metrics` only when `MONITORING_ENABLED=true` and a dedicated `MONITORING_METRICS_TOKEN` of at least 32 characters is supplied. Missing/wrong authentication returns 404. The Nginx API virtual hosts deny `/internal/` and `/__internal/` entirely. Never publish backend metrics ports as a workaround.

`tmp/phase12-step10/private/host-agent.json` selects a single local Compose project, monitoring network and expected backend counts. File discovery writes direct container IP/port targets to `runtime/targets/backends.json`; stable instance labels are `mobile-backend-1`, etc. Prometheus → Status → Targets should show a separate target for each replica, not one gateway target. A stopped retained container remains a down target while its address is known; a replacement receives the same instance label and updated IP.

The local helper starts only monitoring containers under `inquiryexperts-step10`; it does not automatically monitor an unrelated application project. Actual application scaling under this new monitoring profile has not been verified. On a separately approved staging installation, use the reviewed merged Compose configuration and align the agent project/network/expected counts with that installation. Do not point the included agent at production or change its local MongoDB URI guard.

With expected counts of one mobile and one website replica and no applications running, MissingReplicas alerts are expected. Set desired counts to the actual intended topology when configuring a local/staging environment; do not reduce desired counts to conceal a failed application.

## APIs, MongoDB, Redis and sockets

Use Backend Performance for p50/p95/p99, per-replica throughput, memory, CPU, event-loop lag, GC, 429/503 and normalized slow routes. Histogram quantiles are estimates of observed requests. MongoDB command time is client-driver duration, not server explain statistics. Checkout wait aggregates come from existing CMAP instrumentation; no raw statements or query parameters are exported.

Database Monitoring separates pool data from the guarded local server-status/dbStats snapshot. A stopped fixture correctly reports unavailable. Redis Monitoring separates cache, limiter and socket role availability; server INFO probes have bounded timeouts and no offline queue/reconnect loop. The collector polls the configured private Redis aliases. They are absent in the monitoring-only project, so its unavailable values do not prove a running Redis deployment is broken.

Socket.IO counts authentication, connections, sends, publish errors, throttling and adapter reconnects. A Redis publish result is not a recipient delivery acknowledgement. Persisted chat recovery and full live disconnect/failover verification remain separate checks.

The capacity dashboard's `inquiry_load_*` series are reserved for an instrumented live harness. A live k6-to-textfile writer has not been completed; no synthetic values are supplied to fill these panels. Import prior sanitized results, if wanted, with:

```powershell
node monitoring/import-history.cjs
```

## Alerts and verification

Thresholds are in `monitoring/thresholds.json`; edit them deliberately, run `node monitoring/generate.cjs`, validate the configuration, then reload/restart the affected monitoring services. CPU/memory defaults are 80% warning / 90% critical; disk is below 15% / 5%. Alert `for` durations distinguish sustained conditions from spikes. Load-test acceptance thresholds have not been changed.

Allow at least two minutes after startup for scrape/evaluation and the one-minute downtime conditions before running the local live evidence script:

```powershell
node scripts/phase12-step10/monitoring-live.cjs
```

This script expects the monitoring-only test topology, missing desired backends and the observed critical low-disk condition. It is an evidence check, not a general health command for other installations. Inspect `monitoring-live-results.json` for the exact failed check. `diagnose-alerts.cjs` reads only the local missing-replica rule and matching public telemetry labels.

Prometheus Alerts shows pending/firing conditions. Alertmanager shows routing/grouping; its only receiver is local-only with no email, SMS or webhook integration. Use the matching dashboard, verify collector freshness and desired counts, inspect bounded service logs, and investigate the underlying condition. Do not disable alerts or increase performance thresholds to make a run pass. Synthetic firing/recovery tests are in `monitoring/alerts.test.yml`; real local low-disk delivery was also verified.

Prometheus retention defaults to 3 days / 512 MB; the size setting does not bound every WAL/head/volume byte. Monitor disk. Four services have CPU/RAM limits and Docker log rotation (2 MB × 2 files per service). Grafana's default limit is 512 MiB after its original 320 MiB limit reached 95% usage during dashboard validation. These are local limits, not production sizing.

## Stop safely

Stop the host-agent terminal with Ctrl+C, then:

```powershell
node monitoring/local.cjs stop
node monitoring/local.cjs status
```

This stops only the four Step 10 monitoring services and retains monitoring volumes, private credentials and evidence. It does not delete containers, images, fixture records, indexes or unrelated application services. Do not use `down -v`, Docker prune or MongoDB deletion commands for this step.
