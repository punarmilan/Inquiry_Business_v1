# Phase 12A Step 10 — Monitoring, observability and readiness

**Date:** 16 December 2026, Asia/Calcutta. **Completion verdict: INCOMPLETE. Production readiness: NOT APPROVED.**

## Latest Step 10B verification — C: workspace enabled

This addendum supersedes the earlier skipped-test and storage-blocked native-test status below. Earlier reports, failed diagnostic attempts and benchmark evidence remain preserved. No original application directory, credential, production path or existing benchmark file was relocated.

### Workspace and storage controls

Created `C:/InquiryExperts-TestWorkspace`. Each run has its own timestamped directory with MongoDB files, logs, TEMP/TMP, temporary npm cache, generated build outputs and a reserved k6 output directory. Admin Vite supports an optional `INQUIRY_TEST_CACHE_DIR`; normal cache behavior is unchanged when unset. Native workers continue loading source and private fixture credentials from E:. A stopped synthetic MongoDB fixture was **copied**, not moved, into the C: workspace for existing actor/API/socket tests. All other Mongo integrations used new isolated databases on C:. Original fixture files remain on E:.

The runner checks both drives before each stage, samples them every two seconds during execution, records after measurements and imposes a 180-second stage deadline. Refusal budgets preserve **8 GiB on C:** and **2 GiB on E:**, in addition to each stage's estimated growth. No acceptance threshold was changed. No storage guard fired. These are operating safety floors, not capacity qualifications.

| Storage checkpoint | C: free | E: free |
|---|---:|---:|
| After approved cleanup, before relocated verification | 23.35 GiB | 4.76 GiB |
| Lowest sampled successful test stage | 20.816 GiB | 4.760 GiB |
| Final observed after documentation/checkpoint | 20.782 GiB | 4.760 GiB |

The net C: free-space reduction was approximately 2.57 GiB over the session; retained new fixtures, generated outputs, caches/evidence and ordinary background activity contribute to that change. This is not an exact artifact-allocation measurement. Apparent directory sizes and free-space changes can differ. No additional cleanup was performed. New data/evidence is intentionally retained.

### Per-suite storage assessment and execution

Budgets below are conservative planning allowances, not measured exact peak requirements. Actual before/during/after snapshots are in each run's `results.json`.

| Pending task | Planning allowance above reserves | Classification / actual result |
|---|---|---|
| Application/shared regression | C: 2 GiB; E: 0.1 GiB | Safe after workspace configuration; passed with real Mongo opt-in enabled |
| Admin/public fresh production frontend builds | C: 2 GiB each, sequential; E: 0.2 GiB | Safe after relocation; both Vite production builds passed into C: outputs |
| Mobile/admin/public types; admin config types | C: 1 GiB; E: 0.1 GiB | Safe; all passed, no emitted application builds on E: |
| Formerly skipped Dynamic UI integration | Included in regression Mongo budget | Passed against new C: Mongo database; retained after test |
| Real cache/Redis/Mongo tests | C: 2 GiB; E: 0.1 GiB | Safe with cached Redis image; 16/16 passed |
| Mongo pagination/index/access checks | C: 1 GiB; E: 0.1 GiB | Safe on new C: fixture; 8/8 passed |
| Controller query/access integration | C: 1 GiB; E: 0.1 GiB | Safe on C:; 4/4 passed |
| Mongo pool, timeout, disconnect/restart, drain | C: 3 GiB; E: 0.1 GiB | Safe after redirecting owned fixture directories; 5/5 passed |
| Cached Dynamic UI and HTTP catalogs | C: 1 GiB; E: 0.1 GiB | Safe; 2/2 configuration executions passed |
| Distributed limiter and Socket.IO adapter | C: 1 GiB each; E: 0.25 GiB each | Safe with retained synthetic clone/cached Redis; 8/8 and 5/5 passed |
| Admin JSON and route checks | C: 1 GiB; E: 0.1 GiB | Safe; 5 JSON cases and route command passed |
| Mocked admin Playwright E2E | C: 1 GiB; E: 0.1 GiB | Safe; publication/themes/crop/failure recovery/narrow viewport passed |
| Limited native five-client off/on comparison | C: approximately 1.5 GiB fixture-copy allowance; E: 0.1 GiB | Safe and executed; results below |
| Existing seven dashboards / 22 rules / endpoint security | Existing implementation and verification retained | Prior 12 live checks, screenshots and rule tests remain applicable; not needlessly rerun |
| Fresh backend Docker images | Proposed E: 4 GiB incremental growth budget per isolated build, above 2 GiB reserve | Blocked: only approximately 2.76 GiB above reserve remains; exact build peak not measured |
| Full Docker scaling/monitoring topology and image/DB growth | Proposed E: 8 GiB incremental combined budget, above reserve | Blocked; do not consume required volumes or compact VHDX to force execution |
| Full monitored k6 5/100/250 and conditional 500 stages | C: 0.25 GiB log allowance per stage is plausible, but full topology/gates unavailable | Not executed: full-stack builds/topology remain unverified; live workload telemetry bridge and complete CPU/resource qualification also remain incomplete. This is not a claim that k6 log storage alone is insufficient |

No 750/1,000-VU workload was run. Five native concurrent clients below are not relabeled as a qualifying k6 stage. The stock historical matrix is not invoked because it uses original output/fixture paths and includes larger stages; running it blindly would violate this task's boundaries.

### Read-only Docker/WSL reassessment

Docker Desktop exposes the `docker-desktop` WSL distribution. Disk files remain `E:/DockerData/disk/docker_data.vhdx` (13.159 GiB logical) and `E:/DockerData/main/ext4.vhdx` (0.094 GiB logical). No relocation, compaction, unregister or disk deletion was performed. The read-only post-cleanup snapshot reported 16 images / 7.952 GB, 88 volumes / 3.486 GB and 3.724 GB build cache, of which 1.959 GB was labeled reclaimable. These daemon estimates do not guarantee Windows host allocation recovery. Cached Redis fixture containers were safely started/stopped by their test harnesses; volumes were not deleted.

