/* -*- Mode: JS2; indent-tabs-mode: nil; js2-basic-offset: 4 -*- */
/* vim: set et ts=4 sw=4: */
/*
 * Copyright (c) 2026 The Atoll authors
 *
 * GNOME Maps is free software; you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by the
 * Free Software Foundation; either version 2 of the License, or (at your
 * option) any later version.
 *
 * GNOME Maps is distributed in the hope that it will be useful, but
 * WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY
 * or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU General Public License
 * for more details.
 *
 * You should have received a copy of the GNU General Public License along
 * with GNOME Maps; if not, see <http://www.gnu.org/licenses/>.
 */

// The main window on a phone: places and routes in the bottom sheet

import Gdk from 'gi://Gdk?version=4.0';
import Graphene from 'gi://Graphene';
import Gtk from 'gi://Gtk?version=4.0';

const JsUnit = imports.jsUnit;

globalThis.windowSize = [360, 780];

const {LATITUDE, LONGITUDE, application, assertFits, assertVisible, getY, mapView,
       newPlace, pressKey, run, settled, sheet, showRoute, until, window} =
    await import('./windowUtils.js');
const {Application} = await import('../src/application.js');
const {SendToDialog} = await import('../src/sendToDialog.js');

function findEntry(widget) {
    for (const child of widget) {
        const found = child instanceof Gtk.Entry ? child : findEntry(child);

        if (found)
            return found;
    }

    return null;
}

// the buttons that are hard to hit with a finger
function findSmall(widget, small) {
    for (const child of widget) {
        // the title below the handle does the same
        if (child.has_css_class('sheet-handle'))
            continue;
        if (child instanceof Gtk.Button && child.get_mapped()) {
            const {width, height} = child.compute_bounds(window)[1].size;

            if (width < 44 || height < 44)
                small.push(`${child.icon_name} ${width}×${height}`);
        } else {
            findSmall(child, small);
        }
    }
}

// with normal and with large text
async function assertDialogFits(dialog) {
    const settings = window.get_settings();
    const dpi = settings.gtk_xft_dpi;

    try {
        for (const scale of [1, 1.5]) {
            settings.gtk_xft_dpi = scale * 96 * 1024;
            await settled();

            const [width] = dialog.child.measure(Gtk.Orientation.HORIZONTAL, -1);

            JsUnit.assertTrue(`${width} px at ${scale}`, width <= 360);
        }
    } finally {
        settings.gtk_xft_dpi = dpi;
        dialog.force_close();
    }
}

