/* -*- Mode: JS2; indent-tabs-mode: nil; js2-basic-offset: 4 -*- */
/* vim: set et ts=4 sw=4: */
/*
 * Copyright (c) 2026 Jan-Michael Brummer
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
 *
 * Author: Jan-Michael Brummer <jan.brummer@tabos.org>
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import gettext from 'gettext';

import {Application} from './application.js';
import * as NavGeometry from './navGeometry.js';
import {RouteQuery} from './routeQuery.js';
import * as Utils from './utils.js';

const _ = gettext.gettext;

const Stage = {
    ALERT: 1,
    PRE:   2
};

/* Distance in meters */
const Params = {
    [RouteQuery.Transportation.CAR]: {
        alertDistance:    500,
        preDistance:      70,
        passedDistance:   15,
        offRouteDistance: 50,
        arrivalDistance:  30,
        followZoom:       17
    },
    [RouteQuery.Transportation.BIKE]: {
        alertDistance:    150,
        preDistance:      30,
        passedDistance:   10,
        offRouteDistance: 35,
        arrivalDistance:  20,
        followZoom:       17.5
    },
    [RouteQuery.Transportation.PEDESTRIAN]: {
        alertDistance:    80,
        preDistance:      20,
        passedDistance:   8,
        offRouteDistance: 30,
        arrivalDistance:  15,
        followZoom:       18
    }
};

const OFF_ROUTE_HYSTERESIS = 3;
const MAX_MANEUVERS_PER_FIX = 1;
const MATCH_WINDOW_BEHIND = 50;
const MATCH_WINDOW_AHEAD = 500;

// how long to wait after a failed request, in seconds. It doubles each time
const MIN_RETRY_DELAY = 10;
const MAX_RETRY_DELAY = 300;
const MAX_ACCURACY = 100;
const ALERT_TIME_GAP = 15;
const SPEED_SMOOTHING = 0.3;
const MAX_ALERT_DISTANCE = 1000;
const MAX_PLAUSIBLE_SPEED = 70;

export class Navigator extends GObject.Object {

    constructor() {
        super();

        this._route = Application.routingDelegator.route;
        this._query = Application.routeQuery;
        this._active = false;
        this._locationChangedId = 0;
        this._routeUpdatedId = 0;
        this._routeResetId = 0;
        this._queryCancelId = 0;
    }

    // in seconds, only to compare
    _now() {
        return GLib.get_monotonic_time() / GLib.USEC_PER_SEC;
    }

    get _networkAvailable() {
        return Gio.NetworkMonitor.get_default().network_available;
    }

    get active() {
        return this._active;
    }

    get params() {
        return this._params;
    }

    get nextTurnPoint() {
        return this._turnPoints?.[this._nextIndex] ?? null;
    }

    start() {
        if (this._active)
            return false;

        if (!this._route.turnPoints || this._route.turnPoints.length === 0 ||
            this._route.path.length < 2)
            return false;

        if (!Params[this._query.transportation])
            return false;

        this._initFromRoute();

        this._locationChangedId =
            Application.geoclue.connect('location-changed',
                                        () => this._onLocationChanged());

        this._routeUpdatedId =
            this._route.connect('update', () => this._onRouteUpdated());
        this._routeResetId = this._route.connect('reset', () => this.stop());
        // also emitted when there will be another route
        this._queryCancelId = this._query.connect('cancel', () => {
            if (!this._query.isValid() || !Params[this._query.transportation])
                this.stop();
        });

        this._active = true;
        this.emit('started');

        this._announceDeparture();

        if (Application.geoclue.place?.location)
            this._onLocationChanged();

        return true;
    }

