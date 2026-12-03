# Admin navigation simplification

App content now groups Home cards & banners, Trending offers, App colors,
Animations and Scheduled campaigns. A task overview explains where each change
appears. Desktop uses a persistent sidebar; smaller screens use the labelled Menu
drawer. Both use the same navigation component. Existing destination URLs remain
valid. Reported content is grouped with management rather than payments.

The home editor includes explicit draft setup. Studio navigation no longer
presents unrelated tools as mandatory workflow steps. Draft options are secondary
to Save draft and Publish to app. Trending selection preserves older banner
settings behind an advanced disclosure and prevents publishing after load failure.
Shared unsaved-change protection covers sidebar/menu/Back navigation.

Verification uses isolated browser API fixtures; no customer content or live
release is published. Evidence is in `visual-editor/browser-qa.json` and its PNGs.

- Production TypeScript/Vite build: passed.
- Admin unit suite: 21 passed.
- Browser workflow: canvas editing, upload/crop, save failure/retry, publication,
  home animations, navigation, trending load failure/retry, retained banner,
  keyboard/Escape/focus, light/dark, reduced motion and narrow viewports.
- Lazy-route loading check: 23 pages and dependencies loaded.
- Oxlint: no errors; five existing warnings in unrelated components.
- Strict premium static audit: 22 findings recorded in
  `admin-navigation-audit.json`. Radix-managed trigger/close buttons are flagged
  as actionless despite browser-verified behavior. Remaining findings concern
  existing forms/textarea behavior outside this navigation change; this is not a
  claim that the entire admin passes the strict static audit.
- DESIGN.md lint was attempted but npm registry access was denied (EACCES).
  Existing frontmatter/token values were preserved.

Design reconciliation: shared color/type tokens and component primitives are
preserved. The studio glow and mandatory-looking workflow strip were removed to
match DESIGN.md's restrained editor controls. The navigation ownership and
unsaved-change behavior are documented in UX-CONTRACT.md.
