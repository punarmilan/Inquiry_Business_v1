# Phase 12A Step 4 — Baseline Monitoring and Concurrent User Load Testing

Date: 14 December 2026 (Asia/Calcutta). Scope: local baseline measurement only. No application query/index/cache architecture changes or production deployment were made.

**Step 4 verdict: COMPLETE for the executed local baseline scope, with failed load acceptance documented.** Higher normal-load and stress stages were intentionally stopped after the 25-VU heavy-latency threshold failure. This is not production readiness approval or a certification of an absolute concurrent-user limit.

## 1. Environment and isolation

| Item | Measured configuration |
| --- | --- |
| CPU | 13th Gen Intel(R) Core(TM) i5-13420H; 12 logical processors |
| OS / Node | Windows_NT 10.0.26300; v24.14.0 |
| Physical memory | 15.63 GiB; shared workstation, background applications present |
| MongoDB | 8.3.4, standalone, loopback 27039; WiredTiger cache 0.5 GiB |
| Mobile / admin APIs | Separate Node processes; loopback 5140 / 5141; one process each |
| Mobile pool | max 30, min 5 |
| Admin pool | max 20, min 2 |
| Network | Local HTTP; no TLS/reverse proxy/container overhead in the measured path |
| Generator | k6 on the same workstation; real loopback source-IP bindings, persistent HTTP connections |

Docker CLI was found, but its daemon was unavailable. Hardware CIM queries were denied; Node OS APIs provided the recorded hardware facts. Existing standalone MongoDB was restarted on the retained synthetic data directory. The data cache was explicitly bounded to 0.5 GiB because the workstation was shared and initially had about 3 GiB free RAM. This differs from earlier benchmark conditions; Step 3's throughput must not be used as a before/after comparison.

Initial Compose config validation exited 1 because required MOBILE_OTP_PEPPER was absent and the user Docker config was unreadable. [compose-check.cjs](../scripts/phase12-step4/compose-check.cjs) supplied only generated synthetic required interpolation input and an isolated private Docker config directory; the final **config --quiet check exited 0**. This proves interpolation/schema validity with synthetic input, not availability of production secrets or a running container stack. Both original failure and final result are retained under tmp/phase12-step4/compose-*.

Reviewed [Compose](../docker-compose.yml) and [Nginx](../nginx/nginx.conf): Compose specifies **mongo:6**, publishes APIs on 5010/5011, frontends on 5012/5013 and gateway on 8088, retains 15-second stop grace periods and readiness health checks, and does not specify CPU/memory limits. Nginx has 1024 worker connections and HTTP port-80 upstream proxies; the checked-in file does not establish TLS termination. The local MongoDB 8.3.4 results do not validate MongoDB 6 behavior or that deployment topology. No public domain was contacted for load testing.

Safety evidence: [guards](../scripts/phase12-step4/guards.cjs), [server wrapper](../scripts/phase12-step4/server.cjs), [setup](../scripts/phase12-step4/setup.cjs), [environment manifest](../tmp/phase12-step4/environment.json). Outbound backend HTTP(S) fails closed outside loopback; k6 redirects are disabled. Guarded MongoDB URIs require a new Step 4 synthetic namespace. Existing fixture collections/indexes were copied additively, with no records or indexes deleted.

## 2. k6 installation

k6 was absent. The official standalone Windows amd64 release **2.4.0**, commit dd9395906d (Go 1.26.11), was downloaded from Grafana's official GitHub release asset using the [supported standalone-binary method](https://grafana.com/docs/k6/latest/set-up/install-k6/). The first sandboxed network download failed; the authorized network retry succeeded. Docker, winget and Chocolatey were not usable for this installation. No npm dependencies, Redis, queues or orchestration services were installed.

