# Redis cache configuration

Step 5 adds an optional, cache-only Redis dependency. MongoDB remains authoritative. Financial, authentication, wallet, private-history, nearby-offer, showcase-offer, business-detail and dashboard responses remain uncached. See the Step 5 report for measured benefits and limits.

Development configuration

Both backends use the official `redis` client pinned to 6.4.0 and the same vendored `@inquiryexperts/cache-core` package. Its authoritative source is `packages/cache-core`. Redis is pinned to `redis:8.4.10-alpine` and an image digest in Compose. Node 22 container builds satisfy the client's Node >=20 requirement.

Caching defaults to disabled. Supply `REDIS_ENABLED=true`, a generated `REDIS_PASSWORD` of at least 24 characters, and the same `CACHE_NAMESPACE` in both backends. Never commit actual credentials. Start only the local cache using `docker compose --profile cache up -d redis`; starting Redis does not start or deploy the application services. The checked-in application's existing deployment and secret defaults still require a separate security review.

The root Compose Redis service has **no published host port**. It joins only `cache-internal`, an internal Docker network also joined by both backends. It has a 128 MiB Redis memory ceiling, `allkeys-lfu` eviction, a 192 MiB container memory limit, one CPU ceiling, authentication and an authenticated PING health check. Persistence is disabled because every cached value is disposable. Startup rejects a missing or short password. Optional cache availability does not gate API startup or MongoDB readiness.

For native Node development, use a dedicated loopback-only Redis fixture. The Step 5 fixture binds `127.0.0.1:6395`, not the public interface. Its generated password/configuration are in an ignored private directory. Do not point scripts at an arbitrary existing Redis or MongoDB instance.

| Variable | Default | Validation / purpose |
| --- | --- | --- |
| REDIS_ENABLED | false | Literal true/false; opt-in |
| CACHE_BYPASS | false | Bypass cache reads/fills; catalog write fences remain active |
| CACHE_NAMESPACE | inquiryexperts-<NODE_ENV> | 1–64 letters/digits/underscore/hyphen; identical for shared writers/readers, unique per environment/database |
| REDIS_HOST / REDIS_PORT | redis / 6379 | Validated hostname; port 1–65535 |
| REDIS_PASSWORD | unset | At least 24 characters when enabled; secret |
| REDIS_DB | 0 | 0–15; standalone Redis only |
| REDIS_TLS | false | Remote production hosts require true; normal certificate verification remains enabled |
| REDIS_CONNECT_TIMEOUT_MS | 750 | 100–5000; optional startup wait bounded separately |
| REDIS_COMMAND_TIMEOUT_MS | 100 | 20–2000; includes in-flight nonblocking commands |
| CACHE_MAX_ENTRY_BYTES | 262144 | 1024–1048576; serialized envelope limit |
| CACHE_DB_CONCURRENCY | 16 | 1–64; cache-population/fallback loads per backend process |
| CACHE_DB_QUEUE | 32 | 0–128; excess work fails with 503 |
| CACHE_DB_WAIT_MS | 250 | 20–2000; bounded queue wait |
| CACHE_METRICS_TOKEN | unset | Separate monitoring secret, >=32 characters; missing/incorrect credentials return 404 |

Do not use the same namespace for different databases or deployments. Cache keys contain API/schema versions, a policy scope, and a SHA-256 digest of canonical dimensions. Exact numeric coordinates, filters and cursor strings are supported by the key builder without rounding, but no geo response cache is enabled in this step. Key inputs are limited to 16 KiB and nesting depth 12. Namespaces are fixed policy names rather than user-controlled labels.

Coherence and write requirements

`City`, `Category`, `ServiceCategory`, `Plan` and `Ad` schemas in **both** backends install the shared catalog fence. Before a model write, a `cache_epochs` document atomically increments a pending counter and changes a random epoch. The write is acknowledged with majority/journal write concern before the business write starts. After success, the fence closes and changes the epoch again. A cache reader checks the Mongo epoch before lookup and again before returning a hit or filling. This prevents stale fills from becoming reachable after an update even if Redis is down, evicts a key, restarts, or misses an invalidation command. Old epoch keys expire naturally; there is no KEYS or FLUSHALL operation.

