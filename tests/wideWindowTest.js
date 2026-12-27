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

import GLib from 'gi://GLib?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango?version=1.0';

const JsUnit = imports.jsUnit;

globalThis.windowSize = [1000, 700];

const {LATITUDE, application, getY, mapView, newPlace, planTransit, run, settled, showRoute,
       until, window} =
    await import('./windowUtils.js');
const {TransitStopRow} = await import('../src/transitStopRow.js');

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
    },

    // a phone gets two rows, and the window can be both
    async transitPlannerInOneRow() {
        const panel = await planTransit();
        const label = window._auxillaryView.routeView._disclaimerLabel;
        const buttons = [panel._transitTimeOptionsDropDown, panel._transitTimeButton,
                         panel._transitDateButton, panel._transitParametersMenuButton];

        for (const width of [1000, 360, 1000]) {
            window.set_default_size(width, 700);
            await until(`${width} px`, () => Math.abs(window.get_width() - width) < 12 &&
                                             application.adaptive_mode === (width === 360));
            await settled();
            if (width === 360) {
                window._openRoutePlanner();
                await settled();
            }

            const bounds = buttons.map(button => button.compute_bounds(panel)[1]);
            const rows = new Set(bounds.map(({origin}) => origin.y));

            JsUnit.assertEquals(`${width}`, width === 360 ? 2 : 1, rows.size);
            // the lines as they are in the text
            JsUnit.assertEquals(`${width}`, width === 360, label.wrap);
            if (width !== 360)
                JsUnit.assertTrue(label.label.includes('third-party\nservices'));
        }
    },

    // on a phone the times are below each other, and a word can break
    async transitStopInOneRow() {
        const time = GLib.DateTime.new_local(2031, 5, 28, 20, 48, 0);
        const row = new TransitStopRow({
            stop: { name: 'Hafen', departure: time,
                    scheduledDeparture: time.add_minutes(-3) },
            final: false, intermediate: true, colors: {} });
        const list = window._auxillaryView.routeView._transitItineraryListBox;

        list.append(row);
        JsUnit.assertEquals(Gtk.Orientation.HORIZONTAL, row._timesBox.orientation);
        JsUnit.assertEquals(Pango.WrapMode.WORD, row._nameLabel.wrap_mode);
        list.remove(row);
    }
};

await run(tests);
