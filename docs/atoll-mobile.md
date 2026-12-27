# Maps on a phone

What Atoll changes in GNOME Maps 51 and why. Seen in a Debian sid container at 360x780 and 780x360 logical pixels,
with stored tiles of a public place (the harbour of Bergen) and an invented route. Not yet tested on a phone.

## What gets in the way

| On a phone I want to | Maps 51.2 |
| --- | --- |
| see where the place is that I tapped | the sheet dims the map and blocks it |
| move the map while a place is open | impossible, the sheet has to be closed, which forgets the place |
| see the whole route | the sheet covers its lower part |
| start a route with the thumb | a small button in the middle of the screen |
| search with the thumb | the entry is at the top, the results drop down from there |
| choose a point that is not a place | only a long press, and no way to look at it first |
| route to a second point without a name | leads to the first one again, see below |
| use it with large text | the window gets up to 449 px wide |
| turn it on its side | the window is at least 420 px high, the buttons on the map are below the edge |

## What changes

| Change | With | Second way |
| --- | --- | --- |
| A place opens as a bar at the bottom: name, type, Route, share, favourite, More | `DetentSheet` | - |
| Three heights: the bar, half of the window, as much as it needs up to the whole window; the bar stays the same in all of them | `DetentSheet` | tap or press the handle, Up and Down on it |
| The sheet follows the finger; its content scrolls once the sheet cannot grow anymore | `DetentSheet` | - |
| Closing the details keeps the bar and the place | `DetentSheet` | Escape |
| Dismiss the place: swipe its bar down. There is no close button beside the handle | `DetentSheet` | Down on the handle, Escape |
| Clear the route: a button with a trash can, a swipe leaves its bar | button in the bar | Escape |
| Clear a route, remove a layer or a downloaded map: at once, and "Undo" brings it back, see below | `AdwToast` | - |
| The map stays bright and usable up to half of the window, its buttons and scale move with the sheet | not modal | - |
| Place and route are shown in the part of the map that is not covered | `MapView.coveredHeight` | - |
| Search entry, main menu and the other buttons at the bottom; the top bar only if the window has buttons | libadwaita | Ctrl+F |
| No "Keyboard Shortcuts" in the main menu | - | Ctrl+? |
| Buttons in header bars, also those of dialogs, have 44 px for a finger and look the same | `priel-touch` | 34 px without Priel |
| The sheet of the search has a title: "Search", "Starred Places" or "Explore Nearby Places" | - | - |
| Results and categories in a sheet above the entry, at half of the window or in full height | `DetentSheet` | its handle, tap on the map, Escape |
| Search while a place or a route is shown; it comes back when nothing is chosen | button in the bar | Ctrl+F |
| Before the first letter: favourites, the places viewed last, categories nearby; the star shows only the favourites | the same sheet | - |
| Long press: shows the place there, its bar has the rest | - | main menu "Show Place at Map Center", Menu key, Shift+F10 |
| Route from or to a place, as a stop, copy its location, edit or add it | menu in the bar | Menu key |
| Main menu, layers and the menu of a place are sheets | `PrielMenuSheet` | popovers without Priel |
| On the map only location, zoom in, zoom out (north when it is rotated), 44 px | - | - |
| Messages appear above the buttons on the map, and move with the sheet | margins | - |
| Results in the route planner below its entries, in the same sheet | `RouteResults` | Escape |
| The time and the date of a trip by bus or train below "Leave By", 44 px high | - | - |
| In a trip the planned time is above the new one, and a long word in the name of a stop can break | - | - |

Zoom stays on the map: pinching needs the second hand.

A wide window keeps the sidebar as it is.

On its side (up to 479 px high) a phone has the sidebar beside the map, with buttons of 44 px and a planner that
scrolls as a whole. While navigating, what to do next is beside the map; the sidebar and the search are away until the
end.

## The sheet

