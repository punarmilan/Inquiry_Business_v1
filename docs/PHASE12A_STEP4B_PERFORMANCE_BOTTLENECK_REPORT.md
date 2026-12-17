# Phase 12A Step 4B — Performance Bottleneck Resolution

Completed: 15 December 2026, Asia/Calcutta. Raw timestamps are UTC. Scope: isolated synthetic data, query/index optimization, repeat load tests, regressions and Redis design only.

**Verdict: COMPLETE for the documented Step 4B local optimization/testing/design scope.** Final verified maximums are 50 VUs and 8 offered RPS, for one minute each. Higher/unqualified runs remain visible below. No production readiness claim, deployment, production connection, real payment, Redis, BullMQ, RabbitMQ or Kubernetes installation occurred.

## 1. Failed Step 4 runs: evidence and root causes

Read the [Step 1B](PHASE12A_STEP1B_COMPLETION_REPORT.md), [Step 2](PHASE12A_STEP2_QUERY_API_OPTIMIZATION_REPORT.md), [Step 3](PHASE12A_STEP3_CONNECTION_POOLING_STABILITY_REPORT.md) and [Step 4](PHASE12A_STEP4_BASELINE_USER_LOAD_TESTING_REPORT.md) reports. Historical 422 passes and the 5-VU/30-minute soak remain historical results, not a new soak performed in this step.

- **Historical 25 VUs:** core p95 107.62 ms passed; heavy p95 2964.66 ms failed. Whole-host peak CPU 55.39%; mobile/admin peak RSS 122.0/109.4 MiB. Sampled checkout queues were zero, with mean checkout waits about 3.51/5.08 ms and event-loop p99 maxima about 42/41 ms. No unexpected HTTP failures, database timeouts, dropped iterations or 429s were recorded. That run lacks per-request raw samples; its exact endpoint-isolated p95 cannot be reconstructed from aggregate percentiles. Cumulative monitor route histograms are not substituted for missing per-run observations.
- **Historical 8 offered RPS:** nearby was the endpoint exceeding the heavy budget: p50/p95/p99 **1903.83 / 2190.57 / 2220.58 ms**. Business p95 458.52 ms and dashboard p95 955.05 ms were below that exception budget. Whole-host peak CPU 48.66%; generator peak CPU 3.78% of one core and about 47.6 MiB RSS. One iteration was dropped; no HTTP timeout/unexpected failure or rate-limited response was observed. Node CPU and sampled pool queues do not support blaming a fully saturated Node process or pool for this historical run. The exact cause of that one generator-scheduling drop is unproven.
- **Primary measured database work:** nearby examined roughly 202,000 documents, business detail 100,000, and dashboard roughly 901,000 per HTTP request. Geo filtering used the general location index, business ranking lacked an index matching its full sort, and financial/history/count queries repeatedly fetched large documents. Query execution/profile records support these as substantial costs. The gateway was absent from the measured loopback path, so Nginx cannot explain these local failures. Shared-host CPU/RAM/cache variability limits attribution of all wall time to any single component.

Fresh preserved-source warm reruns at 25 VUs and 8 RPS **passed**, unlike the historical runs. Their files are before-normal-25 and before-arrival-8; both are retained, not replaced with a failing narrative. A session pause was followed by much slower refreshed endpoint profiles and lower free RAM. The comparison below shows all these baselines; it does not cherry-pick a single baseline as universally representative.

Source trees and hashes were preserved under tmp/phase12-step4b/before and before-hashes.json before edits. All data came from the existing guarded Step 4 fixture: 100,000 offers/payments/bookings/workers/transactions/releases, 101,002 users, 100 co-located synthetic cities, plus previously created synthetic records. Read-route analytics impressions still update as before. Queried offer/history/financial fixture contents were preserved; new isolated trial collections and separate correctness-test databases were retained. See [harness instructions](../scripts/phase12-step4b/README.md).

## 2. Endpoint changes and query correctness

### Nearby offers — mobile GET /offers/nearby

[offerController.js](../mobile/backend/src/controllers/offerController.js) now selects the location field explicitly, trims unrelated offer fields before joins, whitelists public joined city/business fields, and moves the page sort into the data facet after its cursor filter. MongoDB can bound the page sort with limit-plus-one; the independent count still sees the full eligible set. No premature limit is applied before city/business visibility or exact totals. Search, categories, approved/active status, start/expiry times, radius, sponsored/priority/distance ordering and cursor/offset contracts remain.

The new city/status/active/geo index is selected automatically; no forced geo hint is required. Final explain shows **2000 root documents and 1027 root keys**, plus city/business lookup reads; HTTP read-profile total is 4004 examined documents. The original 2dsphere index is retained. Both this route and [homeShowcaseController.js](../mobile/backend/src/controllers/homeShowcaseController.js) name the location field because a second geo index otherwise makes the old no-key form ambiguous (confirmed by code 27 in the trial).

A foreign projection subpipeline candidate was measured and rejected: it reduced payload but repeated projection work per offer and was slower than simple equality lookups followed immediately by a public-field projection. Its plans and profile remain in explain-summary.json and rejected-projected-lookups-profile.json. The final response strips internalMemo/private verification notes while preserving native canvas/design/contact fields. These read-only optimizations do not replace moderation or authorization checks.

### Business details — mobile GET /businesses/:id

