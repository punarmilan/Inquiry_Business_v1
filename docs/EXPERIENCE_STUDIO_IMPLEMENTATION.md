# Experience Studio Implementation Checklist

**Project**: InquiryExperts — Server-Driven Animated UI Experience Studio  
**Updated**: 2026-12-22  
**Renderer Version**: `v8` (backward-compatible with `v1`–`v7`)  
**Stack**: Expo SDK 57 (`react-native` 0.86.3, `react` 19.2.3, `lottie-react-native` 7.3.8, `expo-linear-gradient`, `react-native-svg` 15.15.4, `react-native-gesture-handler`), React 19 + Vite 8 + Tailwind CSS admin panel, Express + Mongoose dual backends (`website/backend` & `mobile/backend`).

---

## Phase 1: Architecture & Baseline Audit
- [x] Inspected git status and preserved all existing uncommitted changes (consolidated `/experience-studio` route).
- [x] Read `AGENTS.md` and Expo SDK 57 (`v57.0.0`) compatibility docs.
- [x] Audited `website/admin-frontend`, `website/backend`, `mobile/frontend`, and `mobile/backend` Dynamic UI files.
- [x] Confirmed backend mirror parity across all 10 shared validator/model/service files.
- [x] Selected UI-thread native-driver `Animated` + `lottie-react-native` + `react-native-svg` + `expo-linear-gradient` (zero Babel/native rebuild breakage for Expo Go & dev client).
- [x] Kept single sidebar entry `/experience-studio`, navy sidebar (`#111c30`), and teal accent (`hsl(176 80% 33%)`).

## Phase 2: Shared Scene Schemas, Animation Contracts & Validators
- [x] `mobile/frontend/src/types/uiStudio.ts` — Complete v8 contracts (21 layer types, 21 text animations, 27 element animations, 19 particle/background effects, 10 easings, 12 triggers, 10 banner placements, motion paths, image sequences, promo cards, header, search, quick filters, tabs, sections, bottom nav, 17 typed click actions, templates).
- [x] `mobile/frontend/src/utils/uiSvg.ts` — Strict zero-dependency SVG sanitizer & primitive parser (strips scripts, event handlers, foreignObject, entities, external URLs; permits standard `xmlns="http://www.w3.org/2000/svg"`).
- [x] `mobile/frontend/src/utils/uiMotion.ts` — Shared easing, keyframe interpolation, motion path sampling (line/curved/circular/cubic bezier), countdown formatter, Hindi/emoji-safe grapheme splitter, and element preset evaluator.
- [x] `mobile/frontend/src/utils/uiParticles.ts` — Deterministic generator & Lottie builder for all 19 particle/background effects.
- [x] `mobile/frontend/src/utils/uiStudioValidator.ts` — Strict validator, performance budgets, action registry guard, and deep asset reference collector.
- [x] `mobile/frontend/src/utils/uiTemplates.ts` — All 17 built-in, original, editable festival/campaign templates with inline sanitized SVG vector artwork, scenes, promo cards, banners, particles & timelines.
- [x] Updated `mobile/frontend/src/types/dynamicUI.ts` & `mobile/frontend/src/utils/dynamicUI.ts` for `rendererVersion = 8`, `studio` config on `offersHome`, and WebP/GIF/SVG asset MIME types.
- [x] Mirrored backend files (10/10 byte-for-byte parity verified): `uiSvg.js`, `uiImage.js` (PNG alpha detection, JPEG, WebP/animated WebP VP8X, GIF frame count cap, sanitized SVG), `uiStudio.js`, `ui.validator.js`, `UIAsset.js`, `UICampaign.js`, `UIRelease.js`, `uiAssetService.js`, `uiCampaignRuntime.js`, `uiRuntimeService.js`.
- [x] Added `website/backend/src/models/UITemplate.js`, `services/uiTemplateService.js`, `/ui/templates` CRUD, `/ui/assets/:id/usage`, `/ui/campaigns/:id/pause`, `/ui/campaigns/:id/duplicate`, and SVG CSP sandbox headers in both controllers.

