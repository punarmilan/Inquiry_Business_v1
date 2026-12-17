# Phase 12A Step 1B - Completion report

Date: 14 December 2026 (Asia/Calcutta)

## Verdict

**COMPLETE for the pagination/indexing step, within the explicit endpoint policies and measurement limits below. Production deployment remains blocked by existing security and operational issues.** No deployment, production database connection, real payment, dependency installation, or Redis/queue/Kubernetes installation occurred.

Previous Step 1 changes were preserved and extended. Measurements and test results in this report were executed during Step 1B; the previous 20.59 ms to 0.82 ms result remains historical Step 1 evidence rather than a fresh result here.

## 1. Previous failed test

Exact test: website/backend/tests/offer-template-assets.test.js  Offer Templates page wires asset actions, JSON tools, preview, and existing publish action.

Root cause: the original HEAD version of OfferTemplatesPage.tsx had shortened UI labels (Insert, Format, Validate, Import & Publish, Preview) and named its preview value jsonPreviewResult. The test expected descriptive JSON actions, a Cloudinary secure URL explanation, and the jsonPreview preview binding. Asset insertion/format/validation handlers already existed; this was UI/contract drift rather than missing backend upload logic.

Confirmed pre-existing: git show HEAD:website/admin-frontend/src/pages/hyperlocal/OfferTemplatesPage.tsx showed the same mismatch before Step 1B edits. Step 1 had not modified this page. Restored the descriptive controls/help text and preview binding. The failing assertions were not removed or loosened. All seven tests in that file subsequently passed.

Other test-fixture updates support the real new contracts: the payment query double now implements limit and asserts limit=21 plus the stable sort; the UI store double models chainable lean/limit; the native provider fixture mocks the shared paginated transport and checks path, cursor, cancellation signal and unchanged city/category/locality arguments. Existing business assertions remain.

## 2. Previously skipped test

website/backend/tests/ui-campaign.integration.test.js skips when PHASE8_TEST_MONGO is absent. Step 1 also avoided its destructive temporary-database cleanup. For Step 1B, an isolated MongoDB instance was available on 127.0.0.1:27038. The test requires loopback, rejects credentials/query parameters, creates a unique inquiryexperts_phase8_test_* database, and drops only that newly created database at cleanup.

Ran with PHASE8_TEST_MONGO=mongodb://127.0.0.1:27038. Passed with zero skips: admin login, all-screen publish, campaign activation/expiry, runtime 200/304, rollback and fresh-process persisted-head recovery. No application/production database was used. Other benchmark and pagination fixture databases were retained.

## 3. Pagination contract and inventory

Cursor pages use default 20, limit-plus-one lookahead, hasMore and nextCursor=null at the end. Cursors encode the complete sort tuple, including _id for ties. Filters and authorization are applied independently of cursor contents. Invalid cursors return 422. Ordinary history cursors are positions, not authentication credentials. Release cursors are signed so callers cannot navigate orphan publication candidates.

Existing page/limit APIs remain compatible. Numbered tables retain total/page/pages responses; cursor mode is selected explicitly with paginationMode=cursor (or a continuation cursor) where an offset contract previously existed. New formerly unbounded histories use cursor pagination by default. Cursor mode avoids an exact-total count except where the screen still needs it (e.g. nearby discovery and notification unread count).

