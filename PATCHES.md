# Atoll's patches to GNOME Maps

`atoll-51` is upstream's [gnome-maps](https://gitlab.gnome.org/GNOME/gnome-maps) tag `51.2` (the version in Debian
sid) plus the commits below, rebased onto every upstream tag. Every commit but those marked "only for Atoll" is written
to go upstream; offering one there is done by hand, not by an agent.

| Commit | From | Needs Priel | State |
| --- | --- | --- | --- |
| placeView: Handle a logo that fails to load | Atoll | no | carried, a fix for every width |
| ui: Fit 360 px with large text | Atoll | no | carried |
| mapView: Consider a covered part of the map | Atoll | no | carried |
| mainWindow: A place sheet beside the map | Atoll | no | carried |
| tests: Places and routes in the window | Atoll | no | carried |
| place: Tell places without OSM object apart | Atoll | no | carried, a fix for every width |
| mapView: Show a place at any location | Atoll | no | carried |
| placeButtons: Add a menu on a narrow window | Atoll | no | carried |
| mainWindow: Search in reach of the thumb | Atoll | no | carried |
| tests: Search on a narrow window | Atoll | no | carried |
| Update German translation | Atoll | no | carried |
| navGeometry: Add geometry helpers for navigation | [!651](https://gitlab.gnome.org/GNOME/gnome-maps/-/merge_requests/651), Jan-Michael Brummer | no | carried until it is upstream |
| Add Turn By Turn Navigation | [!651](https://gitlab.gnome.org/GNOME/gnome-maps/-/merge_requests/651), Jan-Michael Brummer | no | carried, with GraphHopper instead of Valhalla and the speech in a commit of its own |
| navigator: Score position matches, one maneuver per fix | [!651](https://gitlab.gnome.org/GNOME/gnome-maps/-/merge_requests/651), Jan-Michael Brummer | no | carried until it is upstream |
| navigator: Match route turn points without a search window | [!651](https://gitlab.gnome.org/GNOME/gnome-maps/-/merge_requests/651), Jan-Michael Brummer | no | carried until it is upstream |
| graphHopper: Answer when a request fails | Atoll | no | carried, a fix for every width |
| graphHopper: Give turn points their street | Atoll | no | carried |
| navigator: Reroute with care | Atoll | no | carried |
| navigation: Read it in passing, reach it with a thumb | Atoll | no | carried |
| speech: Add speech synthesis module | [!651](https://gitlab.gnome.org/GNOME/gnome-maps/-/merge_requests/651), Jan-Michael Brummer | no | carried until it is upstream |
| speech: Make it optional | Atoll | no | carried |
| Update German translation | Atoll | no | carried |
| routeView: Show results below the entries | Atoll | no | carried |
| mainWindow: A sheet with three heights | Atoll | no, but [priel#29](https://github.com/atoll-os/priel/issues/29) can replace it | carried |
| mainWindow: Fit a phone on its side | Atoll | no | carried |
| placeStore: Remember which place was viewed last | Atoll | no | carried, a fix for every width |
| menuSheet: Show menus as sheets on a phone | Atoll | optional, 0.0.7 | carried |
| searchBar: Suggest places before typing on a phone | Atoll | no | carried |
| mapView: Show the place of a long press on a phone | Atoll | no | carried |
| mainWindow: Give the map room while navigating | Atoll | no | carried |
| Update German translation | Atoll | no | carried |
| userLocationMarker: Correctly update accuracy circle | upstream 51.3, Marcus Lundblad | no | until Debian has 51.3 |
| mapStyle: Re-order place layers | upstream 51.3, Marcus Lundblad | no | until Debian has 51.3 |
| mapStyle: Sort place symbols based on rank | upstream 51.3, Marcus Lundblad | no | until Debian has 51.3 |
| searchBar: Keep the favorites open | Atoll | no | carried |
| mainWindow: Search results in three heights | Atoll | no, as above | carried |
| mainWindow: Fit large text on its side | Atoll | no | carried |
| mainWindow: No shortcuts in the narrow menu | Atoll | no | carried |
| mainWindow: Header buttons for a finger | Atoll | optional, 0.0.9 | carried |
| mainWindow: Swipe a place away | Atoll | no, as above | carried |
| searchBar: Give the sheet of results a title | Atoll | no | carried |
| ui: Fit two dialogs into 360 px | Atoll | no | carried |
| Add a toast that brings back what was deleted | Atoll | no | carried |
| mainWindow: Undo clearing a route | Atoll | no | carried |
| mapView: Undo removing a layer | Atoll | no | carried |
| downloads: Undo removing a map | Atoll | no | carried |
| tests: Undo on a phone | Atoll | no | carried |
| Update German translation | Atoll | no | carried |
| routeView: Fit transit options into 360 px | Atoll | no | carried |
| routeView: Fit itineraries with large text | Atoll | no | carried |
| osmEditDialog: Let the location types wrap | Atoll | no | carried |
| tests: Measure the width of every view | Atoll | no | carried |
| transit: Fit the text of a phone into 360 px | Atoll | no | carried |
| tests: Measure German and the text of a phone | Atoll | no | carried |
| docs: Describe Atoll's changes | Atoll | no | only for Atoll, not upstream |

Upstream's `51.3` (21 November 2026) is not in Debian sid as of 24 December 2026, so there is no `atoll-51.3` yet. Its
three changes to the code are taken as they are; what else it has are translations (Azerbaijani, Maori, Polish,
Portuguese) and the release itself. When Debian has it, `atoll-51` is rebased onto it and these three go.

What they change and why is in [docs/atoll-mobile.md](docs/atoll-mobile.md).

`meson test` runs `tests/narrowWindowTest.js`, `tests/narrowSearchTest.js`, `tests/navigationTest.js`,
`tests/navigatorTest.js`, `tests/headerButtonsTest.js`, `tests/sheetTest.js`, `tests/lowWindowTest.js`, `tests/undoTest.js`,
`tests/wideWindowTest.js` and `tests/widthTest.js` (in English and in German) if xvfb-run and
dbus-run-session are installed. They use no network and make no sound. With `MAPS_TEST_PRIEL=no` they run without
Priel.
