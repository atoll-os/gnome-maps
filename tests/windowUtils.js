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

/* Starts Maps without a network and with invented places. Needs a display and a
 * session bus.
 */

import Adw from 'gi://Adw?version=1';
import 'gi://GeocodeGlib?version=2.0';
import 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';
import 'gi://GWeather?version=4.0';
import 'gi://Rest?version=1.0';
import Shumate from 'gi://Shumate?version=1.0';
import 'gi://Soup?version=3.0';
import 'gi://Xdp?version=1.0';

// the size of the window, set by the test before it imports this
const SIZE = globalThis.windowSize;

const JsUnit = imports.jsUnit;
const System = imports.system;

export const LATITUDE = 60.39;
export const LONGITUDE = 5.32;

pkg.name = 'org.gnome.Maps';
// the menus are popovers if it is not installed
pkg.priel = GLib.getenv('MAPS_TEST_PRIEL') !== 'no';
// use the settings schema from GSETTINGS_SCHEMA_DIR
pkg.moduledir = 'resource:///org/gnome/Maps';
pkg.initGettext();
// that has the name of the test
imports.gettext.bindtextdomain('gnome-maps', GLib.getenv('MAPS_TEST_LOCALEDIR') ??
                                             pkg.localedir);
imports.gettext.textdomain('gnome-maps');
pkg.initFormat();

const {Application} = await import('../src/application.js');
const {BoundingBox} = await import('../src/boundingBox.js');
const {Location} = await import('../src/location.js');
const {Place} = await import('../src/place.js');
const {TurnPoint} = await import('../src/route.js');
await import('../src/prototypes.js');

export const application = new Application();
application.flags |= Gio.ApplicationFlags.NON_UNIQUE;
application.register(null);
// no tiles, neither from the disk nor from the network
Application.downloads.getFile = () => new Promise(() => {});
Application.downloads.processQueue = () => {};
Application.settings.set('last-viewed-location', [LATITUDE, LONGITUDE]);
// not a sound from the tests
Application.settings.set('speak-instructions', false);
Application.settings.set('zoom-level', 15);
Application.settings.set('window-size', SIZE);
// the default, and keeps its size
Application.settings.set('window-maximized', false);
application.activate();

export const window = application.mainWindow;
export const mapView = window.mapView;
export const sheet = window._bottomSheet;

// msecs, instead of some seconds that depend on the distance
mapView.map.go_to_duration = 200;

