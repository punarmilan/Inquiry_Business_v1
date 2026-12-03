## Banner below trending cards — 31 October 2026

The requested additional banner is immediately after the trending offer rail.
It uses a peach shopping-bag illustration with native English/Hindi copy and an
Explore button connected to the existing All Offers action. The same horizontal
margins and rounded banner owner are reused; the bottom navigation is unchanged.

Native evidence: `tmp/home-redesign/below-trending-banner-final.png`, Android
1080×2340 at 450dpi. The full banner is visible after scrolling and clears the
bottom bar. Its headline, caption and button fit beside the illustration.
The Explore action was exercised on the phone. TypeScript and whitespace checks
passed. This addition has no exact source-image requirement; the earlier
whole-home pixel-comparison limitation below remains separate.

## Latest scenic-home iteration and larger cards — 31 October 2026

Source visual truth: the latest 1024×1536 home attachment in this conversation.
The user explicitly excludes its bottom navigation and retains the current
native compact bar. The subsequent request increases the header card size.

Implementation evidence: `tmp/home-redesign/reference-bigger-cards.png`
(1080×2340 physical pixels on the connected Android device, 450dpi, approximately
384×832dp). The portrait reference and device have different aspect ratios.
No exact density-normalized combined source comparison is available because
the attachment has no local bitmap path. Exact pixel fidelity remains blocked.

Native implementation findings and fixes:
- Restored a pale mountain/city header, four illustrated promotion cards,
  search, five filter chips, a shop/scooter support banner and four compact
  trending columns. Removed the prior orange home shortcut/location-strip layout.
- Replaced cropped expanded illustrations with square artworks containing copy
  space. `reference-motion-contact.png` compares eight native carousel frames;
  all four promotions reach equal expanded dimensions and the rail loops.
- The latest size increase changes the leading width from 40% to 44% of usable
  space and the minimum height from 155dp to 190dp. Side heights grow from 132dp
  to 162dp at this device width. Gaps remain 3dp. Compact captions now place the
  arrow alongside the second line rather than forcing the entire caption into
  a narrow text column.
- Bottom navigation file SHA256 is unchanged from the start of this iteration:
  `8D50ACA393E5B78B795F1B3D57CF8AEB34F9D410DDB1310AFA9F847018924C04`.
- Native search no-results, clear, filter sheet and Saved route were exercised:
  `reference-search.png`, `reference-filters.png`, `reference-saved.png`.
  Existing saved offers now hydrate their home hearts. The mutation test checks
  rollback after failure, duplicate pending taps, and approved-business Post routing.
- TypeScript passed. All 84 mobile tests passed. No ReactNativeJS exception
  appeared in the inspected logcat tail. The strict premium audit reports the
  same 23 existing admin-web findings outside this mobile task; evidence:
  `tmp/home-redesign/scenic-home-audit.json`.

Required fidelity surfaces:
- Typography: native app fonts retained; two-line promo headings, localized
  English/Hindi copy, responsive compact captions. Large-font device settings
  and Hindi were inspected in code rather than switched on the user's device.
- Layout: all four promotions and five filters remain visible at the tested
  width. The larger cards intentionally increase page height; content scrolls
  clear of the unchanged absolute bottom bar.
- Colors: semantic teal/surface/text tokens restore the cool reference direction.
  Pastel promotion art has dark text; dark mode dims scenic art.
- Images: generated raster illustrations match the requested subjects and art
  direction. They are approximations of the attachment. Native device chrome
  is not duplicated as imagery.
- Content: trending cards retain live offer/business records, rather than the
  reference's fictional sample shops. Configured showcase content still wins.

The native redesign and card-size increase are applied and runnable. Remaining
exact-match verification requires the original source bitmap and corresponding
live-data state; no pixel-identical acceptance is claimed.


# Mobile offers home verification

Source: the user's 852 × 1847 screenshot attached in this conversation.
Implementation: `tmp/home-redesign/after-v3.png` (1080 × 2340 native Android
capture); offer details: `tmp/home-redesign/offer-details.png`; no-results:
`tmp/home-redesign/search-empty.png`; filter sheet:
`tmp/home-redesign/filter-open.png`. Reference aspect ratio and Android aspect
ratio agree to rounding. Physical density is 450 dpi; the Android app viewport
is approximately 384 × 832 dp including system bars. Device chrome is native.