The backend Dockerfiles use `node:22-alpine`, `npm ci --omit=dev`, vendored package copy and source copy. Image resolution, npm cache and intermediate layers can grow the E: Docker disk; frontend output redirection does not redirect Docker storage. With E: 4.760 GiB and a 2 GiB reserve, usable headroom is **2.760 GiB**. Under the declared 4 GiB incremental single-build budget, additional headroom is **1.240 GiB**; under the 8 GiB full-topology budget it is **5.240 GiB**. These are exact arithmetic deficits for explicit planning budgets, **not measured exact requirements**. Actual peak build/storage requirements remain unknown until safely instrumented. The earlier 20–30 GiB target is a preferred working margin, not a fabricated minimum for every native test.

### Actual current regression results and reconciliation

| Latest successful execution | Cases passed | Failed | Skipped |
|---|---:|---:|---:|
| Mobile backend | 139 | 0 | 0 |
| Website backend, including previously skipped Mongo case | 118 | 0 | 0 |
| Mobile frontend | 107 | 0 | 0 |
| Admin frontend unit/UI | 24 | 0 | 0 |
| Shared lightweight suites | 43 | 0 | 0 |
| Public frontend Vitest | 13 | 0 | 0 |
| Redis/Mongo cache | 16 | 0 | 0 |
| Pagination Mongo/HTTP/index/frontend suite | 8 | 0 | 0 |
| Admin JSON | 5 | 0 | 0 |
| Controller integration | 4 | 0 | 0 |
| Pool/stability | 5 | 0 | 0 |
| Cached Dynamic UI / HTTP catalog | 2 | 0 | 0 |
| Distributed rate limiting | 8 | 0 | 0 |
| Socket.IO adapter | 5 | 0 | 0 |
| **Raw latest case executions** | **497** | **0** | **0** |
| Duplicate deductions | **−5** | | |
| **Unique named/scoped cases** | **492** | **0** | **0** |

Four pagination bounds/frontend-hook cases were already included in the shared suite and were executed again in the full pagination suite. The cached Dynamic UI wrapper reuses the website campaign test's identity under a Redis-enabled configuration; its additional cache assertions passed, but that case is not counted twice as a unique test. Builds, TypeScript, route validation, browser workflow and native request observations are separate checks, not additional unit-test cases.

The previous 443-pass/1-skip snapshot becomes 444 passing cases when the existing Mongo opt-in is executed; subsequent suites and explicit duplicate deductions produce the 492 total. The exact formerly skipped case, `ui-campaign.integration.test.js`, passed with `PHASE8_TEST_MONGO=mongodb://127.0.0.1:27048` and `RETAIN_TEST_DATABASES=true`.

Historical Step 9 reconciliation: saved `tmp/phase12-step5/regression-final/results.json` contains **452** passing case executions. The report's 469 arithmetic adds Step 5B's 2, distributed limiter's 8, socket adapter's 5 and Docker horizontal's 2. The current verification covers those native groups, adds **26 Step 10 cases** (7 metrics, 9 configuration/discovery, 2 real-app metrics, 3 semantic diagnostics, 5 chat recovery), and omits the two Docker horizontal cases. Its comparable scenario-variant execution total is `469 + 26 − 2 = 493`. Deducting the repeated campaign case yields **492 unique cases**. The separate four pagination reruns bring raw latest executions to 497 but do not increase unique coverage. Historical “469 unique” should therefore be read with that wrapper-configuration duplicate caveat; no missing Docker cases are claimed as passed.

Initial distributed/socket attempts failed 5 and 3 cases respectively because this new storage runner inherited the Redis-disabled environment intended for unit suites. The integration worker honors those values. The runner was corrected to explicitly enable cache, limiter and pub/sub roles for those suites. All **unchanged assertions/limits** then passed (8/8 and 5/5). This was a new harness configuration error, not evidence of an application regression. Initial failure logs remain in `step10b-1797398477154`; final successful results are in `step10b-1797398548948`. Failed diagnostic attempts are not silently deleted or mixed with final counts.

### Limited monitoring-disabled / enabled comparison

Used the same copied synthetic Mongo dataset, one real native mobile backend, five authenticated concurrent clients and the same finite workload: 20 alternating runtime/profile GETs per client, with 500 ms think time. Each arm restarted its worker, kept authentication/process-local limiting active and made 100 application requests. Cache/distributed Redis/pubsub roles were disabled in both arms; the enabled arm additionally performed four authenticated metrics scrapes. No financial mutation or production request was made.

| Observation | Monitoring disabled | Monitoring enabled |
|---|---:|---:|
| Application HTTP 200 | 100/100 | 100/100 |
| Semantic / actor-contract failures | 0 | 0 |
| Client p95 | 68.46 ms | 39.98 ms |
| Successful requests/sec, including fixed think time | 9.196 | 9.409 |

This single sequential pair is subject to warm-up/order/scheduling effects. **It does not prove negative overhead or a capacity improvement.** It measures a limited native instrumentation comparison, not the cost of the full Prometheus/Grafana/collector stack. It is not a production user-capacity estimate or a qualifying k6 5-VU/100/250/500 result. Complete paired workload overhead, independent CPU attribution and progressive full-topology qualification remain outstanding. Evidence: `C:/InquiryExperts-TestWorkspace/paired-smoke-1797398155437/results.json`.

### Evidence, changes and remaining verdict

Machine-readable index: `tmp/phase12-step10/step10b-verification-summary.json`. It identifies every successful C: run, latest stage, storage samples, logs, counts and deductions. New primary runs are `step10b-1797397934270` (regressions/builds), `step10b-1797398086046` (cache), `step10b-1797398248671` (pagination/admin), `step10b-1797398360353` (controllers/pools/cached UI), `step10b-1797398548948` (distributed/socket), and `step10b-1797398610309` (browser). New outputs remain on C:; old evidence remains on E:.