    stop() {
        if (!this._active)
            return;

        if (this._locationChangedId) {
            Application.geoclue.disconnect(this._locationChangedId);
            this._locationChangedId = 0;
        }
        if (this._routeUpdatedId) {
            this._route.disconnect(this._routeUpdatedId);
            this._routeUpdatedId = 0;
        }
        if (this._routeResetId) {
            this._route.disconnect(this._routeResetId);
            this._routeResetId = 0;
        }
        if (this._queryCancelId) {
            this._query.disconnect(this._queryCancelId);
            this._queryCancelId = 0;
        }

        this._cancelRequest();
        this._active = false;
        this.emit('stopped');
    }

    _onRouteUpdated() {
        if (Params[this._query.transportation] && this._route.path.length >= 2)
            this._initFromRoute();
        else
            this.stop();
    }

    _initFromRoute() {
        this._transportation = this._query.transportation;
        this._params = Params[this._transportation];
        // what the route was asked for
        this._points = this._requestedPoints ?? this._query.filledPoints;
        this._path = this._route.path;
        this._turnPoints = this._route.turnPoints;
        this._cumulative = NavGeometry.cumulativeDistances(this._path);
        let hint = 0;
        this._turnPointDistances = this._turnPoints.map((turnPoint) => {
            /* a turn point is a node of the path. The nearest place could be
             * a different one, when the route passes a street twice
             */
            const {latitude, longitude} = turnPoint.coordinate;
            const node = this._path.findIndex((c, i) =>
                i >= hint && c.latitude === latitude &&
                c.longitude === longitude);

            if (node >= 0) {
                hint = node;
                return this._cumulative[node];
            }

            const match = NavGeometry.matchToPath(this._path,
                                                  turnPoint.coordinate.latitude,
                                                  turnPoint.coordinate.longitude,
                                                  hint);

            hint = match.segmentIndex;
            return this._cumulative[match.segmentIndex] + match.alongSegment;
        });
        this._averageSpeed = this._route.time > 0 ?
                             this._route.distance / this._route.time : 0;
        this._nextIndex = 1;
        this._spoken = new Set();
        this._segmentHint = 0;
        this._lastAlong = null;
        this._offRouteCount = 0;
        this._smoothedSpeed = 0;
        this._lastFix = null;
        this._offRoute = false;
        this._request = null;
        this._retryDelay = 0;
        this._nextTry = 0;
    }

    _announceDeparture() {
        const start = this._turnPoints[0];

        if (!start)
            return;

        let text = start.verbalPre ?? start.instruction;

        if (start.verbalPost)
            text = text ? text + ' ' + start.verbalPost : start.verbalPost;

        this._speak(text);
    }

    _onLocationChanged() {
        const location = Application.geoclue.place?.location;

        if (!location)
            return;

        if (location.accuracy > MAX_ACCURACY) {
            Utils.debug('Navigator: ignoring fix with accuracy ' +
                        location.accuracy + ' m');
            this.emit('fix-rejected', location.accuracy);
            return;
        }

        this._processFix(location.latitude, location.longitude,
                         Math.max(location.accuracy, 0));
    }

