/* -*- Mode: JS2; indent-tabs-mode: nil; js2-basic-offset: 4 -*- */

// What the window shows while following a route, on a narrow window

import GLib from 'gi://GLib?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';

const JsUnit = imports.jsUnit;

globalThis.windowSize = [360, 780];

const {Application} = await import('../src/application.js');
const {TurnPoint} = await import('../src/route.js');
const {_setOverrideMeasurementSystem} = await import('../src/utils.js');
const {LATITUDE, LONGITUDE, application, assertFits, drive, mapView,
       navigationRoute, planRoute, run, settled, sheet, until, wait, window} =
    await import('./windowUtils.js');

const STEP = .001;

const {navigator, routingDelegator} = Application;
const mode = window._navigationMode;
const banner = window._navigationBanner;
const bar = window._navigationBar;
const inhibited = new Set();

_setOverrideMeasurementSystem('metric');

let requests = [];
let lastCookie = 0;
let online = true;

Object.defineProperty(navigator, '_networkAvailable', { get: () => online });

application.inhibit = () => {
    inhibited.add(++lastCookie);
    return lastCookie;
};
application.uninhibit = cookie => {
    JsUnit.assertTrue('uninhibit twice', inhibited.delete(cookie));
};
routingDelegator.graphHopper.fetchRouteAsync = (points, _transport, callback) =>
    requests.push(callback);

function start() {
    requests = [];
    planRoute();
    drive(LATITUDE, LONGITUDE);
    window.activate_action('toggle-navigation', null);
    JsUnit.assertTrue(navigator.active);
}

function go(north, east = 0, accuracy = 5) {
    drive(LATITUDE + north * STEP, LONGITUDE + east * STEP, accuracy);
}

function touchMap() {
    mode._mapControllers.press.emit('begin', null);
}

function isCentered(north, east = 0) {
    const {latitude, longitude} = mapView.map.viewport;

    return Math.abs(latitude - LATITUDE - north * STEP) < STEP / 50 &&
           Math.abs(longitude - LONGITUDE - east * STEP) < STEP / 50;
}

function size(widget) {
    const [, bounds] = widget.compute_bounds(window);

    return bounds.size;
}

function findButton(widget, action) {
    if (widget instanceof Gtk.Button && widget.action_name === action)
        return widget;

    for (const child of widget) {
        const found = findButton(child, action);

        if (found)
            return found;
    }

    return null;
}