New/modified harness files: `scripts/phase12-step10/storage-verification.cjs`, `paired-native-smoke.cjs`, `summarize-storage-results.cjs`, `regression.cjs`; optional output-path support in `scripts/phase12-step5/cache.test.cjs`, `catalog-http.test.cjs`, `cached-dynamic-ui.test.cjs`; optional output/dbpath/existing-config support in `scripts/phase12-step7/distributed-rate-limit.test.cjs` and `scripts/phase12-step9/socket-adapter.test.cjs`; optional test Vite cache in `website/admin-frontend/vite.config.ts`. No test assertion, business rule or performance acceptance threshold was weakened.

Socket adapter tests now provide fresh native cross-instance authorization, persistence, duplicate checking, rate-limit/outage and recovery evidence in their tested scenarios. Mobile helper tests still do not replace a physical-device reconnect/catch-up drill. Seven Grafana screenshots, 22 configured rules, three synthetic alert firing/recovery scenarios and 12 prior live monitoring checks remain the previously verified evidence; they were not needlessly restarted or relabeled as newly executed checks.

**Final Step 10 verdict remains INCOMPLETE.** The safe native test/storage blocker has been substantially resolved, including the skipped test and fresh frontend builds. Remaining work includes fresh backend/container builds and actual Docker discovery/scaling continuity, complete monitored k6 progression/paired overhead/resource gates, the unfinished live workload telemetry bridge, complete native CPU attribution and physical-device recovery. All critical authentication, wallet, credential-default, TLS, backup/restore and production security blockers in the register remain open. No production deployment or next phase was initiated.

---

The sections below retain the earlier Step 10 and cleanup checkpoints. Their older test counts/skips and native-test blockers are superseded by the addendum above.

## 1. Executive summary and execution boundary

### Step 10B approved cleanup update

Approved A+B+C cleanup was executed on 16 December 2026. Only the four audited generated build directories were removed, eligible Docker build cache older than 24 hours was reclaimed, and the explicitly approved local npm cache was cleaned. No image/container/volume/database cleanup, personal-file operation, project relocation or dependency installation/removal was performed.

| Cleanup | C: before → after (GiB free) | E: before → after (GiB free) | Actual outcome |
|---|---|---|---|
| A: four generated build directories | approximately 13.24 → 13.24 | approximately 0.703 → 4.761 | About 4.06 GiB host space recovered; per-directory byte snapshots retained |
| B: eligible unused build cache, older than 24 h | approximately 13.24 → 13.24 | approximately 4.761 → 4.761 | Docker reported 298.2 MB reclaimed internally; no material host-space recovery |
| C: npm download cache | approximately 13.24 → 23.35 | approximately 4.761 → 4.761 | About 10.11 GiB actual C: free-space gain; apparent cache size was larger than allocated recovery |

Evidence: `tmp/phase12-step10/approved-cleanup-A.json`, `cleanup-B-before.json`, `cleanup-B-after.json`, `cleanup-B-docker.txt`, `cleanup-C-before.json`, `cleanup-C-after.json`, `cleanup-C-npm.txt`. A first sandboxed removal attempt encountered an access denial; the successful authorized retry revalidated the exact paths and recorded per-directory before/after snapshots. No machine execution policy was changed.

Relocation evaluation: `C:/InquiryExperts-TestWorkspace` does not currently exist. C: now has 23.35 GiB free, enough to consider hosting the approximately 1.75 GiB retained synthetic Mongo fixtures, new fixture databases and generated outputs, with space rechecked before each operation. Existing benchmark evidence should remain at its current paths; copies or a configurable output root are preferable to moving evidence and breaking harness references. No original fixture was moved or deleted, and no production path was changed. The current harnesses contain fixed workspace-relative fixture paths, so relocation is not transparent.

Docker remains in `E:/DockerData/disk/docker_data.vhdx` (13.159 GiB logical file length). E: has only 4.76 GiB free, below the requested 20–30 GB working-space target: approximately **15.24 GiB additional E: headroom** is needed to reach 20 GiB, or **25.24 GiB** to reach 30 GiB. Moving the whole Docker disk to C: could consume much of C:'s recovered headroom; logical length is not a reliable migration-space requirement. Do not manually move/delete that virtual disk or compact it without a separately reviewed procedure. An approved larger external working drive or additional approved space on E: remains the safer route for the full build/integration/load battery.

Heavy testing remains stopped at this storage gate. No new passing build, skipped-test execution, regression, overhead or load result is claimed from cleanup. The existing 443-pass/1-skip result and historical 469 baseline remain unchanged; their pending fresh reconciliation is still outstanding. Step 10 remains INCOMPLETE. The original verification below is retained as historical evidence of this implementation.

Implemented protected shared Prometheus instrumentation in both backends, a local monitoring Compose profile, seven provisioned Grafana dashboards, 22 alert rules, a Windows/Docker collector, sanitized historical benchmark import, reconnect history recovery and bounded semantic diagnostics. Verified the actual local monitoring services, dashboard provisioning, authentication, query syntax, local alert delivery and lightweight regressions.

**443 unique automated test cases passed, 0 failed, 1 existing MongoDB integration case skipped** across the executed application/shared suites. Separately, 12 live monitoring checks passed, three synthetic alert scenarios passed firing and recovery assertions, seven actual Grafana screenshots were captured with zero browser page errors, and configuration/type checks passed. These different verification categories are not added together to inflate the unit/integration test count.

Fresh backend image builds, complete database/Redis/Socket.IO/Docker regressions, application E2E, progressive application load tests and monitoring-on/off overhead measurements remain blocked or unverified. The user explicitly selected **available-space checks and reporting blocked items** instead of freeing more disk. Available disk was about 837 MiB at the resumed checkpoint and about 708 MiB during verification. Pulling the approved monitoring images had already consumed most remaining space. No existing images, databases, records or indexes were deleted to make room.

No production database was contacted, no application deployment was started, no real payment was executed, and no external notification was sent. The security assessment was read-only; the critical financial/authentication findings below were documented without changing those business flows. Existing dirty workspace changes were preserved.

## 2. Previous evidence reviewed

Reviewed the existing Step 5, 5B, 7 and 9 implementations and reports:

- `docs/PHASE12A_STEP5_FINAL_SCALABILITY_REPORT.md`
- `docs/PHASE12A_STEP5B_SUSTAINED_LOAD_OPTIMIZATION_REPORT.md`
- `docs/PHASE12A_STEP7_DISTRIBUTED_RATE_LIMITING_REPORT.md`
- `docs/PHASE12A_STEP9_HORIZONTAL_SCALING_REPORT.md`

The Step 9 report's 469-test claim is historical. Its arithmetic is 462 regression cases + 5 socket cases + 2 Docker cases; the additional six configuration/session reruns must not be counted again. Current test counts below reflect only cases executed now, including new cases. Retained snapshot-comparison tests validate retained contracts; they are not fresh database performance runs.

## 3. Implemented architecture

```text
Mobile / website Express app, monitoring opt-in
  ├─ bounded normalized HTTP counters + duration histograms
  ├─ process / GC / event-loop metrics
  ├─ existing MongoDB CMAP / readiness + driver command timings
  └─ cache / limiter / socket providers (curated numeric fields)
       ↓ dedicated Bearer auth, /internal/metrics
Prometheus ← file-SD direct replica IP:5000 or IP:5001
       ↑ never a load-balanced backend metrics target
       ↑ private collector :9400, dedicated Bearer auth
Windows host agent → atomic textfiles + replica discovery
  ├─ Windows CPU / RAM / workspace disk
  ├─ read-only Docker Desktop named-pipe API, project-scoped
  ├─ container CPU / memory / limits / health / restart counters
  ├─ bounded Nginx upstream log parsing
  └─ guarded local synthetic MongoDB serverStatus / dbStats
Private collector → Docker VM CPU / RAM / filesystem
                  → bounded Redis INFO / Nginx stub-status probes
Prometheus → local-only Alertmanager
Grafana → authenticated Prometheus datasource + 7 file dashboards
```

Monitoring traffic uses an internal network. Only authenticated UIs are bound to host loopback on a separate access bridge. Docker Desktop did not publish the UI ports when attached exclusively to an internal network; the separate bridge corrected that verified local incompatibility. The exporter has no published port, Docker socket mount or privileged mode.

**Verification scope:** actual discovery/telemetry covered the four monitoring containers. One/two/three mobile plus two website targets and restart address changes are verified with controlled discovery snapshots, not a fresh real application scaling run. The monitoring-only local project had zero running backend replicas; charts correctly show unavailable application telemetry and MissingReplicas alerts fire for the configured desired counts.

## 4. Technology and resource configuration

| Component | Actual configuration / evidence |
|---|---|
| Prometheus JS client | `@prometheus-io/client` **0.16.1**, exact backend locks; canonical implementation in `packages/cache-core/observability.cjs` |
| Shared telemetry distribution | Existing `@inquiryexperts/cache-core` vendored package, identical installed copies verified in both backends |
| Prometheus | **3.17.0**, SHA-256 pinned image; 10 s scrape, 15 s evaluation, file discovery refresh 5 s |
| Grafana | **13.4.0**, SHA-256 pinned image, provisioned authenticated datasource, anonymous access disabled |
| Alertmanager | **0.35.1**, SHA-256 pinned image, local-only empty receiver |
| Collector runtime | Existing cached Step 9 mobile image's immutable local image ID; observed Node **22.24.0**; fresh collector/backend image builds not verified |
| Local native verification | Node **24.14.0**; existing installed TypeScript/Playwright/Vitest dependencies |
| Retention / storage | Prometheus 3 d / 512 MB defaults, 16 MB WAL segments, three persistent monitoring volumes |
| Limits | Prometheus 256 MiB / 0.5 CPU; Grafana default 512 MiB / 0.5 CPU; Alertmanager 96 MiB / 0.25 CPU; collector 128 MiB / 0.25 CPU |
| Logs | Four monitoring services: Docker json-file rotation, 2 MB × 2 files per service |
| MongoDB / Redis | Existing client instrumentation/protocols reused; no new database/queue service installed |

Image references/digests and resource settings are in `docker-compose.monitoring.yml`; actual dependency versions are in both backend `package-lock.json` files. The maintained Prometheus client replaced an initial deprecated-client installation during development; the final manifests use only the maintained package. No Redis/BullMQ/RabbitMQ/Kubernetes infrastructure was introduced in this step.

## 5. Metrics implementation and limits

`packages/cache-core/observability.cjs` owns HTTP totals/status, 4xx/5xx, active/aborted requests, response-time buckets, MongoDB command buckets/slow counts, pool metrics, readiness, curated cache counters, rate-limit decisions and socket counters. Official client process metrics provide CPU, RSS, heap, GC, event-loop and uptime-related process values. Dashboard p50/p95/p99 values use histogram quantiles, not fabricated percentiles.

Route templates and allowed prefixes replace raw URLs; customer IDs, query values, request bodies and tokens are excluded. Route keys are capped at 128, detailed method/route/status keys at 2,048 before overflow aggregation; HTTP method/status, DB operation, socket event/outcome and limiter-policy dimensions are bounded. Mongo timing events never export commands, collection names, documents or error messages. Scrapes are excluded from HTTP request totals and concurrent scrapes coalesce.

Metrics are opt-in. Enabled monitoring requires a dedicated token of at least 32 characters. Authentication uses constant-length digest comparison; unauthorized access returns 404 and responses use `no-store`. Canonical DB provider access correctly reads nested `.pool` values. This avoids Step 9 load-report sampling's old top-level pool-field mismatch, which had reported zeros; old measurements are not repaired or reinterpreted as real pool usage.

Mongo command duration is client-side driver duration, not server execution-only explain output. Slow-command counters are observations, not a profiler or query-plan audit. Database server-status collection is guarded to the retained isolated local fixture; the fixture was stopped, so no healthy-database integration claim is made. Redis probes use finite connect/command deadlines, no offline queue and no indefinite reconnect retry. Redis/gateway fixture services were absent from this monitoring-only project; their unavailable samples are truthful.

## 6. Grafana dashboards and actual screenshots

Seven dashboards are provisioned from `monitoring/grafana/dashboards/`; all panel titles were compared with their current source definitions through Grafana's API. Every panel's PromQL was accepted by live Prometheus. Neutral `No data` display prevents absent telemetry from appearing healthy. Current infrastructure samples and imported historical numbers are explicitly distinguished.

