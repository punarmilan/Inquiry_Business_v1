# Header presets and card destinations — 1 November 2026

- Admin production build, route dependency check and mobile TypeScript: passed.
- Admin UI unit tests: 23 passed. Mobile runtime/native tests: 56 passed.
- Website API targeted publication/visual/screen/header tests: 25 passed.
- Mobile public runtime API tests: 6 passed.
- Isolated browser workflow: passed. Covers four preset buttons, matching header
  previews, 320px layouts, settings, URL errors, exact URL persistence, publishing
  and reloading, and preservation of separate Dynamic UI sections/home content.
- Device: four native headers rendered on OnePlus GM1901. A card configured with
  https://www.youtube.com/ launched YouTube's URL activity. Device fixtures used
  a separate localhost API origin and did not publish real application data.
- Admin lint: no errors; five existing warnings.
- Strict static UI audit: same 22 findings as the previous home-editor baseline,
  in existing admin screens/primitives. No new findings for header controls.

Evidence: `visual-editor/header-*.png`, `visual-editor/device-header-*.png`,
`visual-editor/browser-qa.json`, `admin-header-styles-audit.json`.

Renderer 6 is required for the new presets and URLs. Older clients safely use
native fallback; app and both APIs must be updated together. Existing saved
renderer-5 content remains supported. No new real release was published in QA.