| Backend / endpoint | Current policy | Primary evidence |
| --- | --- | --- |
| Mobile GET /offers/mine | Cursor, createdAt/_id descending, 20/100 | offerController.listMine; historyPagination |
| Mobile GET /offers/saved | Cursor, 20/100; active supported city visibility before limit | offerController.listSaved aggregation |
| Mobile GET /offers/nearby | Cursor or compatible offset, 20/50; sponsored rank, priority, distance, createdAt, _id | offerController.nearbyOffers |
| Mobile GET /services/providers | Cursor, 20/50; existing availability/rating/completed/name order plus _id | serviceController.listProviders |
| Mobile GET /businesses/mine | Cursor, 20/100; subscription enrichment scoped to returned businesses | businessController.listMine |
| Mobile GET /businesses/:id embedded offers | Cursor, 20/100; existing featured/priority/creation order plus _id | businessController.getBusiness |
| Mobile GET /payments/mine | Cursor, 20/100 | commerceController.listMyPayments |
| Mobile GET /subscriptions/mine | Cursor, 20/100; existing expiry transition preserved | commerceController.listMySubscriptions |
| Mobile GET /services/bookings | Optional cursor; existing offset retained, 20/100 | serviceController.listBookings |
| Mobile GET /notifications | Optional cursor; user scope and unread count retained, 20/100 | notificationController |
| Mobile GET /users/wallet/transactions | Optional cursor; owner scope retained, 20/100 | userController |
| Mobile GET /chats | Optional lastMessageAt/_id cursor; participant/access rules and offset retained, 20/100 | chatController.listThreads |
| Mobile GET /chats/:id/messages | Optional createdAt/_id cursor; chronological order inside each page retained, 20/100 | chatController.getMessages |
| Mobile legacy staff /admin/users and /admin/jobs | Existing bounded offset lists; jobs consumer marketplace remains retired | adminController; routes/jobRoutes |
| Mobile GET /ai-chat | Existing bounded recent conversation context: default 50/max 100 | aiChat.validator; aiChatService |
| Mobile user-rating summaries | Existing latest-10 limit | userController |
| Admin GET /users | Existing offset plus optional cursor, 20/100 | userController.listUsers |
| Admin GET /users/:id histories | Three independent createdAt/_id cursors, each 20/100 | userController.getUserDetail; user.validator |
| Admin /hyperlocal/businesses, /offers, /bookings, /workers, /commerce-payments | Existing filtered offset tables plus optional stable cursor, 20/100 | hyperlocalController.paginated |
| Admin GET /transactions | Existing date/_id offset plus optional cursor, 20/100 | transactionController.listTransactions |
| Admin GET /transactions/export | Full export intentionally retained; cursor batch=100, streaming, backpressure and disconnect handling | transactionController.exportTransactionsCsv |
| Admin /jobs, /reports, /pricing, /payouts, /wallet/withdrawals | Existing bounded offset contracts retained, 20/100 | corresponding controllers/validators |
| Admin /ui/configs, /ui/assets, /ui/campaigns | Existing stable offset pagination retained, 20/100 | UI services/validators |
| Admin GET /ui/releases | Cursor over published linked ancestry; compatible page navigation; 20/100 | uiReleasePagination; uiConfigService |
| Admin /hyperlocal/home-showcase/posters | Existing offset candidate list, 20/100 | homeShowcaseController |

### Catalogs and intentional exceptions

Plans, cities, categories, service categories, stickers, offer templates, ads, settings and nested available-city catalogs remain whole-set selector/configuration contracts. They now fetch at most 501 records and return the whole set only up to **500**. Overflow produces explicit CATALOG_LIMIT_EXCEEDED/503; it never silently truncates a selector/configuration. Catalog pagination/search must be introduced before exceeding that supported catalog size. Business active-subscription enrichment has the same finite guard. Helpers: both backends' src/utils/catalog.js.

Showcase selections are constrained by the existing maximum of 12 IDs. UI runtime asset/revision lookups are constrained by the validated configuration contract. Report enrichment uses only IDs on the bounded report page. Live location is scoped to authorized participants and unique per user/context. Singular profiles retain their embedded saved-ID/history fields; these are document fields, not new unbounded collection-list endpoints.

Remaining intentionally unpaginated operations: full CSV export (streamed, not materialized), grouped analytics/insights, dependency/integrity checks used before mutations, and campaign overlap validation. Paginating validation would risk approving invalid state by overlooking later matches. These internal scans/aggregations can still be expensive and are not claimed optimized by a list-response bound. Dashboard output includes top-N summaries, while intermediate grouping cardinality can grow.

