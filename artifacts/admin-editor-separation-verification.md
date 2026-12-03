# Dynamic UI / home content separation

- App content → Home cards & banners: `/home-content` now has its own named
  card/banner list, selected-item preview, content/media/visibility controls and
  carousel ordering. It has no component library, screen picker, slots or layout
  canvas. The start button creates local editable controls from current defaults.
- Dynamic UI → Dynamic UI editor: `/ui/pages/offersHome` retains screen selection,
  optional section library, slot/layout settings, drag ordering and undo/redo.
  Native home cards are absent from its library, layers and editable canvas.
- Both editors preserve the other editor's content. Home-screen publication uses
  the existing shared page draft and release, explicitly explained in the UI;
  this change does not introduce independent publication scopes.
- Existing APIs, renderer schema, draft-version conflict detection and release
  generation checks remain in use. Browser verification mocks all API writes.

Checks: production build, 22 admin unit tests, the isolated browser workflow,
24 lazy-route modules, desktop/mobile views and existing lint checks. Browser
verification includes changes in both editors, layout undo, draft saves and
publication while checking that neither editor removes the other's controls.
Screenshots and browser-qa.json are under `artifacts/visual-editor`.

Strict static audit: 22 findings, unchanged in count from the preceding navigation
work, recorded in `admin-editor-separation-audit.json`; this does not claim a clean
whole-admin audit. Existing DESIGN.md frontmatter/tokens remain unchanged. The
earlier external DESIGN.md lint attempt was blocked by npm registry EACCES.