const tests = {
    async show() {
        start();
        go(1);
        await settled();

        JsUnit.assertTrue(banner.get_mapped());
        JsUnit.assertTrue(bar.get_mapped());
        JsUnit.assertEquals('330 m', banner._distance.label);
        JsUnit.assertEquals('Musterkai', banner._street.label);
        JsUnit.assertFalse(banner._notice.visible);
        JsUnit.assertEquals('9 min', bar._remainingTime.label);
        JsUnit.assertTrue(/\d:\d\d/.test(bar._arrival.label));
        JsUnit.assertTrue('arrow', size(banner._direction).width >= 64);

        const end = findButton(bar, 'win.toggle-navigation');

        JsUnit.assertTrue('for a thumb', size(end).height >= 44 &&
                                         size(end).width >= 44);
        JsUnit.assertFalse(window._searchRow.get_mapped());
        JsUnit.assertFalse(sheet.reveal_bottom_bar);
        JsUnit.assertFalse(sheet.open);

        end.emit('clicked');
        await settled();
        JsUnit.assertFalse(navigator.active);
        JsUnit.assertFalse(banner.get_mapped());
        JsUnit.assertTrue(window._searchRow.get_mapped());
        JsUnit.assertTrue('the route stays', sheet.reveal_bottom_bar);
    },

    async largeText() {
        const settings = Gtk.Settings.get_default();
        const dpi = settings.gtk_xft_dpi;

        start();
        go(1);
        routingDelegator.route.turnPoints[1].street =
            'Donaudampfschifffahrtsgesellschaftsstraße';
        go(1.1);
        settings.gtk_xft_dpi = 1.5 * 96 * 1024;
        await settled();
        try {
            assertFits('navigation');
            touchMap();
            await settled();
            assertFits('with the button to center');
        } finally {
            settings.gtk_xft_dpi = dpi;
        }
    },

    async touchMarker() {
        start();
        go(1);
        mapView._updateUserLocation();
        mapView._userLocation._onMarkerSelected(1);
        await wait(50);
        JsUnit.assertEquals('routeView',
                            window.auxillaryView.stack.visible_child_name);
    },

    async speak() {
        const {settings} = Application;
        const path = GLib.getenv('PATH');
        const dir = GLib.dir_make_tmp(null);
        const file = `${dir}/spoken`;
        const read = () => GLib.file_test(file, GLib.FileTest.EXISTS) ?
            new TextDecoder().decode(GLib.file_get_contents(file)[1]) : '';

        // writes down what it should say
        GLib.file_set_contents(`${dir}/espeak-ng`,
                               `#!/bin/sh\necho "$*" >> ${file}\n`);
        GLib.chmod(`${dir}/espeak-ng`, 0o755);
        GLib.setenv('PATH', `${dir}:${path}`, true);
        settings.set('speak-instructions', true);
        try {
            pkg.speech = false;
            start();
            JsUnit.assertFalse('not built in', bar._speechButton.visible);
            navigator.stop();

            pkg.speech = true;
            start();
            JsUnit.assertTrue(bar._speechButton.visible);
            await until('first', () =>
                read().includes('-- In 440 meters: Schritt 1'), 150);
            // only text, not an option or a command
            routingDelegator.route.turnPoints[2].instruction = '-v; $(id)';
            go(3.95);
            go(4, .4);
            await until('next', () =>
                /-- In 4[12]0 meters: -v; \$\(id\)/.test(read()), 150);
            await settled();
            assertFits('with the button');
            JsUnit.assertTrue('for a thumb', size(bar._speechButton).width >= 44);

            bar._speechButton.emit('clicked');
            JsUnit.assertFalse(settings.get('speak-instructions'));

            const spoken = read();

            go(4, 7);
            await wait(200);
            JsUnit.assertEquals('silent', spoken, read());
        } finally {
            settings.set('speak-instructions', false);
            GLib.setenv('PATH', path, true);
            delete pkg.speech;
        }
    },

    async roundabout() {
        const route = navigationRoute();

        start();
        route.turnPoints[1]._type = TurnPoint.Type.ROUNDABOUT;
        route.turnPoints[1].instruction = 'Zweite Ausfahrt nehmen';
        routingDelegator.route.update(route);
        go(1);
        JsUnit.assertEquals('Zweite Ausfahrt nehmen', banner._street.label);
    },

    async startFromBar() {
        planRoute();
        await settled();
        sheet.open = false;
        await settled();

        const button = findButton(window._sheetBar, 'win.toggle-navigation');

        JsUnit.assertTrue(size(button).height >= 44);
        assertFits('route in the bar');
        button.emit('clicked');
        JsUnit.assertTrue(navigator.active);
    },

    async follow() {
        start();
        go(1);
        await until('at the position', () => isCentered(1));
        JsUnit.assertFalse(window._centerRevealer.reveal_child);

        touchMap();
        JsUnit.assertFalse(mode.following);
        JsUnit.assertTrue(window._centerRevealer.reveal_child);
        go(2);
        await wait(350);
        JsUnit.assertTrue('stays', isCentered(1));

        window._centerButton.emit('clicked');
        await until('back at the position', () => isCentered(2));
        JsUnit.assertFalse(window._centerRevealer.reveal_child);

        go(3);
        await until('follows again', () => isCentered(3));
    },

    async locationButtonCenters() {
        start();
        go(1);
        touchMap();
        go(2);
        window.lookup_action('goto-user-location').enabled = true;
        window.activate_action('goto-user-location', null);
        await until('at the position', () => isCentered(2));
        JsUnit.assertTrue(mode.following);
    },

    async ownZoom() {
        start();
        go(1);
        await until('zoomed', () =>
                    mapView.map.viewport.zoom_level > 16.99);
        window.activate_action('zoom-out', null);
        go(1.5);
        await until('at the position', () => isCentered(1.5));
        await wait(300);
        JsUnit.assertTrue(`${mapView.map.viewport.zoom_level}`,
                          Math.abs(mapView.map.viewport.zoom_level - 16) < .01);
        JsUnit.assertTrue(mode.following);
    },

    // without a position the circle around it came back with the next zoom
    async noAccuracyWithoutPosition() {
        planRoute();
        drive(LATITUDE, LONGITUDE, 100);
        const marker = mapView._userLocation;

        mapView.map.viewport.zoom_level = 16;
        JsUnit.assertTrue('circle', marker._accuracyMarker.visible);
        marker.visible = false;
        mapView.map.viewport.zoom_level = 15.5;
        JsUnit.assertFalse('no circle', marker._accuracyMarker.visible);
        marker.visible = true;
    },

    async newRouteKeepsMap() {
        start();
        go(1);
        for (let i = 0; i < 3; i++)
            go(1, 4);
        await until('off the route', () => isCentered(1, 4));
        JsUnit.assertEquals('Recalculating route…', banner._notice.label);
        JsUnit.assertFalse(banner._distance.visible);
        touchMap();
        requests[0](navigationRoute(1, 4), null);
        await wait(350);
        JsUnit.assertTrue('stays', isCentered(1, 4));
    },

    async notices() {
        start();
        go(1, 0, 300);
        JsUnit.assertTrue(banner._notice.label,
                          banner._notice.label.includes('300 m'));
        go(1);
        JsUnit.assertFalse(banner._notice.visible);

        online = false;
        for (let i = 0; i < 3; i++)
            go(1, 4);
        online = true;
        JsUnit.assertTrue(banner._notice.label,
                          banner._notice.label.includes('no network'));
        JsUnit.assertEquals('Musterkai', banner._street.label);
        assertFits('notice');
    },

    async screenStaysOnOnlyMeanwhile() {
        planRoute();
        JsUnit.assertEquals('before', 0, inhibited.size);
        start();
        JsUnit.assertEquals('during', 1, inhibited.size);
        window.activate_action('toggle-navigation', null);
        JsUnit.assertEquals('ended', 0, inhibited.size);

        start();
        for (let i = 0; i < 4 && navigator.active; i++)
            go(8, 8);
        JsUnit.assertEquals('arrived', 0, inhibited.size);

        // the first position is already the destination
        planRoute();
        go(8, 8);
        window.activate_action('toggle-navigation', null);
        JsUnit.assertFalse(navigator.active);
        JsUnit.assertEquals('arrived at once', 0, inhibited.size);
        JsUnit.assertFalse(banner.visible);

        start();
        Application.routeQuery.reset();
        JsUnit.assertEquals('route cleared', 0, inhibited.size);
    }
};

await run(tests);