The unmounted saved-provider helper remains unbounded dead code, not an exposed API. It must receive pagination before any future route is added. Existing provider-registration routing gaps remain outside this step.

## 4. Filtering and ordering correctness

Saved offers previously removed unsupported-city records after fetching. City visibility now filters inside the aggregation before the page boundary, preventing short/empty pages that hide eligible later records.

Provider locality filtering now runs in MongoDB before pagination. Empty, missing and null service-area lists still mean all areas; case-insensitive trimmed locality matching remains. Literal search text is escaped and matched against the same name/area text rather than interpreted as executable regular-expression syntax.

Nearby offers retain existing eligibility, city/business gates, promotion ranking and distance order, with _id added as final tie-breaker. The real HTTP acceptance test caught a cursor loop caused by request validation stripping cursor fields; those fields are now explicitly accepted and that traversal passes.

Cursor correctness was checked with identical timestamps, complete traversal, malformed cursors, literal search characters, hidden-city rows, and a newly inserted head record between chronological pages. Existing rows were not skipped or duplicated. Mutable ranking fields (ratings, featured status, thread last-message time) can legitimately reorder a live feed; clients deduplicate and refresh. No cross-request database snapshot isolation is promised.

## 5. Frontend integration

Shared useCursorList provides focus/filter/session reset, AbortController cancellation, stale-response suppression, synchronous in-flight guards, unique-ID merging, retryable failures, empty-state support, refresh and continuation. PaginationFooter supplies the existing-style loading/retry/load-more controls.

Connected mobile screens: My Offers, Saved Offers, Payments, My Bookings, Service Providers, Notifications, Wallet, Chat List and Chat Thread. Provider search resets the server query; nearby Offers Home/All Offers preserve their existing infinite-scroll UI, now sending cursors, merging IDs and guarding duplicate requests. Chat history loads older messages explicitly and preserves chronological display/visible position. Notification badge state still uses existing context actions.

Compatibility consumers that require complete sets (business/plan/entitlement selectors, saved-offer ID state and business-detail offer collections) traverse bounded cursor pages rather than silently using only page one. They detect repeated cursors and propagate errors. These consumers still materialize accumulated records in memory; they are not claimed to be virtualized or to have constant frontend memory. This preserves business-gating and existing UI semantics.

Admin numbered list tables remain compatible and stable; optional cursors are available without redesigning those tables. User detail histories have independent Next/First controls and retry/cancellation via React Query. Release history caches continuation positions for existing page controls, so normal sequential navigation does not repeatedly walk the full chain.

## 6. Authoritative index management

Startup safety retained: both DB connectors disable autoIndex; website startup no longer drops Worker.user_1 or runs Worker.syncIndexes(); chat startup refuses a conflicting legacy non-partial uniqueness index without deleting it. Empty databases require the explicit index migration before application startup.

Single creation path: scripts/phase12/migrate-indexes.cjs, backed by schema-indexes.json plus index-manifest.cjs. The old migrateHyperlocalIndexes.js delegates to it. No environment URI fallback is used. Only explicitly named inquiryexperts_phase12_* databases on loopback are accepted; credentials, remote hosts, query strings and fragments are rejected. Default is dry-run; --apply is required for additive creation. Repeat application retains existing compatible keys; conflicting names/options cause failure rather than replacement. No dropIndex/syncIndexes calls remain in backend source or these migration scripts.

Audit: scripts/phase12/audit-indexes.cjs compares both backends' schema declarations against the checked-in authoritative snapshot before apply. **0 definition conflicts, 63 repeated declarations across schemas, 83 mobile declarations absent from the website mirror, and 46 prefix-overlap pairs** were identified. Repeated declarations are not automatically duplicate physical indexes. Prefix overlaps may serve different unique/partial/sparse or query requirements and were retained. Raw audit: tmp/phase12b-index-audit.json. No existing index was dropped.