| Dashboard | Content | Actual screenshot |
|---|---|---|
| System | Readiness/replicas, traffic, alerts, Windows and VM resources | [system.png](../artifacts/phase12-step10/system.png) |
| Backend | Per-replica throughput/CPU/RSS/heap, latency, GC/event loop, 429/503 | [backend.png](../artifacts/phase12-step10/backend.png) |
| Database | Pools, driver timings, waits/timeouts, local DB storage/availability | [database.png](../artifacts/phase12-step10/database.png) |
| Redis | Role availability, hits/misses, latency, memory, evictions, fallbacks/limits | [redis.png](../artifacts/phase12-step10/redis.png) |
| Docker / Nginx | Container resources/health/restarts, upstream distribution/failures, disk | [docker.png](../artifacts/phase12-step10/docker.png) |
| Socket.IO | Connections/auth/send/publish errors/throttling, adapter reconnects | [socket.png](../artifacts/phase12-step10/socket.png) |
| Load / capacity | Reserved live workload series; separately labeled historical runs | [capacity.png](../artifacts/phase12-step10/capacity.png) |

These are screenshots of the real local Grafana instance, not mockups. Application/healthy DB/Redis/socket panels are empty where prerequisites were not running. Viewport captures show the visible part of each dashboard; dashboards may have additional panels below the captured viewport. Screenshot manifest: `tmp/phase12-step10/dashboard-screenshots.json`; browser page errors: **0**.

`monitoring/import-history.cjs` imports 17 bounded, sanitized Step 9 summaries. It exports only run/source labels and numerical RPS/p95/reported-qualification fields. Historical qualification flags reproduce the old report, not a new independent approval. The live `inquiry_load_*` input bridge is **not implemented/verified**; no fake VU/probe series were created to fill missing panels.

## 7. Alerts and monitoring security verification

`monitoring/thresholds.json` is validated and used by `monitoring/generate.cjs`. Warning/critical CPU and memory defaults are 80%/90%; disk warning/critical defaults are below 15%/5%. Latency defaults to 0.5 s p95, 5xx and rejection ratios to 1%, pool utilization to 90%. Sustained `for` periods range from 30 s through 10 min depending on condition. These alert settings do not alter existing k6 acceptance criteria.

The 22 rules cover backend/database/Redis availability, sustained CPU/memory, memory growth, host disk, API latency/errors, pool saturation, rate rejections, socket instability/adapter availability, missing replicas, stale/down telemetry and container memory. Rate rejection alerts explicitly require investigation: aggregate HTTP 429 data cannot identify legitimate versus abusive clients.

Verified:

- Final `promtool check config`: valid config, **22 rules**.
- `amtool check-config`: valid local-only receiver/routing.
- Three deterministic alert scenarios: backend down, low disk, Redis down; each fired and subsequently resolved using synthetic samples. This is six assertions across three scenarios, not six live outages.
- Actual workstation low-disk critical alert reached local Alertmanager.
- Missing desired mobile and website replicas each produced a firing alert with zero discovered backend targets.
- Prometheus/Alertmanager APIs denied anonymous access with 401; Grafana dashboard API denied anonymous access with 401.
- Private exporter denied missing/wrong tokens with 404; authorized output contained curated metrics and excluded its credential.
- Both real Express apps denied unauthenticated metrics and retained 401 authentication / 503 disconnected-readiness behavior with monitoring enabled.
- Nginx syntax check passed; two API host blocks explicitly deny each internal prefix. This was syntax/static verification, not a fresh full gateway/application deployment test.
- Private credential/environment files are git-ignored. No production credential values are reproduced in this report.

An initial BusyBox wget health-check option was unsupported and included the disposable local password in its failure diagnostic. Health checks now use a supported header and suppress diagnostic output; the local monitoring credential was rotated and dependent provisioning recreated. No production credential was involved. Early missing-replica checks ran before the sustained alert window completed; the final unchanged assertions passed after evaluation. Final evidence: `monitoring-live-results.json`, `monitoring-live-checks.txt`, `promtool-config.txt`, `promtool-alert-tests.txt` under `tmp/phase12-step10/`.

## 8. Performance comparison and monitoring overhead

**No equivalent application benchmark with monitoring enabled and disabled was executed. No overhead percentage or new capacity result is available.** A monitoring-container resource snapshot is not application overhead, concurrent-user capacity or a load qualification.

| Measurement | Historical Step 9 | Current Step 10 |
|---|---|---|
| Gradual 500 VU | Reported 71.26 successful RPS, core p95 40.57 ms; qualified for that historical ramp | Not run |
| Constant-arrival run | Reported 60.53 successful RPS, core p95 134.28 ms | Not run |
| 500-VU soak | 34.71 RPS, semantic rate 0.00038, historical qualification false | Not run |
| 250-VU soak | 10.4 RPS, 92/106 socket probes, 2 disconnects, historical qualification false | Not run |
| 5-VU smoke / 100 / 250 VU with monitoring | No equivalent monitored baseline in this step | Blocked pending safe application/database test environment |
| 500-VU monitored run | Conditional on qualifying earlier stages | Not eligible; preceding stages unverified |
| 750 / 1,000 VU | Workstation saturation previously reported | Not attempted |
| On/off latency/RPS/CPU/RAM/DB/Redis/rejection overhead | No equivalent paired samples | Not measured |

Historical source: `tmp/phase12-step9/load-results.json`, curated import in `tmp/phase12-step10/historical-import.json`. Different historical stages must not be presented as a before/after monitoring comparison.

One actual monitoring-only Docker snapshot (`monitoring-resources.jsonl`) showed Prometheus 50.47 MiB, Grafana 305.2 MiB, Alertmanager 13.7 MiB and collector 94 MiB, with CPU samples 2.65%, 3.51%, 2.31% and 0.02% respectively (Docker convention: percentage of a core). Grafana had reached **95.36% of its initial 320 MiB limit**, so its local default was increased to 512 MiB and container memory alerts added. That snapshot predates the limit adjustment; it is not a peak, capacity plan or new after-change measurement.

