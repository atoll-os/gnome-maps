# Maps on a phone

What Atoll changes in GNOME Maps 51 and why. Seen in a Debian sid container at 360x780 logical pixels, with stored
tiles of a public place (the harbour of Bergen) and an invented route. Not yet tested on a phone.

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

## What changes

| Change | With | Second way |
| --- | --- | --- |
| A place opens as a bar at the bottom: name, type, Route, share, favourite, edit | `AdwBottomSheet` | - |
| Drag the bar up for the details; at most half of the window | `AdwBottomSheet` | tap, Enter |
| Drag the sheet down: the bar stays, the place too | `AdwBottomSheet` | close button (dismisses the place) |
| Dismiss the place or the route | close button in the bar | Escape |
| The map stays bright and usable, its buttons and scale move with the sheet | `modal: false` | - |
| Place and route are shown in the part of the map that is not covered | `MapView.coveredHeight` | - |
| Search entry, main menu and the other buttons at the bottom; the top bar only if the window has buttons | libadwaita | Ctrl+F |
| Results and categories in a sheet above the entry, at most half of the window | `AdwBottomSheet` | tap on the map, Escape |
| Search while a place or a route is shown; it comes back when nothing is chosen | button in the bar | Ctrl+F |
| Long press: "Show Place Here" | context menu | main menu "Show Place at Map Center", Menu key, Shift+F10 |
| Route from or to a place, as a stop, copy its location, edit it | menu in the bar | long press on the map |
| On the map only location, zoom in, zoom out (north when it is rotated), 44 px | - | - |
| Messages appear above the bar | CSS | - |

Zoom stays on the map: pinching needs the second hand.

A wide window keeps the sidebar as it is.

## A fix for every width

Places without an OSM object had all the same ID in the place store. After a route to one point on the map, "Directions"
at another point used the first one. The ID is now the location.

## Limits

- The entries of the route planner still show their results in a popover.
- The sheet has two heights, bar and open. A third one that follows the finger needs a sheet with detents.
- The height of the sheet is measured by the app, as `AdwBottomSheet` only tells the one during the animation.
