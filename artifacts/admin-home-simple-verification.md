# Simplified home-content editor

The home editor now opens with a grouped Card or banner selector, three main
English fields, an adjacent preview and a direct Change photo action. Defaults
are editable immediately; the first content change seeds local home controls.
Opening the page does not save, publish or create a draft on the server.

Hindi text, image-library/animation settings, appearance settings and management
actions remain available in collapsed sections. Full draft history and rollback
remain available through the linked Dynamic UI editor for the shared home draft.
Publish to app automatically saves and validates, using the audit reason
“Update home cards and banners”. Existing generation/version checks remain in use.

Verified:

- Production TypeScript/Vite build passed; 22 unit tests passed.
- Isolated browser workflow passed: default editing without setup, real file
  chooser via Change photo, crop/upload failure and retry, retained text,
  automatic-save failure preventing publication, Lottie controls, generated
  publication reason, cross-editor content preservation and mobile layout.
- 24 lazy-route modules and dependencies loaded. Lint has no errors and the same
  five warnings in existing components.
- Screenshots inspected: visual-editor/home-simple-desktop.png and
  visual-editor/home-controls-mobile.png.
- Strict static audit retains 22 existing findings, recorded in
  admin-home-simple-audit.json. No claim of a clean whole-admin static audit.
- DESIGN.md tokens were preserved. The earlier external DESIGN.md lint attempt
  was blocked by npm registry EACCES.

All browser writes use isolated API fixtures; no live customer content or release
was published by these checks.
