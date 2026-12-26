// The sheet with three heights: drags, the second ways, and the map beside it

import Gdk from 'gi://Gdk?version=4.0';
import Gtk from 'gi://Gtk?version=4.0';

const JsUnit = imports.jsUnit;

globalThis.windowSize = [360, 780];

const {LATITUDE, application, assertVisible, getTop, mapView, newPlace, pressKey, run,
       settled, sheet, showRoute, until, wait, window} = await import('./windowUtils.js');

const {NONE, CLAIMED, DENIED} = Gtk.EventSequenceState;

const bar = window._sheetBar;
const top = () => sheet.get_height() - sheet.sheet_height;
const getAdjustment = () =>
    findScrolledWindow(window._auxillaryView.placeView).vadjustment;

function findScrolledWindow(widget) {
    for (const child of widget) {
        const found = child instanceof Gtk.ScrolledWindow && child.get_mapped() ?
                      child : findScrolledWindow(child);

        if (found)
            return found;
    }

    return null;
}

// a place whose details are higher than the window
async function showPlace() {
    const place = newPlace();

    Object.defineProperty(place, 'description',
                          { value: 'Kaffee am Kai. '.repeat(200) });
    mapView.showPlace(place);
    await until('bar', () => sheet.reveal_bottom_bar);
    await settled();
}

/* move a finger by these distances, one after the other, with 16 msec between
 * them unless given. Returns the heights of the sheet on the way
 */
function move(distances, { from = 12, ms = 16, touch = true, end = true } = {}) {
    const heights = [];
    let time = 1000;

    JsUnit.assertTrue('begins', sheet._beginDrag(180, top() + from, touch));
    for (const distance of distances) {
        time += ms;
        sheet._updateDrag(0, distance, time);
        heights.push(sheet.sheet_height);
    }
    // the finger rests before it is lifted
    if (end)
        sheet._endDrag(time + (ms > 100 ? 500 : 0));

    return heights;
}

function assertNear(comment, expected, actual) {
    JsUnit.assertTrue(`${comment}: ${actual} instead of ${expected}`,
                      Math.abs(expected - actual) < 1.5);
}

