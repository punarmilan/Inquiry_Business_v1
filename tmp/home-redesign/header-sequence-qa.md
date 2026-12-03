# Header animation sequence — 31 October 2026

Autoplay now advances from completion instead of a repeating seven-second
interval. Lottie cards finish all configured plays, pause for 350ms, then advance.
Incoming media remains disabled until the 220ms shrink, 1000ms travel and 650ms
expansion finish. Static cards retain a full seven-second hold after settling.
Missing/download/player failures use the static fallback hold. Arrows and swipes
remain explicit navigation. Background, focus loss, reduced motion and resize
cancel transitions; late callbacks from cancelled transitions are ignored.

Verification: all 89 mobile tests passed; TypeScript passed. New tests execute
the actual carousel and player with controlled native/timer boundaries: a 30s
animation cannot be cut early, configured loops complete before notification,
incoming media waits for expansion, stale completions cannot advance a new
card, fallback/static holds run after settling, and cancelled transitions cannot
restart in the background.

Connected Android home remained healthy and continued rotating bundled cards;
screenshots: `header-sequential-initial.png`, `header-sequential-final.png`.
Native recording: `header-sequence.mp4`. The current published home uses bundled
artwork; long Lottie sequencing was verified by isolated component tests without
publishing changes to live content.

Strict project audit rerun: the same 23 existing unrelated admin findings remain
in `header-sequence-audit.json`. No admin screens were changed.
