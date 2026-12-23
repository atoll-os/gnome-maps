/* -*- Mode: JS2; indent-tabs-mode: nil; js2-basic-offset: 4 -*- */
/* vim: set et ts=4 sw=4: */
/*
 * Copyright (c) 2026 Pascal Garber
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

import gettext from 'gettext';

import Adw from 'gi://Adw';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {PlaceButtons} from './placeButtons.js';

const _ = gettext.gettext;

/**
 * What is left of the bottom sheet when it is small: the selected place with
 * its buttons, or the route that is shown on the map.
 */
export class SheetBar extends Gtk.Box {

    constructor(params) {
        super(params);

        this._closeButton.connect('clicked', () => this.emit('dismissed'));
        this._searchButton.connect('clicked', () => this.emit('search'));
    }

    // follow the details of a place view
    showPlace(placeView, mapView) {
        if (this._placeView !== placeView) {
            this._disconnectPlaceView();
            this._placeView = placeView;
            this._detailsId = placeView.connect('details-changed',
                                                () => this._updatePlace());

            const placeButtons = new PlaceButtons({ place: placeView.place,
                                                    mapView: mapView });

            placeButtons.connect('place-edited', () => placeView.refresh());
            this._buttons.child = placeButtons;
        }

        this._buttons.visible = true;
        this._closeButton.tooltip_text = _("Close");
        this._updatePlace();
    }

    showRoute(duration, details, canNavigate = false) {
        this._disconnectPlaceView();
        this._buttons.child = canNavigate ? this._createStartButton() : null;
        this._buttons.visible = canNavigate;
        this._closeButton.tooltip_text = _("Clear Current Route");
        this._setLabels(duration, details);
    }

    _createStartButton() {
        const button = new Gtk.Button({ label: _("Start Navigation"),
                                        action_name: 'win.toggle-navigation' });

        ['pill', 'touch-target', 'suggested-action'].forEach(
            name => button.add_css_class(name));

        return button;
    }

    _disconnectPlaceView() {
        if (this._placeView)
            this._placeView.disconnect(this._detailsId);
        this._placeView = null;
    }

    _updatePlace() {
        this._setLabels(this._placeView.displayName, this._placeView.summary);
    }

    _setLabels(title, subtitle) {
        this._title.label = title;
        this._subtitle.label = subtitle;
        this._subtitle.visible = !!subtitle;

        // the bar is the child of a button, which opens the sheet
        this.parent?.update_property([Gtk.AccessibleProperty.LABEL],
                                     [[title, subtitle].filter(s => s).join(', ')]);
    }
}

GObject.registerClass({
    Template: 'resource:///org/gnome/Maps/ui/sheet-bar.ui',
    InternalChildren: [ 'title', 'subtitle', 'searchButton', 'closeButton', 'buttons' ],
    Signals: {
        // the button to dismiss the place or the route was clicked
        'dismissed': {},
        'search': {}
    }
}, SheetBar);