The executable and generated credentials are ignored under tmp/phase12-step4/tools and tmp/phase12-step4/private. No password, JWT, signing key, metrics bearer value or environment secret value is reproduced in this report. The [versioned Expo 57 documentation](https://docs.expo.dev/versions/v57.0.0/) required by AGENTS.md was read before code changes; installed Expo is 57.0.22.

## 3. Workload definitions and acceptance

[workload.js](../scripts/phase12-step4/workload.js) implements an illustrative random activity distribution of **75% customer / 20% business / 5% admin**. This is an assumption, not production telemetry. Short stages use 3–7 second think times; qualification/soak use 10–20 seconds. Each iteration selects one read action, with optional conditional runtime revalidation. The exact realized endpoint distribution is in endpoints.json and raw samples.

Authentication/mutation functions use a fixed 5-second pause; endpoint-only stages use 1 second; arrival tests explicitly use zero think time. The initially logged generic think-time fields in authentication-5 and mutations-2 manifests do not apply to those fixed-pause functions; configuration-notes.json records that metadata correction. Original metrics and manifests are retained.

| Activity | Covered paths |
| --- | --- |
| Customer | /ui/runtime, /offers/home-showcase, /offers/nearby, /services/providers, /businesses/:id, /offers/saved, /notifications, /users/profile, /services/bookings |
| Business read sources | /businesses/mine, /offers/mine, /subscriptions/mine, /payments/mine |
| Business mutations, separate scenario | POST /offers, PUT /offers/:id; synthetic owned business, eligible test-only subscription, pending-review offers |
| Admin | /users, /hyperlocal/businesses, /hyperlocal/offers, /dashboard/stats, /hyperlocal/bookings, /transactions, /ui/releases |
| Dynamic UI | Published runtime with active synthetic campaign; matching ETag produces 304 |
| Authentication, separate scenario | Real synthetic password login; no OTP/OAuth delivery calls |
| Socket.IO, separate script | Authenticated connect, join_thread, send_message, outsider denial and disconnect cleanup |

There is no invented business-dashboard KPI endpoint: the business dashboard read workload uses its existing business/offer/entitlement/payment data sources. Create/update load is measured separately rather than assuming that 20% of all reads are writes. No real payment, wallet credit/withdrawal, external push, SMS or email route was executed. Socket message notifications are synthetic database/socket events only.

Test-only access tokens use a two-hour expiry to cover the whole isolated run. Password login was exercised before load and in its own scenario; production token refresh/rotation, OAuth and OTP delivery were not concurrently load-tested. Normal JWT signature/expiry checks and database-backed actor authorization remain active.

Thresholds chosen before the load runs: accepted core-read p95 <500 ms; proposed heavy-read p95 <2000 ms; unexpected failure <1%; semantic failure <1%. Heavy exception applies to nearby, business detail, admin dashboard and showcase discovery. A threshold pass alone is insufficient for qualification if requests are throttled, iterations are dropped, resources are unsafe or integrity checks fail. The protected monitor uses bounded labels and records all HTTP statuses, including rejected requests. The load runner stops on <512 MiB free RAM and requires passing prior evidence before normal escalation beyond 25 VUs or stress testing.

Rate limiting stayed enabled: mobile 100/IP/15 min; admin 200/IP/15 min, with existing separate auth/polling policies. The wrapper uses production-mode limiter behavior so the mobile development localhost bypass does not apply; trust proxy is false. k6 binds real loopback source IPs for separate clients. No forwarded address was spoofed. The results do not represent many users sharing one NAT IP. Long-run pacing fits the unchanged IP budgets; unpaced arrival tests are qualified only for their actual duration.

## 4. Synthetic dataset

| Collection | Initial record count |
| --- | ---: |
| users | 1,01,002 |
| offers | 1,00,000 |
| workers | 1,00,000 |
| payments | 1,00,000 |
| servicebookings | 1,00,000 |
| transactions | 1,00,000 |
| uireleases | 1,00,000 |
| notifications | 500 |

Initial logical data size: 1.49 GiB; stored data/index size: 164.2 MiB; 200 inherited indexes. There are 100 cities, a deliberately skewed original business owning 100,000 offers, 1,000 new synthetic login actors, a separate synthetic business owner and an admin account. Saved offers and notifications are populated for new actors, but most new actors have empty booking/payment histories and the new business has only the synthetic offers created in this step. Existing 100,000-row histories remain concentrated on legacy synthetic actors. This is a stated coverage limitation of the mixed-load distribution, not a representative production dataset.

The new business uses a quota-only synthetic subscription with synthetic plan/payment identifiers, without creating a settled payment or completing a plan-purchase workflow. Offer eligibility/quota checks and create/update responses were exercised; full subscription-purchase/dashboard population is not certified by that fixture.

No index optimization was implemented during Step 4. The additive fixture clone preserved source indexes, including any inherited overlap. [Heavy request profiles](../tmp/phase12-step4/heavy-profile.json) measure current query behavior; index deployment/duplicate-index review remains governed by the previous migration process. The first fixture attempt collided with the inherited unique business-slug index because both fixtures omitted a slug; an explicit synthetic slug fixed the setup. The failed namespace was retained; no index was dropped.

## 5. Monitoring

[monitor.cjs](../scripts/phase12-step4/monitor.cjs) wraps both real apps and reuses their existing [mobile dbMonitor](../mobile/backend/src/config/dbMonitor.js) and [admin dbMonitor](../website/backend/src/config/dbMonitor.js). GET /__internal/metrics exists only in the loopback test wrapper, requires a random bearer credential plus loopback peer address, returns 404 for missing/wrong auth, and uses no-store. It is not a public production metrics endpoint.

Collected: HTTP counts/duration/status/interval RPS/active requests; Node cumulative CPU and interval one-core CPU; RSS/heap; event-loop mean/p99/max; pool connections, checked-out/queued operations, checkout wait/failures/timeouts; MongoDB resident memory/connections/opcounters; Socket.IO connection count; generator CPU/RSS; host CPU/free RAM. Route IDs/query strings are removed and route cardinality is capped at 100. At most 4096 duration samples are retained per route. k6 raw samples provide per-stage endpoint latency independent of cumulative monitor histograms.

Five-second snapshots can miss brief concurrency/resource peaks. Pool checkout timings use the inherited monitor's FIFO event correlation; maxima are estimates, not exact per-operation percentile histograms. Its saturation counter also counts queued overlapping checkouts and must not be read as proof that every pool socket was exhausted. Command timeout coverage relies on driver/error-handler instrumentation; this is lightweight baseline monitoring, not a deployed observability stack.

The first smoke, normal-25 and qualification runs retain summaries, console logs and monitoring snapshots. Per-request k6 metric NDJSON was enabled from the spike run onward; endpoints.json therefore covers the later runs, not those first three. Missing per-request samples are not invented from summary percentiles.

## 6–10. Completed stages: smoke, normal, stress, spike and soak

Latencies below are accepted-response milliseconds. k6 exit 99 denotes a failed threshold, not an application crash. Requests/second includes the actual run's graceful completion window.

| Stage | VUs | Scheduled duration | Requests | RPS | Combined p50 / p95 / p99 | Core p95 | Heavy p95 | 429 | Dropped iterations | Exit |
| --- | ---: | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| smoke-5 | 5 | 30s | 32 | 0.88 | 14.35 / 1581.53 / 1791.00 | 39.29 | 1760.78 | 0 | 0 | 0 |
| normal-25 | 25 | 60s | 305 | 4.58 | 9.05 / 1716.46 / 3014.41 | 107.62 | 2964.66 | 0 | 0 | 99 |
| qualification-5 | 5 | 120s | 40 | 0.30 | 7.83 / 215.37 / 1162.25 | 22.92 | 1296.83 | 0 | 0 | 0 |
| spike-5-25 | 5 → 25 → 5 | 80s | 198 | 2.36 | 6.58 / 1169.44 / 1206.17 | 11.68 | 1203.47 | 0 | 0 | 0 |
| soak-5-30m | 5 | 30m | 612 | 0.34 | 7.48 / 1170.36 / 1387.75 | 14.31 | 1364.69 | 0 | 0 | 0 |
| arrival-1rps | 5 | 60s | 63 | 1.05 | 6.76 / 1526.14 / 1826.64 | 13.21 | 1816.22 | 0 | 0 | 0 |
| arrival-2rps | 5 | 60s | 121 | 2.02 | 7.53 / 1242.50 / 1499.56 | 13.70 | 1489.21 | 0 | 0 | 0 |
| arrival-4rps | 5 | 60s | 243 | 4.05 | 7.80 / 1315.81 / 1547.61 | 16.19 | 1544.90 | 0 | 0 | 0 |
| arrival-8rps | 5 | 60s | 489 | 7.95 | 7.51 / 1612.83 / 2069.22 | 17.06 | 2066.88 | 0 | 1 | 99 |
| heavy-nearby | 2 | 30s | 22 | 0.72 | 1779.34 / 1992.67 / 2013.40 | N/A | 1992.67 | 0 | 0 | 0 |
| heavy-business | 5 | 30s | 115 | 3.67 | 337.89 / 410.24 / 437.38 | N/A | 410.24 | 0 | 0 | 0 |
| heavy-dashboard | 5 | 30s | 70 | 2.29 | 1145.92 / 1467.78 / 1620.67 | N/A | 1467.78 | 0 | 0 | 0 |
| authentication-5 | 5 | 30s | 30 | 0.93 | 385.99 / 424.57 / 425.20 | 424.57 | N/A | 0 | 0 | 0 |
| mutations-2 | 2 | 30s | 24 | 0.79 | 15.95 / 33.91 / 34.93 | 33.91 | N/A | 0 | 0 | 0 |

| Stage | Successful HTTP responses | Unexpected failures | Unexpected failure rate | Observed peak active / allocated VUs | Threshold verdict |
| --- | ---: | ---: | ---: | ---: | --- |
| smoke-5 | 32 | 0 | 0.000% | 5 / 5 | PASS |
| normal-25 | 305 | 0 | 0.000% | 25 / 25 | FAIL |
| qualification-5 | 40 | 0 | 0.000% | 5 / 5 | PASS |
| spike-5-25 | 198 | 0 | 0.000% | 25 / 25 | PASS |
| soak-5-30m | 612 | 0 | 0.000% | 5 / 5 | PASS |
| arrival-1rps | 63 | 0 | 0.000% | 1 / 5 | PASS |
| arrival-2rps | 121 | 0 | 0.000% | 2 / 5 | PASS |
| arrival-4rps | 243 | 0 | 0.000% | 2 / 5 | PASS |
| arrival-8rps | 489 | 0 | 0.000% | 5 / 6 | FAIL |
| heavy-nearby | 22 | 0 | 0.000% | 2 / 2 | PASS |
| heavy-business | 115 | 0 | 0.000% | 5 / 5 | PASS |
| heavy-dashboard | 70 | 0 | 0.000% | 5 / 5 | PASS |
| authentication-5 | 30 | 0 | 0.000% | 5 / 5 | PASS |
| mutations-2 | 24 | 0 | 0.000% | 2 / 2 | PASS |

The 25-VU normal run failed the proposed heavy p95 budget (2964.66 ms), while core p95 was 107.62 ms. Normal stages at 50/100/250/500 VUs and the 1,000-VU stress progression were **not executed**, as the user's safety/escalation rule required stopping. Their scripts exist; they are not recorded as passes. This brackets observed latency degradation but does not identify a precise absolute saturation point.

Spike used 5→25→5 VUs over 80 scheduled seconds. Baseline/peak/recovery combined p95: 1055.26 / 1170.45 / 533.13 ms. Recovery includes heavy endpoints; it is not a core-only 500 ms comparison. The short spike's pass does not override the longer normal run's failed 25-VU acceptance.

Separate Socket.IO results (milliseconds, no external notifications):

| Connections | Connected | Connect errors | Connect p50 / p95 / p99 | Messages acknowledged | Message ACK p50 / p95 |
| --- | ---: | ---: | --- | ---: | --- |
| 5 | 5 | 0 | 16.79 / 20.48 / 20.48 | 5 | 6.28 / 7.06 |
| 25 | 25 | 0 | 42.05 / 48.63 / 48.76 | 5 | 4.69 / 9.59 |
| 100 | 100 | 0 | 110.86 / 130.04 / 133.74 | 5 | 7.22 / 7.96 |

All three socket rounds rejected outsider joins/messages and returned to zero active sockets afterward. These short connection/message checks do not establish long-duration socket throughput, fan-out capacity or multi-instance behavior.

Soak scheduled **30 minutes at 5 VUs**, 2026-12-14T11:10:52.613Z to 2026-12-14T11:41:10.240Z including generator drain/monitor overhead. It completed 612 requests at 0.337 RPS. Core/heavy p95 were 14.31 / 1364.69 ms. Unexpected failure rate: 0.000%; rate-limited requests: 0. See the dedicated soak analysis below before interpreting memory behavior.

### Resource measurements

Host CPU is a percentage of the whole 12-logical-processor machine. Node/generator one-core CPU can exceed 100% when native work uses multiple threads. RAM values below are MiB except free-host GiB.

| Stage | Peak host CPU | Minimum free GiB | Peak mobile / admin RSS MiB | Peak Mongo RSS MiB | Peak Mongo connections | Generator peak one-core CPU / RSS MiB |
| --- | ---: | ---: | --- | ---: | ---: | --- |
| smoke-5 | 29.1% | 1.98 | 91.1 / 106.0 | 770 | 16 | 2.8% / 41.2 |
| normal-25 | 55.4% | 1.74 | 122.0 / 109.4 | 991 | 43 | 2.8% / 84.4 |
| qualification-5 | 19.3% | 1.72 | 94.9 / 110.7 | 905 | 28 | 2.5% / 41.7 |
| spike-5-25 | 25.9% | 1.65 | 113.2 / 122.5 | 973 | 37 | 3.4% / 86.3 |
| soak-5-30m | 35.2% | 1.91 | 113.5 / 123.5 | 899 | 25 | 3.1% / 47.0 |
| arrival-1rps | 26.4% | 3.33 | 94.6 / 114.5 | 804 | 16 | 1.3% / 41.8 |
| arrival-2rps | 20.7% | 3.22 | 97.8 / 109.5 | 753 | 16 | 1.9% / 42.8 |
| arrival-4rps | 25.5% | 3.29 | 104.7 / 110.3 | 758 | 22 | 1.3% / 42.6 |
| arrival-8rps | 48.7% | 3.14 | 120.9 / 109.6 | 901 | 28 | 3.8% / 47.6 |
| heavy-nearby | 28.1% | 3.23 | 121.7 / 109.6 | 836 | 28 | 3.1% / 36.0 |
| heavy-business | 27.5% | 3.30 | 122.3 / 109.8 | 822 | 25 | 1.6% / 41.9 |
| heavy-dashboard | 61.7% | 3.23 | 122.3 / 125.4 | 825 | 32 | 1.3% / 41.1 |
| authentication-5 | 14.3% | 3.45 | 121.1 / 125.5 | 690 | 32 | 0.9% / 41.4 |
| mutations-2 | 32.9% | 3.36 | 121.2 / 125.5 | 690 | 32 | 0.0% / 34.8 |

### Pool measurements

| Stage | Peak mobile / admin open pool sockets | Peak checked-out | Peak wait queue | Mean checkout wait delta ms | Checkout failures delta | Wait/operation timeouts delta |
| --- | --- | --- | --- | --- | --- | --- |
| smoke-5 | 5 / 4 | 1 / 0 | 0 / 0 | 0.03 / 1.65 | 0 / 0 | 0 / 0 |
| normal-25 | 18 / 18 | 2 / 3 | 0 / 0 | 3.51 / 5.08 | 0 / 0 | 0 / 0 |
| qualification-5 | 9 / 13 | 1 / 0 | 0 / 0 | 0.02 / 0.03 | 0 / 0 | 0 / 0 |
| spike-5-25 | 17 / 13 | 2 / 0 | 0 / 0 | 0.03 / 0.16 | 0 / 0 | 0 / 0 |
| soak-5-30m | 6 / 13 | 1 / 5 | 0 / 0 | 0.02 / 1.60 | 0 / 0 | 0 / 0 |
| arrival-1rps | 5 / 4 | 2 / 1 | 0 / 0 | 0.02 / 0.32 | 0 / 0 | 0 / 0 |
| arrival-2rps | 5 / 4 | 2 / 1 | 0 / 0 | 0.02 / 0.02 | 0 / 0 | 0 / 0 |
| arrival-4rps | 5 / 10 | 2 / 0 | 0 / 0 | 0.02 / 1.29 | 0 / 0 | 0 / 0 |
| arrival-8rps | 8 / 13 | 4 / 1 | 0 / 0 | 0.02 / 0.19 | 0 / 0 | 0 / 0 |
| heavy-nearby | 8 / 13 | 2 / 0 | 0 / 0 | 0.02 / 0.00 | 0 / 0 | 0 / 0 |
| heavy-business | 5 / 13 | 3 / 0 | 0 / 0 | 0.02 / 0.00 | 0 / 0 | 0 / 0 |
| heavy-dashboard | 5 / 20 | 0 / 20 | 0 / 18 | 0.00 / 39.97 | 0 / 0 | 0 / 0 |
| authentication-5 | 5 / 20 | 0 / 0 | 0 / 0 | 0.02 / 0.00 | 0 / 0 | 0 / 0 |
| mutations-2 | 5 / 20 | 0 / 0 | 0 / 0 | 0.02 / 0.00 | 0 / 0 | 0 / 0 |

Exact raw snapshots, cumulative maxima, availability gaps and split MongoDB operation counters are in [results.json](../tmp/phase12-step4/results.json) and each *-monitor.ndjson file. Application pool checkouts are not interchangeable with HTTP requests or database command counts. MongoDB opcounters include collector/driver monitoring commands as well as workload traffic.

## 11. Heavy endpoint analysis

Independent request-tagged MongoDB profiling: 25 sequential requests each, profiling enabled only in the Step 4 database and restored afterward. Full request/body-read wall time is measured. Documents/keys are sums across all tagged commands; query counts and examined counts below are medians. No profile row lacked docsExamined. Payload is uncompressed response-body bytes, not total HTTP transport bytes.

| Endpoint | Samples | p50 / p95 / p99 ms | Sequential RPS | Queries/request | Documents examined | Keys examined | Payload bytes p50 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| nearby | 25 | 1190.15 / 1666.77 / 1866.49 | 0.79 | 1 | 2,02,004 | 1,02,017 | 57671 |
| business | 25 | 222.83 / 226.10 / 226.98 | 4.49 | 3 | 1,00,002 | 1,00,003 | 20095 |
| dashboard | 25 | 481.56 / 520.71 / 530.64 | 2.07 | 24 | 9,01,106 | 11,00,209 | 544 |

- **/offers/nearby:** geo eligibility, business/city joins, total-count/facet and ranking work still scan a dense set of co-located synthetic offers before bounded output. Request pagination bounds payload, not all aggregation work. Prioritize reducing eligible candidate work, validating sort/geo selectivity and avoiding redundant exact totals; then evaluate short-TTL discovery caching keyed by location bucket/city/filter/sort/cursor and publication state. This skewed fixture is deliberately unfavorable and does not predict geographically dispersed production traffic.
- **/businesses/:id:** a single business with 100,000 offers causes roughly 100,000 examined rows despite a 20-row response. Review compound business/visibility/ranking cursor access and public-detail count semantics; cache business metadata separately from paginated offers. Additional indexes require a new explain-based migration review, not an unreviewed drop in this step.
- **/dashboard/stats:** 24 current queries and roughly 900,000 examined documents per request. Counts/groupings remain data-size dependent. Prefer reviewed incremental/precomputed KPI rollups and short-lived admin-summary caching; scope/date filters should be included in keys. The previously rejected facet rewrite must not be restored without new equivalent measurements.

Per-request backend CPU/RSS/heap, checkout waits and timeout snapshots are retained inside heavy-profile.json. Separate k6 endpoint-only stages add concurrent-load/resource observations in the stage tables. Their thresholds are reported independently from the mixed workload.

## 12. Highest verified workload and terminology

The highest **30-minute verified mixed workload** in this step is **5 VUs at 0.337 actual RPS**, using 10–20 second pauses and the stated dataset/traffic mix. A 5-VU 30-second smoke and 120-second qualification also passed; these are shorter evidence windows.

The highest passing **60-second unpaced arrival test** reached **4.05 actual RPS** (arrival-4rps), with zero dropped iterations and no throttling. This is a duration-bounded request-rate qualification, not a 30-minute sustainable throughput claim. Higher arrival-stage failures or throttling are recorded above and cannot be counted as accepted capacity.

| Term | Meaning in this report |
| --- | --- |
| Registered users | Stored synthetic account documents; no inference about online capacity |
| Active users | Product behavior over a time window; not measured from production |
| Concurrent VUs | k6 stateful clients, including think time and waiting |
| In-flight HTTP requests | Simultaneously executing requests, sampled separately from VUs |
| HTTP RPS | Completed HTTP calls per actual measured second |
| DB operations | MongoDB command counters or separately labeled pool checkouts; not HTTP RPS |
| WebSockets | Concurrent authenticated persistent connections; separately verified at 5/25/100 |

One lakh synthetic records never means one lakh concurrent users. No production user-handling number is certified. A precise saturation knee, multi-instance fairness, replica-set failover, realistic production traffic mix, network/TLS/CDN behavior and a longer soak remain unverified.

## 13. Soak, integrity and failure reconciliation

Soak start/end RSS MiB: mobile 113.5→94.6, admin 122.6→114.5. Start/end heap MiB: mobile 38.8→34.4, admin 50.8→49.6. Peak RSS and checkout/connection maxima are above. These bounded-duration observations cannot prove the absence of a slow leak; inspect the raw time series and extend to multi-hour production-like staging.

| Soak minutes | Requests | Core p95 ms | Heavy p95 ms | Median mobile / admin RSS MiB | Unexpected / 429 |
| --- | ---: | ---: | ---: | --- | --- |
| 0–5 | 107 | 13.63 | 1200.06 | 96.2 / 122.5 | 0 / 0 |
| 5–10 | 98 | 71.79 | 1246.04 | 97.7 / 122.9 | 0 / 0 |
| 10–15 | 98 | 15.29 | 1309.32 | 99.0 / 123.1 | 0 / 0 |
| 15–20 | 101 | 14.66 | 1349.78 | 99.4 / 123.2 | 0 / 0 |
| 20–25 | 105 | 12.28 | 1487.38 | 96.2 / 117.5 | 0 / 0 |
| 25–30 | 103 | 17.22 | 1446.47 | 95.0 / 114.2 | 0 / 0 |

All six windows stayed below the latency budgets. Heavy-read p95 increased from 1200.06 ms in the first window to 1446.47 ms in the last; this variation must remain visible rather than being described as perfectly flat latency. Random endpoint composition and a shared host limit causal attribution. Heap/RSS decreased after garbage collection/working-set changes; no unbounded memory or connection growth was observed within this run.

Financial pre/post snapshots assert unchanged payment/transaction/wallet-transaction counts and status/amount totals. This supports **no financial mutation during this read/messaging/offer test**, not correctness of live payment concurrency or settlement. Fresh API preflight verifies 40 distinct owner-scoped cursor rows, saved-offer bounds, unauthorized admin access rejection, unauthorized offer update rejection, runtime campaign/ETag, synthetic create/update and protected metrics denial. Socket checks verify outsider rejection and zero remaining sockets after each 5/25/100-connection round. No cross-user exposure was observed in these assertions; this is not an exhaustive penetration test.

Historical failures are distinguished from current results:

- Step 1's offer-template-assets UI contract failure was identified as pre-existing label/binding drift and resolved in Step 1B; its assertions remain. The exact historical test and resolution are in [Step 1B](PHASE12A_STEP1B_COMPLETION_REPORT.md).
- The formerly skipped real-Mongo campaign test requires PHASE8_TEST_MONGO. This regression run supplies the isolated loopback instance and retains the created databases. Its current pass/fail/skip count is in the suite table; historical 255/1/1 and Phase 10's 232 are not current passes.
- Step 3's 500-simultaneous-operation benchmark reported 34 client socket resets out of 500; its 235 operations/sec is historical operation-level throughput with client failures, not a concurrent-user capacity pass.
- Step 4's first setup attempt failed the retained unique slug index; fixture data was corrected without dropping the index. The first preflight conditional GET returned 200 because Node fetch inserted no-cache, making Express req.fresh false. The harness supplies explicit max-age=0 for the conditional request, preserving the strict 304 assertion. Neither failure was hidden or treated as an application pass.
- Normal 25-VU exit 99 is retained as an actual acceptance failure. Any endpoint/arrival threshold failures and regression nonzero exits remain visible in raw logs and the tables above; no failing assertion was removed or artificially skipped.
- The initial Compose exit 1 is reconciled by a separate final synthetic-only schema check (exit 0); it was never a successful live deployment check. The 8-RPS stage also retained exit 99 and one dropped iteration; late VU allocation/generator scheduling and server latency must not be conflated, and no exact cause for that single dropped iteration is claimed.
- After all measurements, the no-target safety check passed: the load runner returned the expected exit 1 before launching k6 when both protected backends were absent (safety-refusal.json). This is a separate negative guard check, not an unexpected application failure or an extra unit-test count.
- A guarded local MongoDB shutdown attempt returned MongoServerSelectionError/exit 1. Independent follow-up TCP/process checks confirmed all owned test ports (5140, 5141, 5187, 27038, 27039) closed and owned MongoDB PIDs absent. Cleanup status is recorded in cleanup.json without claiming an exact command-level cause. Synthetic data/indexes were retained.

## 14. Recommended future Redis strategy — not implemented

Start with measured public reads: short-lived geo discovery slices, business metadata and administrative dashboard rollups. Include city/location bucket, filters, locale/renderer/campaign version where relevant and cursor/sort parameters in keys. Cache user-scoped saved offers/notifications only with explicit owner isolation and after profiling proves value. Do not cache live wallet balances or payment settlement decisions as an authority.

Define invalidation before implementation: offer create/update/moderation/expiry, business verification/profile changes, category/city availability, publish/rollback/campaign transitions, and relevant booking/payment state changes for KPI rollups. Use versioned keys plus bounded TTL/stale policy; prevent stampedes and provide a tested database fallback. Runtime ETags save payload but currently still execute runtime resolution queries. This step added no Redis client, service or cross-request application cache.

## 15. Infrastructure recommendations

Reproduce on a dedicated staging stack with separate generator and database hosts, deployment-version parity, a representative geography/business-size distribution, real proxy/TLS settings and verified index migration. Retain 30/20 pools initially; larger pools alone do not fix the heavy scans. Size database RAM for the measured working set/indexes rather than using registered-user counts. Set explicit container CPU/RAM budgets and connection headroom, instrument query latency/pool waits, and establish alerting before selecting VPS/Atlas tiers. No particular production instance size or concurrent-user promise is justified by this shared-workstation run.

Resolve the MongoDB 6 versus 8.3.4 parity gap, test replica-set behavior, validate NAT-aware rate-limit policies without bypassing them, and repeat progressive arrival/VU stages after heavy-query/cache changes are separately approved. Keep load-generator saturation and dropped iterations distinct from server saturation. Database backups/restore drills and deployment rollback require separate operational verification.

## 16. Actual regression results

Regressions run after measured load stages, serially, with isolated MongoDB prerequisites enabled. Builds/type checks are exits, not fabricated test counts. Step 2's optimization assertions include comparisons of retained before/after contract snapshots; fresh HTTP preflight and real-Mongo publish/rollback tests provide current integration evidence.

| Suite/check | Passed | Failed | Skipped | Exit | Evidence |
| --- | ---: | ---: | ---: | ---: | --- |
| mobile-backend | 139 | 0 | 0 | 0 | [log](../tmp/phase12-step4/regression/mobile-backend.log) |
| website-backend | 118 | 0 | 0 | 0 | [log](../tmp/phase12-step4/regression/website-backend.log) |
| pagination | 8 | 0 | 0 | 0 | [log](../tmp/phase12-step4/regression/pagination.log) |
| optimization | 7 | 0 | 0 | 0 | [log](../tmp/phase12-step4/regression/optimization.log) |
| pool-stability | 5 | 0 | 0 | 0 | [log](../tmp/phase12-step4/regression/pool-stability.log) |
| frontend-transport | 3 | 0 | 0 | 0 | [log](../tmp/phase12-step4/regression/frontend-transport.log) |
| monitor | 3 | 0 | 0 | 0 | [log](../tmp/phase12-step4/regression/monitor.log) |
| mobile-frontend | 97 | 0 | 0 | 0 | [log](../tmp/phase12-step4/regression/mobile-frontend.log) |
| mobile-types | See log | — | — | 0 | [log](../tmp/phase12-step4/regression/mobile-types.log) |
| admin-ui | 24 | 0 | 0 | 0 | [log](../tmp/phase12-step4/regression/admin-ui.log) |
| admin-json | 5 | 0 | 0 | 0 | [log](../tmp/phase12-step4/regression/admin-json.log) |
| admin-build | See log | — | — | 0 | [log](../tmp/phase12-step4/regression/admin-build.log) |
| admin-vite | See log | — | — | 0 | [log](../tmp/phase12-step4/regression/admin-vite.log) |
| admin-routes | See log | — | — | 0 | [log](../tmp/phase12-step4/regression/admin-routes.log) |
| admin-lint | See log | — | — | 0 | [log](../tmp/phase12-step4/regression/admin-lint.log) |
| public-tests | 13 | 0 | 0 | 0 | [log](../tmp/phase12-step4/regression/public-tests.log) |
| public-types | See log | — | — | 0 | [log](../tmp/phase12-step4/regression/public-types.log) |
| public-build | See log | — | — | 0 | [log](../tmp/phase12-step4/regression/public-build.log) |
| admin-browser | See log | — | — | 0 | [log](../tmp/phase12-step4/regression/admin-browser.log) |

Automated test totals recorded from Node TAP and public Vitest: **422 passed, 0 failed, 0 skipped**. Route/browser checks are separate. Do not add visual assertions, route counts, type checks or builds to a unit-test total. All final recorded regression commands exited successfully.

The previous reported 414 reconciles to this run as 414 existing tests + 5 admin JSON-tool tests now explicitly included + 3 new monitoring/target-guard tests = 422. The additional route/browser/build checks are not added to that number.

Mobile TypeScript, admin TypeScript/Vite, public TypeScript/Vite and the mocked admin browser workflow are included. A signed Android/iOS native build and native-device end-to-end run were not performed; these remain release gates. No frontend design or product logic changed in this baseline step.

Admin lint exited 0 with the existing warnings retained in its log; this is not a claim of zero warnings. Browser checks mock fetch/XHR responses and do not constitute a browser-to-real-backend integration or production publication.

## 17. Remaining security and production blockers

- [Mobile auth controller](../mobile/backend/src/controllers/authController.js): OTP response/delivery hardening remains unresolved; no OTP endpoint was invoked in this load test.
- [Mobile wallet controller](../mobile/backend/src/controllers/userController.js): add-money trusts a client-supplied amount and updates balance without verified settlement; financial race/idempotency controls remain release blockers. The load tests deliberately never invoke wallet financial mutations.
- [Compose](../docker-compose.yml) and deployment configuration still need secret-default removal/injection validation, TLS/proxy validation, resource budgets, backup/restore and production monitoring/alerting. No secret values are reproduced.
- Broad administrative authorization, unmounted provider workflows, webhook configuration validation, process-local rate limiter stores across replicas, index deployment prerequisites and native-device workflow coverage remain outside this baseline step. Evidence and prior qualifications are retained in the Step 1B/2/3 reports and relevant route/middleware source.
- Heavy queries fail the stated latency budget at the observed normal stage. No architecture or caching changes were made to hide that failure. Current results do not approve production deployment.

## 18. Files, reproducibility and completion boundary

New reproducible files:

- scripts/phase12-step4/analyze-raw.cjs
- scripts/phase12-step4/arrival.js
- scripts/phase12-step4/authentication.js
- scripts/phase12-step4/compose-check.cjs
- scripts/phase12-step4/create-report.cjs
- scripts/phase12-step4/financial-snapshot.cjs
- scripts/phase12-step4/finish.cjs
- scripts/phase12-step4/guards.cjs
- scripts/phase12-step4/heavy-profile.cjs
- scripts/phase12-step4/heavy.js
- scripts/phase12-step4/live-status.cjs
- scripts/phase12-step4/mixed.js
- scripts/phase12-step4/monitor.cjs
- scripts/phase12-step4/monitor.test.cjs
- scripts/phase12-step4/mutations.js
- scripts/phase12-step4/normal.js
- scripts/phase12-step4/preflight.cjs
- scripts/phase12-step4/prepare-auth.cjs
- scripts/phase12-step4/README.md
- scripts/phase12-step4/regression.cjs
- scripts/phase12-step4/remaining.cjs
- scripts/phase12-step4/run.cjs
- scripts/phase12-step4/server.cjs
- scripts/phase12-step4/setup.cjs
- scripts/phase12-step4/smoke.js
- scripts/phase12-step4/soak-analysis.cjs
- scripts/phase12-step4/soak.js
- scripts/phase12-step4/socket.cjs
- scripts/phase12-step4/spike.js
- scripts/phase12-step4/stress.js
- scripts/phase12-step4/summarize.cjs
- scripts/phase12-step4/verify-no-target.cjs
- scripts/phase12-step4/workload.js

Additional Step 4 changes: scripts/phase12-step3/stability.test.cjs now accepts a separate run directory and honors RETAIN_TEST_DATABASES for temporary-file cleanup; assertions are unchanged. tmp/phase12-step4/.gitignore protects credentials/tool binaries. This report is the requested final document. Existing previous-phase working changes were preserved; they are not attributed to Step 4.

All owned temporary API, Vite and MongoDB processes were stopped after validation. Synthetic database files, private local test credentials and raw artifacts were retained; no records or indexes were deleted. The standalone k6 tool remains in its ignored temporary directory.

Raw artifacts: tmp/phase12-step4/environment.json, dataset.json, auth-preflight.json, preflight.json, heavy-profile.json, socket.json, financial-before.json, financial-after.json, results.json, endpoints.json, soak-analysis.json; each stage's execution/summary JSON, console log, raw metric NDJSON and monitor NDJSON; regression/results.json and per-suite logs; artifacts/phase12-step4-browser for the mocked visual workflow. Private credentials are intentionally excluded from this inventory. See [reproduction instructions](../scripts/phase12-step4/README.md).

**Verdict: COMPLETE for local baseline testing, with load acceptance and deployment limitations explicitly retained.** The 50–1,000 VU progression was stopped by the prescribed acceptance gate. No unexecuted stage is passed, no production capacity is invented, and no next development phase, deployment, production DB access, real financial transaction or external delivery was initiated.