    _processFix(latitude, longitude, accuracy) {
        const location = { latitude: latitude, longitude: longitude };
        // the position is somewhere in a circle, off the route is all of it
        const tolerance = this._params.offRouteDistance + accuracy;
        const matchWithin = (behind, ahead) =>
            NavGeometry.matchToPathScored(this._path, this._cumulative,
                                          latitude, longitude,
                                          this._lastAlong ?? 0,
                                          this._segmentHint, behind, ahead,
                                          tolerance);
        let match;

        if (this._lastAlong === null) {
            // prefers the start, a round trip ends at the same place
            match = matchWithin(0, Infinity);
            if (match.crossTrackDistance <= tolerance)
                this._skipManeuvers(match);
        } else {
            match = matchWithin(MATCH_WINDOW_BEHIND, MATCH_WINDOW_AHEAD);
        }

        this._updateSpeed(location);

        if (match.crossTrackDistance > tolerance) {
            if (++this._offRouteCount < OFF_ROUTE_HYSTERESIS)
                return;

            // maybe further along the route, e.g. after a tunnel
            match = matchWithin(Infinity, Infinity);
            if (match.crossTrackDistance > tolerance) {
                this._offRoute = true;
                this.emit('off-route', latitude, longitude);
                this._reroute(location);
                return;
            }
            this._skipManeuvers(match);
        }

        this._offRouteCount = 0;

        // back on the route, a new one is not needed anymore
        if (this._offRoute) {
            this._offRoute = false;
            this._cancelRequest();
            this._retryDelay = 0;
            this._nextTry = 0;
        }

        const along = this._cumulative[match.segmentIndex] +
                      match.alongSegment;

        this._segmentHint = match.segmentIndex;
        this._lastAlong = along;

        this._advanceManeuvers(along);

        if (!this._active)
            return;

        const distanceToNext = this._turnPointDistances[this._nextIndex] - along;
        const remainingDistance = this._route.distance - along;
        const remainingTime = this._averageSpeed > 0 ?
                              remainingDistance / this._averageSpeed : 0;

        this._announce(distanceToNext);

        this.emit('progress', this._nextIndex, distanceToNext,
                  remainingDistance, remainingTime,
                  match.latitude, match.longitude);
    }

    // go on with the first maneuver after a place anywhere on the route
    _skipManeuvers(match) {
        const along = this._cumulative[match.segmentIndex] + match.alongSegment;
        const next = this._turnPointDistances.findIndex((distance, i) =>
            i > 0 && distance > along);

        this._nextIndex = next > 0 ? next : this._turnPoints.length - 1;
    }

    _updateSpeed(location) {
        const now = this._now();

        if (this._lastFix) {
            const dt = now - this._lastFix.time;

            if (dt > 0) {
                const d = NavGeometry.distance(this._lastFix.latitude,
                                               this._lastFix.longitude,
                                               location.latitude,
                                               location.longitude);
                const speed = Math.min(d / dt, MAX_PLAUSIBLE_SPEED);

                this._smoothedSpeed =
                    this._smoothedSpeed === 0 ?
                    speed :
                    SPEED_SMOOTHING * speed +
                    (1 - SPEED_SMOOTHING) * this._smoothedSpeed;
            }
        }
        this._lastFix = { latitude:  location.latitude,
                          longitude: location.longitude,
                          time:      now };
    }

    _advanceManeuvers(along) {
        let advanced = 0;

        while (this._nextIndex < this._turnPoints.length &&
               along >= this._turnPointDistances[this._nextIndex] +
                        this._params.passedDistance) {
            if (advanced >= MAX_MANEUVERS_PER_FIX)
                break;

            const passed = this._turnPoints[this._nextIndex];

            if (this._nextIndex === this._turnPoints.length - 1) {
                this._speak(passed.verbalPre ?? passed.instruction);
                this.emit('finished');
                this.stop();
                return;
            }

            if (passed.verbalPost)
                this._speak(passed.verbalPost);

            this._nextIndex++;
            advanced++;
        }

        if (this._nextIndex === this._turnPoints.length - 1 &&
            this._turnPointDistances[this._nextIndex] - along <=
            this._params.arrivalDistance) {
            const destination = this._turnPoints[this._nextIndex];

            this._speak(destination.verbalPre ?? destination.instruction);
            this.emit('finished');
            this.stop();
        }
    }

    _announce(distanceToNext) {
        const turnPoint = this.nextTurnPoint;

        if (!turnPoint)
            return;

        const alertDistance =
            Math.min(MAX_ALERT_DISTANCE,
                     Math.max(this._params.alertDistance,
                              this._smoothedSpeed * ALERT_TIME_GAP));

        if (distanceToNext <= this._params.preDistance) {
            this._announceOnce(this._nextIndex, Stage.PRE, () =>
                turnPoint.verbalPre ?? turnPoint.instruction);
        } else if (distanceToNext <= alertDistance) {
            this._announceOnce(this._nextIndex, Stage.ALERT, () =>
                turnPoint.verbalAlert ??
                this._getAlert(distanceToNext, turnPoint.instruction));
        }
    }