The existing [businessController.js](../mobile/backend/src/controllers/businessController.js) already returns a 20-row default page and stored rating fields; no unbounded statistics aggregation was found there. The costly part was sorting approximately 100,000 related offers before returning 21 candidates. The matching compound business/status/active/featured/priority/createdAt/_id index now permits the lookahead read directly. Explain: **21 offer documents/keys**, or **23 documents/keys** for the full API including business/city reads. No counter approximation, DTO change, rating formula or new precomputed business statistic was introduced. Existing public projections/private-note exclusion remain.

### Admin GET /dashboard/stats

[dashboardController.js](../website/backend/src/controllers/dashboardController.js) retains exact counts and existing revenue definitions. Empty-filter user/booking counts use the always-present _id index. Covered financial and historical indexes avoid fetching entire collections' document bodies. Current and previous revenue are calculated in one pass per financial collection, reducing total read commands from 24 to 22. The date-type guard preserves the previous query's exclusion of null, missing and malformed non-date metric dates; verifiedAt still falls back to createdAt only when null/missing. Tests exercise refunded/pending/unsupported payment types and 7/30/90-day windows.

An in-flight sharing candidate was rejected during final review: a later overlapping request could otherwise reuse financial totals read before its own start. The final handler starts an independent financial read for every request, including overlapping requests. A real-Mongo concurrent-write test holds an earlier result, commits a payment, and asserts that the later request sees the committed total without waiting for the old response. The candidate utility is retained only in the test harness; no completed-result or in-flight financial response cache is used in production source.

Dashboard work is **not constant time**: exact global financial totals still scan many covered index entries (about 901,238 summed keys per fresh stats request in this fixture). This step removes document scans and duplicate financial passes; it does not claim to eliminate every collection-sized index traversal. Correct incremental rollups require coordinated write-side/transactional design across both APIs, refunds and moderation paths, so no unsafe approximate counter was added. Existing historical reconstruction uses current status plus timestamps; later status changes are not a ledger-grade historical reconstruction. That pre-existing business-definition limit remains.

## 3. Modified files and authoritative indexes

- [mobile/backend/src/controllers/offerController.js](../mobile/backend/src/controllers/offerController.js)
- [mobile/backend/src/controllers/homeShowcaseController.js](../mobile/backend/src/controllers/homeShowcaseController.js)
- [website/backend/src/controllers/dashboardController.js](../website/backend/src/controllers/dashboardController.js)
- [scripts/phase12/index-manifest.cjs](../scripts/phase12/index-manifest.cjs)
- [scripts/phase12/migrate-indexes.cjs](../scripts/phase12/migrate-indexes.cjs)

New step-specific harness/test/documentation files:

- [scripts/phase12-step4b/analyze-raw.cjs](../scripts/phase12-step4b/analyze-raw.cjs)
- [scripts/phase12-step4b/contracts.cjs](../scripts/phase12-step4b/contracts.cjs)
- [scripts/phase12-step4b/controllers-integration.test.cjs](../scripts/phase12-step4b/controllers-integration.test.cjs)
- [scripts/phase12-step4b/create-report.cjs](../scripts/phase12-step4b/create-report.cjs)
- [scripts/phase12-step4b/explain.cjs](../scripts/phase12-step4b/explain.cjs)
- [scripts/phase12-step4b/final-plans.cjs](../scripts/phase12-step4b/final-plans.cjs)
- [scripts/phase12-step4b/financial-snapshot.cjs](../scripts/phase12-step4b/financial-snapshot.cjs)
- [scripts/phase12-step4b/finish.cjs](../scripts/phase12-step4b/finish.cjs)
- [scripts/phase12-step4b/geo-trial.cjs](../scripts/phase12-step4b/geo-trial.cjs)
- [scripts/phase12-step4b/heavy-profile.cjs](../scripts/phase12-step4b/heavy-profile.cjs)
- [scripts/phase12-step4b/optimization.test.cjs](../scripts/phase12-step4b/optimization.test.cjs)
- [scripts/phase12-step4b/progressive.cjs](../scripts/phase12-step4b/progressive.cjs)
- [scripts/phase12-step4b/README.md](../scripts/phase12-step4b/README.md)
- [scripts/phase12-step4b/regression.cjs](../scripts/phase12-step4b/regression.cjs)
- [scripts/phase12-step4b/run.cjs](../scripts/phase12-step4b/run.cjs)
- [scripts/phase12-step4b/server.cjs](../scripts/phase12-step4b/server.cjs)
- [scripts/phase12-step4b/singleFlight-candidate.cjs](../scripts/phase12-step4b/singleFlight-candidate.cjs)
- [scripts/phase12-step4b/summarize.cjs](../scripts/phase12-step4b/summarize.cjs)

Requested report: docs/PHASE12A_STEP4B_PERFORMANCE_BOTTLENECK_REPORT.md. Generated measurement files are inventoried in Section 13 rather than treated as application source changes. No frontend application source or UI design was changed in this step.

The [authoritative manifest](../scripts/phase12/index-manifest.cjs) adds seven justified indexes. App model declarations and autoIndex/startup safety behavior were preserved. The [migration](../scripts/phase12/migrate-indexes.cjs) remains local-only, additive and repeatable; it additionally refuses an explicitly requested geospatial-version mismatch. Actual apply and repeat runs exited 0. A fresh negative test created a conflicting v4 geo index and verified that migration refused replacement while preserving it.

