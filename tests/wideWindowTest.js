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

// The main window on a desktop: places and routes in the sidebar

const JsUnit = imports.jsUnit;

globalThis.windowSize = [1000, 700];

const {LATITUDE, application, getY, mapView, newPlace, run, settled, showRoute, window} =
    await import('./windowUtils.js');

const tests = {
    async placeInSidebar() {
        const place = newPlace();

        mapView.showPlace(place);
        await settled();
        JsUnit.assertFalse(application.adaptive_mode);
        JsUnit.assertTrue(window.splitView.show_sidebar);
        JsUnit.assertEquals('placeView',
                            window.auxillaryView.stack.visible_child_name);
        JsUnit.assertEquals('nothing covers the map', 0, mapView.coveredHeight);

        window._closeSidebarButton.emit('clicked');
        await settled();
        JsUnit.assertFalse(window.splitView.show_sidebar);
        JsUnit.assertNull(application.selected_place);
    },

    async searchInHeaderBar() {
        const {popover} = window._searchBar;

        JsUnit.assertEquals(window._searchBar, window._headerBar.title_widget);
        JsUnit.assertFalse(window._bottomBars.visible);
        window.activate_action('browse', null);
        await settled();
        JsUnit.assertTrue('popover', popover.visible);
        JsUnit.assertFalse('sheet', window._resultsSheet.open);
        popover.popdown();
    },

    async placeInTheMiddle() {
        mapView.showPlace(newPlace(.002));
        await settled();
        JsUnit.assertTrue(Math.abs(getY(LATITUDE + .002) -
                                   mapView.get_height() / 2) < 2);
    },

    async backFromRouteToPlace() {
        const back = window._backButton;

        mapView.showPlace(newPlace());
        await settled();
        JsUnit.assertFalse('no route yet', back.visible);
        showRoute();
        await settled();
        JsUnit.assertTrue('to the place', back.visible);
        back.emit('clicked');
        await settled();
        JsUnit.assertEquals('placeView',
                            window.auxillaryView.stack.visible_child_name);
        JsUnit.assertTrue('to the route', back.visible);
    }
};

await run(tests);