    // units are written out, as they are spoken
    _getAlert(distance, instruction) {
        if (Utils.shouldShowImperialUnits()) {
            const feet = Math.max(Math.round(distance * 3.28084 / 50), 1) * 50;

            /* Translators: Spoken announcement ahead of the next maneuver.
             * The first %s is the distance to it, the second %s is the
             * instruction (e.g. "Turn left onto Main Street"). */
            return _("In %s feet: %s").format(feet, instruction);
        }

        const meters = Math.max(Math.round(distance / 10), 1) * 10;

        /* Translators: Spoken announcement ahead of the next maneuver.
         * The first %s is the distance to it, the second %s is the
         * instruction (e.g. "Turn left onto Main Street"). */
        return _("In %s meters: %s").format(meters, instruction);
    }

    _announceOnce(index, stage, textFn) {
        const key = `${index}:${stage}`;

        if (this._spoken.has(key))
            return;

        this._spoken.add(key);
        this._speak(textFn());
    }

    _speak(text) {
        if (!text)
            return;

        this.emit('announcement', text);
    }

    _cancelRequest() {
        if (!this._request)
            return;

        this._request = null;
        Application.routingDelegator.graphHopper.cancelCurrentRequest();
    }

    _onRerouteFailed() {
        this._retryDelay = Math.min(Math.max(this._retryDelay * 2,
                                             MIN_RETRY_DELAY),
                                    MAX_RETRY_DELAY);
        this._nextTry = this._now() + this._retryDelay;
        this.emit('reroute-failed', false);
    }

    /* ask for a route from here, one request at a time. The old route stays
     * until there is a new one
     */
    _reroute(location) {
        if (this._request || this._now() < this._nextTry)
            return;

        if (!this._networkAvailable) {
            // costs nothing, so there is no need to wait longer each time
            this.emit('reroute-failed', true);
            return;
        }

        const passedVias =
            this._turnPoints.slice(0, this._nextIndex)
                            .filter((turnPoint) => turnPoint.isStop())
                            .length - 1;
        const remaining =
            this._points.slice(Math.min(passedVias + 1,
                                        this._points.length - 1));
        const points = [
            { place: { location: { latitude:  location.latitude,
                                   longitude: location.longitude } } },
            ...remaining
        ];
        const request = {};

        this._request = request;
        this.emit('rerouting');

        Application.routingDelegator.graphHopper.fetchRouteAsync(
            points, this._transportation, (routeResult, exception) => {
            // stopped, back on the route, or another route was chosen
            if (this._request !== request)
                return;

            this._request = null;

            if (routeResult) {
                this._requestedPoints = points;
                this._route.update(routeResult);
                this._requestedPoints = null;
            } else {
                Utils.debug('Rerouting failed: ' + exception);
                this._onRerouteFailed();
            }
        });
    }
}

GObject.registerClass({
    Signals: {
        'started': {},
        'progress': { param_types: [GObject.TYPE_INT,
                                    GObject.TYPE_DOUBLE,
                                    GObject.TYPE_DOUBLE,
                                    GObject.TYPE_DOUBLE,
                                    GObject.TYPE_DOUBLE,
                                    GObject.TYPE_DOUBLE] },
        'announcement': { param_types: [GObject.TYPE_STRING] },
        'rerouting': {},
        // there is no new route for now, e.g. offline. The old one stays
        'reroute-failed': { param_types: [GObject.TYPE_BOOLEAN] },
        // the position, while there is no route from there
        'off-route': { param_types: [GObject.TYPE_DOUBLE,
                                     GObject.TYPE_DOUBLE] },
        'finished': {},
        'stopped': {},
        'fix-rejected': { param_types: [GObject.TYPE_DOUBLE] }
    }
}, Navigator);
