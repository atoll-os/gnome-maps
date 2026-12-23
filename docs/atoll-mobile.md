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

A wide window keeps the sidebar as it is.

## Limits

- The sheet has two heights, bar and open. A third one that follows the finger needs a sheet with detents.
- The height of the sheet is measured by the app, as `AdwBottomSheet` only tells the one during the animation.