`AdwBottomSheet` is closed or open, and Priel 0.0.9 has no sheet that stays beside usable content at several heights
([priel#29](https://github.com/atoll-os/priel/issues/29)). `src/detentSheet.js` fills the gap. It knows nothing about
Maps and has the property names of `AdwBottomSheet` where they mean the same, so that it can go once there is one in
the toolkit.

## Undo

`src/deletedItems.js` keeps what has been deleted while a toast offers to bring it back. All that is deleted meanwhile
shares the toast ("2 removed"), its 5 seconds start again, and "Undo" brings back all of it. Its button works until the
toast is off the screen, so nothing is final before that. Where the title does not fit beside the button, there is one
word ("Removed").

- **Route**: with its stops, the mode of transport, for transit also the time and the chosen itinerary. The routing
  service is not asked again, unless it had not answered yet. As soon as another route is begun, the old one does not
  come back. Navigation is not started again.
- **Layer**: at its place in the list and on the map, and hidden if it was. The sheet or the popover with the layers
  closes, as it would lie over the toast.
- **Downloaded map**: there is no question first. It is out of the list at once, its download stops, and its tiles and
  its entry on disk stay until the toast is gone or the preferences are closed. If Maps ends before, the entry goes
  then, and the tiles at the next start: deleting them takes longer than an app has when it is closed.

On a narrow window the toast is above the buttons on the map. On its side it is left of them, at the bottom. In the
preferences it is above the bar with the pages.

## Priel

Optional: meson option `priel` (`auto`), `priel-0 >= 0.0.9`, loaded at run time by `src/menuSheet.js` only. A build
without it has everything but the menus as sheets and the larger buttons in header bars.

The window itself has the class `priel-touch` while it is narrow, so every dialog in it follows, also one that is open
while the window changes. `mainWindow.js` adds and removes it together with `narrow`. A setter of the breakpoint would
replace all classes of the window, and remember the wrong ones
([priel#60](https://github.com/atoll-os/priel/issues/60)).

## Navigation

Upstream's merge request !651 gives the engine. It asks Valhalla for routes; here GraphHopper stays, whose answer has
what is needed: the node of each turn, its kind, the text and the street.

| Change | Why |
| --- | --- |
| Above the map an arrow of 64 px, the distance and the street; below it arrival, what is left, "End" | read in passing, end with a thumb |
| "Start Navigation" in the bar of the route | in reach of the thumb |
| The map follows until it is touched; "Center" or the location button bring it back | look around without a fight |
| The zoom buttons keep following | |
| A new route after three positions that are off the old one by 50 m (car), 35 m (bike) or 30 m (on foot) plus their accuracy | no request because of one bad position |
| One request at a time; after a failure 10 s, then twice as long each time, up to 5 min | the service is shared by all users of Maps |
| Without a network no request, a line that says so, and the old route stays | |
| A new route leaves out the stops that were passed | |
| The screen stays on from the start to the end or the arrival, not longer | |
| Speech is optional: meson option `speech`, espeak-ng at run time, a setting and a button | nothing depends on it |

Compared again with !651 at 52870ca3 (24 December 2026): it did not change since, and there is nothing in it to take
over that is not here already.

Atoll has speech recognition, but no service that speaks. As soon as there is one, only `src/speech.js` changes.

## Fixes for every width

Places without an OSM object had all the same ID in the place store. After a route to one point on the map, "Directions"
at another point used the first one. The ID is now the location.

The store never wrote down which place was viewed last, as it called a function that does not exist.

## Width

Everything fits 360 px, upright and on its side, at 100 % and 150 % text, in English and German.
`tests/widthTest.js` measures every view, dialog, menu and popover, and `meson test` runs it in both languages.

It uses the text of a phone, Adwaita Sans at 11 pt. Where that is not installed, another font gets the size that makes
text as wide. That is close, not the same: only a run with Adwaita Sans finds the last few pixels. A clean build
environment has no German locale, and gettext translates nothing in the C locale. `tests/test-wrapper.sh.in` gives
C.UTF-8 the name of the missing one.

Without Priel the menus are popovers, and three of them are wider at 150 % text: the main menu (403 px in English,
424 px in German), the menu of the map and "More" of a place (400 px in German).

## Limits

- North stays at the top during the navigation.
- GraphHopper's answer has no lanes, no speed limits and no traffic, and no short texts to speak.
- espeak-ng is easy to understand but sounds like a machine.
