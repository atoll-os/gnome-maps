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

import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {Application} from './application.js';
import {Speech} from './speech.js';
import * as Time from './time.js';
import * as Utils from './utils.js';

/**
 * How far it still is while following a route, and the button to end it.
 */
export class NavigationBar extends Gtk.Box {

    connectNavigator(navigator) {
        const route = Application.routingDelegator.route;

        navigator.connect('started',
                          () => {
            this._speechButton.visible = Speech.available;
            this._show(route.distance, route.time);
        });
        Application.settings.connect('changed::speak-instructions',
                                     () => this._updateSpeechButton());
        this._updateSpeechButton();
        navigator.connect('progress', (_navigator, _index, _toNext, distance,
                                       time) => this._show(distance, time));
    }

    _updateSpeechButton() {
        this._speechButton.icon_name =
            Application.settings.get('speak-instructions') ?
            'audio-volume-high-symbolic' : 'audio-volume-muted-symbolic';
    }

    // meters and milliseconds
    _show(distance, time) {
        const arrival =
            GLib.DateTime.new_now_local().add_seconds(time / 1000);

        this._arrival.label = Time.formatDateTime(arrival);
        // not each second at the end
        this._remainingTime.label =
            Utils.prettyTime(Math.max(Math.round(time / 60000), 1) * 60000);
        this._remainingDistance.label =
            Utils.prettyDistance(Math.max(distance, 0));
    }
}

GObject.registerClass({
    Template: 'resource:///org/gnome/Maps/ui/navigation-bar.ui',
    Children: [ 'clamp' ],
    InternalChildren: [ 'arrival', 'remainingTime', 'remainingDistance',
                        'speechButton' ]
}, NavigationBar);