## Phase 3: Mobile Scene Renderer & Animation Engine
- [x] `mobile/frontend/src/services/studioActions.ts` — Typed, validated click-action dispatcher.
- [x] `mobile/frontend/src/components/studio/StudioSvgView.tsx` — Safe native `react-native-svg` primitive & shape renderer.
- [x] `mobile/frontend/src/components/studio/StudioParticles.tsx` — All 19 particle/background effects with reduced-motion & offscreen pausing.
- [x] `mobile/frontend/src/components/studio/StudioTextAnimator.tsx` — All 21 text animations.
- [x] `mobile/frontend/src/components/studio/StudioImageSequence.tsx` — Slideshow & frame-by-frame sequence player with loop, reverse, ping-pong, crossfade/slide/zoom/instant transitions.
- [x] `mobile/frontend/src/components/studio/StudioSceneLayer.tsx` — Independent layer animations, motion paths, keyframes, triggers, accessibility labels, `pointerEvents="none"` for decorative layers.
- [x] `mobile/frontend/src/components/studio/StudioSceneCanvas.tsx` — Responsive normalized scaling across 320px–430px+ widths.
- [x] `mobile/frontend/src/components/studio/StudioBanner.tsx` — Static, animated, carousel, lottie, layered, coupon, discount & countdown banners.
- [x] `mobile/frontend/src/components/studio/StudioPromoCards.tsx` — Horizontal, carousel & grid layered promo cards with autoplay, dots, press animations & shortcut toggle.
- [x] Updated `mobile/frontend/src/components/UIVisualAssets.tsx` to render sanitized SVG assets natively (with caching) alongside PNG/JPG/WebP/GIF images.

## Phase 4: Admin Drag-and-Drop Visual Canvas, Layer Manager & Property Inspector
- [x] Widened `/experience-studio` container in `AppShell.tsx` preserving existing navy sidebar & navbar.
- [x] `website/admin-frontend/src/components/studio/studioUtils.ts` — Layer creation (all 21+ types), z-order, reorder, align, distribute, snap-to-grid, file encoding.
- [x] `website/admin-frontend/src/components/studio/StudioSvgRender.tsx` — Safe browser SVG renderer, shape renderer & particle preview engine.
- [x] `website/admin-frontend/src/components/studio/StudioLeftPanel.tsx` — Searchable Elements catalog + full Layer Manager (rename, duplicate, delete, show/hide, lock/unlock, bring/send order, group/ungroup, multi-select, drag-to-reorder, copy/paste, undo/redo).
- [x] `website/admin-frontend/src/components/studio/StudioCanvas.tsx` — Interactive mobile device canvas (320/360/375/390/412/430px), drag/resize/rotate handles, snap grid, alignment guides, zoom/fit, safe area, full-screen preview, real app data toggle, interactive SVG motion-path handles.
- [x] `website/admin-frontend/src/components/studio/StudioRightPanel.tsx` — Full Layer property inspector + Home Sections configurator (scene, header, tabs, search, quick filters, promo cards, banners, sections, bottom nav).

## Phase 5: Animation Presets, Motion Paths, Image Sequences, Timeline & Keyframes
- [x] `website/admin-frontend/src/components/studio/StudioTimeline.tsx` — Layer tracks, time ruler, playhead scrubbing, play/pause/restart, zoom, drag/trim bars, keyframes CRUD (x, y, scale, rotation, opacity, color, width, height, pathProgress).
- [x] `website/admin-frontend/src/components/studio/StudioAnimationTab.tsx` — Preset galleries (21 text + 25 element + 19 particle), interactive Motion Path editor (line/curved/circular/bezier), and Image Sequence builder (frame-by-frame/slideshow, reorder, per-frame duration, FPS, reverse, ping-pong, transitions).

## Phase 6: Full Mobile Home Screen Integration
- [x] `mobile/frontend/src/components/HomeMotion.tsx` — Extended `SearchHint` with `slide`, `fade`, `typewriter`, and `static` modes + interval & color control.
- [x] `mobile/frontend/src/components/HyperlocalHeader.tsx` — Wired location header, 4 independent tabs, search bar & below-header/tab/search banner slots.
- [x] `mobile/frontend/src/screens/offers/HomeCampaign.tsx` — Wired layered `StudioSceneCanvas`, `StudioPromoCards` & `hideDefaultShortcuts` with fallback to legacy banners/LOCAL FINDS.
- [x] `mobile/frontend/src/screens/offers/OffersHomeScreen.tsx` — Wired all 10 banner placements (keeping `belowQuickFilters` outside sticky wrapper), quick filter styling, section headings, pull-to-refresh tint, empty states & typed `executeStudioAction`.
- [x] `mobile/frontend/src/navigation/StitchTabBar.tsx` — Wired bottom nav background/border/active color overrides.

## Phase 7: Asset Library & Festival Templates
- [x] `website/admin-frontend/src/components/studio/StudioAssetLibrary.tsx` — Multi-file drag/drop upload (PNG w/ transparency, JPG, WebP, GIF, safe SVG, Lottie JSON), crop/resize/compress dialog, folders, search, tags, favorites, rename, preview, usage info modal, archive protection.
- [x] `website/admin-frontend/src/components/studio/StudioTemplatesTab.tsx` — All 17 built-in animated templates + MongoDB-backed custom templates, category filters, preview modal, apply full / scene only, duplicate, save current, export JSON, validated import, restore default.