const tests = {
    async threeHeights() {
        await showPlace();
        const barHeight = sheet.sheet_height;

        assertNear('bar', sheet.bottom_bar_height, barHeight);
        sheet.open = true;
        await settled();
        assertNear('half', sheet.get_height() / 2, sheet.sheet_height);
        sheet.full = true;
        await settled();
        assertNear('full', sheet.get_height() - 30, sheet.sheet_height);
        sheet.open = false;
        await settled();
        assertNear('bar again', barHeight, sheet.sheet_height);
        JsUnit.assertFalse(sheet.full);
    },

    async followsTheFinger() {
        await showPlace();
        const start = sheet.sheet_height;
        const heights = move([-8, -20, -60, -61, -30], { end: false });

        // begins without a jump, and goes back, too
        [0, 12, 52, 53, 22].forEach((moved, i) =>
            assertNear(`step ${i}`, start + moved, heights[i]));
        await wait(100);
        // it is what is seen, not only a number
        assertNear('header', top(), getTop(bar) );
        sheet._endDrag(9999);
        await settled();
        assertNear('nearest', start, sheet.sheet_height);
    },

    async slowDragToTheNearest() {
        await showPlace();
        move([-10, -200], { ms: 400 });
        JsUnit.assertTrue(sheet.open);
        JsUnit.assertFalse(sheet.full);
        await settled();
        move([-10, -260], { ms: 400 });
        JsUnit.assertTrue(sheet.full);
        await settled();
        move([10, 700], { ms: 400 });
        JsUnit.assertFalse(sheet.open);
    },

    async flingToTheNext() {
        await showPlace();
        move([-10, -25, -45]);
        JsUnit.assertTrue('half', sheet.open);
        JsUnit.assertFalse(sheet.full);
        await settled();
        move([-10, -25, -45]);
        JsUnit.assertTrue('full', sheet.full);
        await settled();
        move([10, 25, 45]);
        JsUnit.assertTrue('half again', sheet.open);
        JsUnit.assertFalse(sheet.full);
    },

    async bodyGrowsBeforeItScrolls() {
        await showPlace();
        sheet.open = true;
        await settled();

        const adjustment = getAdjustment();
        const from = bar.get_height() + 60;
        const toFull = sheet._getHeight(true, true) - sheet.sheet_height;
        const heights = move([-10, -110], { from, end: false });

        assertNear('grows', heights[0] + 100, heights[1]);
        JsUnit.assertEquals('does not scroll', 0, adjustment.value);
        // the same finger goes on
        sheet._updateDrag(0, -10 - toFull - 40, 2000);
        await wait(100);
        assertNear('full', sheet._getHeight(true, true), sheet.sheet_height);
        sheet._updateDrag(0, -10 - toFull - 80, 2100);
        JsUnit.assertTrue('scrolls', adjustment.value > 30);
        sheet._endDrag(9999);
        await settled();
        JsUnit.assertTrue(sheet.full);

        // now the list has the drag, until it is at its start
        sheet._beginDrag(180, top() + from, true);
        JsUnit.assertEquals(DENIED, sheet._updateDrag(0, 20, 3000));
        sheet._beginDrag(180, top() + from, true);
        JsUnit.assertEquals(DENIED, sheet._updateDrag(0, -20, 3000));
        adjustment.value = 0;
        sheet._beginDrag(180, top() + from, true);
        JsUnit.assertEquals(CLAIMED, sheet._updateDrag(0, 20, 3000));
        sheet._endDrag(9999);
    },

    async otherGesturesStay() {
        await showPlace();
        sheet.open = true;
        await settled();
        const inBody = top() + bar.get_height() + 60;

        JsUnit.assertFalse('map', sheet._beginDrag(180, top() - 20, true));
        JsUnit.assertFalse('mouse', sheet._beginDrag(180, inBody, false));
        JsUnit.assertTrue('header', sheet._beginDrag(180, top() + 12, false));
        JsUnit.assertEquals('tap', NONE, sheet._updateDrag(3, -4, 1000));
        JsUnit.assertEquals('sideways', DENIED,
                            sheet._updateDrag(30, -10, 1010));
        JsUnit.assertTrue(sheet.open);
    },

    // the places of a route have a handle to change their order
    async otherHandles() {
        const findHandle = widget => {
            for (const child of widget) {
                const found = child.has_css_class('drag-handle') &&
                              child.get_mapped() ? child : findHandle(child);

                if (found)
                    return found;
            }

            return null;
        };

        showRoute();
        sheet.open = true;
        await settled();

        const getCenter = () => {
            const {origin, size} = handle.compute_bounds(sheet)[1];

            return [origin.x + size.width / 2, origin.y + size.height / 2];
        };
        const handle = findHandle(window._auxillaryView);

        await until('handle', () => sheet.pick(
            ...getCenter(), Gtk.PickFlags.DEFAULT) === handle);
        JsUnit.assertFalse(sheet._beginDrag(...getCenter(), true));
    },

    async caughtWhileItMoves() {
        await showPlace();
        sheet.open = true;
        await wait(60);
        const height = sheet.sheet_height;

        sheet._beginDrag(180, top() + 12, true);
        await wait(100);
        assertNear('stays under the finger', height, sheet.sheet_height);
        sheet._endDrag(1000);
        await settled();
        assertNear('goes on', sheet.get_height() / 2, sheet.sheet_height);
    },

    async withoutADrag() {
        const {_handle: handle} = bar;

        await showPlace();
        for (const [open, full] of [[true, false], [true, true], [false, false]]) {
            handle.emit('clicked');
            await settled();
            JsUnit.assertEquals(open, sheet.open);
            JsUnit.assertEquals(full, sheet.full);
        }
        pressKey(handle, Gdk.KEY_Up);
        pressKey(handle, Gdk.KEY_Up);
        JsUnit.assertTrue(sheet.full);
        pressKey(handle, Gdk.KEY_Down);
        JsUnit.assertTrue(sheet.open && !sheet.full);
        pressKey(bar, Gdk.KEY_Escape);
        JsUnit.assertFalse(sheet.open);
        await settled();
        // nothing that cannot be seen is read out or gets the focus
        JsUnit.assertFalse(window._auxillaryView.get_mapped());
    },

    async swipedAway() {
        await showPlace();
        const height = sheet.sheet_height;

        // not far enough
        move([10, 20, 40], { ms: 400 });
        await settled();
        assertNear('bar', height, sheet.sheet_height);
        JsUnit.assertNotNull(application.selected_place);

        // the first swipe leaves the bar, however long it is
        sheet.open = true;
        await settled();
        move([10, 100, 500]);
        await settled();
        assertNear('bar again', height, sheet.sheet_height);
        JsUnit.assertNotNull(application.selected_place);

        // up and back again
        move([-10, ...Array(9).fill(-100), -80, -60, -40]);
        await settled();
        assertNear('bar once more', height, sheet.sheet_height);
        JsUnit.assertNotNull(application.selected_place);

        const heights = move([10, 30, 60]);

        JsUnit.assertTrue('follows', heights[2] < height - 40);
        // what it is about stays until it is away
        JsUnit.assertEquals('Hafencafé', bar._title.label);
        await settled();
        JsUnit.assertEquals(0, sheet.sheet_height);
        JsUnit.assertNull(application.selected_place);
        JsUnit.assertFalse(sheet.reveal_bottom_bar);

        // slowly, too
        await showPlace();
        move([10, height - 10], { ms: 400 });
        await settled();
        JsUnit.assertNull(application.selected_place);
    },

    // back to a route, which only its button clears
    async swipedAwayToTheRoute() {
        showRoute();
        await settled();
        sheet.open = false;
        await showPlace();
        move([10, 30, 60]);
        await settled();
        await settled();
        JsUnit.assertNull(application.selected_place);
        JsUnit.assertTrue(bar._title.label.includes('19'));
        assertNear('its bar', sheet.bottom_bar_height, sheet.sheet_height);
        JsUnit.assertTrue(sheet.sheet_height > 60);
        const {sheet_height: height} = sheet;

        move([10, 30, 60]);
        await settled();
        JsUnit.assertTrue(mapView.routeShowing);
        assertNear('stays', height, sheet.sheet_height);
    },

    // another place while the last one goes away
    async nextPlaceStays() {
        const next = newPlace(.002, 'Museum');

        await showPlace();
        move([10, 30, 60]);
        mapView.showPlace(next);
        await settled();
        JsUnit.assertEquals(next, application.selected_place);
        assertNear('bar', sheet.bottom_bar_height, sheet.sheet_height);
    },

    async mapKeepsItsMiddle() {
        await showPlace();
        sheet.open = true;
        await settled();
        const {coveredHeight} = mapView;
        const {latitude} = mapView.map.viewport;

        assertVisible('place', LATITUDE);
        // there is no map to see next to it
        sheet.full = true;
        await settled();
        JsUnit.assertEquals(coveredHeight, mapView.coveredHeight);
        JsUnit.assertEquals(latitude, mapView.map.viewport.latitude);
    },

    async littleContentIsNotFull() {
        mapView.showPlace(newPlace());
        await settled();
        sheet.open = true;
        await settled();
        JsUnit.assertFalse(sheet.can_grow);
        JsUnit.assertTrue(sheet.sheet_height < sheet.get_height() / 2);
        bar._handle.emit('clicked');
        JsUnit.assertFalse(sheet.open);
    }
};

await run(tests);
