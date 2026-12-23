# InquiryExperts VPS deployment readiness

## Phase VPS-01 Hostinger preflight

**Target** — existing Hostinger VPS for inquiry.business. Confirmed plan allocation is 4 vCPU, 16 GB RAM, 200 GB NVMe and 16 TB bandwidth, with included weekly backups and an AI web console. Qualify this allocation with the current workloads in place. Purchasing and upgrades are outside this phase.

This section supersedes the earlier 8-core sizing, replica counts and required Ollama startup below for the Hostinger target. The existing deployment drafts still implement the earlier topology. Treat them as reference material until the changes below are reviewed and validated.

### Verified status

| Item | Evidence |
|---|---|
| Public DNS | inquiry.business, www.inquiry.business and admin.inquiry.business returned IPv4 187.127.132.81. The same resolver returned NXDOMAIN for web-api.inquiry.business and app-api.inquiry.business. Matching DNS answers do not establish ownership or identify the running applications. |
| GitHub | Read-only ls-remote confirmed main at `d3d64379fad29ed505e85dc03ceb36bf9ed8b447`, matching local HEAD and cached origin/main. The working tree contains tracked edits and untracked files. Remote branch protections, environment approvals and workflow run status remain unverified. |
| Host inventory | Live resources, OS, hosted applications, backups, SSH and Docker remain unverified. The hPanel server identity and authenticated access details were unavailable. |

### Initial container budgets

| Service | Count | vCPU limit each | Memory limit each |
|---|---:|---:|---:|
| Mobile backend | 2 | 0.75 | 768 MiB |
| Website backend | 1 | 0.75 | 768 MiB |
| Admin frontend | 1 | 0.10 | 128 MiB |
| Public website | 1 | 0.10 | 128 MiB |
| Nginx gateway | 1 | 0.25 | 256 MiB |
| Cache Redis and rate-limit Redis | 1 each | 0.20 | 256 MiB |
| Prometheus | 1 | 0.25 | 768 MiB |
| Grafana | 1 | 0.15 | 384 MiB |
| Alertmanager | 1 | 0.05 | 128 MiB |
| Metrics collector | 1 | 0.10 | 128 MiB |

The proposed ceilings total 3.65 vCPU and 4.63 GiB. They neither reserve resources nor represent measured demand. Measure idle and peak headroom for the OS, TLS ingress and existing workloads before staging. Use current Redis maxmemory policies with 128 MiB cache and 64 MiB protected counters. Keep both private, preserve the Socket.IO adapter and verify sticky polling and cross-replica broadcasts. Atlas stays external with an initial per-server application pool ceiling of 65 before driver overhead. Exclude Ollama and its model loader from startup. Inventory every inference-backed feature, test fallback and record user-visible impact. If a required feature needs inference and lacks a working fallback, hold public launch until an approved compatible runtime is qualified.