## 9. Semantic error investigation

Historical source `workload-step9.js` recorded a single aggregate semantic rate without endpoint/reason tags or retained raw failure diagnostics. The 500-VU soak's reported **0.038%** therefore cannot reliably be attributed to exact endpoints, cache consistency or concurrent conflicts. The report's rounded 0.04% is consistent with that stored rate; no incident count is reconstructed from a rounded metric.

The validator checks `success`, profile actor identity, offer owner isolation, runtime `enabled`, and conditional-runtime status. A valid HTTP 200 native/degraded runtime fallback with `enabled:false` is deliberately still a semantic failure for this workload. A changed runtime ETag returning 200 could violate its existing strict conditional-status expectation; that remains a hypothesis, not a proven old incident.

Added bounded endpoint/reason tags and at most three sanitized warning records per VU, recording no body, token, user ID or URL parameters. Malformed JSON now records a semantic failure rather than escaping the validator unclassified. Three new regression cases verify disabled-runtime behavior, invalid-JSON redaction, bounded output/all-failure counting and **unchanged** original thresholds. These reproduce validator behavior with controlled inputs, not the historical production-like incident. Real cache/concurrency reproduction remains open.

## 10. WebSocket stability investigation

The retained 250-VU soak had 106 sent / 92 observed cross-replica probes, no send-ack errors, and two disconnects. A send acknowledgement is not recipient receipt. The Step 9 probe joined its chat room once; after reconnection a new server socket does not retain that room. The mobile chat screen had the same one-time join pattern. This is a concrete recovery defect, but retained evidence cannot prove it accounts for all 14 historical misses.

Changes:

- Mobile `ChatThreadScreen.tsx` rejoins on every connect. It captures the old-message overlap boundary before rejoining, preventing a fresh broadcast from prematurely terminating catch-up.
- After a successful reconnect join, it fetches authorized cursor history in pages of 20 until overlap/end, deduplicates by `_id`, cancels stale/unmounted work and merges with current messages.
- Recovery is bounded to 50 pages; repeated/missing cursors and over-budget recovery surface an error. It does not silently claim complete recovery.
- The soak probe rejoins after connect, records rejoin failures and counts duplicate probe receipts separately instead of inflating successful receipt totals.
- Existing server/socket authorization and business rules are preserved. Socket metric publishing/error instrumentation is observational only.

Five helper tests verify catch-up, duplicate removal, cancellation, broken cursors, finite budget and empty-local-history behavior. Mobile type checking passed. Server persistence remains authoritative (`mobile/backend/src/services/chatService.js`, `controllers/chatController.js`), and the Redis adapter provides no durable broadcast replay. **A current real MongoDB/Redis multi-replica reconnect/disconnect/Nginx failover drill was not run. No claim of zero lost/duplicated chat messages is made.** Ack-loss retries still require an application-level idempotency design before exactly-once claims.

## 11. CPU saturation attribution

Current instrumentation distinguishes Windows host, Docker VM, individual Docker containers and backend process CPU metrics. Docker counters use successive samples; the first too-short Windows CPU interval is omitted instead of publishing a meaningless zero. The collector was exercised against actual monitoring containers. A Windows CLI child-process timeout was diagnosed and replaced by bounded read-only Docker Desktop named-pipe API access; no engine socket is mounted into a container.

Previous native workload results cannot retroactively separate MongoDB, Redis, Nginx, Docker overhead and k6 CPU reliably. No dedicated native MongoDB/k6 per-PID attribution was completed in this step. Unexplained host CPU cannot be assigned to Node or converted into user capacity. Use independent load-generation and staging hosts for the missing measurements; do not force 750/1,000 VU on this workstation.

## 12. Current regression results

| Suite | Cases | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Mobile backend, 15 files | 139 | 139 | 0 | 0 |
| Website backend, 16 files | 118 | 117 | 0 | 1 |
| Mobile frontend, 10 files | 107 | 107 | 0 | 0 |
| Admin frontend Dynamic UI | 24 | 24 | 0 | 0 |
| Shared lightweight suites, 11 files | 43 | 43 | 0 | 0 |
| Public website Vitest | 13 | 13 | 0 | 0 |
| **Unique executed cases** | **444** | **443** | **0** | **1** |

Node aggregate evidence: `tmp/phase12-step10/regression-results.json` and per-suite TAP logs. Public website evidence: `public-frontend-tests.txt`. Shared cases include prior pagination/transport/retained-contract tests and new metrics, real-app metrics, discovery/configuration and semantic-diagnostics cases. The five new recovery tests are already included in mobile frontend totals; new monitoring tests are already included in shared totals. Repeated diagnostic/verification runs are counted once.

The skipped case is exactly `website/backend/tests/ui-campaign.integration.test.js`: “isolated MongoDB: Admin login → publish all screens → campaign → mobile store → expiry”. Its existing opt-in prerequisite `PHASE8_TEST_MONGO` was absent. Enabling it creates a new database and writes indexes/documents; with the available disk, that integration prerequisite was not safely started. No assertion or skip condition was changed.

Additional verification, separate from case totals:

- Mobile, admin and public frontend TypeScript checks: exit 0, no errors.
- Final Prometheus config/rules, Alertmanager config, merged Compose and Nginx syntax: passed.
- 12 actual local monitoring checks: passed; private collector auth/redaction check: passed.
- Three promtool firing/recovery scenarios: passed.
- Playwright capture of seven actual Grafana dashboards: passed, zero page errors. This is not application Playwright E2E.
- Modified JavaScript syntax checks: passed.

Initial development checks exposed a missing factory default argument and an over-broad test substring matching `invalidations`; both were corrected. The new mobile app smoke fixture initially exceeded its five-second module-startup deadline under resource pressure; the bounded fixture startup budget was increased with duration reporting, retaining every auth/readiness/metrics assertion and all workload acceptance thresholds. Final real-app smoke tests passed. No application defect is asserted from that startup timeout alone.

