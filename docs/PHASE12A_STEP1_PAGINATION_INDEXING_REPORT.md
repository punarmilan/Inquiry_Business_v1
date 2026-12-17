# Phase 12A Step 1 — Pagination and indexing

Date: 14 December 2026 (Asia/Calcutta)

## Status

**INCOMPLETE — do not treat this change as production-ready or Step 1 acceptance.**
Both backends were inspected. A measured first slice (owned offer history), startup index safety, an additive local migration, and regression checks were implemented. Pagination across all endpoints and frontend consumers remains unfinished. No deployment or production database access occurred. No records or indexes were deleted. Synthetic data is retained locally.

## Implemented changes

| File | Change |
| --- | --- |
| `mobile/backend/src/controllers/offerController.js` | `/offers/mine` uses authenticated owner filter, descending `(createdAt, _id)`, limit-plus-one cursor pagination |
| `mobile/backend/src/utils/cursorPagination.js` | Base64url date/id cursor, malformed-cursor 422, default 20, maximum 100, `hasMore`/`nextCursor` |
| Both `src/utils/pagination.js` | Integer normalization, page ceiling of 1,000,000; existing default 20/max 100 retained |
| `mobile/frontend/src/services/api.ts` | My Offers cursor/limit request and response contract |
| `mobile/frontend/src/hooks/useOfferHistory.ts` | Focus refresh, scroll continuation, duplicate suppression, stale-response guard and session reset |
| `mobile/frontend/src/screens/more/MyOffersScreen.tsx` | Existing card design retained; scroll pagination connected |
| `website/backend/src/server.js` | Removed startup `dropIndex('user_1')` and `Worker.syncIndexes()` |
| Both `src/config/db.js` | Disable implicit schema index creation; explicit migration now required |
| `mobile/backend/src/services/chatService.js` | No startup index deletion/creation; legacy conflicting uniqueness index causes explicit startup failure; absent collection handled |
| `mobile/backend/tests/stabilization-bugs.test.js` | Updated obsolete destructive-repair expectation |
| `mobile/backend/tests/cursor-pagination.test.js` | Cursor validation, size bounds, tie-breaker tests |
| `scripts/phase12/schema-indexes.json` | Checked-in additive schema index snapshot from both backends, preferring mobile definitions for shared keys |
| `scripts/phase12/index-manifest.cjs` | Four query-specific candidate indexes |
| `scripts/phase12/migrate-indexes.cjs` | Dry-run default; explicit apply; loopback isolated database guard; additive creation; option/name conflict refusal |
| `scripts/phase12/benchmark.cjs` | Synthetic 30,000-record before/after explain benchmark |
| `scripts/phase12/acceptance.test.cjs` | Real isolated Mongo equal-timestamp traversal/owner isolation and URI safety tests |

The cursor is a position token, not an authorization token: authenticated owner restrictions remain in the query independently of cursor contents. Pagination changes no offer approval or discovery rules. Existing offset-based endpoints remain unchanged apart from numeric normalization.

## Unbounded-record inventory and remaining work

These source locations contain unbounded results or embedded record arrays. They require endpoint-specific contracts and consumer changes; applying an arbitrary limit alone would silently hide records. This table records the remaining work, not completed pagination.