Sixteen non-unique compound indexes are justified by the query patterns and local explain measurements:

| Collection | Key pattern / purpose |
| --- | --- |
| offers | owner + isActive + createdAt descending + _id descending |
| messages | chat + createdAt descending + _id descending |
| payments | user + createdAt descending + _id descending |
| servicebookings | customer + createdAt descending + _id descending |
| notifications | user + createdAt descending + _id descending |
| wallettransactions | user + createdAt descending + _id descending |
| workers | city + isActive + verificationStatus + categories + availability ascending + ratingAverage descending + completedBookings descending + name ascending + _id ascending |
| businesses | owner + createdAt descending + _id descending |
| subscriptions | owner + createdAt descending + _id descending |
| chats (two) | poster/applicant + lastMessageAt descending + _id descending |
| users, businesses, offers, servicebookings (four) | createdAt descending + _id descending for admin chronology |
| transactions | date descending + _id descending for admin list/export |

The existing 2dsphere and eligibility/filter indexes remain authoritative. No speculative replacement geo index was added. Filters such as arbitrary search, category, city/status combinations still need workload-specific plan review; these indexes do not guarantee every filter combination is index-only.

Migration and conflict tests succeeded on isolated fixtures. A conflicting index remained present after the tool refused replacement. This tool deliberately does not authorize or implement a production rollout; existing legacy uniqueness conflicts require a separately approved migration.

## 7. Progressive performance measurements

MongoDB Server 8.3 binary, separate hidden process bound to 127.0.0.1:27038 and its own tmp/phase12-mongo directory. Unique local databases per dataset. Synthetic sizes 1,000, 10,000, 30,000 and 100,000 **per seeded collection**; some collections contain one additional fixture record. No production URI was read as a connection target.

Method: same documents, filters, sort, API code and response limits before/after additive indexes. Baseline synthetic collections had only their automatic _id index; this is **not a measurement of existing production indexes or deployed latency**. Each phase used one diagnostic find/filter/sort explain at limit 20 plus five sequential real HTTP requests. Median HTTP time includes bearer authentication, database work, population and JSON transport on loopback. Cursor APIs additionally fetch a lookahead row; diagnostic explain statistics are for the representative primary query, not the sum of every query in an HTTP request. Exact totals/unread counts, authentication and enrichment are included in HTTP timing but not conflated with primary-query docs examined.

Before/after response byte sizes were identical in every matched scenario. Plans changed from collection scan/blocking sort to index access/ordered retrieval (thread OR queries can use sorted index branches). This is a cold-to-warm sequential local experiment with no randomized order, no concurrent workload and no claimed concurrent-user capacity.

### Representative progressive mobile results

D/K means diagnostic documents examined / keys examined. API times are median milliseconds.

| Seed size | Query | Before D/K | After D/K | HTTP before ms | HTTP after ms |
| ---: | --- | ---: | ---: | ---: | ---: |
| 1,000 | offers | 1000 / 0 | 20 / 20 | 9.80 | 7.91 |
| 1,000 | workers | 1000 / 0 | 20 / 20 | 11.75 | 6.06 |
| 10,000 | offers | 10000 / 0 | 20 / 20 | 15.71 | 7.43 |
| 10,000 | workers | 10000 / 0 | 20 / 20 | 26.49 | 7.93 |
| 30,000 | offers | 30000 / 0 | 20 / 20 | 28.52 | 6.59 |
| 30,000 | workers | 30000 / 0 | 20 / 20 | 86.85 | 7.30 |
| 100,000 | offers | 100000 / 0 | 20 / 20 | 86.78 | 9.02 |
| 100,000 | workers | 100000 / 0 | 20 / 20 | 211.29 | 9.13 |

### All measured queries at 100,000 records