Deploy all relevant writers with the fence **before enabling reads**, with a fresh namespace. The fence remains active when Redis is disabled or bypassed. Updates through direct native collections, external scripts, or older deployed writers do not execute Mongoose middleware. Before such maintenance, disable reads in **all** API processes, complete and verify maintenance, then choose a new namespace before re-enabling. Existing seed scripts use model operations; raw synthetic fixture setup runs before cache population. This is an explicit rollout requirement, not proof of a mixed-version deployment.

A failed/uncertain write or process crash can leave `pending > 0`. Such a catalog bypasses Redis indefinitely. Do not expire or automatically clear this latch: doing so could permit a still-running write to resurrect stale data. Monitor invalidation failures and inspect `cache_epochs` privately. To reconcile, quiesce every catalog writer, verify outstanding writes have completed/aborted, inspect database truth, then repair metadata under an approved maintenance procedure and rotate the namespace. No production repair command is executed by this step. Transaction-associated writes deliberately leave a latch until post-commit reconciliation; automatic transaction/session integration is not implemented.

The catalog write path now requires its Mongo fence write to succeed before mutating catalog data. A failed post-write fence closure preserves the committed business write and keeps reads uncached. Catalog reads add two tiny epoch reads on a hit, trading query count for reduced document transfer/hydration; this is not a blanket query-count reduction. MongoDB unavailability never authorizes serving a stale catalog.

Dynamic UI caches only immutable published release rows and built base snapshots, up to one hour with shortened TTL jitter. Every runtime request still reads the authoritative publication head, verifies generation, resolves the current campaign schedule/time/city, and validates mutable asset enabled/archive policy. Publish and rollback select different release/generation keys immediately. Runtime responses, ETags, authorization and current assets are not full-response cached. A missing/unverifiable head still uses native fallback. External mutation of immutable published rows is unsupported; bypass/rotate the namespace during any approved repair.

Production configuration

Keep caching disabled until local/staging evidence, all-writer rollout, credentials and the remaining production blockers are reviewed. A private Docker network permits non-TLS traffic only inside the single-host Compose boundary. For a remote managed/self-hosted Redis, require `REDIS_TLS=true`, valid certificates, private networking/firewalls, credential rotation and a reviewed least-privilege ACL. No paid service is provisioned. The development cache sizing is not production sizing, HA, failover, backup or disaster-recovery verification.

Never store tokens, OTPs, passwords, wallet balances, payment/settlement records, private chats, private profiles or authorization decisions. Application cache operations use GET/SET/UNLINK and short ownership-checked Lua leases. No rate-limiter or Socket.IO store was moved to Redis. Financial dashboard reads remain fresh on every request.

Reconnection uses jittered exponential backoff capped at 30 seconds. Offline queuing is disabled and the client queue is capped at 128. Commands have bounded deadlines; circuit bypass lasts one second after a command error. There is one client per backend process. A short distributed lease plus local single-flight coalesces hot misses. Followers wait at most three short jittered intervals before bounded Mongo fallback. Expired lease owners cannot overwrite/release a newer owner's fill. TTL jitter only shortens policy TTLs; no stale-while-revalidate behavior is enabled.

`GET /internal/cache-metrics` requires the dedicated bearer monitoring token, returns no-store JSON, and exposes only bounded aggregate counters: hits/misses/ratio, Redis timings, corruption/oversize, fills, fallback/backpressure, locks/coalescing, invalidation errors, connection state and sampled Redis memory/eviction/expiry. It returns no cache contents, keys, credentials, hostnames or per-user labels. Keep this route private at the production proxy as well. Existing local benchmark monitoring embeds these aggregate cache counters in its already protected snapshots. No Prometheus/Grafana stack is installed.

API shutdown drains requests, then closes the shared Redis client within a deadline and closes MongoDB. A forced Redis close destroys a draining socket even after its public `isOpen` flag becomes false. Redis outages allow bounded database fallback for eligible public reads; they never permit a financial or security decision to fail open.