| API/surface | Source | Status |
| --- | --- | --- |
| GET `/offers/mine` | mobile `offerController.listMine` | Implemented cursor pagination |
| GET `/offers/saved` | mobile `offerController.listSaved` | Unbounded; city visibility filtering after fetch must move before page boundary |
| GET `/offers/nearby` available-city fallback | mobile `offerController.nearbyOffers` | Main feed already offset-paginated; nested city list unbounded |
| GET `/businesses/mine` | mobile `businessController.listMine` | Businesses and active subscription enrichment unbounded |
| GET `/businesses/:id` embedded offers | mobile `businessController.getBusiness` | Unbounded |
| GET `/plans` | mobile `commerceController.listPlans` | Unbounded catalog |
| GET `/payments/mine` | mobile `commerceController.listMyPayments` | Unbounded history |
| GET `/subscriptions/mine` | mobile `commerceController.listMySubscriptions` | Unbounded history |
| GET `/cities`, `/cities/availability` | mobile `cityController` | Unbounded direct/nested city lists |
| GET `/services/categories` | mobile `serviceController.listCategories` | Unbounded categories and available cities |
| GET `/services/providers` | mobile `serviceController.listProviders` | Unbounded workers; locality filtered in application memory |
| Saved providers helper | mobile `serviceController.listSavedProviders` | Unbounded but not mounted in current router |
| GET `/offer-templates` | mobile `offerTemplateController` | Unbounded catalog |
| GET `/stickers` | mobile `templateStickerController` | Unbounded catalog |
| GET `/ads` | mobile `adController` | Unbounded active ads |
| GET `/categories` and legacy admin categories | mobile category controller/service | Catalog requires pagination review |
| GET `/settings` | mobile `settingController` | Unbounded configuration entries; configuration semantics require separate treatment |
| GET `/ads`, `/categories`, `/settings` | website corresponding controllers | Unbounded catalogs/configuration |
| GET `/users/:id` | website `userController.getUserDetail` | Unbounded posted jobs, accepted jobs and ratings |
| GET `/transactions/export` | website `transactionController.exportTransactionsCsv` | Unbounded materialization; needs streaming/bounded export design |
| GET `/hyperlocal/cities` | website `hyperlocalController.listCities` | Unbounded catalog |
| GET `/hyperlocal/service-categories` | website `hyperlocalController.listServiceCategories` | Unbounded catalog |
| GET `/hyperlocal/offer-templates` | website `hyperlocalController.listOfferTemplates` | Unbounded catalog |
| GET `/hyperlocal/stickers` | website `hyperlocalController.listTemplateStickers` | Unbounded catalog |
| GET `/hyperlocal/plans` | website `hyperlocalController.listPlans` | Unbounded catalog |
| Dashboard insights per-city aggregation | website `dashboardController` | Grouped output can grow with city cardinality |
| Dynamic UI release history | website `uiConfigService` | Response paginated; graph traversal still grows with full release ancestry |

Related internal lookups also need review: city deletion dependency scans, provider-search city/category ID lookup, report target enrichment, showcase selection, and location shares. Some are constrained by parent selection/input rather than globally sized; do not paginate them blindly and break validation or referential checks.

Already paginated: mobile notifications, chats, messages, customer/provider booking lists, wallet transactions, legacy admin user/job lists; website users/jobs/reports/pricing/transactions/payouts/withdrawals and generic hyperlocal lists; UI configuration/release/asset lists. Existing message `before` timestamps are not a complete date/id cursor. Single-document embedded arrays also remain a separate growth risk.

## Index comparison

Schema-declared index counts differ for shared models (mobile / website): Business 8/0, Category 5/3, City 7/2, Job 9/7, Offer 14/0, Payment 6/1, Plan 2/1, Report 3/2, ServiceBooking 11/1, ServiceCategory 3/1, Subscription 6/1, Worker 7/2. Counts include field-level and schema-level declarations, not verified physical indexes. Full comparison captured in `tmp/phase12-schema-indexes.json`.

Worker startup previously dropped a unique index and ran `syncIndexes()` against a shared collection. This could remove indexes owned by the mobile schema. Both operations are removed. Chat startup also previously dropped a conflicting legacy unique index; it now refuses that condition and requires a separately approved migration. Existing conflicting indexes are deliberately retained.

Authoritative creation input is `scripts/phase12/schema-indexes.json` plus `index-manifest.cjs`. Snapshot drift must be reviewed when schemas change. This is a local-only migration tool, not a production rollout procedure. Same-key definitions use mobile precedence in the snapshot; option conflicts against actual indexes fail rather than replace them. General automatic shared-schema drift enforcement remains unfinished.

New candidate indexes:

| Collection | Key | Evidence |
| --- | --- | --- |
| offers | owner, isActive, createdAt descending, _id descending | Measured synthetic owner history; implemented API sort/filter |
| messages | chat, createdAt descending, _id descending | Candidate for future compound cursor; not performance-qualified |
| payments | user, createdAt descending, _id descending | Candidate for future payment history pagination; not performance-qualified |
| servicebookings | customer, createdAt descending, _id descending | Candidate for deterministic booking history; not performance-qualified |

All are non-unique additive indexes. Only the offer candidate has measured explain evidence. No indexes were removed, including redundant indexes. No new indexes were applied to an application or production database.

Run locally from repository root:

```powershell
node scripts/phase12/migrate-indexes.cjs mongodb://127.0.0.1:27038/inquiryexperts_phase12_migration_20261214
node scripts/phase12/migrate-indexes.cjs mongodb://127.0.0.1:27038/inquiryexperts_phase12_migration_20261214 --apply
```

Dry-run is default. Credentials, remote hosts, query strings, and ordinary database names are rejected. Apply and repeated apply succeeded on the isolated migration database; repeated execution retained existing keys. The tool never reads application `.env` or calls index deletion APIs. Index option conflicts require manual review/approval. Existing production deployments must not receive this change before their index prerequisites are qualified.