**Not run now:** real-Mongo pagination/index migration/large-data suites, DB stop/restart pooling suites, full live cache consistency/outage suites, distributed limiter/socket adapter suites, Docker horizontal scaling, application Playwright E2E and fresh production builds. These are blocked/unverified, not additional artificial test skips or passes. Existing Razorpay tests use mocks; no financial gateway was exercised.

## 13. Read-only security blocker register

| ID / severity / priority | Actual source evidence | Finding and required next action |
|---|---|---|
| S1 **Critical / P0** | `mobile/backend/src/controllers/authController.js` `generateOtp`, `sendOtp` (around lines 14, 162–176) | OTP uses `Math.random`, delivery remains TODO and the API returns the OTP without a production-only exclusion. Replace with cryptographic generation/real delivery and remove response disclosure before release. |
| S2 **Critical / P0** | `mobile/backend/src/controllers/userController.js` `addMoney` (around 230); `routes/userRoutes.js` wallet routes | A wallet-approved authenticated user can credit their own balance using a request amount without a captured-payment check. Rate limiting/approval is not settlement verification. Require server-verified funding and an idempotent ledger. |
| S3 **Critical / P0** | `docker-compose.yml` backend environment definitions; both `src/config/env.js` | Committed fallback MongoDB credential-bearing URI and fixed JWT fallback strings remain. Values are intentionally omitted here. Remove defaults, rotate any potentially exposed credentials and audit history; enforce dedicated injected secrets. No rotation against production performed. |
| S4 **High / P0** | `userController.js` `requestWithdrawal`; `website/backend/src/controllers/walletTransactionController.js` `rejectWithdrawal` | Read/modify/save wallet debit and rejection refund are separate non-transactional operations; concurrent rejection can refund more than once and failures can split ledger/balance state. Add atomic claims, financial idempotency and transaction/reconciliation tests. |
| S5 **High / P0** | `authController.js` `verifyOtp`, `refresh`; `utils/tokens.js`; `models/RefreshToken.js` | OTP attempt/consume and refresh revoke/reissue use read/save sequences; concurrent replay prevention is not atomic. Refresh JWTs have no random `jti`, so issuance for the same actor within one second can collide with the unique token hash. Review atomic consumption, session families/reuse detection and unique issuance. Concurrency impact is source-identified, not newly load-proven. |
| S6 **High / P0** | `authController.js` `oauthRegister` (comments/phone assignment around 100–130) | OAuth proves email/provider identity but accepts an unverified supplied phone. Require phone ownership verification before claiming/linking that identifier. |
| S7 **High / P0** | `nginx/nginx.conf`; `docker-compose.yml`; `.github/workflows/deploy.yml` | Repository gateway configuration is HTTP, with no verified TLS termination/certificate renewal. An external TLS terminator may exist, but was not accessed/verified. Require reviewed HTTPS, trusted proxy/firewall tests and public-host validation in staging. |
| S8 **High / P0** | `docker-compose.yml` Redis profiles/environment; `packages/cache-core/index.cjs`; limiter/socket configs | Production Redis/cache/limiter/socket role enablement defaults can remain disabled. Multi-replica guarantees require explicit enabled, isolated security Redis and tested credentials/TLS/network policy. No running production configuration was inspected. |
| S9 **High / P1** | `mobile/backend/src/app.js` CORS; root Compose CORS setting | Mobile backend permits wildcard origin by default. CORS is not authentication, but browser-facing production access needs explicit reviewed origins and credential policy. |
| S10 **High / P1** | `website/backend/src/routes/walletTransactionRoutes.js`; `middleware/auth.js` | Financial approval/rejection routes use general active-admin authentication without a financial-specific role/dual-approval boundary. Define least privilege and auditable authorization. |
| S11 **High / P0** | `mobile/backend/src/services/razorpayService.js`; `app.js`; root Compose and deploy workflow | Signed raw-body webhook verification is implemented, but `RAZORPAY_WEBHOOK_SECRET` is not injected by the checked Compose/workflow configuration. Missing secret fails signature verification; end-to-end production delivery/settlement is unverified. Provision separately before payments. |
| S12 **High / P1** | `services/paymentSettlementService.js`, `models/Payment.js`, `models/Subscription.js` | Server fetch/capture, order/amount/currency checks, atomic payment claims and subscription uniqueness exist. Cross-document activation/cancellation consistency and active index presence still require real replica-set/concurrency/crash tests. Wallet funding remains a separate unsafe flow. |
| S13 **High / P0** | `docker-compose.yml` Mongo service/volume; `.github/workflows/deploy.yml`; readiness evidence below | No verified encrypted off-host backup, restoration drill, RPO/RTO, database failover or disaster-recovery process. Persistent volume alone is not backup. |
| S14 **Medium / P1** | `monitoring/host-agent.cjs`, `setup.cjs`, `docker-compose.monitoring.yml` | Host agent needs Docker engine read access, which is powerful even though this code only calls read APIs. Local secret files rely on workspace OS permissions. Harden service account/ACLs/secret management and production TLS before moving monitoring off loopback. |
| S15 **Medium / P1** | `mobile/backend/src/config/redisSocket.js`, `mobile/frontend/src/services/socket.ts`, chat send/recovery | Adapter reconnects in the background, publish has no recipient delivery guarantee, and send retries lack a durable client idempotency key. Current recovery is bounded and unit-verified only. Perform real outage drills and define delivery semantics. |
| S16 **Low / P2** | Monitoring public files + evidence manifests | Local health/version metadata is accessible only at the configured local boundary; source/evidence access still needs normal repository/host controls. Monitoring is not an audit-log retention service. |

Existing positive controls include bcrypt password verification, inactive/blocked-user checks, JWT type/expiry checks, hashed refresh-token storage/TTL schema, raw-body HMAC webhook validation, captured-payment checks, protected admin routes, bounded lists and production environment checks. Relevant files: both `middleware/auth.js`, mobile `utils/tokens.js`, `models/RefreshToken.js`, `services/razorpayService.js`, `services/paymentSettlementService.js`, and both `config/env.js`. These controls do not negate the critical issues. No penetration test, production secret audit or real payment was performed.