| Query | Before D/K | After D/K | HTTP before ms | HTTP after ms | Response bytes after |
| --- | ---: | ---: | ---: | ---: | ---: |
| mobile businesses | 100001/0 | 20/20 | 95.72 | 53.66 | 27198 |
| mobile subscriptions | 100000/0 | 20/20 | 131.65 | 49.06 | 20758 |
| mobile chats | 100001/0 | 20/20 | 68.04 | 9.09 | 24703 |
| mobile offers | 100000/0 | 20/20 | 86.78 | 9.02 | 30718 |
| mobile payments | 100000/0 | 20/20 | 75.36 | 8.06 | 23998 |
| mobile servicebookings | 100000/0 | 20/20 | 62.12 | 8.25 | 26918 |
| mobile messages | 100000/0 | 20/20 | 63.36 | 6.32 | 18778 |
| mobile notifications | 100000/0 | 20/20 | 134.22 | 34.52 | 18998 |
| mobile wallettransactions | 100000/0 | 20/20 | 84.30 | 5.00 | 18978 |
| mobile workers | 100000/0 | 20/20 | 211.29 | 9.13 | 8555 |
| admin users | 100001/0 | 20/20 | 70.63 | 19.26 | 25708 |
| admin businesses | 100001/0 | 20/20 | 68.66 | 19.29 | 35008 |
| admin offers | 100000/0 | 20/20 | 77.05 | 20.19 | 39308 |
| admin servicebookings | 100000/0 | 20/20 | 72.98 | 19.41 | 32948 |
| admin transactions | 100000/0 | 20/20 | 69.01 | 18.95 | 12328 |

Offer diagnostic engine executionTimeMillis before/after: 1/0 at 1k, 6/0 at 10k, 21/1 at 30k, 73/1 at 100k. Zero means below timer resolution, not free work. All 15 measured primary queries examined 20 documents and 20 keys after indexing at every size. Before scans were N or N+1 fixture rows, with zero keys examined.

Full samples, execution times, payload bytes and process memory snapshots at all four sizes: docs/PHASE12A_STEP1B_PERFORMANCE.json and docs/PHASE12A_STEP1B_ADMIN_PERFORMANCE.json. Raw plans remain in tmp/phase12b-performance.json and tmp/phase12b-admin-performance.json. Reproduction scripts: progressive-benchmark.cjs and admin-benchmark.cjs.

Memory measurements are process.memoryUsage() snapshots before/after each five-request case, not isolated allocation totals or peak memory. The mobile API/driver benchmark process's after-case RSS snapshots ranged from 104.95 to 240.82 MiB; at the 100k worker case RSS was 118.20 MiB and heap used 43.20 MiB. Garbage collection, shared process state and previous datasets affect these values. The separate post-suite MongoDB instance snapshot was 1723 MiB resident, 6478 MiB virtual, with 1582922308 bytes in WiredTiger cache. That instance retained all benchmark databases and caches; this is not per-request, peak, or production utilization. Observation source: tmp/phase12b-mongo-memory.json.

Nearby geo discovery and saved-offer eligibility were verified through real HTTP traversal with a local 2dsphere index, not progressively benchmarked at every dataset size. No performance gain is claimed for these visibility/geo joins. Exact counts, expiry updates and subscription enrichment remain visible costs in full HTTP latency even when the primary page query examines only 20 rows. Deep admin offset traversal remains more expensive than cursor mode. The previous Step 1 deep-offset comparison remains historical evidence.

## 8. Actual final validation

| Check | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Mobile backend | 139 | 0 | 0 |
| Website backend, including real Mongo publish/rollback | 118 | 0 | 0 |
| Mobile frontend | 97 | 0 | 0 |
| Admin frontend Node/TypeScript suites | 29 | 0 | 0 |
| Public website Vitest | 13 | 0 | 0 |
| Phase 12 pagination/helper/HTTP/migration/hook suites | 8 | 0 | 0 |
| **Total automated tests above** | **404** | **0** | **0** |