## Actual performance results

MongoDB binary: local Server 8.3 installation. Separate instance bound to 127.0.0.1:27038; own `tmp/phase12-mongo` data directory. Unique `inquiryexperts_phase12_bench_*` databases. 30,000 synthetic offers, 10,000 matching one owner. No application database accessed.

Five repeated explain calls per main scenario. Wall times include driver/explain overhead and are not HTTP latency. Execution statistics describe the last sample. Synthetic documents omit real image payloads, population and business enrichment. No user-capacity conclusion is justified.

| Query | Median wall ms | Documents examined | Keys examined | Returned |
| --- | ---: | ---: | ---: | ---: |
| Before: unbounded, no owner index | 20.5895 | 30,000 | 0 | 10,000 |
| Limit 20, before index | 19.5932 | 30,000 | 0 | 20 |
| Limit 20, after index | 0.8156 | 20 | 20 | 20 |
| Indexed offset 8,000, limit 20 | 4.8898 | 20 | 8,020 | 20 |
| Compound cursor at equivalent boundary | Not sampled for wall median | 20 | 20 | 20 |

Before plan: COLLSCAN plus SORT. After first-page plan: IXSCAN/FETCH/LIMIT. Deep cursor plan used sorted index branches. Engine executionTimeMillis: before 19 ms, bounded-before 18 ms, indexed first page 0 ms (timer resolution, not literally zero cost). Raw plans, samples and cursor stats: `tmp/phase12-performance.json`. Benchmark script retains all synthetic records and generates a fresh database on each run.

This measures only owner history, not offer geo discovery, providers, bookings, Dynamic UI or cross-backend end-to-end latency. Those requested before/after measurements remain outstanding.

## Validation results

| Check | Actual result |
| --- | --- |
| Both backend Node test suites, including new cursor tests | 257 tests: 255 passed, 1 failed, 1 skipped |
| Failing regression | Website `offer-template-assets.test.js`: missing `Insert into JSON` assertion on an untouched admin page; not repaired in this scope |
| Skipped regression | Existing opt-in Mongo campaign acceptance test; not invoked because it drops its temporary database |
| Mobile frontend existing tests | 97 passed, 0 failed |
| Mobile TypeScript `tsc --noEmit` | Passed |
| New isolated Mongo acceptance | 2 passed, 0 failed |
| Additive index apply and repeated apply | Passed on isolated migration database |
| `git diff --check` | Passed at time run |

New Mongo acceptance checks 60 owner records and 5 other-owner records sharing one timestamp, pages of 7, exact traversal without duplicates, and URI rejection. It exercises the helper/query against Mongo, not authenticated HTTP middleware. Existing backend suites exercise offer rules, service/booking behavior, permissions, payments and Dynamic UI through their existing mocks/harnesses; this is not a full real-database acceptance of these modules.

No browser/device scrolling QA, full service/booking acceptance, geo explain qualification, or deployed performance testing was performed. Existing test output: `tmp/phase12-tests-final.txt`. Historical Phase 10 results are not used as current passes.

## Remaining issues and acceptance gates

1. Complete the unbounded inventory endpoint by endpoint, with matching mobile/admin consumers and catalog selectors. Do not silently cap catalogs or configuration.
2. Complete compound cursor support for payment/message/booking histories; retain existing ordering and authorization.
3. Move provider locality filtering into MongoDB with equivalent empty-service-area semantics before paginating; benchmark representative distributions.
4. Move saved-offer visibility filtering before pagination; verify no hidden rows consume pages.
5. Extend real Mongo HTTP acceptance to permissions, offer discovery, services, bookings and Dynamic UI without cleanup deletion.
6. Qualify indexes with explain statistics on each relevant query; review write/storage costs and overlapping existing indexes.
7. Add shared-schema drift/conflict enforcement and migration prerequisite checks. Disabling autoIndex means empty databases require explicit migration before server startup.
8. Resolve the unrelated template-page regression and add frontend hook behavior tests, error presentation and device scroll verification. Existing ScrollView rendering retains accumulated rows and is not virtualized.
9. Review maximum offset policy: a finite page ceiling still permits expensive deep offsets on old endpoints.
10. Synthetic files and databases are retained under `tmp`; remove only with explicit approval. No database/index deletion is included in this step.

No Redis, BullMQ, RabbitMQ, Kubernetes or production deployment was introduced. Work stopped within Phase 12A Step 1; the step is not accepted as complete.