## 14. Backup, recovery and staging readiness

| Area | Current evidence / status | Required before release |
|---|---|---|
| Mongo backup/restore | Root `mongo-data` volume exists in Compose; no executed backup/restore evidence located | Encrypted off-host backups, retention, restore drill on isolated environment, RPO/RTO and ownership |
| Redis recovery | Cache is rebuildable; rate-limit Redis uses noeviction; root Compose disables Redis persistence | Explicit failure/recovery policy for security counters and socket delivery; test restart/HA semantics |
| Monitoring persistence | Three local persistent volumes; retention/log/resource bounds configured | Backup provisioning and Grafana state, capacity budgets and tested recovery; no restore drill claimed |
| Application rollback | Workflow uses image SHA tags and force recreation; no verified automated prior-image/database rollback | Document immutable release rollback, health/readiness gates, schema compatibility and rehearsal |
| Dynamic UI rollback | Existing implementation/unit regressions retained | Fresh real-Mongo publish/campaign/rollback drill remains skipped here |
| TLS / VPS / firewall | Repository config inspected only; no server contacted | Separate staging and production reviews; certificate/renewal, OS hardening and private DB/Redis boundaries |
| Android | Mobile type checks and recovery helper tests passed | Physical-device reconnect/foreground/background/USB/network-switch testing not performed in this step |
| Staging/load generator | No dedicated environment provisioned | Independent load host, production-parity Mongo version/replica set, synthetic users and telemetry attribution |

Recommended **starting staging configuration to validate, not a capacity promise:** dedicated Linux application host with 4–8 vCPU / 8–16 GiB RAM, separate appropriately sized MongoDB replica set/storage, private Redis roles, and an independent 2–4 vCPU load generator. Allocate monitoring storage/retention separately. Measure actual utilization and adjust; these are proposed test resources, not purchased/provisioned infrastructure or proof of supported users.

## 15. Modified / created file inventory

This inventory covers this Step 10 work, not every pre-existing dirty file in the workspace.

- Shared package: `packages/cache-core/observability.cjs` (new); `packages/cache-core/package.json`; both `mobile/backend/vendor/inquiryexperts-cache-core-1.0.0.tgz` and `website/backend/vendor/inquiryexperts-cache-core-1.0.0.tgz` refreshed.
- Backend dependencies: `mobile/backend/package.json`, `mobile/backend/package-lock.json`, `website/backend/package.json`, `website/backend/package-lock.json`.
- Both backend trees: `src/config/observability.js` (new), `src/app.js`, `src/config/db.js`, `src/server.js`.
- Mobile sockets: `mobile/backend/src/socket/index.js`, `mobile/backend/src/config/redisSocket.js`.
- Mobile recovery: `mobile/frontend/src/screens/profile/ChatThreadScreen.tsx`, new `mobile/frontend/src/utils/chatRecovery.ts`, new `mobile/frontend/tests/chat-recovery.test.cjs`.
- Gateway/profile: `nginx/nginx.conf`, new `docker-compose.monitoring.yml`.
- Monitoring source: `monitoring/setup.cjs`, `local.cjs`, `generate.cjs`, `discovery.cjs`, `host-agent.cjs`, `collector-server.cjs`, `import-history.cjs`.
- Monitoring configuration: `monitoring/prometheus.yml`, `alerts.yml`, `alerts.test.yml`, `alertmanager.yml`, `thresholds.json`, `grafana/provider.yml` and the seven dashboard JSON files `system`, `backend`, `database`, `redis`, `docker`, `socket`, `capacity`.
- Historical harness diagnostics: `scripts/phase12-step9/workload-step9.js`, `scripts/phase12-step9/load.cjs`. Original acceptance thresholds retained.
- New verification tools: `scripts/phase12-step10/observability.test.cjs`, `config.test.cjs`, `app-worker.cjs`, `app-metrics.test.cjs`, `semantic-diagnostics.test.cjs`, `regression.cjs`, `monitoring-live.cjs`, `diagnose-alerts.cjs`, `screenshots.cjs`.
- Documentation: this report and `docs/PHASE12A_STEP10_MONITORING_OPERATIONS.md`.
- Evidence: seven PNG files under `artifacts/phase12-step10/`; public logs/summary JSON/textfiles/checkpoint under `tmp/phase12-step10/`; ignored local secrets/provisioning under its `private/` directory. Never publish the latter.

## 16. Remaining work and final verdict

1. Free sufficient disk or use dedicated staging; preserve all existing data. Freshly build both backends/collector and verify their packaged dependencies/images. Do not treat cached runtime reuse as a fresh-image pass.
2. Verify actual one→two→three mobile and two website replicas, file discovery changes, restart/down/up continuity, Nginx distribution and internal-route denial with the new profile.
3. Run guarded real MongoDB, Redis, limiter, Socket.IO, Dynamic UI publish/rollback/data-isolation and application E2E regressions. Complete physical Android chat/network recovery verification.
4. Implement the live workload telemetry writer and native MongoDB/k6 per-PID CPU attribution. Repeat equivalent monitoring-off/on 5/100/250 stages serially, retaining semantic reasons, payloads/sizes where safe, pool/Redis metrics and resource gates. Allow 500 only after earlier gates qualify. Do not force 750/1,000 here.
5. Reproduce the historical semantic anomaly with diagnostics and a controlled cache/concurrency schedule; verify real persisted chat catch-up and duplicate behavior during disconnect/ack loss.
6. Resolve P0 authentication/wallet/secret/TLS/backup blockers in their separately scoped development steps; perform reviewed deployment/rollback/restore drills before any production approval.

The four temporary local monitoring services were stopped after verification. Their volumes, credentials and evidence were retained. The bounded host collector exited; unrelated services and existing databases were left untouched.

**Step 10 is INCOMPLETE.** The implemented local observability foundation has useful verified evidence, but resource-blocked integration/performance work and open critical security issues prevent completion and production-readiness claims. Work stops at Step 10; no subsequent phase or deployment is initiated. See the [operational guide](PHASE12A_STEP10_MONITORING_OPERATIONS.md) for safe local start/inspect/stop procedures.
