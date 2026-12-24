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

// Following a route on invented drives, with a clock and a network of its own

import Shumate from 'gi://Shumate?version=1.0';

const JsUnit = imports.jsUnit;

globalThis.windowSize = [360, 780];

const {Application} = await import('../src/application.js');
const {Navigator} = await import('../src/navigator.js');
const {LATITUDE, LONGITUDE, drive, navigationRoute, planRoute, run} =
    await import('./windowUtils.js');

// degrees for about 111 m to the north
const STEP = .001;

let clock = 1000;
let online = true;

Object.defineProperty(Navigator.prototype, '_networkAvailable',
                      { get: () => online });
Navigator.prototype._now = () => clock;

const {navigator} = Application;
let events = [];
let requests = [];

for (const name of ['started', 'rerouting', 'reroute-failed', 'finished',
                    'stopped'])
    navigator.connect(name, () => events.push(name));

let progress = null;

navigator.connect('progress', (_, index, toNext, distance, time) =>
                  progress = { index, toNext, distance, time });

const {graphHopper} = Application.routingDelegator;

function start() {
    planRoute();
    drive(LATITUDE, LONGITUDE);
    clock += 10000;
    online = true;
    events = [];
    requests = [];
    progress = null;
    graphHopper.fetchRouteAsync = (points, transportation, callback) =>
        requests.push({ points, callback });
    JsUnit.assertTrue(navigator.start());
}

function go(north, east = 0, accuracy = 5) {
    clock++;
    drive(LATITUDE + north * STEP, LONGITUDE + east * STEP, accuracy);
}

// some 220 m to the east, for several positions
function leaveRoute(times = 4) {
    for (let i = 0; i < times; i++)
        go(1 + i / 100, 4);
}

function count(name) {
    return events.filter(event => event === name).length;
}

