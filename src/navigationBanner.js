/* -*- Mode: JS2; indent-tabs-mode: nil; js2-basic-offset: 4 -*- */

import gettext from 'gettext';

import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {Application} from './application.js';
import * as Geoclue from './geoclue.js';
import {TurnPoint} from './route.js';
import * as Utils from './utils.js';

const _ = gettext.gettext;

const FEET = 0.3048;

// a distance to read at a glance, that does not change with every meter
function roundedDistance(distance) {
    const step = Utils.shouldShowImperialUnits() ? 50 * FEET : 10;

    return Utils.prettyDistance(Math.round(Math.max(distance, 0) / step) * step);
}

/**
 * What to do next while following a route: the arrow, the distance and the
 * street, large enough to read them in passing.
 */
export class NavigationBanner extends Gtk.Box {

    connectNavigator(navigator) {
        this._navigator = navigator;
        navigator.connect('started', () => this._onStarted());
        navigator.connect('progress', (_navigator, _index, distance) => {
            this._showTurnPoint(roundedDistance(distance));
            this._showNotice(null);
        });
        navigator.connect('fix-rejected', (_navigator, accuracy) =>
            /* Translators: %s is a distance, e.g. "200 m" */
            this._showNotice(_("Waiting for a precise position (±%s)").format(
                Utils.prettyDistance(accuracy))));
        // the distance is not known there
        navigator.connect('off-route', () => this._showTurnPoint(null));
        navigator.connect('rerouting',
                          () => this._showNotice(_("Recalculating route…")));
        navigator.connect('reroute-failed', (_navigator, offline) =>
            this._showNotice(offline ?
                             _("Off the route, no network for a new one") :
                             _("Off the route, no new one for now")));
        // what is spoken, for a screen reader
        navigator.connect('announcement', (_navigator, text) =>
            this.announce(text, Gtk.AccessibleAnnouncementPriority.MEDIUM));
        Application.geoclue.connect('notify::state', () => {
            if (navigator.active &&
                Application.geoclue.state !== Geoclue.State.ON)
                this._showNotice(_("Waiting for position…"));
        });
    }

    _onStarted() {
        this._showTurnPoint(null);
        this._showNotice(_("Waiting for position…"));
    }

    _showTurnPoint(distance) {
        const turnPoint = this._navigator.nextTurnPoint;

        this._direction.icon_name = turnPoint?.iconName ||
                                    'maps-direction-continue-symbolic';
        this._distance.label = distance ?? '';
        this._distance.visible = distance !== null;

        // which exit to take is only in the instruction
        const isRoundabout = turnPoint?.type === TurnPoint.Type.ROUNDABOUT;

        this._street.label = (!isRoundabout && turnPoint?.street) ||
                             (turnPoint?.instruction ?? '');
        this._direction.update_property([Gtk.AccessibleProperty.LABEL],
                                        [turnPoint?.instruction ?? '']);
    }

    _showNotice(text) {
        this._notice.label = text ?? '';
        this._notice.visible = !!text;
    }
}

GObject.registerClass({
    Template: 'resource:///org/gnome/Maps/ui/navigation-banner.ui',
    Children: [ 'clamp' ],
    InternalChildren: [ 'direction', 'distance', 'street', 'notice' ]
}, NavigationBanner);