| Index | Collection | Key | Actual size MiB |
| --- | --- | --- | ---: |
| p12b_city_offer_geo | offers | {"city":1,"status":1,"isActive":1,"location":"2dsphere"} | 0.8 |
| p12b_business_offer_rank | offers | {"business":1,"status":1,"isActive":1,"isFeatured":-1,"priorityRank":-1,"createdAt":-1,"_id":-1} | 2.2 |
| p12b_offer_dashboard_cover | offers | {"status":1,"isActive":1,"moderatedAt":1,"startsAt":1,"expiresAt":1} | 0.5 |
| p12b_offer_moderation_history | offers | {"moderatedAt":1,"createdAt":1,"status":1} | 1.9 |
| p12b_payment_revenue_cover | payments | {"status":1,"type":1,"verifiedAt":1,"createdAt":1,"amount":1} | 2.0 |
| p12b_transaction_revenue_cover | transactions | {"status":1,"date":1,"platformCommission":1} | 1.1 |
| p12b_worker_dashboard_cover | workers | {"isActive":1,"createdAt":1} | 0.9 |

Measured total new-index storage: **9.4 MiB**. More indexes add write/storage cost, especially four new offer indexes; no claim of free write amplification is made. Geo version 3 is explicit to avoid introducing a v4-only new index into the checked-in MongoDB 6 deployment plan; [MongoDB documents the v4 default introduced in 8.3](https://www.mongodb.com/docs/manual/core/indexes/index-types/geospatial/2dsphere/). MongoDB 6 compatibility/performance itself was not tested: the local server is 8.3.4, and existing indexes were not downgraded.

**Future operational ordering:** deploy all mobile geo callers with an explicit location key before adding the second geo index. Otherwise old callers can fail as the trial demonstrated. This is a deployment prerequisite, not a deployment performed here. Existing index conflicts need separately approved manual handling; no records or indexes were dropped. Previous Worker startup safety and the 30/20 max pools were preserved.

## 4. Before/after latency, query work and throughput

25 sequential samples per endpoint, same guarded main fixture and HTTP paths, with request-tagged MongoDB profiling. Profiling was restored afterward. Values are milliseconds unless stated. Every run is retained; the earlier warm and refreshed-pressure baselines are deliberately distinguishable.

| Endpoint | Step 4 historical p95 | Earlier warm Step 4B before p95 | Refreshed before p95 / p99 | Final after p95 / p99 | Sequential RPS before → after |
| --- | ---: | ---: | --- | --- | --- |
| nearby | 1666.77 | 1194.40 | 6517.59 / 9033.10 | 1030.61 / 1128.58 | 0.20 → 1.31 |
| business | 226.10 | 318.35 | 970.13 / 1098.31 | 26.84 / 27.07 | 1.19 → 43.02 |
| dashboard | 520.71 | 519.89 | 2733.60 / 2998.42 | 1185.06 / 1250.57 | 0.49 → 1.07 |

| Endpoint | Tagged read commands | Documents examined | Keys examined | Example uncompressed JSON bytes before → after |
| --- | --- | --- | --- | --- |
| nearby | 1 → 1 | 202030 → 4004 | 102030 → 3032 | 57671 → 26131 |
| business | 3 → 3 | 100002 → 23 | 100003 → 23 | 20095 → 20095 |
| dashboard | 24 → 22 | 901106 → 118 | 1100222 → 901238 | 546 → 546 |

Examined documents are summed across tagged read commands and can include repeated fetches; they are not distinct returned records. The asynchronous impression update is not part of that tagged read count. API payload sizes are body bytes, not transport/header size. [Full profiles](../tmp/phase12-step4b/heavy-profile-before.json), [final profiles](../tmp/phase12-step4b/heavy-profile-after.json), [final plans](../tmp/phase12-step4b/final-plan-summary.json) and complete raw explains retain the evidence.

The refreshed before→after values and plan/document reductions are shown without omitting the faster historical samples. **Dashboard after latency is nevertheless slower than the earlier low-pressure Step 4 session.** No unconditional cross-session dashboard speedup is claimed. A shared workstation, a session pause, changing free RAM and cache state prevent attributing every latency difference solely to code. The geo index benefit also depends on city/radius selectivity: 100 synthetic cities sharing one location exaggerate cross-city geo candidates; a single dense real city can still require extensive exact-count/eligibility work.

## 5. Repeat load tests and acceptance

Same local hardware/API ports, MongoDB 8.3.4 standalone with 0.5 GiB WiredTiger cache, k6 2.4.0, 30/5 mobile and 20/2 admin pools, unchanged Step 4 workload modules and **core p95 <500 ms / heavy p95 <2000 ms / unexpected failure <1%** thresholds. Rate limiting stayed enabled with production-mode behavior and real loopback client bindings; no spoofed forwarded headers or increased rate budgets. These are isolated process/database tests on a shared 12-logical-CPU i5-13420H / 15.63 GiB Windows workstation, not the Docker/Nginx/TLS path. Synthetic actor/history sparsity and quota-only subscription limitations from Step 4 remain.

VU scenarios use 3–7-second pauses. Arrival tests use zero think time, 5 preallocated and 25 maximum VUs. Each scheduled stage is 60 seconds except the explicitly labeled 30-second diagnostic. Completion/draining extends wall time. Conditional runtime revalidation adds HTTP calls, so actual HTTP RPS can exceed offered iteration rate. No new 30-minute soak was run.

New actors mostly have empty booking/payment histories and only 30 saved offers; the new business owns only the synthetic offers created in Step 4. Large histories remain concentrated on older synthetic actors and are covered by dedicated query/contract tests, not uniformly exercised by every mixed-load client. The quota-only synthetic subscription is not a completed purchase/settlement workflow. These fixture limits prevent calling this a production traffic simulation.

| Stage | Configured/preallocated VUs | Scheduled duration | HTTP calls | Actual RPS | Accepted p50 / p95 / p99 | Core / heavy p95 | 429 / dropped | Exit |
| --- | ---: | --- | ---: | ---: | --- | --- | --- | ---: |
| before-normal-25 | 25 | 60s | 313 | 4.72 | 8.15 / 1118.75 / 1651.71 | 110.18 / 1258.41 | 0 / 0 | 0 |
| before-arrival-8 | 5 | 60s | 489 | 8.00 | 6.19 / 1099.72 / 1359.97 | 15.35 / 1324.41 | 0 / 1 | 0 |
| after-normal-5 | 5 | 60s | 64 | 0.99 | 22.84 / 240.45 / 838.56 | 138.93 / 838.19 | 0 / 0 | 0 |
| after-normal-10 | 10 | 60s | 125 | 1.88 | 19.26 / 635.99 / 918.16 | 128.36 / 904.11 | 0 / 0 | 0 |
| after-normal-25 | 25 | 60s | 311 | 4.68 | 17.23 / 718.90 / 809.38 | 226.03 / 792.41 | 0 / 0 | 0 |
| after-normal-50 | 50 | 60s | 637 | 9.51 | 16.24 / 813.78 / 1147.74 | 461.19 / 1073.89 | 0 / 0 | 0 |
| after-normal-100 | 100 | 60s | 1178 | 17.59 | 24.65 / 2667.50 / 5540.45 | 1790.61 / 4575.27 | 0 / 0 | 99 |
| after-arrival-4 | 5 | 60s | 251 | 4.18 | 15.44 / 705.65 / 777.28 | 37.35 / 763.16 | 0 / 0 | 0 |
| after-arrival-8 | 5 | 60s | 493 | 8.22 | 14.63 / 747.52 / 841.18 | 27.64 / 840.31 | 0 / 0 | 0 |
| after-arrival-15 | 5 | 60s | 911 | 15.13 | 13.42 / 760.45 / 1207.63 | 189.72 / 1080.16 | 15 / 8 | 0 |
| diagnostic-normal-100 | 100 | 30s | 595 | 15.52 | 29.29 / 4191.85 / 4381.33 | 4182.47 / 4235.30 | 0 / 0 | 99 |
| final-normal-5 | 5 | 60s | 62 | 0.96 | 25.87 / 703.73 / 769.82 | 147.92 / 769.64 | 0 / 0 | 0 |
| final-normal-10 | 10 | 60s | 126 | 1.95 | 20.75 / 203.42 / 807.63 | 101.34 / 810.02 | 0 / 0 | 0 |
| final-normal-25 | 25 | 60s | 308 | 4.66 | 16.99 / 770.58 / 1091.12 | 335.97 / 874.14 | 0 / 0 | 0 |
| final-normal-50 | 50 | 60s | 632 | 9.53 | 15.74 / 824.84 / 945.31 | 394.06 / 925.83 | 0 / 0 | 0 |
| final-normal-100 | 100 | 60s | 1190 | 17.44 | 41.35 / 2455.74 / 4010.54 | 1605.96 / 3649.42 | 0 / 0 | 99 |
| final-arrival-4 | 5 | 60s | 249 | 4.15 | 15.67 / 746.36 / 839.49 | 29.12 / 834.82 | 0 / 0 | 0 |
| final-arrival-8 | 5 | 60s | 491 | 8.11 | 14.23 / 747.81 / 890.41 | 86.21 / 884.21 | 0 / 0 | 0 |
| final-arrival-15 | 5 | 60s | 918 | 15.30 | 13.34 / 775.23 / 923.79 | 36.50 / 891.11 | 208 / 4 | 0 |

Candidate 5/10/25/50-VU stages passed; candidate 100 VUs failed both latency budgets and stopped escalation. Its nearby p95 was 6625.80 ms and dashboard p95 5530.58 ms; several core endpoints also stalled. Candidate 15 RPS passed latency but produced 15 rate-limited calls and 8 drops. Those candidate results predate removal of financial response sharing and are not final-handler qualification.

Final no-sharing handler stages passed at **5/10/25/50 VUs**. Final 100-VU exit: 99; core/heavy p95 1605.96/3649.42 ms. Final arrival progression ended at **15 offered RPS: 208 rate-limited responses, 4 dropped iterations, exit 0**. 25 RPS was not executed because its preceding stage was unqualified. k6 exit 0 does not override throttling/drop/resource acceptance conditions. No threshold was relaxed.

All recorded application-load unexpected failure rates were zero; expected 429s at 15 RPS are reported separately. No observed application crash, database timeout or financial-record mutation is hidden as a pass. The 30-second 100-VU diagnostic is not promoted over the failed 60-second acceptance result.

Actual RPS in the table includes all status codes; latency trends include accepted responses. The final arrival stop recorded 918 total calls, 710 successful responses (11.83 successful RPS), 208 explicit 429s and 4 unstarted iterations. It is not a qualified sustainable rate, even when accepted-response latency passes.

Request source IPs are tied to VUs. Fast unpaced iterations can concentrate requests on a few reusable VUs/IPs and exhaust the unchanged 15-minute per-IP allowance; new VU allocation also takes time. This is distinct from server-wide request capacity and from many real clients with ordinary think times. Redis would not bypass those policy budgets. No IP spoofing/rotation or limiter reset was used to obtain a pass.

## 6. CPU, RAM, event loop and connection behavior

Host CPU is a whole-machine percentage; Node/generator one-core CPU percentages are not the same denominator. Memory figures below are MiB except minimum free host GiB. Five-second samples can miss short peaks; MongoDB connection totals include monitoring/collector sockets.

| Stage | Peak host CPU | Min free GiB | Peak mobile / admin RSS | Peak Mongo RSS | Mongo connections | Generator one-core CPU / RSS |
| --- | ---: | ---: | --- | ---: | ---: | --- |
| before-normal-25 | 28.7% | 3.04 | 120.0 / 121.1 | 862 | 35 | 1.6% / 92.9 |
| before-arrival-8 | 34.7% | 3.02 | 126.0 / 120.9 | 864 | 27 | 2.5% / 47.1 |
| after-normal-5 | 21.7% | 3.41 | 97.2 / 108.3 | 753 | 19 | 1.0% / 42.5 |
| after-normal-10 | 50.2% | 2.95 | 98.7 / 109.4 | 755 | 26 | 2.6% / 52.8 |
| after-normal-25 | 27.8% | 3.10 | 116.4 / 111.8 | 757 | 31 | 5.9% / 85.0 |
| after-normal-50 | 41.7% | 3.49 | 152.3 / 113.3 | 764 | 35 | 7.3% / 135.6 |
| after-normal-100 | 37.4% | 3.45 | 237.4 / 115.6 | 766 | 52 | 12.5% / 248.7 |
| after-arrival-4 | 28.1% | 3.62 | 237.7 / 115.7 | 766 | 50 | 4.1% / 44.1 |
| after-arrival-8 | 31.9% | 3.64 | 234.0 / 116.3 | 765 | 24 | 3.4% / 44.9 |
| after-arrival-15 | 52.6% | 3.14 | 238.9 / 116.8 | 766 | 29 | 6.8% / 56.1 |
| diagnostic-normal-100 | 40.3% | 3.55 | 165.0 / 110.2 | 746 | 44 | 9.3% / 224.3 |
| final-normal-5 | 26.3% | 2.47 | 96.4 / 110.1 | 701 | 25 | 1.2% / 42.8 |
| final-normal-10 | 24.1% | 2.38 | 100.6 / 110.6 | 733 | 26 | 3.1% / 53.7 |
| final-normal-25 | 29.9% | 2.43 | 112.8 / 113.6 | 742 | 30 | 4.0% / 88.0 |
| final-normal-50 | 100.0% | 2.43 | 158.6 / 114.9 | 743 | 33 | 6.5% / 135.1 |
| final-normal-100 | 41.0% | 2.08 | 242.3 / 119.1 | 756 | 52 | 8.9% / 255.9 |
| final-arrival-4 | 27.2% | 2.32 | 243.9 / 118.9 | 755 | 52 | 3.2% / 42.2 |
| final-arrival-8 | 39.4% | 1.92 | 240.0 / 119.5 | 738 | 26 | 4.1% / 45.1 |
| final-arrival-15 | 33.4% | 1.96 | 240.9 / 120.6 | 741 | 28 | 6.3% / 47.2 |

| Stage | Peak mobile / admin pool sockets | Peak wait queue | Mean checkout wait delta ms | Peak loop p99 ms | Wait/operation timeouts delta |
| --- | --- | --- | --- | --- | --- |
| before-normal-25 | 15 / 13 | 0 / 0 | 1.98 / 0.09 | 34.41 / 33.44 | 0 / 0 |
| before-arrival-8 | 7 / 13 | 0 / 0 | 0.02 / 0.08 | 34.60 / 34.24 | 0 / 0 |
| after-normal-5 | 7 / 5 | 0 / 0 | 0.38 / 1.62 | 38.34 / 37.95 | 0 / 0 |
| after-normal-10 | 9 / 10 | 0 / 0 | 0.80 / 3.96 | 152.31 / 136.58 | 0 / 0 |
| after-normal-25 | 13 / 11 | 0 / 0 | 3.16 / 2.22 | 52.69 / 44.86 | 0 / 0 |
| after-normal-50 | 15 / 13 | 0 / 0 | 9.31 / 0.52 | 144.70 / 125.11 | 0 / 0 |
| after-normal-100 | 30 / 15 | 11 / 0 | 35.78 / 1.53 | 1000.34 / 142.21 | 0 / 0 |
| after-arrival-4 | 30 / 13 | 0 / 0 | 0.03 / 0.18 | 41.52 / 41.48 | 0 / 0 |
| after-arrival-8 | 6 / 11 | 0 / 0 | 0.04 / 0.47 | 36.90 / 36.90 | 0 / 0 |
| after-arrival-15 | 10 / 12 | 0 / 0 | 0.08 / 0.24 | 214.17 / 229.90 | 0 / 0 |
| diagnostic-normal-100 | 23 / 14 | 3 / 0 | 148.01 / 4.27 | 619.18 / 139.59 | 0 / 0 |
| final-normal-5 | 9 / 9 | 0 / 0 | 0.07 / 0.08 | 42.50 / 40.53 | 0 / 0 |
| final-normal-10 | 9 / 10 | 0 / 0 | 1.54 / 6.05 | 69.73 / 55.87 | 0 / 0 |
| final-normal-25 | 11 / 12 | 0 / 0 | 5.32 / 1.25 | 157.94 / 76.55 | 0 / 0 |
| final-normal-50 | 15 / 11 | 0 / 0 | 7.53 / 0.34 | 196.61 / 88.60 | 0 / 0 |
| final-normal-100 | 30 / 15 | 5 / 0 | 34.80 / 3.14 | 507.77 / 190.84 | 0 / 0 |
| final-arrival-4 | 30 / 15 | 0 / 0 | 0.04 / 0.05 | 42.17 / 40.08 | 0 / 0 |
| final-arrival-8 | 5 / 14 | 0 / 0 | 0.03 / 1.70 | 108.27 / 126.55 | 0 / 0 |
| final-arrival-15 | 7 / 14 | 0 / 0 | 0.07 / 0.23 | 92.86 / 92.73 | 0 / 0 |

Historical Step 4's low queue waits did not justify raising pools. Candidate 100-VU mobile samples reached 28 checked-out sockets, queue depth 11, cumulative max checkout wait about 706 ms and event-loop maximum around 1000 ms. The admin pool did not show the same queue saturation. Final-handler measurements are separately labeled in the table. This is observed backpressure/loop-delay evidence, not proof that every delay has one cause.

The separate pre-final candidate diagnostic added local-only event-loop utilization/GC telemetry: mobile peak ELU **87.8%**, maximum loop delay 619.18 ms, maximum observed GC event 39.51 ms; admin ELU 12.8%, loop delay 196.08 ms and GC 31.02 ms. GC duration alone does not explain the largest mobile pauses. JSON/schema/BSON work, scheduling and database waits require deeper CPU/I/O profiling before assigning an exact hotspot. Initial step-load bursts also matter; this is not a separately warmed/ramped steady-state capacity test. No unsupported claim of CPU-only, GC-only or hardware-only saturation is made.

Resource review: nearby body size was reduced; native design fields remain necessary. Business queries were already bounded but had inefficient sorts. Read paths do not process base64 uploads; large image conversion/15 MiB request parsing remains a separate potential blocking workload, not measured here. Existing access logging remained enabled for equivalent measurement. Topbar and dashboard use the same React Query comparison key at 7 days, so their active identical request is already deduplicated; unused fetchStats uses a different shape/key but is not an observed duplicate caller. Existing mobile cancellation/single-flight/debounce changes were preserved. No frontend design change was necessary.

## 7. Maximum verified passing workload and limits

Highest passing final-handler mixed VU stage: **50 VUs, 60 scheduled seconds, 632 calls, 9.53 actual RPS**. Highest passing final-handler arrival stage: **8 offered iterations/second, 8.11 actual HTTP RPS for 60 scheduled seconds**, without dropped iterations or throttling. These distinct scenarios are not interchangeable.

Historical Step 4 qualified only 4.05 RPS for a minute and a separate 5-VU long soak; the earlier untouched-source warm reruns also passed 25 VUs/8 RPS. Therefore no precise production-capacity multiplier is asserted. Registered rows, active users, allocated VUs, active VUs, in-flight HTTP requests, RPS, database checkouts/commands and sockets remain different quantities. One lakh synthetic records is not one lakh concurrent users. Multi-hour soak, real-client traffic distributions, version-parity staging, TLS/proxy behavior and multi-instance behavior remain unverified.

## 8. Remaining bottlenecks

1. Nearby exact totals and visibility joins remain proportional to eligible candidates; the current 1000-candidate city still performs roughly 4000 examinations. Hot dense-city/large-radius/search workloads need further measured work, not a promise that this compound index makes every geo query constant time.
2. Dashboard exact global financial/count reads still scan many index keys. Correct write-maintained rollups need transactionally consistent accounting for verification, refunds, deletions, historical timestamps and policy changes across both backends before they can replace authoritative reads.
3. Higher-load mobile pool queuing and non-GC loop delay remain. Admin numbered-list exact counts can still fetch large document sets on empty/unindexed filters; cursor paths avoid some exact totals, but this phase did not rewrite every list/count endpoint.
4. Arrival generation at 15 RPS produced dropped iterations and IP-policy throttling despite passing latency. Its generator stayed below CPU/RAM saturation in sampled intervals, but the exact scheduling/drop mechanism is not proven. Preallocation/pacing/NAT policy need a separate controlled qualification; no identity rotation or limiter bypass was used.
5. The local MongoDB version differs from checked-in mongo:6 Compose; a Redis design alone cannot resolve version parity, security, deployment correctness, all index scans, write consistency or loop stalls.

## 9. Dynamic UI runtime and Redis integration design — not implemented

Current [mobile runtime](../mobile/backend/src/services/uiRuntimeService.js) and [admin runtime](../website/backend/src/services/uiRuntimeService.js) reuse the base snapshot when a campaign targets the same release. Their ETag excludes volatile clock fields and is checked after resolving current publication/campaign state. Measured runtime 200 and 304 each still perform **4 reads** (p95 21.18 / 23.07 ms). It was not a primary heavy endpoint, so no new runtime response cache was introduced. Fresh campaign, publish, rollback, expiry and persisted-head tests remain enabled.

| Endpoint/data | Proposed cache/key dimensions | TTL / policy | Expected benefit and limits |
| --- | --- | --- | --- |
| Public nearby offers | discovery:vN:city:cityPolicyVersion:category:normalizedExactLatLon:radius:searchHash:sort:cursorHash:locale | Initial 5–15 s upper bound, shortened to every relevant visibility/rank/time transition; no stale page after a boundary | Avoid repeated geo/facet work on true hot keys. Eligibility revalidation and impression writes remain; do not promise zero DB operations. Exact-coordinate keys may have poor real-user hit rate. |
| Public business metadata / offer pages | business:vN:id:contentVersion:locale; separate page/filter/cursor keys | Metadata 30–60 s only with fresh visibility/version checks; offer pages 5–15 s and validity-boundary expiry | Lower priority after the 23-document bounded query. Current 3 reads may only fall to 1–3 depending on required checks; no guaranteed material capacity gain. |
| Published UI immutable release/revision content | ui:snapshot:releaseId:rendererVersion:schemaVersion:locale; immutable assets by hash | Up to 1 h for immutable content; current head, campaign clock/scope and mutable asset policy still authoritative | Ideal no-asset/no-city-policy case can reduce 4 reads to 2 by reusing immutable release/revision work. Scoped-city and asset checks can reduce that saving. ETag 304 remains state-aware. |
| Admin dashboard | Separate authenticated permission/tenant/policy-version namespace for any approved operational rollup | **Financial full-response TTL 0 / bypass** until exact rollups and invalidation are proven; optional nonfinancial counters 5–15 s only with an approved freshness contract | Redis does not make stale financial totals authoritative. The rejected in-flight response-sharing candidate is not deployed. |
| Authentication, authorization, wallet balances, private user/payment/booking/saved-offer histories | **No shared public cache** | Bypass | Do not store decisions, tokens, balances or private rows in a shared public namespace. Authorization still runs for every protected request. |

**Location/cursor correctness:** a coarse grid key cannot safely reuse exact distances, radius inclusion, order, totals or cursors. First implementation should use exact normalized coordinates, or cache candidates only and recompute the entire exact eligibility/rank/page contract. Never substitute a bucket-based approximate count or silently remove expired entries from a cached short page; a boundary/mismatch must miss and recompute.

**Expiry/invalidation:** offer creation/edit/moderation/deletion, approval, category/city enablement, business verification/profile changes and feature changes invalidate relevant discovery/business versions after successful DB commit. Earliest expiresAt, featuredUntil and future startsAt activation determine a strict validUntil; if complete boundary metadata is unavailable, bypass caching for that case. New future activations must not be hidden until an arbitrary TTL expires. Validate cached returned IDs against current public offer/business/city policy and fall back to a full query on any mismatch.

**Publish/rollback/campaigns:** always resolve the authoritative current head before selecting an immutable cached release; rollback can reuse older immutable content only when the current head selects it. Re-evaluate schedule/city eligibility against current time and nextTransitionAt. Asset enable/archive/delete changes require current policy validation; immutable bytes alone are insufficient. Never serve an enabled stale release when current publication state cannot be verified; preserve native fallback/failure behavior.

**Races/stampedes/failure:** use versioned writes plus reliable post-commit invalidation/outbox; compare the version again before caching a fill so an old fill cannot resurrect invalid data. A short lease and bounded follower wait/jitter prevent a hot-key herd; after a bounded wait, use MongoDB rather than indefinite lock waiting. Cache read deadlines/circuit breaking must fall back to the existing bounded DB path. No stale financial/authorization response is a fallback. Plan cache rollout independently from API writes and test Redis loss explicitly in a later phase.

**Workload reduction is conditional, not measured:** on a genuine nearby hit, replacing the 4004-examination aggregation with a bounded current-eligibility check could reduce examined work substantially (for example, about 80 checks would be roughly 98% fewer examinations), while retaining analytics writes. Actual hit rate, invalidations and checks determine the real saving. For a fully cacheable hot immutable value, ideal backend-fill frequency is roughly one per TTL rather than one per request; that formula does not apply to authoritative head/schedule/permission reads. No RPS gain is promised here.

**Memory planning:** the actual nearby response body is about 26 KiB. An illustrative 5000 hot entries ×26131 bytes ×1.5 metadata/allocator factor is about 187 MiB; 2× operating headroom is about 374 MiB. This is an estimate for a later bounded pilot, not measured Redis use or a production sizing promise. Exact coordinates ×cities ×categories ×languages ×pages can explode key cardinality; cap entries/bytes, track hit/eviction rates and use a cache-only eviction policy. Store URLs/metadata rather than base64 media. No Redis process, package or deployment change was made.

## 10. Actual regression results

All measured loads finished before regressions. Tests use isolated local MongoDB, two Node test-file workers to bound RAM, retained synthetic fixtures and the real-Mongo Dynamic UI test prerequisite. Browser APIs are mocked; native-device and signed Android/iOS builds were not performed.

| Suite/check | Passed | Failed | Skipped | Exit | Evidence |
| --- | ---: | ---: | ---: | ---: | --- |
| step4b-optimization | 7 | 0 | 0 | 0 | [log](../tmp/phase12-step4b/regression-final/step4b-optimization.log) |
| mobile-backend | 139 | 0 | 0 | 0 | [log](../tmp/phase12-step4b/regression-final/mobile-backend.log) |
| website-backend | 118 | 0 | 0 | 0 | [log](../tmp/phase12-step4b/regression-final/website-backend.log) |
| pagination | 8 | 0 | 0 | 0 | [log](../tmp/phase12-step4b/regression-final/pagination.log) |
| optimization | 7 | 0 | 0 | 0 | [log](../tmp/phase12-step4b/regression-final/optimization.log) |
| pool-stability | 5 | 0 | 0 | 0 | [log](../tmp/phase12-step4b/regression-final/pool-stability.log) |
| frontend-transport | 3 | 0 | 0 | 0 | [log](../tmp/phase12-step4b/regression-final/frontend-transport.log) |
| monitor | 3 | 0 | 0 | 0 | [log](../tmp/phase12-step4b/regression-final/monitor.log) |
| mobile-frontend | 97 | 0 | 0 | 0 | [log](../tmp/phase12-step4b/regression-final/mobile-frontend.log) |
| mobile-types | — | — | — | 0 | [log](../tmp/phase12-step4b/regression-final/mobile-types.log) |
| admin-ui | 24 | 0 | 0 | 0 | [log](../tmp/phase12-step4b/regression-final/admin-ui.log) |
| admin-json | 5 | 0 | 0 | 0 | [log](../tmp/phase12-step4b/regression-final/admin-json.log) |
| admin-build | — | — | — | 0 | [log](../tmp/phase12-step4b/regression-final/admin-build.log) |
| admin-vite | — | — | — | 0 | [log](../tmp/phase12-step4b/regression-final/admin-vite.log) |
| admin-routes | — | — | — | 0 | [log](../tmp/phase12-step4b/regression-final/admin-routes.log) |
| admin-lint | — | — | — | 0 | [log](../tmp/phase12-step4b/regression-final/admin-lint.log) |
| public-tests | 13 | 0 | 0 | 0 | [log](../tmp/phase12-step4b/regression-final/public-tests.log) |
| public-types | — | — | — | 0 | [log](../tmp/phase12-step4b/regression-final/public-types.log) |
| public-build | — | — | — | 0 | [log](../tmp/phase12-step4b/regression-final/public-build.log) |
| admin-browser | — | — | — | 0 | [log](../tmp/phase12-step4b/regression-final/admin-browser.log) |

Actual automated test total: **429 passed, 0 failed, 0 skipped**. This reconciles to the prior 422 plus seven Step 4B checks. Builds, type checks, route loading, lint and mocked browser workflow are separate exits, not added to that total. Every final regression command exited 0. Existing lint warnings remain in the log; exit 0 does not mean zero warnings. Real financial/pagination tests exercise native MongoDB operations with both preserved and optimized controllers; old Step 2 snapshot comparisons are explicitly retained historical-contract checks.

## 11. Nonzero results and limits retained

- The old historical failures, warm passing before reruns, refreshed profiles, rejected projection candidate, 100-VU failure, 15-RPS unqualified run and failed diagnostic are all preserved. The expected migration conflict returns nonzero inside a passing assertion; no failing test was removed or skipped.
- Initial harness startup lacked its shared helper import paths and was corrected before timed measurements. An explain collector initially found no retained profiler command and failed; the final collector captures fresh tagged commands and succeeded. These harness failures are not represented as application or performance passes.
- The new freshness fixture initially exceeded MongoDB's 63-character database-name limit and left setup awaiting cleanup. The generated name was bounded and failed setup now closes its connection; all original freshness assertions remain. Logs retain that failed setup. The final concurrent-write assertion passed. The rejected sharing helper remains only under scripts/phase12-step4b for inspection/tests.
- Query plans/profile capture, index trials and correctness fixtures run outside timed load stages. Monitoring can perturb short intervals and miss brief peaks. No exact concurrent production-user capacity, absolute saturation knee or universally faster dashboard wall time is certified.

## 12. Existing security and production blockers

Pre-existing blockers remain: OTP response/delivery hardening ([auth controller](../mobile/backend/src/controllers/authController.js)); client-trusted wallet funding and settlement/race boundaries ([wallet controller](../mobile/backend/src/controllers/userController.js)); broad admin permissions, provider workflows, webhook configuration, deployment secret defaults/provisioning, process-local limiter stores across replicas, backups/restore, TLS/proxy/resource limits and production observability. No credentials are reproduced. Public business-detail visibility currently follows its existing active/city-offers checks rather than adding a new verification/active-city rule; review that policy separately before production. No performance optimization is a security approval.

## 13. Artifacts, next priorities and completion verdict

Reproducible scripts are under [scripts/phase12-step4b](../scripts/phase12-step4b/README.md). Raw files under tmp/phase12-step4b include both before runs, every candidate/final/diagnostic execution/summary/metric/monitor log, source snapshots/hashes, contracts, fresh/earlier/rejected profiles, query plans/index sizes, migration/repeat/expected-conflict logs and financial snapshots. Final regressions are in regression-final; earlier regressions are retained in regression. Final browser output is artifacts/phase12-step4b-browser-final. Credentials remain in the existing Git-ignored private directory. No old Step 4 measurement was overwritten.

Next priorities are a controlled longer staging soak at the verified workload, a representative dataset/version/proxy topology, investigation of the new higher-load loop/pool delays, targeted remaining exact-count plans, and a correctness-first rollup/cache implementation review. Resolve security/financial/deployment blockers before any production rollout. Those next phases were not implemented here.

Temporary owned API, Vite and MongoDB services were stopped after validation. Cleanup verified ports 5140, 5141, 5187, 27038 and 27039 closed, with owned MongoDB PID/data-directory checks before shutdown; see tmp/phase12-step4b/cleanup.json. Intentional interrupt/connection-closure signals during this post-test cleanup are not application crashes or failed regression results. Synthetic data files, indexes, source snapshots, private test credentials and raw evidence were retained; no records or indexes were deleted.

**Final verdict: COMPLETE for Step 4B local query/index optimization, testing and Redis design; higher-load acceptance remains limited as reported.** No production deployment or next development phase was started.
