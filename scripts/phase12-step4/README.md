# Step 4 local baseline harness

This harness runs the existing Express apps, authentication, rate limiters, Socket.IO handlers and Step 3 MongoDB monitors. It adds test-only monitoring and request profiling wrappers. It does not change application business logic or deploy an observability service.

## Safety and prerequisites

- Use the existing dependencies; no npm installation is required.
- Read the project AGENTS.md and the versioned Expo documentation before editing code.
- Only `http://127.0.0.1:5140` and `http://127.0.0.1:5141` are accepted. Both servers bind to loopback. Redirects are disabled in k6. Outbound HTTP(S) from the backend wrappers is rejected unless loopback.
- MongoDB must be the isolated instance on `127.0.0.1:27039`. `guards.cjs` rejects credentials, SRV, remote hosts, URI options and databases outside `inquiryexperts_phase12_step4_*`.
- `setup.cjs` reads only the explicitly guarded, synthetic Step 2 fixture manifest. It clones into a new timestamped Step 4 database and creates synthetic users/subscriptions/chat records. It never drops a database, collection or index. Failed fixture attempts are retained.
- Put the official standalone k6 executable in `tmp/phase12-step4/tools/<release>/k6.exe`. The executed installation used Grafana's official GitHub release asset, v2.4.0. See https://grafana.com/docs/k6/latest/set-up/install-k6/.
- Generated passwords, signing keys, access tokens and metric credentials stay in `tmp/phase12-step4/private/`, covered by the sibling `.gitignore`. Never add that directory or tool binaries to Git. Do not print its files.
- The wrapper sets production-mode limiter behavior, disables trust-proxy processing and explicitly keeps rate limiting enabled at the source defaults (mobile 100/IP/15 min, admin 200/IP/15 min). Pools remain mobile 30/5, admin 20/2. The rest of the pool/timeout configuration comes from the existing validated environment configuration; inspect the measured manifest when reproducing.
- Actual loopback client bindings (`--local-ips`) model separate client IPs. Do not spoof forwarded headers or disable rate limiting. These results do not describe multiple users sharing one NAT IP.
- Metrics are test-only, loopback-bound and require a random bearer credential. Missing/wrong authentication returns 404. Scrapes do not consume application limiter buckets or enter HTTP request metrics.

## Setup

Run from the repository root in separate terminals:

```powershell
node scripts/phase12-step4/setup.cjs
node scripts/phase12-step4/server.cjs mobile
node scripts/phase12-step4/server.cjs website
node scripts/phase12-step4/prepare-auth.cjs
node scripts/phase12-step4/preflight.cjs
node scripts/phase12-step4/financial-snapshot.cjs before
```

The setup is additive, not a reset: each invocation allocates a new namespace. Do not run setup while a load stage is active. Test-only accounts use a generated bcrypt password; real mobile customer, business and admin password-login paths are checked before pre-issued synthetic tokens are used to isolate API load from repeated login cost.

## Load stages

`run.cjs <scenario> <unique-label> <VUs> <duration> <loopback-source-range>` writes the execution manifest, k6 summary, raw metric samples, console output and five-second monitoring snapshots. It samples both backends, MongoDB server status, host CPU/free RAM and load-generator CPU/RSS. All processes share this workstation; the generator and collector are part of the measured host resource envelope.

```powershell
node scripts/phase12-step4/run.cjs smoke smoke-example 5 30s 127.0.20.2-127.0.20.6
node scripts/phase12-step4/run.cjs normal normal-example 25 60s 127.0.21.2-127.0.21.26
```

For a long run, use pacing compatible with the unchanged 15-minute IP budget:

```powershell
$env:THINK_MIN='10'
$env:THINK_SPREAD='10'
node scripts/phase12-step4/run.cjs soak soak-example 5 30m 127.0.22.2-127.0.22.6
```

Do not run other benchmarks, tests, builds, fixture writers or database restarts during measured stages. Short normal/spike runs use 3–7 second think times unless explicitly overridden. Duration controls the active scheduling period; completed in-flight iterations may extend wall time by the configured graceful stop window.

Available entry scripts: `smoke.js`, `normal.js`, `stress.js`, `spike.js`, `soak.js`, `heavy.js`, `authentication.js`, `mixed.js`, `arrival.js`, `mutations.js`. `workload.js` defines the illustrative 75% customer / 20% business / 5% admin read activity mix and separate mutation/authentication functions. This is an assumption, not measured production traffic. The business read dashboard is represented by its existing business/offer/entitlement/payment sources; there is no invented business KPI route.

For endpoint tests set `ENDPOINT=nearby|business|dashboard`. Arrival-rate tests use `RATE` (iterations/second), `MAX_VUS` and `VUS` (preallocated VUs). Set both think-time variables to `0` when qualifying request arrival rates. A conditional runtime revalidation can add a request, so read actual `http_reqs.rate` rather than assuming iteration rate equals RPS. `PEAK_VUS` controls the spike/stress target. `MOBILE_URL`, `ADMIN_URL` and `FIXTURE` are configurable but still subject to target guards.

Default thresholds: core accepted reads p95 <500 ms, proposed heavy-operation p95 <2000 ms, unexpected failure <1%, semantic failure <1%. Authentication/heavy/mutation-only scripts omit irrelevant empty-series thresholds. Report 429 separately; a high throttled fraction cannot establish sustainable accepted capacity. Escalation above 25 VUs or any stress run requires `PRIOR_PASS_SUMMARY` pointing to a passing local summary. Stop increasing load after a threshold failure. The runner terminates a stage if host free memory falls below 512 MiB; monitor CPU, latency, failure rate and pool health before each next stage.

## Additional verification

```powershell
node scripts/phase12-step4/heavy-profile.cjs
node scripts/phase12-step4/socket.cjs
node scripts/phase12-step4/financial-snapshot.cjs after
node scripts/phase12-step4/summarize.cjs
node scripts/phase12-step4/regression.cjs
```

`heavy-profile.cjs` performs 25 sequential requests per endpoint with request-scoped MongoDB comments and restores the prior profiling setting in a `finally` block. Run it separately from k6. The reported query counts/documents examined are sums across tagged database commands, not concurrent-user capacity estimates. Profiling changes are limited to the synthetic Step 4 database. `socket.cjs` verifies 5/25/100 connections, synthetic message acknowledgements, outsider denial and cleanup; it is not a sustained WebSocket capacity certification. Its notifications are synthetic database/socket events only; no external push delivery occurs.

Regression needs the retained isolated MongoDB on 27038 for pagination tests and a local admin Vite server on 5187 for mocked browser checks. It runs suites serially, enables the real-Mongo Dynamic UI integration test on 27039, retains synthetic databases, and gives Step 3 restart tests their own new artifact directory. Unit-test rate-limit bypasses remain confined to their existing test fixtures; measured load stages never use those bypasses.

After stopping both backend wrappers, but before stopping isolated MongoDB, run `node scripts/phase12-step4/verify-no-target.cjs` to verify that absent protected targets cause refusal before k6 starts. The expected child exit 1 is asserted as a passing negative check. For report generation, `create-report.cjs` uses the actual result files; `STEP4_REPORT_OUTPUT` can select a temporary Markdown path when the editor requires an explicit patch to create the final docs file.

Review `docs/PHASE12A_STEP4_BASELINE_USER_LOAD_TESTING_REPORT.md` and raw outputs before interpreting results. Registered users, active accounts, VUs, simultaneous HTTP requests, RPS, DB operations and Socket.IO connections are different measurements. This local, single-process-per-backend, standalone MongoDB experiment does not certify a production user capacity or a deployment topology.
