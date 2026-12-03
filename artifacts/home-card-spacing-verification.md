# Original promotion artwork and home spacing — 2 November 2026

- Inspected the running Android home before changing spacing. The travel image's
  embedded text was showing through the translucent native copy panel.
- Uploaded promotional images now show the complete managed image with contain
  fit and no additional native copy/panel in every preset. Existing destinations
  and accessible names are retained. Other placements keep their configured fit.
- Removed the slide viewport's spare 10dp, carousel bottom margin and shortcut
  top padding. Dot rail is 18dp; shortcut height is 64dp with 6dp icon padding.
- Android home spacing was visually checked after Fast Refresh. Before/after:
  home-before-cleanup.png and home-after-cleanup.png. Further original-image
  rendering checks used native tests and browser previews.
- Mobile TypeScript and admin production build passed. Native tests: 58 passed.
  Admin tests: 24 passed. Browser workflow passed, including 320px layouts and
  a measured hero-card-to-service-icon gap of at most 25px.
- Strict static audit retains the same 22 unrelated existing findings. No new
  findings. Evidence: home-card-spacing-audit.json.
