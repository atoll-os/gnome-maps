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
| docs: Describe Atoll's changes | Atoll | no | only for Atoll, not upstream |

What they change and why is in [docs/atoll-mobile.md](docs/atoll-mobile.md).

`meson test` runs `tests/narrowWindowTest.js`, `tests/narrowSearchTest.js`, `tests/navigationTest.js`,
`tests/navigatorTest.js` and `tests/wideWindowTest.js` if xvfb-run and dbus-run-session are installed. They use no
network and make no sound.