## Findings

- The requested section order, peeking shopping carousel, white header actions,
  search/filter controls, support-local artwork and asymmetric trending grid
  have been implemented in the existing Expo 57 app.
- Fonts: native application text follows the existing Android sans family;
  headline weights, filter labels and card metadata were inspected. The generated
  shopping advertisement has embedded type that is heavier than the source.
- Spacing: the first capture exposed an extra 13 dp under/above the carousel.
  Removed slide margin and reduced top padding; `after-v2.png` records the fix.
  The home section heading now uses the reference's shorter action pill. Native
  safe areas and business-gated tabs remain platform/product controlled.
- Colors: shared teal, off-white backgrounds and white controls remain themed;
  the new cream discovery-card surface has a dark-mode token. A dedicated pale
  skyline asset replaces the former wave background only on the home variant.
- Images: the existing support-local banner is reused. Shopping and skyline
  images are generated approximations. Adjacent promotion photos are existing
  project artwork, so they differ from the screenshot. Uploaded offer posters
  retain their full artwork; structured offers use a photo and price summary.
- Content: current API offers and prices are retained. The configured showcase
  currently starts with a salad offer; the screenshot's cake/food/plumber records
  are not substituted into the production data. Filtered/search results now
  also control the featured grid and expose the existing localized empty state.

## Comparison history

1. `before.png`: original four small quick tiles and taller navigation.
2. `after-v1.png`: new carousel; excessive carousel spacing discovered.
3. `after-v2.png`: spacing corrected; native filter and carousel swipe exercised.
4. `after-v3.png`: refined shopping artwork, pale skyline, shorter section action,
   structured discovery card and current live showcase. The subsequent final
   navigation background adjustment exposes the complete card footer while
   keeping the navigation targets accessible.

## Runtime checks

- Mobile TypeScript: `node node_modules/typescript/bin/tsc --noEmit` passed.
- All 83 mobile frontend tests passed.
- All 20 admin UI contract unit tests passed.
- Android: carousel swipe and pagination, radius filter apply/reset, typed
  no-match search, clear search, and opening a live offer's details exercised.
- No React Native JS exception appeared in the inspected logcat tail.
- The device was used concurrently during the last navigation check; a capture
  from another foreground app is excluded as evidence. No service-navigation
  success is claimed from that check.
- Root premium static audit reports 23 existing admin-console findings, outside
  the changed native screen. Report: `tmp/home-redesign/premium-audit.json`.
- The configured admin browser E2E command could not connect to its expected
  server at port 5173. This does not verify or invalidate the native captures.
- Dark mode, iOS and different native device sizes were not visually exercised.

## Exact-match gate

### Follow-up: automatic header carousel

### Shopping-reference blend

Bottom-navigation refinement: the shared bar now uses a flat surface, hairline
top divider, 48dp content height plus native bottom inset, and dark icons without
visible labels, colored underlines or a raised Post circle. Existing tab routes,
order and business-only Post eligibility are retained. This app uses its own
Services/Post destinations rather than inventing a cart or cart count from the
reference. Native accessibility names and selected-tab state remain available.

Evidence: `tmp/home-redesign/bottom-bar-final.png` and the focused crop
`bottom-bar-detail.png`. Android Profile navigation was exercised and its native
selected state confirmed; the app was returned to Home. TypeScript and the 46
mobile UI runtime tests passed during this update, including the conditional
Post eligibility regression check.

Orange refinement: the reference's bright orange is now applied to the native
status-bar inset, compact header and orange-to-peach backdrop through the
carousel. The location strip is peach; selected filters and home filter accents
are orange. Shared marketplace surface/ink roles in the mobile palette include
warm dark-mode mappings. Dark text on the orange header measured 6.08:1, and
location text measured 13.16:1. Selected orange controls use dark text rather
than white to retain readable contrast.