Start Prometheus at seven days or 5 GB, with 3 GB additional WAL and compaction headroom. Rotate container logs at three 10 MiB files per container and cap host logs separately. Budget 25 GB for OS and operational tools, 30 GB for images and releases, 10 GB for telemetry, 10 GB for logs and 20 GB for restore scratch. Preserve at least 50 GB free and count the existing hosted footprint before allocating. Keep two tested release versions. Track bandwidth and disk growth weekly. Verify weekly Hostinger backup freshness and restore behavior in hPanel. Use off-host encrypted configuration backups daily and after changes, plus Atlas backups appropriate to the agreed recovery objectives. [Hostinger backup guidance](https://www.hostinger.com/au/tutorials/?p=53874)

### Exact execution order

1. In Hostinger hPanel open **VPS → Manage**. Record the assigned IPs, OS, plan, usage and backup timestamp. Compare the IPs with public DNS. Provide the verified SSH hostname/IP, port, username and host fingerprint through an authorized channel, or use the authenticated web terminal for the inventory below. Keep passwords and keys out of chat and avoid AI console automation for this inventory.
2. On the confirmed host, use an authorized SSH account and verify the host fingerprint before login. Run the following read-only commands. Record counts, ports and application owners, and redact sensitive names where necessary. An access error leaves that check pending.

```bash
cat /etc/os-release
nproc
lscpu
free -h
df -hT
lsblk -o NAME,SIZE,TYPE,ROTA,MOUNTPOINTS
uptime
vmstat 1 5
ss -lntup
systemctl list-units --type=service --state=running --no-pager
docker version --format '{{.Server.Version}}'
docker compose version
docker compose ls
docker ps --format '{{.Names}} {{.Image}} {{.Ports}}'
docker stats --no-stream
docker system df
```

3. Map each existing listener, vhost, Compose project, volume and certificate to an owner. Check the current ingress manager, backup policy and safe free ports. Obtain GitHub read-only evidence for branch protections, Actions history and environment reviewers. Resolve both missing API names in the DNS change plan. Keep existing DNS records in place during preflight.
4. After approval for staging preparation, update the renderer to 2 mobile and 1 website replica and exactly three Prometheus targets. Apply the budgets above, remove both Ollama services and their startup dependency, and align Linux metrics and alerts. Use a distinct project, internal volumes and unused loopback ports if approved to stage alongside existing services. Verify that host Nginx integration can be done without disrupting current vhosts. Keep the legacy workflow out of the staging release path because it performs port-based cleanup.
5. Validate container liveness on /health, readiness on /health/ready, authenticated Redis PING, gateway upstream checks, dashboard and alerting readiness, and TLS routes. Confirm restart and rollback. Monitor host CPU, steal, memory, OOM, disk, bandwidth, replica readiness, Redis, Atlas pools, sockets and notification delivery. Use private sandbox fixtures and verify the historical 516-test baseline against the selected release.
6. Qualify incrementally with an external load generator. Ramp 50, 100 and 250 VUs only while within headroom. Soak the accepted peak for at least 30 minutes and compare co-hosted application health before and during the run. Start with sustained total CPU below 75%, at least 20% memory available, at least 50 GB disk free, no OOM or CPU throttling that affects latency, and the latency and error limits below. On saturation stop the ramp and identify the bottleneck. Adjust measured budgets or query/load patterns first. Add one replica only where headroom and evidence justify it, then update Atlas pool and monitoring targets and repeat the soak. No capacity purchase decision precedes qualification.

**Approval boundary** — read-only authenticated host inventory is the next step. DNS, host changes, pushes, purchases and deployment require explicit approval. Public launch remains blocked on qualification, backup restoration, Android and sandbox payment verification.

19 December 2026 · Repository audit · **NO-GO for public traffic**

The next decision is approval to provision or use a named, restricted staging VPS and synthetic sandbox services. Resource purchase, credential rotation, production data access and public cutover require separate decisions. No remote inventory, cloud changes, CI runs, builds, payments or deployments were performed. No local infrastructure was installed. The existing working tree includes uncommitted backend, Android and admin changes and untracked source files. Review and include intended files before selecting a release SHA.

## 1. Evidence and availability

Reviewed Phase 12A reports for indexing/pagination, UI performance, queries, pooling, baseline and sustained load, distributed limits, horizontal scaling, monitoring and disk inventory, plus Steps 12A/12B, the [migration audit](NEW_LAPTOP_ENVIRONMENT_MIGRATION_AUDIT.md), deployment files and current source. Earlier measurements belong to different hardware and code.

- [Step 12B](PHASE12A_STEP12B_SECURITY_VERIFICATION_REPORT.md) recorded 521 raw passes, **516 unique**, zero failures/skips and ten additional checks. No fresh regression results. Retain a test-ID crosswalk and count new tests separately.
- [Step 9](PHASE12A_STEP9_HORIZONTAL_SCALING_REPORT.md) recorded four errors in 18,913 requests over 30 minutes at 250 VUs, about 10.4 requests/s. The 750-VU run hit local CPU saturation. Neither figure establishes VPS capacity. Earlier dense geospatial queries and native list rendering still merit profiling.
- [Step 10C](PHASE12A_STEP10C_LIVE_MONITORING_REPORT.md) and Step 12B leave integrated monitoring, old Grafana login and full fresh-image qualification open. The migration audit reported missing laptop services and stale processes. Treat all old volumes and locally generated secrets as unavailable.
- Source includes query/index improvements, vendored cache packages, separate limit counters, Socket.IO integration, security controls and monitoring dashboards. No application code changed here. VPS ownership, IPs, Atlas tier, DNS control, registry images, provider access, backups and GitHub environment protections are **unverified**.
- Local checks passed for both generated models, two loopback bindings only, 3+2 replicas, five scrape targets, stage-specific mobile host, no local MongoDB or old temp mounts, JS syntax, workflow YAML parsing and Bash syntax. This is structural evidence only. No Docker Compose engine validation, image pull, TLS, Nginx, app, Android, security, load, restore or rollback test ran.

## 2. Audit findings and proposed architecture

| Area | Finding and action before use |
|---|---|
| docker-compose.yml | Default starts local Mongo 6 even with Atlas, requires Ollama model download, defaults to one backend each, publishes 5012/5013/8088 broadly and permits mutable tags. Use the generated model only. |
| Both backend Dockerfiles | Node 22 Alpine, npm ci --omit=dev, vendored tarballs and broad COPY. Validate lockfile integrity, native dependencies, Redis module in collector and writable paths. Default runtime is root. Qualify unprivileged execution, pin base digests, scan images and review context contents. |
| Both SPA Dockerfiles and nginx.conf files | Node build to static Nginx with SPA fallback and asset caching. Admin needs repo root plus mobile assets. Public site needs website/frontend context, now with a Docker ignore file. Both default to production Vite URL. Inspect built JS and browser network for hardcoded origins. HTTP 200 alone can mask SPA routing errors. |
| Backend production settings | Three existing example files omit parts of the full runtime contract. Use deploy/vps/runtime.sample as an empty staging inventory. Both backends need authenticated Redis, explicit CORS, Mongo and distinct JWT keys. Mobile additionally needs OTP pepper/provider and all three Razorpay settings even for production-mode staging. |
| nginx/nginx.conf and scripts/configure-vps-nginx.sh | Existing HTTP gateway trusts private ranges and resets scheme to HTTP. Host script edits existing sites. Avoid that script on the new host. Dedicated TLS ingress overwrites forwarded headers, restricts hosts and blocks internal paths. Generated gateway passes HTTPS, keeps Docker DNS and uses a shared zone with dynamic resolution for sticky polling. Verify client IP through both hops, proxy trust of one, normalized URL denial, polling affinity behind NAT and reconnect after IP churn. Keep unrelated containers off trusted bridges. |
| Monitoring | docker-compose.monitoring.yml relies on temporary Windows files, local image selection, fixed network, Windows named pipe, personal scrape identities, single Redis credential and local-only alerts. Website lacks production Alertmanager URL there. New renderer scopes networks, supplies that URL, separates passwords, uses service accounts, static replica DNS and a private webhook file. Existing Windows, discovery and container rules still require Linux replacements. |
| CI | .github/workflows/deploy.yml can deploy on main/master pushes or confirmed dispatch. Environment names alone do not prove reviewer enforcement. It builds four SHA/latest tags, inspects manifests, copies only base Compose, gateway and host script, generates missing secrets on host, uses down and forced container removal by port, checks /health and prunes images. No coordinated recovery. **Disable its deploy path before any merge or push to release branches.** No workflow was changed or triggered here. |
| Quality | scripts/quality-check.ps1 includes mobile backend tests, mobile typecheck and web build/lint steps. It does not establish the entire Step 12B baseline. Require an independent clean regression job and signed test evidence. |

[Deployment files](../deploy/vps/) are review candidates. The renderer consumes both Compose files, Nginx and monitoring sources in a fresh CI checkout. It writes a standalone Compose JSON model and companion files once. Never combine that model with the old Compose files. Re-run contract tests whenever source configuration changes.

Traffic flows through host TLS Nginx to loopback 8088, then Docker Nginx to the two SPAs or mobile 5000 and website 5001. Three mobile processes and two website processes share Atlas, cache Redis and a separate noeviction Redis for limits. Socket.IO uses cache Redis pub/sub. Cache LFU budget is 128 MiB, limits 64 MiB. Both are volatile. Restarting limit Redis clears security counters. Test fail-closed behavior and approve persistence or compensating edge throttling before launch. Keep OTP, JWT, session revocation, payment idempotency, ledger and RBAC checks intact.

## 3. VPS sizing and network

**8 dedicated vCPU, 16 GiB RAM, 160 GB NVMe** is a reasonable single-environment trial on Ubuntu Server 24.04 LTS amd64 near Atlas and users. No HA or concurrency guarantee. Use a static IP and preferably 1 Gbps interface, measure latency, transfer caps, disk IOPS and CPU steal. Keep builds and load generators off-host. Never co-host these two generated environments on one machine because ports overlap.

| Workload | CPU ceilings | Approximate memory ceilings |
|---|---:|---:|
| 3 mobile + 2 website | 5 | 2.5 GiB |
| Two Redis services | 1.5 | 288 MiB |
| Gateway and SPAs | 1.25 | 512 MiB |
| Prometheus, Grafana, Alertmanager, collector | 1.5 | 1.72 GiB |
| Ollama and transient loader | 2.5 | 5.25 GiB |
| Host, TLS, agents and filesystem cache | reserve 1–2 | 3–4 GiB |

Container ceilings total about 10.25 GiB but 11.75 CPU cores can contend for eight. These are limits, not measured usage. Benchmark inference concurrently with API traffic. Move inference to a separate private host if it harms latency, or evaluate 12–16 cores and 32 GiB. Preserve the existing model path, verify model provenance and digest, prewarm and test registry outage. Keep 20% RAM and 25% disk headroom. Plan 20 GB OS, 35 images/releases, 15 model, 20 telemetry including WAL, 10 logs, 20 restore workspace and 40 free. Seven-day or 8 GB Prometheus retention is a starting cap. Alert on growth and test log rotation.

Atlas pool settings give 3×25 + 2×15 = 105 per-server application pool slots, minimum 68. Account for topology monitoring, extra clients, failovers and overlapping releases. Verify the actual tier limit, connection wait time and index plans before adding replicas. Scale later with a private multi-host load balancer, sticky sockets, shared HA Redis with TLS/ACL compatibility tested, externalized inference and centralized metrics. Update expected replica targets and pool budgets before scaling. Single-host Compose cannot survive host loss.

- Staging inbound TCP 443 from VPN only, SSH 22 from management VPN only. Apply provider and host IPv4/IPv6 controls. No public staging DNS needed with split DNS and DNS-01 validation. Production later opens 443 for approved public hosts, optional 80 for redirect only. Keep admin private where feasible.
- Bind gateway 8088 and Grafana 3005 only to loopback. Tunnel Grafana via SSH. Never publish 5000/5001, 5012/5013, 6379, 8082, 9090/9093, 9095/9096, 9400, 11434 or database ports. Check actual Docker firewall chains from an outside test client. See [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/).
- Outbound restricted DNS TCP/UDP 53, time UDP 123, HTTPS 443 for approved APIs, registry, GitHub, ACME, backups and notifications, and Atlas SRV-advertised TCP endpoints (typically 27015–27017). Use private connectivity where supported or restrict Atlas access to exact stable egress IPs. No wildcard Atlas access. Validate TLS chain, SRV resolution, replica failover and transactions.

## 4. Domains and credential controls

Production candidates are inquiry.business, www.inquiry.business, admin.inquiry.business, web-api.inquiry.business and app-api.inquiry.business. Staging inserts staging before inquiry.business in each name, including staging.inquiry.business itself. Supply an isolated HTTPS capture service at otp.staging.inquiry.business/send with no SMS forwarding. Legacy smartdial.online aliases and app.inquiry.business CORS need ownership and client compatibility decisions before cutover. No public monitoring DNS. Verify certificates cover apex and every nested host.

Use separate vault namespaces, provider projects, identities and keys. Record owner, version, access review, expiry and recovery contact without values. No secrets in artifacts, source, Vite/Expo public fields, logs, commands or tickets. Docker admins can inspect environment variables. Restrict daemon access as root-equivalent. Avoid shell tracing and expanded Compose output. Review existing repository history and old logs privately for exposures.

| Credential | Approved rotation procedure |
|---|---|
| Atlas | Separate least-privileged per-environment DB user. Create successor, validate TLS and transaction access, roll processes, drain old pools then revoke. Separate index management and backup roles. |
| JWT and OTP | Four independent high-entropy signing keys and separate pepper, each at least 32 random bytes encoded safely. Current single-key processes need a coordinated session invalidation and OTP expiry window. Avoid mixed keys across replicas. Replace provider token and verify delivery before revocation. Production chooses MSG91, Twilio or signed HTTPS webhook with its matching settings. |
| Razorpay | Isolate test account, key ID, API secret and webhook secret. Validate signatures and duplicate events in test mode. Coordinate endpoint switch, in-flight reconciliation and revocation. No live payment test. |
| Media and identity | Separate Cloudinary cloud, key/secret and restricted upload policy, Maps server key restricted by API/IP, Google client ID and Facebook app ID/secret with exact callback allowlists. Verify uploads, callbacks and deletion on fixtures. |
| GitHub and host | Protected branches, required reviewers, MFA, minimal workflow permissions, short-lived or scoped registry writer and separate pull-only host token. Pin actions by reviewed commit. Use read-only artifact access on VPS, verify run and commit. Retire legacy SSH key only after replacement access and recovery console test. |
| Monitoring and TLS | Independent Redis passwords, metrics bearer, bcrypt basic-auth files, Grafana bootstrap secret, notification URL, scoped DNS token and ACME account. Recreate consumers after changes. Grafana persisted users require explicit account reset. Test renewal and reload with nginx -t. |

No external rotation is authorized. After approval stage replacements in vault, snapshot configuration, canary test, switch consumers, confirm old credentials fail after revocation and record evidence. Never restore compromised credentials during rollback.

## 5. Ordered server and release procedure

Future operator steps only. Stop on any failed gate.

1. Approve target, budget, sandbox providers and recovery objectives. Disable the legacy deploy trigger, protect GitHub environments, review dirty files and select a clean main SHA. Install the reviewed build.yml draft under .github/workflows only after approval. Set environment variables DOCKERHUB_NAMESPACE, GATEWAY_IMAGE and OLLAMA_IMAGE to namespace and approved digest references. Use Nginx OSS ≥1.27.3 for [dynamic upstream resolution](https://nginx.org/en/docs/http/ngx_http_upstream_module.html). Configure DOCKERHUB_USERNAME and DOCKERHUB_TOKEN through protected secrets.
2. Create or select the approved clean server. Verify console access, SSH host fingerprint and second key login, then disable password and direct root SSH. Patch OS, enable time sync, VPN, security updates and both firewalls. Install Docker Engine and Compose plugin from [Docker’s Ubuntu repository](https://docs.docker.com/engine/install/ubuntu/), Nginx, Node 22, curl, jq, restic, cron, GitHub CLI and Certbot with DNS plugin. Use supported patched versions, Docker Engine ≥28 and Compose supporting up --wait. Enable Docker and cron. Remove default public vhost on this dedicated host.
3. In a clean root session create /srv/inquiry/staging/releases and /etc/inquiry/staging/runtime/textfile with restricted parent access. Install reviewed release.sh and backup.sh as root-owned mode 0750 /usr/local/sbin/ie-release and /usr/local/sbin/ie-backup. Never give a CI user unrestricted Docker or sudo. Configure read-only registry and GitHub artifact credentials via credential helpers.
4. Provision only synthetic Atlas fixtures and required indexes in a separate staging project. Put the approved cluster hostname alone in /etc/inquiry/staging/atlas-host. Populate runtime.env there from runtime.sample, root 0600. Use a percent-encoded mongodb+srv URI with database inquiry_staging and no query or fragment for the guard. Verify both services use the intended database. Use plain alphanumeric test key ID. Verify staging OTP sink, cloud media, OAuth and egress isolation separately. The guard checks database authority/path, OTP URL and test key prefix only.
5. Under that same private directory materialize metrics-token, redis-password and ratelimit-password matching runtime values, prometheus-password, alertmanager-password, grafana-password, notify-url, prometheus-web.yml and alertmanager-web.yml with matching bcrypt basic_auth_users for monitoring-prom and monitoring-alert respectively. Provision datasources.yml with Grafana UID inquiry-prometheus, proxy URL http://prometheus:9090 and matching basic auth in secureJsonData. Use fresh Grafana storage. Grant read access only to necessary mapped container UIDs via ACLs. Confirm readable mounts, no world access and correct file types.
6. Issue DNS-01 certificate named ie-staging. Replace documentation IP in edge.staging.conf with approved VPN range, install in host Nginx http context, validate nginx -t and reload. Test denied outside access and valid VPN DNS, HTTPS and renewal. Configure the private notification receiver and off-host backups before accepting traffic.
7. Dispatch protected candidate build for staging. Review quality, full regression record, vulnerability scans, image provenance and artifact digest independently in GitHub. Draft builds and pushes four amd64 images and packages digest references plus matching config. It does not SSH or deploy. Verify run ID, target and SHA against protected main. In an empty restricted directory on the VPS use the following with reviewed REPO, RUN and SHA values.

```bash
set -euo pipefail
umask 077
gh run download "$RUN" -R "$REPO" -n "staging-$SHA"
sha256sum -c candidate.sha256
tar tzf candidate.tgz
```

8. Compare checksum to independently approved record. Reject unexpected paths, links or files. A bundled checksum alone cannot authenticate a release. Extract as an unprivileged operator, inspect contents and install as root-owned immutable /srv/inquiry/staging/releases/$SHA. Validate the six image digests, environment marker and release scripts. Run Compose config --quiet with the same arguments as release.sh. Validate Prometheus rules and generated config using promtool, Alertmanager with amtool and Nginx inside an isolated candidate network. Confirm all image pins exist and model download can finish inside the timeout.
9. Run ie-release staging "$SHA" with clean environment and no inherited app variables. It serializes changes, checks staging bindings, pulls, converges with a 600 s wait, validates gateway and probes four TLS routes before updating current. Confirm five healthy backends, both Redis roles, completed model job, adapter and every monitoring target. Startup success does not imply every dependency works. Restart policies cover exited services, unhealthy running containers require alerting and controlled replacement.
10. On failure freeze changes and restrict ingress. Preserve sanitized events, previous SHA, configuration version and database compatibility record. Compose can partially update before failure. Reapply compatible previous vault configuration and run ie-release staging "$PREVIOUS_SHA". Verify all probes, asset hashes, synthetic login, ledger, sockets and alerts. Keep at least two known-good releases and images. Never use down -v, broad port cleanup or pruning during recovery. First release failure stays isolated. For incompatible writes pause writers and use the restore/reconciliation procedure. Rehearse maintenance downtime, no zero-downtime claim.
11. Only after separate launch approval repeat on a dedicated clean production host using production artifact, domain-specific TLS ingress, production CORS, cache namespace, verified provider configuration and production-only Atlas allowlist. Add equivalent production target checks before using ie-release production. Frontends are rebuilt with different origins, so verify actual production artifacts privately before DNS cutover. Keep previous origin available through DNS TTL.

## 6. Automated backups and disaster recovery

Proposed targets pending business acceptance and rehearsal. Database RPO ≤15 minutes and RTO ≤4 hours assume supported continuous recovery. Configuration RPO ≤24 hours plus every change, host rebuild RTO ≤4 hours. Never promise zero financial loss from snapshots.

- Enable [Atlas Cloud Backup](https://www.mongodb.com/docs/atlas/backup/cloud-backup/overview/) and continuous point-in-time recovery on an eligible approved tier. Set seven-day replay window, daily 14 days, weekly eight weeks, monthly six months subject to tier and retention policy. Verify backup completion, latest restorable time, independent access and regional copy availability. Block launch if unavailable or objectives unmet.
- Initialize an encrypted off-host restic repository per environment with independent key escrow, restricted append-only writer and separately controlled retention. Set RESTIC_REPOSITORY, RESTIC_PASSWORD_FILE and exported storage credentials in /etc/ie-backup/staging.env mode 0600. Store recovery credentials independently. Install /etc/cron.d/ie-backup with a final newline and line `17 2 * * * root /usr/local/sbin/ie-backup staging`. Run after each configuration change too. Monitor completion externally and alert on missing snapshots or check failures. Configure separate retention job matching approved policy. Script samples 5% of data per run. Schedule monthly full integrity checks.
- Configuration archives contain sensitive TLS and application files. Restrict restore rights. Reprovision dashboards/rules from Git. Export managed Grafana changes and Alertmanager silences separately if needed. Metrics history and caches are disposable under this proposal. Enable provider media versioning/backups and test recovery of referenced objects. Escrow mobile signing, provider, domain, registry and GitHub recovery access independently of all laptops.
- Monthly restore a synthetic Atlas snapshot and replay to a known timestamp into a new isolated cluster. Restore restic snapshot to an empty protected directory. Verify checksums, permissions, indexes, counts, recent marker writes, login, wallet totals, unique payment IDs and media links. Measure RPO/RTO and record snapshot IDs. Production recovery drills require separately authorized isolated recovery infrastructure, never production records in staging.
- On VPS loss or migration fence old writers, revoke lost host access after authorization, rebuild from step 2, restore reviewed files and image digests, update Atlas and provider IP lists, test privately, then switch DNS after approval. Reuse healthy Atlas where possible. For corruption restore to a new cluster, reconcile payment provider events with ledger before enabling writes, invalidate unsafe sessions and warm limits carefully. Monitor both origins through TTL, remove obsolete allowances and retire old host only after sign-off.

## 7. Restricted staging verification

All rows pending. Record SHA, image digests, device/network, fixture version, timestamps, pass/fail counts and redacted evidence. Use synthetic identities and sandbox providers exclusively.

| Test | Required evidence |
|---|---|
| Regression and functionality | Reconcile all 516 unique tests and ancillary checks. Run changed-code suites, public and admin navigation, search, location, offers, subscriptions, uploads, chat, moderation and role matrix end to end. Investigate skips and missing IDs. |
| Android | [Expo SDK 57](https://docs.expo.dev/versions/v57.0.0/) preview internal APK with EXPO_PUBLIC_API_BASE_URL set to staging HTTPS. Confirm resolved traffic before login because release fallback points to production. Block production egress. Measure cold/warm launch, first usable screen, ANRs, memory and frame stalls on low/mid-range devices. Repeat scroll, Lottie campaigns, navigation, duplicate cities calls, slow/offline retry, background/resume and token expiry. Require no hangs or indefinite spinners. |
| Auth and perimeter | OTP expiry/replay, resend and distributed limits, refresh reuse, logout/revocation, cross-account and admin denials, CORS, spoofed forwarding headers, private metrics denial and unauthorized port checks. |
| Payments | Test keys and signed sandbox event replay through approved private harness. No public webhook hole. Verify invalid signatures, duplicate/out-of-order callbacks, concurrent confirmation, refunds and crash retries produce one correct ledger effect and matching balances. |
| Cache, limits and sockets | Show hit/miss, invalidation across replicas, TTL, bounded fallback, independent counters under eviction, 429 and Redis outage behavior. Test polling upgrade, room broadcasts across nodes and reconnect after replacement. |
| Monitoring | Replace Windows host metrics with Linux collection and align rules/dashboards. Supply expected replica counts, container metrics and Atlas signals. Replace stale file-discovery rule with static target coverage checks. Verify five targets, seven dashboards, admin RBAC, Grafana fresh login and test firing plus resolved notification. Add independent external host-down detection. |
| Recovery | Terminate one replica, restart services, reboot VPS and verify DNS, readiness and model availability. Test broken image and failed readiness, previous SHA rollback and timed restore. |
| Performance | External authorized generator with synthetic tenant mix. Ramp 50/100/250 VUs and soak ≥30 minutes, then test 500 only with headroom. Compare cold/warm, monitoring overhead and concurrent inference. Proposed gates p95 <500 ms and p99 <1.5 s for ordinary reads, unexpected errors <0.1%, zero ledger mismatches, no OOM or pool starvation, sustained CPU <75%. Record per-route throughput and intentional 429s separately. Stop on saturation. |

## 8. Public launch checklist

- [ ] Named owners approve resources, release SHA, costs, objectives and change window.
- [ ] Legacy deployment disabled, reviewed CI, immutable artifacts, context scans, dependency checks and full test reconciliation complete.
- [ ] Staging isolation, Android, all workflows, security, sandbox payments and sustained capacity accepted.
- [ ] Linux monitoring gaps closed, alerts delivered, on-call and external outage checks tested.
- [ ] Production host, TLS renewal, domains, firewall, Atlas access, migrations, provider callbacks, vault and rotation approvals verified.
- [ ] Backup freshness, timed restore, ledger reconciliation, restart and rollback rehearsals signed off.
- [ ] Separate public launch authorization recorded. Monitor error rate, latency, payments and auth through cutover. Freeze writes on integrity anomalies and roll back on failed gates.

**Stop for approval.** The repository contains a proposed deployment path. Staging and production remain unverified.