Additional checks: mobile TypeScript passed; admin TypeScript/build passed; public website build passed; 257 backend source JavaScript files passed syntax checking; git diff --check passed. Admin lint exited successfully with five existing warnings (Fast Refresh export conventions and an unused CitiesPage catch variable). Public build emitted its existing large-chunk warning.

The existing Playwright visual-editor workflow passed against a local Vite server with every API response intercepted. It exercises editor actions, save failure/retry, publication transport, themes, narrow viewports and navigation; it is not live production browser acceptance. New browser evidence was preserved under artifacts/phase12b-browser and the original tracked visual-editor evidence was restored.

Real HTTP fixture assertions cover: full equal-timestamp traversal; owner isolation; hidden-city saved rows; provider locality and literal search; malformed cursors; 401 and active nonparticipant 403; stable chronological traversal across a newly inserted head row; published release ancestry excluding an orphan; cursor tampering and deep offset rejection; CSV export of 250 synthetic transactions across cursor batches. Hook tests check cancellation, stale-result rejection, duplicate request/record prevention and retry. Existing workflow tests remain included; no real payment was executed.

Outputs: tmp/phase12b-mobile-backend-final.txt, phase12b-website-backend-final.txt, phase12b-mobile-tests.txt, phase12b-admin-final-tests.txt, phase12b-public-tests.txt, phase12b-integration-all.txt, phase12b-browser-tests.txt and build/lint logs in the same directory. Historical Phase 10 counts are not counted as current passes.

## 9. Modified file inventory

Cumulative working-tree source/tool inventory below includes preserved Step 1 changes as well as Step 1B edits. Generated temporary MongoDB files/logs and browser images are excluded; measurement/report artifacts are listed separately above.

```text
mobile/backend/src/config/db.js
mobile/backend/src/controllers/adController.js
mobile/backend/src/controllers/businessController.js
mobile/backend/src/controllers/chatController.js
mobile/backend/src/controllers/cityController.js
mobile/backend/src/controllers/commerceController.js
mobile/backend/src/controllers/jobController.js
mobile/backend/src/controllers/notificationController.js
mobile/backend/src/controllers/offerController.js
mobile/backend/src/controllers/offerTemplateController.js
mobile/backend/src/controllers/serviceController.js
mobile/backend/src/controllers/settingController.js
mobile/backend/src/controllers/templateStickerController.js
mobile/backend/src/controllers/userController.js
mobile/backend/src/scripts/migrateHyperlocalIndexes.js
mobile/backend/src/services/categoryService.js
mobile/backend/src/services/chatService.js
mobile/backend/src/utils/pagination.js
mobile/backend/src/validators/common.js
mobile/backend/src/validators/hyperlocal.validator.js
mobile/backend/src/validators/ui.validator.js
mobile/backend/tests/razorpay-payments.test.js
mobile/backend/tests/stabilization-bugs.test.js
mobile/frontend/src/screens/more/MyOffersScreen.tsx
mobile/frontend/src/screens/more/PaymentsScreen.tsx
mobile/frontend/src/screens/more/SavedOffersScreen.tsx
mobile/frontend/src/screens/offers/AllOffersScreen.tsx
mobile/frontend/src/screens/offers/OffersHomeScreen.tsx
mobile/frontend/src/screens/profile/ChatListScreen.tsx
mobile/frontend/src/screens/profile/ChatThreadScreen.tsx
mobile/frontend/src/screens/profile/NotificationsScreen.tsx
mobile/frontend/src/screens/profile/WalletScreen.tsx
mobile/frontend/src/screens/services/MyBookingsScreen.tsx
mobile/frontend/src/screens/services/ServiceProvidersScreen.tsx
mobile/frontend/src/services/api.ts
mobile/frontend/src/types/hyperlocal.ts
mobile/frontend/tests/dynamic-ui-runtime.test.cjs
website/admin-frontend/src/api/ui.ts
website/admin-frontend/src/api/users.ts
website/admin-frontend/src/hooks/useUsers.ts
website/admin-frontend/src/pages/hyperlocal/OfferTemplatesPage.tsx
website/admin-frontend/src/pages/users/UserDetailPage.tsx
website/backend/src/config/db.js
website/backend/src/controllers/adController.js
website/backend/src/controllers/categoryController.js
website/backend/src/controllers/hyperlocalController.js
website/backend/src/controllers/jobController.js
website/backend/src/controllers/payoutController.js
website/backend/src/controllers/reportController.js
website/backend/src/controllers/settingController.js
website/backend/src/controllers/transactionController.js
website/backend/src/controllers/userController.js
website/backend/src/controllers/walletTransactionController.js
website/backend/src/server.js
website/backend/src/services/uiConfigService.js
website/backend/src/utils/pagination.js
website/backend/src/validators/common.js
website/backend/src/validators/ui.validator.js
website/backend/src/validators/user.validator.js
website/backend/tests/ui-store.helper.js
mobile/backend/src/utils/catalog.js
mobile/backend/src/utils/cursorPagination.js
mobile/backend/src/utils/historyPagination.js
mobile/backend/tests/cursor-pagination.test.js
mobile/frontend/src/components/PaginationFooter.tsx
mobile/frontend/src/hooks/useCursorList.ts
mobile/frontend/src/hooks/useOfferHistory.ts
scripts/phase12/acceptance.test.cjs
scripts/phase12/admin-benchmark.cjs
scripts/phase12/audit-indexes.cjs
scripts/phase12/benchmark.cjs
scripts/phase12/frontend-pagination.test.cjs
scripts/phase12/http-pagination.test.cjs
scripts/phase12/index-manifest.cjs
scripts/phase12/index-migration.test.cjs
scripts/phase12/migrate-indexes.cjs
scripts/phase12/pagination-bounds.test.cjs
scripts/phase12/progressive-benchmark.cjs
scripts/phase12/schema-indexes.json
website/backend/src/services/uiReleasePagination.js
website/backend/src/utils/catalog.js
website/backend/src/utils/historyPagination.js
```