const tests = {
    async turn() {
        start();
        go(1);
        JsUnit.assertEquals(1, progress.index);
        JsUnit.assertTrue(`${progress.toNext}`,
                          Math.abs(progress.toNext - 333) < 5);
        go(3.95);
        JsUnit.assertEquals('before the turn', 1, progress.index);
        // around the corner
        go(4, .4);
        JsUnit.assertEquals('after the turn', 2, progress.index);
        JsUnit.assertEquals(0, requests.length);
    },

    async arrive() {
        start();
        for (let north = 0; north <= 4; north += .5)
            go(north);
        for (let east = .5; east <= 8; east += .5)
            go(4, east);
        for (let north = 4.5; north <= 8 && navigator.active; north += .5)
            go(north, 8);
        JsUnit.assertEquals('started,finished,stopped', events.join());
        JsUnit.assertFalse(navigator.active);
        JsUnit.assertEquals(0, requests.length);
    },

    async startAtDestination() {
        start();
        for (let i = 0; i < 4 && navigator.active; i++)
            go(8, 8);
        JsUnit.assertEquals('started,finished,stopped', events.join());
    },

    async startBesideRoute() {
        start();
        navigator.stop();
        // nearest to the destination, but not on the route
        go(12, 8);
        JsUnit.assertTrue(navigator.start());
        for (let i = 0; i < 3; i++)
            go(12, 8);
        JsUnit.assertEquals(1, navigator._nextIndex);
        JsUnit.assertEquals(1, requests.length);
    },

    async roundTrip() {
        start();
        navigator.stop();

        const route = navigationRoute();
        const corners = [[0, 0], [4, 0], [4, 4], [0, 0]];

        route.path = corners.map(([y, x]) => new Shumate.Coordinate({
            latitude: LATITUDE + y * STEP, longitude: LONGITUDE + x * STEP }));
        route.turnPoints.forEach((turnPoint, i) =>
                                 turnPoint.coordinate = route.path[i]);
        Application.routingDelegator.route.update(route);
        JsUnit.assertTrue(navigator.start());
        go(0);
        go(.1);
        JsUnit.assertTrue('not there yet', navigator.active);
        JsUnit.assertEquals(1, progress.index);
    },

    async rerouteAfterSeveralPositions() {
        start();
        go(1);
        go(1, 4);
        go(1, 4);
        go(1);
        go(1, 4);
        go(1, 4);
        JsUnit.assertEquals('single positions', 0, requests.length);
        go(1, 4);
        JsUnit.assertEquals(1, requests.length);

        const {points, callback} = requests[0];

        JsUnit.assertEquals(2, points.length);
        JsUnit.assertEquals(LATITUDE + STEP, points[0].place.location.latitude);
        // one at a time
        go(1, 4);
        go(1, 4);
        JsUnit.assertEquals(1, requests.length);

        callback(navigationRoute(1, 4), null);
        go(1.5, 4);
        JsUnit.assertEquals(1, requests.length);
        JsUnit.assertEquals(1, progress.index);
        JsUnit.assertTrue(navigator.active);
    },

    async inaccuratePosition() {
        start();
        go(1);
        // about 55 m to the side of the route
        for (let i = 0; i < 5; i++)
            go(1, 1, 60);
        JsUnit.assertEquals('may still be on it', 0, requests.length);
        for (let i = 0; i < 5; i++)
            go(1, 4, 500);
        JsUnit.assertEquals('useless', 0, requests.length);
        for (let i = 0; i < 5; i++)
            go(1, 1, 3);
        JsUnit.assertEquals('beside it', 1, requests.length);
    },

    async waitLongerAfterEachFailure() {
        start();
        go(1);
        leaveRoute();

        const waits = [];

        for (let i = 0; i < 7; i++) {
            const failed = clock;

            requests.at(-1).callback(null, new Error('invented'));
            for (const n = requests.length; requests.length === n;)
                go(1, 4);
            waits.push(clock - failed);
        }
        JsUnit.assertEquals('10,20,40,80,160,300,300', waits.join());
        JsUnit.assertEquals(7, count('reroute-failed'));
        JsUnit.assertTrue(navigator.active);
    },

    async offlineKeepsRoute() {
        start();
        go(1);

        const {path} = Application.routingDelegator.route;

        online = false;
        leaveRoute(20);
        JsUnit.assertEquals('no request', 0, requests.length);
        JsUnit.assertTrue(count('reroute-failed') > 0);
        JsUnit.assertTrue(navigator.active);
        JsUnit.assertEquals(path, Application.routingDelegator.route.path);

        progress = null;
        go(2);
        JsUnit.assertEquals('goes on', 1, progress.index);

        leaveRoute();
        online = true;
        go(1, 4);
        JsUnit.assertEquals('at once with a network', 1, requests.length);
    },

    async backOnRoute() {
        start();
        go(1);
        leaveRoute();

        const {path} = Application.routingDelegator.route;

        go(2);
        requests[0].callback(navigationRoute(1, 4), null);
        JsUnit.assertEquals('too late', path,
                            Application.routingDelegator.route.path);
    },

    async skipPartOfRoute() {
        start();
        go(1);
        // no position for more than a kilometer
        for (let i = 0; i < 4; i++)
            go(6 + i / 10, 8);
        JsUnit.assertEquals(0, requests.length);
        JsUnit.assertTrue(`${progress.distance}`, progress.distance < 250);
    },

    async cancel() {
        start();
        go(1);
        leaveRoute();
        navigator.stop();

        const {path} = Application.routingDelegator.route;

        requests[0].callback(navigationRoute(1, 4), null);
        JsUnit.assertEquals(path, Application.routingDelegator.route.path);
        go(1);
        JsUnit.assertEquals(1, count('stopped'));
        JsUnit.assertFalse(navigator.active);

        start();
        Application.routeQuery.reset();
        JsUnit.assertFalse('route cleared', navigator.active);
    }
};

await run(tests);
