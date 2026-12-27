/* -*- Mode: JS2; indent-tabs-mode: nil; js2-basic-offset: 4 -*- */
/* vim: set et ts=4 sw=4: */
/*
 * Copyright (c) 2017 Marcus Lundblad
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
 * Author: Marcus Lundblad <ml@update.uu.se>
 */

import gettext from 'gettext';

import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import Pango from 'gi://Pango';

import {Application} from './application.js';
import * as Time from './time.js';
import { TransitRowTrackSegment } from './transitRowTrackSegment.js';
import * as Utils from './transit/utils.js';

const _ = gettext.gettext;

export class TransitStopRow extends Gtk.ListBoxRow {

    constructor({stop, final, intermediate, colors, isHead, isTail, routeType,
                 ...params}) {
        const time = final ? stop.arrival : stop.departure;
        const scheduledTime =
            final ? stop.scheduledArrival : stop.scheduledDeparture;

        super(params);

        this.stop = stop;
        this._nameLabel.label = stop.name;
        this._timeLabel.label = Time.formatDateTime(time);

        if (!intermediate && stop.track) {
            if (stop.track !== stop.scheduledTrack) {
                const attrs = new Pango.AttrList();
                const attr = Pango.attr_style_new(Pango.Style.ITALIC);

                attrs.insert(attr);
                this._trackLabel.set_attributes(attrs);
            }

            this._trackLabel.visible = true;
            this._trackLabel.label =
                Utils.getTrackIndication(stop.track, routeType);
        }

        if (!time.equal(scheduledTime)) {
            this._scheduledTimeLabel.visible = true;
            this._scheduledTimeLabel.label =
                `<s>${Time.formatDateTime(scheduledTime)}</s>`;
        }

        // Bold name of head and tail stops
        if (isHead || isTail) {
            let attrs = new Pango.AttrList();
            let attr = Pango.attr_weight_new(Pango.Weight.BOLD);
            attrs.insert(attr);       
            this._nameLabel.set_attributes(attrs);
        }

        const line = new TransitRowTrackSegment({
            colors: colors,
            isHead: isHead,
            isTail: isTail,
            isWalk: false,
            isStation: true,
        })
        this._trackSegmentContainer.set_child(line);

        // also when it moves between the sidebar and the sheet
        this.connect('notify::root', () => this._updateLayout());
    }

    /* A long word and two times are wider than a phone with large text. There
     * a word can break, and the times are below each other
     */
    _updateLayout() {
        if (!this.root)
            return;

        const isSmall = Application.application.adaptive_mode ||
                        this.root.has_css_class('low');

        this._nameLabel.wrap_mode = isSmall ? Pango.WrapMode.WORD_CHAR :
                                              Pango.WrapMode.WORD;
        this._timesBox.orientation = isSmall ? Gtk.Orientation.VERTICAL :
                                               Gtk.Orientation.HORIZONTAL;
        this._timesBox.valign = isSmall ? Gtk.Align.CENTER : Gtk.Align.FILL;
        this._scheduledTimeLabel.margin_bottom =
            this._timeLabel.margin_top = isSmall ? 0 : 6;
        this._scheduledTimeLabel.margin_end = isSmall ? 12 : 6;
    }
}

GObject.registerClass({
    Template: 'resource:///org/gnome/Maps/ui/transit-stop-row.ui',
    InternalChildren: [ 'trackSegmentContainer',
                        'nameLabel',
                        'trackLabel',
                        'timeLabel',
                        'timesBox',
                        'scheduledTimeLabel' ]
}, TransitStopRow);
