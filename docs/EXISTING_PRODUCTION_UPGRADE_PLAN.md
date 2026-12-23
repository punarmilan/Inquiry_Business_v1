# InquiryExperts existing production upgrade

**Candidate verification status** — the operator deferred a new production backup and restoration verification for isolated candidate testing. Both remain deferred and unverified for production cutover. This exception applies only to synthetic sandbox testing. Release source `5c2c3fb25eb91a6061f257d3f92a224a1b848acf` and both immutable references were verified in [GitHub Actions](https://github.com/punarmilan/Inquiry_Business_v1/actions/runs/50462590346) and Docker Hub. Automated SSH authentication was denied. Effective sandbox guard, VPS capacity, candidate startup and runtime tests remain pending.

## CI/CD transition

The interim workflow validates pushes and pull requests. Successful validation on main pushes or a manual main dispatch publishes both backend images and records their verified digests, source SHA and Actions run. Configure candidate-build with registry-only credentials and main branch restrictions. Production approvals belong to the future production environment. This interim workflow has no VPS connection.

After backup restoration, candidate verification and rollback rehearsal are recorded, wire automated staging and production jobs to consume the exact digest pair from the same successful run:

1. Run staging in a bounded, temporary project on an approved host. Check capacity before creating services. On the 2-vCPU shared VPS skip staging when overlap cannot fit and leave the release ineligible for production until the exact digests pass staging. Scope cleanup to the verified staging project and retain sanitized regression evidence. Use synthetic data and sandbox integrations.
2. Gate production on the successful staging run and authorized GitHub Environment approval. Use a pinned SSH host fingerprint and a restricted release entry point. Keep existing secrets on the host. Verify release identity, installed API routes, compatible schema and rollback target before activating either backend.
3. Use GitHub concurrency and a host lock for the entire production verification and rollback operation. Switch only the approved InquiryExperts targets. Keep the previous compatible release recoverable. Probe existing HTTPS routes, readiness and critical functions. On failure automatically restore the previous compatible release, verify it, and report both outcomes. Failed recovery must stop promotion and alert the operator.
4. Record source SHA, image digests, staging result, approval, timestamps, previous release and verification result in a protected release history. Future routine releases run through GitHub without a manual SSH deployment. Never use global pruning, port-based deletion, shared configuration rewrites or automatic secret replacement.

An authenticated production inventory alone does not qualify this automation. The production job and remote entry point will be implemented against the rehearsed cutover and rollback after those gates pass.

## Approved-phase command sequence

The authenticated inventory supersedes earlier open questions about project identity and database selection. Live project **inquiryexperts** runs from **/var/www/Inquiry_Business_v1/docker-compose.yml**. Both backend tags are **3a0436333bb30935784e1dccf693fd38ead7a6b3**. Seven containers used about 254.6 MiB in one quiet snapshot. Both backends use Atlas, local MongoDB is persistent, Ollama is configured, and runtime inspection shows Redis cache, limiter and socket adapter disabled. Preserve app-api.inquiry.business, web-api.inquiry.business and all existing InquiryExperts and SmartDial gateway mappings verbatim. The candidate has no gateway, public ingress, database container or Ollama container.

### 1. Select and compare the candidate off-host

```bash
live=3a0436333bb30935784e1dccf693fd38ead7a6b3
git rev-parse HEAD
git log --oneline "$live"..HEAD
git diff --stat "$live" HEAD -- mobile/backend website/backend packages/cache-core
git diff --name-status HEAD -- mobile/backend website/backend
git status --short
```

The deployed tag maps to a local commit. Local committed HEAD is d3d64379fad29ed505e85dc03ceb36bf9ed8b447, one commit ahead. The committed backend delta includes pagination and query changes, pooling/readiness, Redis caching, distributed limits, mobile socket adapter, OTP controls, session checks, wallet/payment settlement and additional validators. Tests also cover admin authorization. Running image labels or trusted registry provenance should corroborate the tag before signing off. Working-tree auth, commerce, startup, geospatial index and regression changes are separate from HEAD. Explicitly select and review the candidate commit. Verify index compatibility for both releases and audit startup writes before ever pointing a new image at live Atlas. Build the two digest-pinned images off-host after approval and run the 516-test historical crosswalk against the selected commit. Confirm the legacy remote workflow is disabled before any release-branch push.

### 2. Back up production configuration and image references after approval

Use an existing approved encrypted off-host restic repository with recovery credentials escrowed separately. Populate its standard environment privately. Run the following on the host as root. Include every confirmed InquiryExperts vhost include, Compose override, environment file, certificate/renewal file and gateway bind mount that is outside the live directory using an approved Bash array named `extra_paths`. Use an empty array only after confirming there are no extra paths. Do not include unrelated projects. Review the live directory for large nested data or mounts before archiving. Check target repository identity and available storage before running.

```bash
(
set -euo pipefail
umask 077
: "${RESTIC_REPOSITORY:?select approved off-host repository}"
live=/var/www/Inquiry_Business_v1
meta=$(mktemp -d /root/inquiry-release-record.XXXXXX)
docker ps -aq --filter label=com.docker.compose.project=inquiryexperts > "$meta/container-ids"
test -s "$meta/container-ids"
while IFS= read -r id; do
  docker inspect --format '{{.Name}} {{.Config.Image}} {{.Image}} {{json .Mounts}}' "$id"
  image=$(docker inspect --format '{{.Image}}' "$id")
  docker image inspect --format '{{.Id}} {{json .RepoDigests}}' "$image"
done < "$meta/container-ids" > "$meta/release-and-mounts.txt"
restic backup --tag inquiry-preupgrade --one-file-system "$live" "$meta" "${extra_paths[@]}"
restic snapshots --tag inquiry-preupgrade
restic check
)
```

Record the exact snapshot ID. Ensure every current image digest remains retrievable with registry read access. If an image exists only locally, approve a separate streamed encrypted image export to off-host storage. Rehearse configuration restore in a fresh restricted location with `test_dir=$(mktemp -d /root/inquiry-restore-check.XXXXXX)` then `restic restore "$APPROVED_SNAPSHOT_ID" --target "$test_dir" --verify`. Verify the Compose and proxy files, permissions, image references and vault mapping without writing back to live paths.

### 3. Protect Atlas and persistent data

In Atlas, record the production snapshot ID, UTC time and latest restorable point. After approval take or select a fresh backup and restore it only to a separate authorized recovery cluster with production-grade access controls. Compare indexes, counts, recovery markers and aggregate ledger invariants privately. Keep candidate Atlas synthetic. For the local MongoDB volume, record its exact mount from the release record and identify topology and writers. For a confirmed replica set with a compatible Database Tools version and a private, mode-0600 tools config, a full consistent logical export can be streamed as follows from an approved tools host with network access. Select the shell config without exposing the URI in output.

```bash
(
set -euo pipefail
umask 077
: "${LOCAL_MONGO_TOOLS_CONFIG:?private tools config required}"
mongodump --config "$LOCAL_MONGO_TOOLS_CONFIG" --archive --gzip --oplog |
  restic backup --stdin --stdin-filename inquiry-local-mongo.archive.gz --tag inquiry-local-mongo-preupgrade
)
```

Execute that recipe only after confirming replica-set support. If local MongoDB is standalone with writers, require an approved database-consistent storage snapshot or a separate quiescence window. A live tar of MongoDB files is not a reliable backup. To rehearse a replica-set dump, use an explicit approved backup snapshot ID and an isolated disposable target with a separate private tools config. Run `restic dump "$LOCAL_MONGO_SNAPSHOT_ID" /inquiry-local-mongo.archive.gz | mongorestore --config "$ISOLATED_RESTORE_TOOLS_CONFIG" --archive --gzip --oplogReplay` with pipefail enabled. Verify local database namespaces and indexes. Include relevant application-owned persistent files only after confirming consistency; retain the Ollama model volume and record model identity/source for recovery. No production volume is attached to the candidate. [Atlas snapshot restore](https://www.mongodb.com/docs/atlas/backup/cloud-backup/restore-from-snapshot/)

### 4. Validate capacity and start the approved sandbox only

At a normal busy time, including existing AI chat traffic, sample `vmstat 1 15`, `free -m`, `df -h /var/lib/docker` and `docker stats --no-stream`. Keep the 25 GB free disk and 1.25 GiB available RAM targets during overlap and verify that total CPU and production latency are acceptable. The observed 254.6 MiB is a quiet project snapshot, not a host peak. Measure Ollama's CPU and RAM separately during actual inference. No second Ollama is started.

Use a new protected candidate directory outside /var/www/Inquiry_Business_v1 containing the reviewed Compose and guard, digest artifact, mode-0600 `candidate.private` and `sandbox.runtime`. Choose unused loopback ports after checking Docker and ss. Configure synthetic Atlas and distinct sandbox credentials, OTP capture, test Razorpay, isolated media and a compatible approved inference endpoint. Supply approved sandbox hostname, database and endpoint values from independent inventory. The guard checks effective settings, not provider account ownership or egress. Verify those separately. Start only after backup and candidate approval.

```bash
(
set -euo pipefail
: "${CANDIDATE_DIR:?new approved candidate directory}"
: "${SANDBOX_ATLAS_HOST:?approved synthetic Atlas hostname}"
: "${SANDBOX_DB:?approved synthetic database}"
: "${SANDBOX_OTP_URL:?approved OTP capture URL}"
: "${SANDBOX_OLLAMA_URL:?approved isolated inference URL}"
cd "$CANDIDATE_DIR"
compose=(docker compose --project-name inquiryexperts-upgrade-candidate --env-file candidate-images.env --env-file candidate.private -f compose.candidate.yml)
test -z "$(docker ps -aq --filter label=com.docker.compose.project=inquiryexperts-upgrade-candidate)"
"${compose[@]}" config --format json |
  python3 check-candidate.py "$SANDBOX_ATLAS_HOST" "$SANDBOX_DB" "$SANDBOX_OTP_URL" "$SANDBOX_OLLAMA_URL"
"${compose[@]}" pull
"${compose[@]}" up -d --wait --wait-timeout 120
"${compose[@]}" ps
)
```

Probe the loopback /health/ready URLs. Test mobile and web API contracts, synthetic login and roles, cache hit/invalidation, limiter 429 and outage policy, Socket.IO, test payments and AI chat history/replies. Monitor shared-host headroom and stop candidate services if production degrades. To rehearse retreat after successful candidate qualification use the same directory and Compose arguments with `stop mobile-backend website-backend redis redis-ratelimit`. Check that live routes and image IDs remain as recorded. Rehearse any upstream switch and reversal in an isolated test ingress, with both versions on synthetic data. A live rollback remains pending that rehearsal and an identified upstream change. The sandbox candidate must never receive live routes.

### 5. Keep database exposure assessment separate

Map actual Docker-published ports and inspect the Hostinger and Docker filtering paths for IPv4 and IPv6. From an authorized off-host source, test only those mapped ports with TCP connect, for example `Test-NetConnection -ComputerName 187.127.132.81 -Port <mapped-port>`. A wildcard binding plus active UFW does not demonstrate external filtering. Record reachability, affected owner and recommended private binding or allowlist. No database listener, publication or firewall rule is changed during this phase.

## Upgrade execution checkpoint

Use the supplied SSH baseline for Hostinger KVM 2 at 187.127.132.81, Ubuntu 24.04.5, 2 vCPU, 7.8 GB usable RAM, 2.8 GB available and 42 GB free. InquiryExperts mobile, website backend, both frontends, MongoDB and Ollama are reported running. The detailed terminal capture was unavailable in this workspace. The MongoDB container's presence alone does not identify the database each backend uses. Local comparison starts at `d3d64379fad29ed505e85dc03ceb36bf9ed8b447` plus reviewed working-tree changes.

### Targeted SSH handoff

Run these commands in the existing SSH terminal. Share only InquiryExperts rows, and omit any private path or hostname that should stay on the VPS. Replace the ID list with the six InquiryExperts container IDs from the first command. These commands do not restart services or print environment values.

```bash
docker ps --format '{{.ID}} {{.Names}} {{.Label "com.docker.compose.project"}} {{.Label "com.docker.compose.service"}} {{.Image}} {{.Ports}}' | grep -iE 'inquiry|ollama|mongo|redis|mysql'
read -r -p 'Confirmed InquiryExperts container IDs: ' -a ids
docker inspect --format '{{.Name}} project={{index .Config.Labels "com.docker.compose.project"}} dir={{index .Config.Labels "com.docker.compose.project.working_dir"}} compose={{index .Config.Labels "com.docker.compose.project.config_files"}} image={{.Image}} networks={{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}} mounts={{range .Mounts}}{{.Type}}:{{.Name}}:{{.Source}}->{{.Destination}} {{end}}' "${ids[@]}"
for id in "${ids[@]}"; do
  image=$(docker inspect --format '{{.Image}}' "$id")
  docker image inspect --format '{{.Id}} {{json .RepoDigests}} revision={{index .Config.Labels "org.opencontainers.image.revision"}}' "$image"
done
docker stats --no-stream --format '{{.Name}} CPU={{.CPUPerc}} RAM={{.MemUsage}}' "${ids[@]}"
sudo ss -H -lnt '( sport = :27017 or sport = :6379 or sport = :3306 )'
```

Repeat only the stats command during ordinary peak usage and existing AI chat traffic to measure Ollama. In the identified deployment directory run `git rev-parse HEAD` if it is a checkout. For the two confirmed Node container IDs run the next block separately. It reports settings without returning credentials, URI hosts or database names. An enabled setting is configuration evidence only. Confirm actual activity from existing authenticated cache metrics or Redis counter deltas during ordinary traffic. Verify cache and limit endpoints are separate instances with the intended eviction policies.

```bash
docker exec -i <BACKEND_ID> node - <<'JS'
const e = process.env;
function classify(value) {
  if (!value) return 'unset';
  if (value.startsWith('mongodb+srv://')) return 'SRV';
  if (value.startsWith('mongodb://')) return 'standard MongoDB URI';
  return 'other';
}
console.log({
  mongo: classify(e.MONGO_URI),
  redisEnabled: e.REDIS_ENABLED === 'true',
  limiterEnabled: e.RATE_LIMIT_REDIS_ENABLED === 'true',
  socketAdapterEnabled: e.SOCKET_REDIS_ENABLED === 'true',
  cachePasswordConfigured: Boolean(e.REDIS_PASSWORD),
  limiterPasswordConfigured: Boolean(e.RATE_LIMIT_REDIS_PASSWORD),
  inferenceConfigured: Boolean(e.OLLAMA_BASE_URL)
});
JS
```

Privately open only the mapped Nginx files and record each InquiryExperts hostname, location prefix, upstream and Socket.IO route. Include redirects and the installed app API endpoint. Report whether MongoDB matches the container or Atlas using the existing secret store privately. Record whether the local database is standalone or a replica set, and which application uses it. Use the mapped Docker publication list to include nonstandard ports in the host and provider firewall checks below. Test authorized IPv4 and IPv6 reachability externally without authenticating to databases. A listening socket or UFW status by itself cannot verify external protection.

### Candidate, backup and switch gates

1. Start by reviewing the local replacement for `.github/workflows/deploy.yml`. It retains CI and manual main-branch backend image publication with verified digests. It has no production credentials, deploy job, remote file copying, container cleanup or pruning. The current GitHub workflow remains active until the approved replacement is merged. Disable its deployment trigger in GitHub before any push that might invoke it. Configure the protected candidate-build environment with registry-only secrets.
2. For approved backups, record live image digests, volume ownership, Compose paths and exact existing Nginx vhost files. In a protected root-only location archive the identified files, including runtime configuration, ownership and permissions, straight into approved encrypted off-host storage. Verify checksums and extract a rehearsal copy to an empty private directory. For Atlas use verified backup and point-in-time recovery controls. For container MongoDB use authenticated MongoDB Database Tools with a restricted config file and encrypted off-host output. Choose the consistency method after checking topology. A replica-set dump can use full-instance oplog capture where supported. A standalone live dump during writes does not establish point-in-time consistency. Agree on a consistent snapshot or separately approved write-quiescence window for standalone. Rehearse restoration against isolated recovery infrastructure and check index definitions, counts and ledger consistency. A copy of a live volume is not proof of database consistency.
3. After isolated candidate approval, download the verified digest artifact and place `compose.candidate.yml` in a new restricted directory. Prepare `sandbox.runtime` with sandbox-only MongoDB, provider and app settings. Put distinct Redis passwords, Redis digest, web signing secrets and two approved free loopback ports in a mode-0600 `candidate.private`. Confirm the candidate digest references, destination Mongo cluster and sandbox egress privately before starting. The Compose file does not independently prevent accidental use of production credentials. Leave production Ollama untouched and use approved isolated inference for candidate AI chat.

```bash
docker compose --env-file candidate-images.env --env-file candidate.private -f compose.candidate.yml config --quiet
docker compose --env-file candidate-images.env --env-file candidate.private -f compose.candidate.yml pull
docker compose --env-file candidate-images.env --env-file candidate.private -f compose.candidate.yml up -d --wait --wait-timeout 120
docker compose --env-file candidate-images.env --env-file candidate.private -f compose.candidate.yml ps
```

4. Probe both loopback /health/ready routes and verify existing API contracts, Android clients, Redis isolation, rate-limit enforcement, chat, security regression, and sandbox ledger behavior. Record old vs candidate resource use. Rehearse switching and rolling back a private Nginx route first. The sandbox candidate must never receive production traffic. Prepare the separately reviewed live-bound runtime only after confirming data compatibility, disabling duplicate writers, and receiving cutover approval.
5. Keep the old targets and exact prior proxy definition available. Cut over one reviewed InquiryExperts upstream at a time using a validated graceful Nginx reload. On regression restore the saved upstream, validate, reload and confirm previous release health. Follow the commands in the rollback section below when their prerequisites match the live proxy. Record tested timings and revert if health, credential compatibility, wallet reconciliation or shared-host headroom fails.

No backup, candidate startup, firewall probe or rollback rehearsal has run on production. The pending SSH outputs are the remaining inputs to finalize the release comparison and exact live-bound configuration.

## Current execution plan for shared Hostinger KVM 2

This section supersedes the earlier capacity figures, replica progression and monitoring scope below. The operator reports Ubuntu 24.04 LTS, 2 vCPU, 7.8 GB usable RAM, 2.8 GB available RAM and 42 GB free disk. Docker, Compose, Nginx, Redis and InquiryExperts containers are already running alongside unrelated applications. This is a point-in-time resource report. Per-container usage, production release, routes, database and firewall behavior still require authenticated verification. No VPS purchase or upgrade is required for this phase.

### 1. Inventory the shared host

Use authorized read-only SSH or Hostinger console access. Confirm the host fingerprint and account first. Run the inventory commands below in addition to the existing read-only release and proxy checks in this report. Record a quiet and a normal peak snapshot. If available, use existing historical telemetry to see periods that a snapshot misses.

```sh
free -m
df -hT
vmstat 1 10
docker compose ls
docker ps --format '{{.ID}} {{.Names}} {{.Image}} {{.Ports}}'
docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}} {{.BlockIO}}'
docker system df
sudo ss -lntup
sudo ufw status verbose
sudo nft list ruleset
sudo iptables -t nat -S
sudo iptables -S
sudo ip6tables -t nat -S
sudo ip6tables -S
```

Review rule output privately. Check Hostinger firewall rules for the assigned IPv4 and IPv6 addresses. Map every MongoDB, Redis and MySQL listener and Docker publication to its owning project and intended clients. Include custom host port mappings as well as TCP 27017, 6379 and 3306. Match rule order and default policies against Docker forwarding and NAT. UFW alone does not establish whether a Docker-published port is filtered. From an authorized off-host client outside any bypass allowlist, test only those mapped destination ports with a TCP connection check such as `Test-NetConnection -ComputerName <verified-IP> -Port <mapped-port>`. Test both address families when exposed. Record source, destination, port and result, plus any allowed private path. A wildcard bind indicates potential exposure. A successful untrusted TCP connection confirms reachability. A timeout is evidence for that source and time only. Escalate unintended reachability to the service owner and document affected workloads before any separately approved firewall change. [Docker firewall behavior](https://docs.docker.com/engine/network/packet-filtering-firewalls/)

For InquiryExperts, record running image digests, source revision or artifact hashes, deployed frontend API base, Nginx host/path mappings, upstream ports and installed Android release endpoints. Confirm the actual database type and Atlas project, tier, pool utilization and index definitions through sanitized metadata. Confirm cache and limiter endpoints, authentication, networks, eviction policies and tenant isolation. Redis logical databases and prefixes help name keys but share memory and eviction policy. Verify physical separation of evictable cache and security counters before enabling both. Leave unrelated Redis and database services untouched.

### 2. Confirm the Ollama dependency

Local code registers authenticated GET and POST /ai-chat. GET reads message history from MongoDB. POST calls Ollama to generate the assistant reply. Missing or unreachable inference returns an error, so disabling it would change functionality if that feature is live. Confirm the route in the deployed image and app, current inference target, container memory and request counts using metadata only. Keep the existing service and route intact. Do not launch a second Ollama or pull a model on this VPS. Test the candidate against a compatible isolated inference endpoint or fixture. If active production chat cannot be preserved with the existing inference service, hold the mobile cutover. If chat is absent in the live release, verify that the candidate does not advertise a broken feature to installed clients.

### 3. Prepare a lightweight candidate after approval

Use the current Nginx, frontend artifacts and live Compose project unchanged during qualification. Create a distinct private Compose project with one mobile backend and one website backend. Use pinned image digests built off-host, explicit separate runtime settings and unused loopback bindings. Attach candidate caches to a project-private internal network, with no Redis host ports. Reuse existing dedicated InquiryExperts Redis instances in the eventual production deployment only after confirming isolation and compatibility. Stage against synthetic Atlas fixtures with dedicated Redis, media and provider test credentials. Exclude seed jobs, scheduled writers, live webhooks, new monitoring and local database startup. The older VPS renderer starts additional replicas, Ollama and monitoring. Do not run it as-is on this host.

| Candidate service | Count | Initial CPU cap each | Initial memory cap each |
|---|---:|---:|---:|
| Mobile backend | 1 | 0.45 vCPU | 512 MiB |
| Website backend | 1 | 0.35 vCPU | 512 MiB |
| Cache Redis | 1 | 0.10 vCPU | 192 MiB |
| Security-counter Redis | 1 | 0.10 vCPU | 128 MiB |

The candidate adds ceilings of 1 vCPU and 1,344 MiB. Set cache maxmemory to 128 MiB with an eviction policy and rate-limit maxmemory to 64 MiB with noeviction. Keep credential sets distinct. Increasing limits or using existing instances requires measured evidence. Start with bounded Atlas pools of up to 10 connections per candidate backend and zero minimum, then verify startup, pool waiting and driver overhead. Set small rotated local logs, for example 5 MiB × 3 per container. Budget up to 8 GB for incremental images and release artifacts, keep at least 25 GB free, and upload encrypted backups off-host. Before overlap require a measured peak budget that preserves about 1.25 GiB available RAM, avoids swap-in and OOM and keeps sustained total CPU under about 75%. Recheck unrelated app health before and during testing. If needed, qualify one backend at a time or run heavier tests off-host. Stop candidate work on production degradation. Defer multiple live replicas, Prometheus, Grafana, Alertmanager and large load tests. Use existing logs, Docker stats, liveness and readiness, with alerts through existing infrastructure where available.

### 4. Backup and candidate verification sequence

1. After backup approval, capture exact current image digests, static assets, live Compose project definition, Nginx files, effective runtime settings and database backup metadata. Secure sensitive archives off-host. Record hashes and verify extraction of release/config artifacts in a separate directory. Confirm retained old images can be acquired after migration or host failure. Verify the current Atlas backup and perform an approved isolated restore rehearsal with measured recovery time. Hostinger weekly backups cover a different recovery layer. Neither backup nor restore has been verified in this session.
2. Build both backend images off-host from an identified candidate SHA. Preserve security controls, pagination, query behavior, cache invalidation and distributed rate-limit semantics. Check candidate vs live API contracts, OTP delivery and expiry, existing JWT session compatibility, admin roles, payment signatures and ledger idempotency on synthetic accounts. Run the historical 516-test crosswalk off-host. Verify additive index and schema compatibility in both directions before considering production database access.
3. On the approved candidate only, validate Compose with `config --quiet`, then start via explicit candidate project/file and wait for container health. Verify both local /health/ready routes, Redis authentication and timeout behavior, limit counters under cache churn and chat behavior. Run a short light traffic sample while watching shared resources. Rehearse the Nginx route switch and reversal on a private route with the prior image digest and preserved configuration. Save timings and redacted results. Stop if verification is incomplete.
4. Present inventory, port protection evidence, backup and restore record, regression results, measured budgets and tested rollback to the owner. Review externally reachable database ports and assign any unrelated remediation to their owners. Obtain separate production cutover approval. Switch only the reviewed InquiryExperts upstream paths, keep old targets available and verify each service before moving the next. Leave DNS unchanged. Keep a single owner for payment webhooks and jobs. Restore the previous upstream on readiness failure, unexpected 5xx or auth regression, or payment inconsistency. If writers become incompatible, freeze affected writes and follow the reconciliation plan below.

Keep the portable release definition, image digests and environment contract independent of Hostinger, host paths and public IPs. Retain the same API domains, external database and per-environment secrets. On a later server, qualify additional replicas, Socket.IO Redis adapter, affinity, shared limits and monitoring by changing deployment configuration rather than application contracts.

**Approval state** — the next action is authenticated read-only inventory. Backup creation, isolated candidate startup, any firewall remediation and production cutover remain separate approval decisions. No VPS mutation, backup execution or rollback rehearsal occurred in this pass.

**Status** — public website and admin HTTPS verified. Authenticated host inventory, release comparison and cutover approval are pending. This plan supersedes the fresh-host assumptions for the existing Hostinger deployment.

## Current production evidence

| Component | Observed or reported | Still to verify |
|---|---|---|
| Public site | https://inquiry.business/ returned 200 with TLS verification. Earlier DNS showed apex and www at 187.127.132.81. | TLS issuer, expiry and renewal, document root, active build and www behavior. |
| Admin frontend | https://admin.inquiry.business/ returned 200 with TLS verification. A check of the served bundle did not identify an absolute API hostname. | Effective API base and path, including same-origin routing, build identity, authentication and roles. |
| Mobile and website APIs | Owner reports mobile backend live. Repository defaults app-api.inquiry.business and web-api.inquiry.business did not resolve during the check. Older app.smartdial.online and api.smartdial.online health requests timed out. | Actual endpoint host, base path and WebSocket route from supported installed app builds, deployed frontend and active proxy. The checked names do not establish an API outage. |
| Runtime and proxy | Repository has Nginx, Compose and a deployment workflow with a default directory of /var/www/Inquiry_Business_v1. | Live path, Node PIDs, PM2/systemd/Docker, listeners, Atlas connectivity, Redis, proxy type, upstreams and TLS renewals. |
| Release | Local HEAD is d3d64379fad29ed505e85dc03ceb36bf9ed8b447, matching the previously verified GitHub main. Local tracked edits and untracked files remain. | Production Git commit or image digest and frontend artifact hashes. A local Git commit or live HTML response cannot identify the running release. |

No authorized SSH target, fingerprint or authenticated Hostinger console session was available in this workspace. No login or configuration change was attempted. The owner-confirmed plan has 4 vCPU, 16 GB RAM, 200 GB NVMe and 16 TB bandwidth. Actual allocation and utilization require host inventory.

## Read-only host inventory and release comparison

1. Confirm the current Hostinger VPS in hPanel. Supply the verified SSH hostname, port, account and host-key fingerprint through an authorized channel, or open the authenticated console. Use existing access with read permissions. Keep credentials out of chat. Verify the fingerprint on first SSH connection.
2. Collect the following in the authenticated shell. Keep raw output local and record only paths, listeners, service names and sanitized metadata. Ask the existing service owner to resolve any permission errors.

```sh
cat /etc/os-release
nproc
free -h
df -hT
uptime
vmstat 1 5
ss -lntup
ps -eo pid,ppid,user,comm
systemctl list-units --type=service --state=running --no-pager
docker compose ls
docker ps --format '{{.ID}} {{.Names}} {{.Image}} {{.Ports}}'
docker stats --no-stream
```

3. For each application PID inspect `readlink /proc/PID/cwd` and `readlink /proc/PID/exe`. Use systemd `systemctl show UNIT -p FragmentPath -p WorkingDirectory -p MainPID` for identified services. If PM2 is running, inspect metadata as its existing owner. Avoid PM2 commands that would start a daemon. Read only relevant routing directives in the active Nginx includes or obtain Apache vhost mapping with `apachectl -S`. Record host, path, TLS certificate metadata, upstream target, timeouts, client IP forwarding, webhook route and Socket.IO behavior. Never dump process environments, logs, full Docker inspection or expanded Compose files into shared output.
4. Record `git -C "$LIVE_DIR" rev-parse HEAD` and working tree status if it is a Git deployment. For Docker, record image ID with `docker inspect --format '{{.Image}}' "$CONTAINER"` and inspect only the image digest and a verified revision label. Compare published frontend asset hashes and installed Android build version, update channel, API base, paths and auth behavior. Use synthetic credentials only in the isolated candidate. Where provenance is unavailable, compare file hashes and mark the release unidentified until mapped.
5. With authorized Atlas read-only access, confirm cluster, backup history, version, topology, pool utilization and relevant collection index metadata without reading customer records. Check actual process readiness, Redis role/health and monitoring target state locally. Record only enablement, service health and anonymized metrics. Determine whether startup automatically creates indexes, seeds or schedules jobs before permitting any candidate access to production.
6. Compare the identified live release with the reviewed candidate SHA and verify runtime flags separately. Use `git diff --stat "$LIVE_SHA" "$CANDIDATE_SHA"` and targeted diffs in a clean source checkout. Confirm the selected candidate contains intended uncommitted fixes before building. The historical Step 12B count is 516 unique passing tests. Reconcile it for the selected build. [Step 12B report](PHASE12A_STEP12B_SECURITY_VERIFICATION_REPORT.md)

## Phase 12A and Step 12B gap register

Each row is present in local source, configuration or prior verification evidence. **Production status is unknown for every row** until the runtime evidence is collected. Source presence alone does not confirm enablement.

| Capability | What establishes the production result |
|---|---|
| Indexing, pagination and query optimization | Live Atlas index definitions, deployed query code and synthetic query plans with expected bounds, ordering and response shape. |
| Redis caching and distributed limits | Separate authenticated roles, feature flags, cache metrics, shared decisions across replicas and tested outage policy. Confirm security counters cannot be displaced by cache eviction. |
| Docker scaling and Nginx balancing | Runtime replica count and upstream routing, independent readiness and measured request distribution. Preserve existing process manager where it already meets the requirement. |
| Socket.IO Redis adapter | Enabled adapter, sticky long polling, successful cross-replica delivery and reconnect after replacement. |
| Prometheus, Grafana and Alertmanager | Private service routes, per-replica targets, Linux telemetry, dashboards and firing/resolved delivery. |
| Admin System Monitoring | Current frontend and backend build, authorized dashboard response and denied unauthorized role. |
| OTP and JWT sessions | Release evidence and candidate expiry, replay, resend limits, refresh rotation, revocation and compatibility with existing sessions. |
| Wallet, payment and RBAC | Candidate signature, idempotency and concurrent ledger tests with sandbox events, then role and tenant access checks. Preserve provider settings and webhook contract at cutover. |

## Incremental upgrade

1. Record the active route matrix and owners. Preserve public URLs, path prefixes, request/response contracts, cookies, legacy hosts, token formats, mobile TLS expectations and provider callbacks. Review auto-deploy triggers and obtain release protections before any release-branch push. The legacy workflow can tear down a project and remove other containers by port. Exclude it from this upgrade.
2. Back up current release and configuration and verify recovery before provisioning a candidate. Select a unique project or systemd unit and unused loopback ports after inventory. Retain existing ingress and TLS termination. Use a local or VPN-only route and isolated test Atlas, Redis, OTP capture, media and Razorpay test settings. Disable jobs, provider callbacks and other side effects until their ownership is established. Keep Ollama excluded initially. Verify fallback for each inference-dependent feature and block cutover if required functionality breaks.
3. Start with one mobile and one website candidate. Reuse existing proxy and static serving if supported. Verify readiness, replica dependency health, SDK compatibility with supported installed app builds, security baseline, sandbox payments, private telemetry, disk and CPU under representative load. Qualify the second mobile replica only after verifying headroom and Socket.IO affinity and recovery. Rehearse reverting the candidate route using synthetic traffic.
4. Before public cutover verify Atlas compatibility for both releases. Prefer an additive schema and indexes with existing fields, uniqueness and status semantics preserved. Rehearse index creation and rollback compatibility with fixtures. Existing sessions must remain valid where supported. Hold changes to JWT, OTP and provider secrets for separately coordinated rotations. For a live-bound candidate keep traffic, startup migrations, singleton jobs and provider calls disabled until the approved handoff. Never send payment webhooks to two writers or duplicate scheduled jobs.
5. During an approved window switch only the InquiryExperts upstream or static release pointer. Keep all existing hosts and unrelated routes. Shift compatible reads first where existing ingress supports this. Keep state-changing routes on a single compatible release until ready. Validate config, reload the proxy gracefully and verify authorized non-financial health and compatibility checks, 5xx, latency, auth, sockets and payment reconciliation signals. Keep the old release recoverable through the observation window. Graceful proxy reload targets no planned HTTP downtime, but Socket.IO reconnects and a brief writer handoff are possible. Measure both in rehearsal. [Nginx reload behavior](https://nginx.org/en/docs/control.html)

## Resource budget and scaling

Use the existing server. Pending observed peak utilization, start each candidate backend at 0.5 vCPU and 512–768 MiB. Cap each SPA at 0.1 vCPU and 128 MiB if actually containerized. Budget gateway overhead at 0.25 vCPU and 256 MiB, each Redis role at 0.15 vCPU and 256 MiB, and monitoring combined at 0.55 vCPU and about 1.4 GiB. Keep existing limits unchanged during inventory. These ceilings are estimates and do not reserve CPU. Prioritize production over candidate workloads.

Measure concurrent old and candidate demand. Start with a 75% sustained total CPU threshold, 20% RAM available and 50 GB free disk, and stop testing if production latency or errors rise. Set separate memory limits for Redis cache and security counters, preserve noeviction for counters and validate restart behavior. Budget three backend application pools at 65 per Atlas server using the prior 25/15 defaults, plus driver overhead and the existing pools during overlap. Start Prometheus retention at seven days or 5 GB plus WAL headroom, and rotate container logs at three files of 10 MiB each. If overlap cannot fit, reduce candidate scope and timebox testing to an approved low-traffic window. Add the second mobile replica only after the measured overlap supports it. No resource purchase is required for preflight.

## Backups, rollback and credentials

- Before any approved change, capture a release inventory with SHA, image digests, package lockfiles, static files, service definitions, active Nginx/Apache includes and symlinks, TLS renewal configuration, scheduled jobs and ownership metadata. Version environment settings in the vault. Archive secrets and certificate keys directly into approved encrypted storage under restricted access. Hash and rehearse extraction into a private directory. Preserve old image digests and files. A weekly Hostinger image backup is additional coverage.
- Verify Atlas latest restorable time and recovery settings with backup access. Drill on synthetic data in a separate isolated Atlas environment. Any production-snapshot restore needs separate authorization and a private approved recovery destination with production controls. Check restored indexes, counts and test marker timestamps, plus wallet and provider reconciliation using synthetic test records. Agree RPO and RTO against measured restore times before cutover. [Atlas backup documentation](https://www.mongodb.com/docs/atlas/backup/cloud-backup/overview/)
- For a confirmed Nginx file-based upstream, pre-stage and test an exact rollback with the discovered file path. The example assumes a regular included upstream file, a running Nginx systemd unit and a validated previous copy. For generated ingress or symlink routing, use the owner’s equivalent atomic pointer or configuration revision. Replace and review variables only after inventory. These are change-window commands.

```sh
set -eu
: "${ACTIVE_UPSTREAM:?set verified active file}"
: "${PREVIOUS_UPSTREAM:?set verified backup file}"
sudo test -f "$ACTIVE_UPSTREAM"
sudo test ! -L "$ACTIVE_UPSTREAM"
sudo test -f "$PREVIOUS_UPSTREAM"
sudo cp -a -- "$PREVIOUS_UPSTREAM" "${ACTIVE_UPSTREAM}.rollback"
sudo mv -T -- "${ACTIVE_UPSTREAM}.rollback" "$ACTIVE_UPSTREAM"
sudo nginx -t
sudo systemctl reload nginx
```

  If validation fails, leave workers running on their loaded config, restore the last on-disk valid file and investigate. After a successful reload verify prior release routes, static assets, sessions, Socket.IO and webhook routing. Fence candidate writers and resume singleton jobs exactly once. Preserve evidence. If schema changes make the old writer unsafe, pause affected writes and use the approved compatibility or Atlas recovery plan. Never restore over the active database as a routine release rollback.
- Rotate credentials only with separate approval. For Atlas, registry, SSH, media and monitoring introduce narrowly scoped successor credentials, verify consumers and revoke predecessors after overlap. Plan a coordinated session and OTP transition for single-key JWT and pepper changes. Coordinate Razorpay key and webhook secret changes with delivery retries and ledger reconciliation. Keep rotation out of this application cutover. Store credentials only in approved secret storage.

## Next execution steps and approvals

1. Obtain authorized read-only Hostinger SSH or console access and the verified host identity. Run the inventory above and attach a sanitized route, process and release record.
2. Verify actual installed-app API endpoints and production feature flags. Complete the gap register and choose the smallest compatible upgrade based on measured utilization.
3. Seek approval for encrypted backups and isolated candidate preparation, including any required sandbox or restore destination. Execute and record the restore and rollback rehearsals.
4. Seek separate approval for the reviewed ingress switch, change window and rollback thresholds. Obtain separate authorization for credential rotation or production data recovery if needed.

No host backups, candidate deployment, configuration changes, traffic switches or rollback tests were performed in this assessment.
