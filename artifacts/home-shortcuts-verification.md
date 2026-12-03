# Separate home promotions and service shortcuts — 2 November 2026

- Promotional slides retain editable content, links and media.
- HomeShortcuts renders four fixed native destinations below every header preset,
  including when promotions are hidden. Header slide selection no longer selects
  or renames a service shortcut. Icons follow the bottom navigation outline style.
- Admin production build, lint and mobile TypeScript passed. Lint retains five
  existing warnings outside the changed preview.
- Admin UI tests: 23 passed. Native runtime tests: 57 passed, including shortcut
  localization, both themes, independent destinations and Post approval gating.
- Isolated Playwright workflow passed for all four presets, slide navigation,
  fixed shortcut labels/icons and a 320px viewport. API requests were mocked.
- Visual review: artifacts/visual-editor/header-heroShortcuts.png.
- Strict static audit: the same 22 pre-existing findings as header-clean-audit.json;
  no new findings. Evidence: home-shortcuts-audit.json.
- Native code was typechecked and exercised through the runtime harness; no
  physical-device visual inspection was performed in this change.