export function wait(ms) {
    return new Promise(resolve => GLib.timeout_add(null, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
}

export async function until(what, condition, tries = 60) {
    for (let i = 0; i < tries; i++) {
        if (condition())
            return;
        await wait(30);
    }

    JsUnit.fail(`timeout: ${what}`);
}

// until nothing moves anymore
export async function settled() {
    let last;

    for (let i = 0; i < 25; i++) {
        const {latitude, longitude, zoom_level} = mapView.map.viewport;
        const now = [latitude, longitude, zoom_level, sheet.sheet_height,
                     window._resultsSheet.sheet_height,
                     mapView.coveredHeight].join();

        if (now === last)
            return;
        last = now;
        await wait(80);
    }
}

export function newPlace(offset = 0, name = 'Hafencafé', store = false) {
    return new Place({ name,
                       store,
                       location: new Location({ latitude:  LATITUDE + offset,
                                                longitude: LONGITUDE }) });
}

// where a location is, from the top of the map
export function getY(latitude, longitude = LONGITUDE) {
    return mapView.map.viewport.location_to_widget_coords(mapView.map, latitude,
                                                          longitude)[1];
}

export function assertVisible(comment, latitude, longitude) {
    const y = getY(latitude, longitude);
    const top = mapView.get_height() - mapView.coveredHeight;

    JsUnit.assertTrue(`${comment}: ${y} is not in 0..${top}`,
                      y >= 0 && y <= top);
}

// the innermost widgets that are too wide
function widest(widget) {
    const found = [];

    for (const child of widget) {
        if (child.visible &&
            child.measure(Gtk.Orientation.HORIZONTAL, -1)[0] > 330)
            found.push(widest(child));
    }

    return found.join(', ') || `${widget.constructor.name} ${widget.name}`;
}

export function assertFits(comment) {
    const [minimum] = window.content.measure(Gtk.Orientation.HORIZONTAL, -1);

    if (minimum > 360)
        throw new Error(`${comment}: ${minimum} px wide, ${widest(window.content)}`);
}

// the toast on top, if there is one
export function findToast(widget) {
    let found = null;

    for (const child of widget)
        found = (child.get_css_name() === 'toast' ? child : findToast(child)) ??
                found;

    return found;
}

export function pressKey(widget, keyval) {
    const controllers = widget.observe_controllers();

    for (let i = 0; i < controllers.get_n_items(); i++) {
        const controller = controllers.get_item(i);

        if (controller instanceof Gtk.EventControllerKey)
            controller.emit('key-pressed', keyval, 0, 0);
    }
}

export function getTop(widget) {
    return widget.compute_bounds(window)[1].origin.y;
}

export function isFocused(widget) {
    return window.get_focus()?.is_ancestor(widget) ?? false;
}

// the planner for buses and trains, with a time and a date
export async function planTransit() {
    const {RouteQuery} = await import('../src/routeQuery.js');
    const {routeQuery: query, routingDelegator} = Application;
    const {routeView} = window._auxillaryView;
    const panel = routeView._transitOptionsPanel;

    // no network
    routingDelegator._transitous.fetchFirstResults = () => {};
    query.transportation = RouteQuery.Transportation.TRANSIT;
    window._openRoutePlanner();
    panel._transitTimeOptionsDropDown.selected = 1;
    panel._updateTransitTimeValue(new Date(2031, 4, 28, 20, 48));
    panel._updateTransitDateButton(GLib.DateTime.new_local(2031, 5, 28, 0, 0, 0));
    await settled();

    return panel;
}

export function showRoute() {
    const query = Application.routeQuery;
    const path = [0, .004, .008].map(offset => new Shumate.Coordinate({
        latitude: LATITUDE + offset, longitude: LONGITUDE + offset / 2 }));

    // no request to the routing service
    Application.routingDelegator._graphHopper.fetchRoute = () => {};
    query.freeze_notify();
    query.points[0].place = newPlace(0, 'Kai');
    query.points[1].place = newPlace(.008, 'Museum');
    query.thaw_notify();
    Application.routingDelegator.route.update({
        path,
        turnPoints: path.map((coordinate, i) => new TurnPoint({
            coordinate,
            type: [TurnPoint.Type.START, TurnPoint.Type.LEFT,
                   TurnPoint.Type.END][i],
            distance: 100, instruction: `Schritt ${i}`, time: 0,
            turnAngle: 0 })),
        distance: 1500,
        time: 19 * 60 * 1000,
        bbox: new BoundingBox({ top: LATITUDE + .008, bottom: LATITUDE,
                                left: LONGITUDE, right: LONGITUDE + .004 }),
    });
}

// a place reported by the location service
export function drive(latitude, longitude, accuracy = 5) {
    Application.geoclue._updateLocation(new Location({ latitude, longitude,
                                                       accuracy,
                                                       heading: -1 }));
}

/* a route to the north, to the east and to the north again, with a turn at
 * each corner, from a start given in steps of .001 degrees
 */
export function navigationRoute(north = 0, east = 0) {
    const corners = [[north, east], [4, east], [4, 8], [8, 8]];
    const path = corners.map(([y, x]) => new Shumate.Coordinate({
        latitude: LATITUDE + y / 1000, longitude: LONGITUDE + x / 1000 }));
    const {START, RIGHT, LEFT, END} = TurnPoint.Type;
    const streets = [null, 'Musterkai', 'Hafenstraße', null];

    return {
        path,
        turnPoints: path.map((coordinate, i) => new TurnPoint({
            coordinate, type: [START, RIGHT, LEFT, END][i],
            distance: 400, instruction: `Schritt ${i}`, turnAngle: 0,
            street: streets[i] })),
        distance: 1330,
        time: 10 * 60 * 1000,
        bbox: new BoundingBox({ top: LATITUDE + .008, bottom: LATITUDE,
                                left: LONGITUDE, right: LONGITUDE + .008 }),
    };
}

export function planRoute() {
    const query = Application.routeQuery;

    // no request to the routing service
    Application.routingDelegator._graphHopper.fetchRoute = () => {};
    Application.geoclue.state = 1;
    query.freeze_notify();
    query.transportation = 0;
    query.points[0].place = newPlace(0, 'Kai');
    query.points[1].place = newPlace(.008, 'Museum');
    query.thaw_notify();
    Application.routingDelegator.route.update(navigationRoute());
}

export async function reset() {
    Application.navigator.stop();
    window._endSearch();
    window.deletedItems.finish();
    Application.routeQuery.reset();
    Application.routingDelegator.reset();
    window.closeAuxillary();
    window._onAuxillaryClosed();
    mapView.map.viewport.rotation = 0;
    await settled();
}

/**
 * Run every function of an object as a test, and end the process. MAPS_TEST
 * limits it to the names that contain it.
 */
export async function run(tests) {
    const loop = new GLib.MainLoop(null, false);
    let failed = 1;

    runAll(tests).then(count => failed = count)
                 .catch(logError)
                 .finally(() => loop.quit());
    await loop.runAsync();
    System.exit(failed);
}

async function runAll(tests) {
    const failed = [];

    await until('window', () => window.get_mapped() && mapView.get_height() > 0);
    await settled();

    for (const [name, test] of Object.entries(tests)) {
        if (!name.includes(GLib.getenv('MAPS_TEST') ?? ''))
            continue;

        try {
            await test();
            print(`ok - ${name}`);
        } catch (e) {
            const line = `not ok - ${name}: ${e.comment ?? ""} ${e.message ?? e}`;

            failed.push(line);
            print(`${line}\n${e.stack ?? ''}`);
        }
        await reset();
    }

    // below all warnings, where a log is read first
    if (failed.length > 0)
        printerr(`\n${failed.length} failed:\n${failed.join('\n')}`);

    return failed.length;
}