## Phase 8: Scheduling, Publishing, Version Management, Rollback & Preview
- [x] `website/admin-frontend/src/components/studio/StudioCampaignsTab.tsx` — Name, description, festival, timezone, city targeting, tabs, Android/iOS targeting, min app version, priority, conflict detection, immediate activation, pause/resume, duplicate, stop/rollback.
- [x] `website/admin-frontend/src/components/studio/StudioVersionsTab.tsx` — Draft/publish/rollback controls, release diff comparison viewer, test-device preview guide.
- [x] `website/admin-frontend/src/pages/admin/ExperienceStudioPage.tsx` — Unified 6-tab workspace (`Design Studio`, `Animations`, `Asset Library`, `Templates`, `Campaigns & Schedule`, `Versions & Rollback`) with sticky toolbar, autosave option, collapsible panels, keyboard shortcuts, and dark mode support.

## Phase 9: Performance, Accessibility & Security Hardening
- [x] Enforced particle, layer, keyframe, sequence frame, SVG bytes/elements, and JSON payload budgets in both frontend and backend validators.
- [x] Preserved offscreen/background pausing, reduced-motion static fallbacks, `pointerEvents="none"` on decorative layers, and accessible labels.
- [x] Verified SVG XSS stripping, URL allowlisting, typed action registry, CSP sandbox headers on SVG responses, asset archive reference locks, optimistic concurrency (CAS), and admin auth middleware.

## Phase 10: Verification & Test Results
- [x] Backend parity check (10/10 mirrored files match byte-for-byte).
- [x] `website/backend/tests/dynamic-ui.test.js` & `ui-campaign.test.js` — **23/23 passing**.
- [x] `mobile/backend/tests/dynamic-ui.test.js` — **6/6 passing**.
- [x] `website/backend/tests/experience-studio-v8.test.js` — **7/7 passing** (SVG XSS suite, all 17 templates cross-validated frontend+backend+budget, Christmas acceptance scene, PNG alpha/GIF/SVG validator, motion math & Hindi graphemes, platform/minAppVersion/paused/expiry runtime, click action registry).
- [x] `mobile/frontend/tests/dynamic-ui-runtime.test.cjs` — **63/63 passing**.
- [x] `website/admin-frontend/scripts/dynamic-ui.test.cjs` — **16/16 passing**.
- [x] `website/admin-frontend` `npm run build` (`tsc -b && vite build`) — **0 errors**.
- [x] `website/admin-frontend` `npm run lint` (`oxlint`) — **0 errors** (6 pre-existing/minor warnings).
- [x] `mobile/frontend` `npx tsc --noEmit` — **0 errors**.

## Honest Verification Scope / Remaining Live-Environment Checks
- Not executed in this sandboxed session (requires live MongoDB + running dev servers / physical Android or iOS device):
  - Live `npm run check:routes` HTTP probe (failed to bind/connect inside sandbox).
  - Live Playwright browser click-through uploading real binary PNG/tree/gift files to MongoDB, reloading, publishing, and inspecting screenshots.
  - Physical/emulator Android & iOS visual inspection of 60 FPS frame pacing, WebP/GIF native decoding, and pull-to-refresh on real offers.
  - Follow-up polish candidates include asset pagination and draggable split-pane dividers.

## Editor follow-up

- Focus mode hides the admin navigation while editing. Fit tracks the available preview width.
- Use + Text on an empty canvas to add a rich text layer. Each part supports color, size, bold, italic and highlight.
- The countdown editor uses the browser timezone and stores UTC. The expired message supports English and Hindi.
- Scrubbing samples keyframes, element presets, paths, text reveal and image frames. Lottie and particle playback still use separate clocks.
- Image sequences share frame order and timing rules across admin and mobile. Run the v8 tests for reverse, ping-pong, variable duration and finite playback.
- Local Edge testing used a mocked persistence API with the backend config validator. Draft reload and layout checks at 390, 960 and 1280 px passed. Real MongoDB and physical devices still need verification.

## Release Integration Verification (`e04f0b4`)
- Integration PR #5 (`integrate/experience-studio-v8-main` -> `main`, SHA `e04f0b415d5f344966eefe9b08ddd26157f66deb`) passed GitHub Actions run #73 (`51353384511`, `Quality, Security & Regression Gate`).
- Verified fixes included in `e04f0b4`: workflow conflict resolution keeping `sudo -n` / `verify_rc` / `release.meta.json` checks, `campaignAnimation.ts` shared `AnimationObject` import for Docker builds, `scroll-and-location-fixes.test.cjs` `useUIConfig` mock, and `uitemplates` `{ archived: 1, createdAt: -1 }` index in `scripts/phase12/schema-indexes.json`.
- All 4 Docker images built cleanly locally; MongoDB 7 and Redis `8.4.10-alpine` integration suites passed.
- Pending gates: immutable image build & Trivy CRITICAL scans on `release/experience-studio-v8`, staging TLS setup (`setup-staging-browser.sh`), isolated staging deploy & verification, production OTP/Razorpay runtime confirmation, fresh encrypted backup, and explicit production cutover approval.