Documentation added for Step 1B: this report, PHASE12A_STEP1B_PERFORMANCE.json and PHASE12A_STEP1B_ADMIN_PERFORMANCE.json. Step 1's report remains unchanged.

## 10. Remaining production blockers and limits

- Existing critical OTP response/delivery, wallet settlement trust and embedded deployment-secret issues remain. No secret values are reproduced here. See the earlier architecture audit and source authController, userController, docker-compose.yml and deployment workflow.
- Existing broad admin permissions, unmounted provider registration/workflows and payment webhook configuration gaps remain outside this step.
- No production index migration was run. autoIndex is disabled; index prerequisites must be reviewed/applied through a separately authorized operational procedure. The local-only tool intentionally rejects production URIs.
- Catalogs are supported through 500 entries with explicit overflow failure; use paginated/searchable catalog contracts before exceeding that ceiling.
- Exact counts, geo eligibility joins, dashboard grouping, expiry writes, rollback reachability validation and integrity/overlap scans can still grow with data size. Representative first-page measurements do not establish all-query scalability.
- Selector/entitlement compatibility collectors and accumulated ScrollView rows retain full sets in frontend memory. Native device long-scroll profiling, virtualized rendering where needed, skewed-data/selectivity tests, p95/p99 under concurrent load, and multi-instance behavior remain future readiness work.
- No snapshot consistency is promised while sort/ranking fields change between requests. Refresh remains necessary for a changing live dataset.
- Existing backups/restore, monitoring/alerting, rate-limit distribution, TLS/deployment recovery and financial consistency blockers are not solved by pagination.

The isolated MongoDB and local Vite test server were stopped after validation. Synthetic database files and measurements were retained; no cleanup of pre-existing records or indexes was performed.

No next development phase or production deployment was started. Only this Step 1B implementation, testing and documentation were performed.