Native evidence: `tmp/home-redesign/orange-home-final.png`. TypeScript passed
and the 46 mobile UI runtime tests passed during this color update. No carousel
timing or navigation changes were introduced. This explicitly supersedes the
earlier decision to retain a teal header.

Softer-orange correction: the latest reference has a lighter search/location
background. The light palette now uses #FF742A / #FF9A68 / #FFAB7F with stops
at 0 / 24% / 44% / 100%, holding peach through the carousel. The location strip
uses #FFD6BF. `tmp/home-redesign/soft-orange-home.png` records the native result;
TypeScript and whitespace checks passed. This is a visual match toward the
attached reference; exact pixel sampling of the attachment is not claimed.

The latest reference was used for selected patterns rather than an exact clone:
a compact brand/action header, horizontal pastel shortcuts, a prominent search
field, and a separate city/area strip now precede the existing promotion carousel.
The teal identity, background-image removal, live data and previously requested
seven-second/one-second slide timing with post-slide enlargement are retained.
Offers/Services/Saved shortcuts use existing routes; Nearby/Shopping use the
existing feed/category state. New labels are localized in English and Hindi.

Evidence: `tmp/home-redesign/market-home-v1.png` is the native first-pass layout;
`market-services.png` shows the Services shortcut reaching Select Area;
`market-location.png` shows the new location strip opening the existing city/area
picker. TypeScript and all 83 mobile tests passed. This blend uses the supplied
reference's hierarchy and controls; Amazon campaign artwork and exact colors are
not the acceptance target for this iteration.

Current background/size/speed refinement: the decorative skyline image and its
shared masthead were removed from home, all-offers and service backdrops. The
theme backdrop remains. Centered cards now enlarge to 106% over 650ms after
settling, with vertical padding to prevent clipping. Automatic advance runs
every seven seconds and explicitly animates scroll position over one second.
Swipe interruption stops this animation before returning control to the user.
The 4dp card spacing is preserved.

Verification: TypeScript and 48 related mobile runtime/rotation tests passed.
`tmp/home-redesign/plain-bg-larger-card.png` shows the plain app background and
the enlarged centered card; `slow-card-a.png` and `slow-card-b.png` were captured
7.5 seconds apart, with the latter capturing the slower next-slide transition.
No React Native JS errors appeared in the inspected logcat tail. These explicit
user refinements supersede the original reference backdrop and earlier motion
settings documented below.

Latest refinement supersedes the scale-during-scroll behavior below: every card
uses the same full width/height, layout spacing is 4dp instead of 10dp, and all
cards stay at 92% while traveling. After momentum ends, the centered card grows
to 100% over 450ms with cubic ease-out. Boundary duplicates share scale values
with their corresponding real cards so looping preserves the animation.

Verification: TypeScript passed; a 30-second native capture covers repeated
cycles through all four card types. `tmp/home-redesign/carousel-slide-then-grow.gif`
records the motion, with focused captures `carousel-motion-00.png`, `07.png`,
`14.png`, `21.png` and `27.png` in that directory. Settled cards have matching
geometry; intermediate captured frames show the post-slide enlargement. The
smaller spacing and larger resting side cards visibly reduce the gaps.

The requested motion update was verified separately from the original exact-match
gate: cards advance every four seconds, the centered card scales to 100% while
its neighbours scale to 86%, and the duplicated boundary slides loop back to
their matching real slides. Native-driver scroll interpolation applies to every
card rather than fixing the offers card at a larger size.

Android captures `carousel-auto-a.png` through `carousel-auto-d.png` under
`tmp/home-redesign` show successive centered offers, events, services and post
cards, including progression beyond a complete cycle. `carousel-manual.png`
records the manual swipe check. TypeScript passed after the change; no React
Native JS exception appeared in the inspected logcat tail. Autoplay is scoped to
the focused screen and active app, pauses while dragging, and respects reduced
motion. Background/reduced-motion behavior was inspected in code, not toggled
on the user's device.

The original attached bitmap is visible in the conversation, but is unavailable
as a local source artifact for the skill's required combined, normalized
source/implementation comparison. Generated artwork and live offer content also
differ visibly. The layout is implemented and the native checks above passed;
pixel-identical acceptance is not claimed.

final result: blocked
