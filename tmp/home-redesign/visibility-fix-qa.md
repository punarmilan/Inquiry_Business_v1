# Offers and bottom banner visibility — 31 October 2026

The connected Android device displayed Nigdi but stored Pune city-centre
coordinates (18.5204, 73.8567). Native Android geocoding could not repair this
without foreground location permission, which was denied. Nearby APIs correctly
returned no eligible offers within the requested 10 km of that city-centre pin.

Manual selection now reuses the existing authenticated Places API, with the
platform geocoder as fallback. Failed lookups preserve existing selections.
Legacy manual locality selections at the city centre are repaired on hydration;
resolved pins are retained, and a late repair cannot overwrite a newer selection.
The correction also updates saved locations. The native bottom banner remains
available independently of offer results. Published home visibility is respected.

Verified on the connected phone: Nigdi repaired to 18.6491735, 73.7706532;
six eligible offers returned; trending cards and the full bottom banner visible.
The banner's Explore button opened All Offers, showing six offers at 10 km.
Evidence: `visibility-fixed-scrolled.png`, `banner-navigation-fixed.xml`.

Checks: mobile TypeScript passed; all 87 mobile tests passed, including
permission-free locality lookup, preservation on lookup failure, legacy-pin
detection, empty-feed banner visibility and existing save/navigation behavior.
Admin's configured 21 unit tests and visual-editor browser workflow passed.

The project strict UI audit ran and recorded 23 findings in unrelated existing
admin controls/forms (`visibility-audit.json`). Those screens were not changed
as part of this mobile visibility fix.