const tests = {
    async fitsNarrowWindow() {
        assertFits('normal text');
    },

    async fitsNarrowWindowWithLargeText() {
        const settings = window.get_settings();
        const dpi = settings.gtk_xft_dpi;

        settings.gtk_xft_dpi = 1.5 * 96 * 1024;
        try {
            await settled();
            assertFits('large text');
            mapView.showPlace(newPlace());
            await settled();
            assertFits('large text, place');
            showRoute();
            await settled();
            assertFits('large text, route');
        } finally {
            settings.gtk_xft_dpi = dpi;
        }
    },

    async exportFitsNarrowWindow() {
        window.activate_action('export-as-image', null);
        await settled();

        const dialog = window.visible_dialog;

        // longer than the English words
        dialog._cancelButton.label = 'Abbrechen';
        dialog._exportButton.label = 'Exportieren';
        await assertDialogFits(dialog);
    },

    async sendToFitsNarrowWindow() {
        const dialog = new SendToDialog({ mapView, place: newPlace() });

        dialog.present(window);
        await settled();
        dialog._cancelButton.label = 'Abbrechen';
        dialog._copyButton.label = 'Kopieren';
        dialog._emailButton.label = 'Senden an …';
        dialog._weatherRow.visible = true;
        dialog._weatherLabel.label = 'Musterhafen zu Wetter hinzufügen';
        dialog._clocksRow.visible = true;
        dialog._clocksLabel.label = 'Musterhafen zu Uhren hinzufügen';
        await assertDialogFits(dialog);
    },

    async placeStartsSmall() {
        mapView.showPlace(newPlace(.002));
        await until('bar', () => sheet.reveal_bottom_bar);
        await settled();

        JsUnit.assertFalse('sheet closed', sheet.open);
        JsUnit.assertEquals('Hafencafé', window._sheetBar._title.label);
        JsUnit.assertTrue(mapView.coveredHeight > 0);
        // in the middle of what is visible
        JsUnit.assertTrue(Math.abs(getY(LATITUDE + .002) -
                                   mapView.visibleHeight / 2) < 2);
    },

    async mapStaysUsable() {
        const place = newPlace();

        // more than fits into the sheet
        Object.defineProperty(place, 'description',
                              { value: 'Kaffee am Kai. '.repeat(100) });
        mapView.showPlace(place);
        sheet.open = true;
        await settled();

        // the map is what is under a finger above the sheet
        const [, point] = mapView.compute_point(window,
            new Graphene.Point({ x: 60, y: 60 }));
        const picked = window.pick(point.x, point.y, Gtk.PickFlags.DEFAULT);

        JsUnit.assertTrue(picked === mapView || picked.is_ancestor(mapView));
        const share = sheet.sheet_height / sheet.get_height();

        JsUnit.assertTrue(`${share} of the window`, share > .45 && share < .55);
    },

    async sheetKeepsPlaceVisible() {
        // where the sheet will be
        mapView.map.viewport.set_location(LATITUDE + .003, LONGITUDE);
        mapView.showPlace(newPlace(), true);
        await settled();
        sheet.open = true;
        await settled();
        assertVisible('place', LATITUDE);
    },

    async rotatedMap() {
        mapView.map.viewport.rotation = 1;
        mapView.showPlace(newPlace(.002));
        await settled();
        const [x, y] = mapView.map.viewport.location_to_widget_coords(
            mapView.map, LATITUDE + .002, LONGITUDE);

        JsUnit.assertTrue(`${x}, ${y}`,
                          Math.abs(x - mapView.get_width() / 2) < 2 &&
                          Math.abs(y - mapView.visibleHeight / 2) < 2);
    },

    async closingKeepsPlaceUntilDismissed() {
        const place = newPlace();

        mapView.showPlace(place);
        sheet.open = true;
        await settled();
        sheet.open = false;
        await settled();
        JsUnit.assertEquals(place, application.selected_place);
        JsUnit.assertTrue(sheet.reveal_bottom_bar);

        pressKey(window._sheetBar._handle, Gdk.KEY_Down);
        await settled();
        JsUnit.assertNull(application.selected_place);
        JsUnit.assertFalse(sheet.reveal_bottom_bar);
        JsUnit.assertEquals(0, mapView.coveredHeight);
    },

    async routeInBarAndInView() {
        mapView.showPlace(newPlace());
        await settled();
        showRoute();
        await settled();
        JsUnit.assertTrue('planner', sheet.open);
        assertVisible('start', LATITUDE, LONGITUDE);
        assertVisible('end', LATITUDE + .008, LONGITUDE + .004);
        // in the middle, also when the sheet grew on the way there
        JsUnit.assertTrue(`${getY(LATITUDE + .004)} in ${mapView.visibleHeight}`, Math.abs(getY(LATITUDE + .004) -
                                   mapView.visibleHeight / 2) < 3);

        sheet.open = false;
        await settled();
        JsUnit.assertTrue(sheet.reveal_bottom_bar);
        JsUnit.assertTrue(window._sheetBar._title.label.includes('19'));
        JsUnit.assertTrue('covers the search',
                          sheet.bottom_bar_height >=
                          window._bottomBars.get_height());

        // not by accident
        pressKey(window._sheetBar._handle, Gdk.KEY_Down);
        await settled();
        JsUnit.assertTrue('still there', mapView.routeShowing);
        JsUnit.assertTrue(sheet.reveal_bottom_bar);

        window._sheetBar._clearButton.emit('clicked');
        await settled();
        JsUnit.assertFalse(mapView.routeShowing);
        JsUnit.assertFalse(sheet.reveal_bottom_bar);
    },

    async escapeInRoutePlanner() {
        window._openRoutePlanner();
        await settled();
        JsUnit.assertTrue('planner', sheet.open);

        pressKey(findEntry(window._auxillaryView), Gdk.KEY_Escape);
        await settled();
        JsUnit.assertFalse('planner closed', sheet.open);
    },

    async placeWithoutName() {
        mapView.map.viewport.set_location(LATITUDE + .001, LONGITUDE);
        await settled();
        window.activate_action('show-map-center', null);
        await settled();

        const {location} = application.selected_place;

        JsUnit.assertTrue(Math.abs(location.latitude - LATITUDE - .001) < 1e-4);
        JsUnit.assertTrue(sheet.reveal_bottom_bar);
        JsUnit.assertTrue(window._sheetBar._title.label.length > 0);
    },

    async placeFromLongPress() {
        const [x, y] = [100, 200];
        const [latitude] =
            mapView.map.viewport.widget_coords_to_location(mapView.map, x, y);

        mapView._longPressGesture.emit('pressed', x, y);
        await settled();
        JsUnit.assertFalse('menu', mapView._contextMenu.visible);
        JsUnit.assertTrue(Math.abs(application.selected_place.location.latitude -
                                   latitude) < 1e-6);

        const {_actions: actions} =
            window._sheetBar._buttons.child;

        JsUnit.assertTrue(actions.lookup('add-to-osm').enabled);
        JsUnit.assertFalse(actions.lookup('edit').enabled);
    },

    async placeFromContextMenu() {
        const [x, y] = [100, 200];
        const [latitude] =
            mapView.map.viewport.widget_coords_to_location(mapView.map, x, y);

        mapView._showContextMenuAt(x, y);
        mapView.activate_action('view.show-place-here', null);
        mapView._contextMenu.popdown();
        await settled();
        JsUnit.assertTrue(Math.abs(application.selected_place.location.latitude -
                                   latitude) < 1e-6);
    },

    async moreInBar() {
        const place = newPlace();

        // no request to the routing service
        Application.routingDelegator._graphHopper.fetchRoute = () => {};
        mapView.showPlace(place);
        await settled();

        const buttons = window._sheetBar._buttons.child;

        JsUnit.assertTrue(buttons._moreButton.visible);
        buttons.activate_action('place.route-from-here', null);
        await settled();
        JsUnit.assertEquals(place.location.latitude,
                            Application.routeQuery.points[0].place.location.latitude);
        JsUnit.assertTrue('planner', sheet.open);
    },

    async menusAsSheets() {
        const {available} = await import('../src/menuSheet.js');

        if (!available) {
            print('# skipped, there is no Priel');
            return;
        }

        const open = async button => {
            button.popup();
            await settled();
            const dialog = window.visible_dialog;

            JsUnit.assertEquals('Priel_MenuSheet', dialog?.constructor.$gtype.name
                .replace('PrielMenuSheet', 'Priel_MenuSheet'));
            JsUnit.assertNull('popover', button.popover);
            dialog.force_close();
            await settled();
            // for the next time, and for a wide window
            JsUnit.assertFalse(button.active);
            JsUnit.assertNotNull(button.popover);

            return dialog.title;
        };

        await open(window._bottomMenuButton);
        await open(window._bottomMenuButton);
        await open(window._actionBarRight._layersButton);
        mapView.showPlace(newPlace(.0031));
        await settled();
        JsUnit.assertEquals('Hafencafé',
            await open(window._sheetBar._buttons.child._moreButton));
    },

    async mainMenuWithoutShortcuts() {
        const getActions = model => [...Array(model.get_n_items()).keys()]
            .flatMap(i => {
                const section = model.get_item_link(i, 'section');

                return section ? getActions(section) :
                       [model.get_item_attribute_value(i, 'action', null)
                             .unpack()];
            });
        const narrow = getActions(window._bottomMenuButton.popover.menu_model);
        const wide = getActions(window._mainMenuButton.popover.menu_model);

        JsUnit.assertTrue('wide', wide.includes('app.shortcuts'));
        JsUnit.assertEquals('narrow',
            wide.filter(action => action !== 'app.shortcuts').join(),
            narrow.join());
    },

    // the handle is enough to close a sheet
    async noCloseButton() {
        const icons = widget => [...widget].flatMap(
            child => child instanceof Gtk.Button && child.get_mapped() ?
                     [child.icon_name] : icons(child));
        const assertIcons = (comment, expected) => JsUnit.assertEquals(
            comment, expected,
            icons(window._sheetBar._titles.get_parent()).join(' '));

        mapView.showPlace(newPlace());
        await settled();
        JsUnit.assertTrue(window._sheetBar._handle.get_mapped());
        assertIcons('place', 'system-search-symbolic');
        window._openRoutePlanner();
        await settled();
        assertIcons('planner', '');
        showRoute();
        await settled();
        assertIcons('route', 'system-search-symbolic user-trash-symbolic');
    },

    async buttonsForFingers() {
        const small = [];

        await settled();
        findSmall(window._controls, small);
        findSmall(window._bottomBars, small);
        mapView.showPlace(newPlace());
        await settled();
        findSmall(window._sheetBar, small);
        showRoute();
        await settled();
        findSmall(window._sheetBar, small);
        findSmall(window._auxillaryView.routeView._entryList, small);
        JsUnit.assertEquals('', small.join(', '));
    },

    async headerBarOnlyForWindowButtons() {
        const settings = window.get_settings();
        const layout = settings.gtk_decoration_layout;

        try {
            settings.gtk_decoration_layout = ':';
            JsUnit.assertFalse(window._headerBar.visible);
            settings.gtk_decoration_layout = ':close';
            JsUnit.assertTrue(window._headerBar.visible);
        } finally {
            settings.gtk_decoration_layout = layout;
        }
    },

    // the bar has the buttons in all heights
    async buttonsOnlyOnce() {
        const place = newPlace();

        place.store = true;
        mapView.showPlace(place);
        await settled();

        const {placeView} = window._auxillaryView;

        sheet.open = true;
        await settled();
        JsUnit.assertTrue(window._sheetBar._buttons.child.get_mapped());
        JsUnit.assertTrue(placeView.get_mapped());
        JsUnit.assertFalse('buttons', placeView._placeButtons.get_mapped());
        JsUnit.assertFalse('title', placeView._title.get_mapped());
    }
};

await run(tests);
