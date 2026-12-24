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

import gettext from 'gettext';

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {PlaceButtons} from './placeButtons.js';

const _ = gettext.gettext;

/**
 * The upper part of the bottom sheet, and what is left of it when it is small:
 * the selected place with its buttons, or the route that is shown on the map.
 */
export class SheetBar extends Gtk.Box {

    constructor(params) {
        super(params);

        this._closeButton.connect('clicked', () => this.emit('dismissed'));
        this._searchButton.connect('clicked', () => this.emit('search'));
        this._backButton.connect('clicked', () => this.emit('back'));
        this._initHeights();
    }

    // everything a drag does, with a tap or the keyboard
    _initHeights() {
        const click = new Gtk.GestureClick();
        const key = new Gtk.EventControllerKey();

        this._handleButton.connect('clicked', () => this.sheet.cycle());
        click.connect('released', () => {
            if (!this.sheet.full)
                this.sheet.cycle();
        });
        this._titles.add_controller(click);
        key.connect('key-pressed', (_controller, keyval) => {
            if (keyval !== Gdk.KEY_Up && keyval !== Gdk.KEY_Down)
                return Gdk.EVENT_PROPAGATE;

            this.sheet.step(keyval === Gdk.KEY_Up);

            return Gdk.EVENT_STOP;
        });
        this._handleButton.add_controller(key);
    }

    get sheet() {
        return this._sheet;
    }

    set sheet(sheet) {
        this._sheet = sheet;
        sheet.connect('notify::open', () => this._updateHandle());
        sheet.connect('notify::full', () => this._updateHandle());
        this._updateHandle();
    }

    // what the handle does next
    _updateHandle() {
        const {open, full} = this._sheet;

        this._handleButton.update_property(
            [Gtk.AccessibleProperty.LABEL],
            [!open ? _("Show Details") :
             !full && this._sheet.can_grow ? _("Show in Full Height") :
                                             _("Hide Details")]);
    }

    get canGoBack() {
        return this._backButton.visible;
    }

    set canGoBack(value) {
        this._backButton.visible = value;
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
        this._searchButton.visible = true;
        this._closeButton.tooltip_text = _("Close");
        this._updatePlace();
    }

    showRoute(duration, details, canNavigate = false) {
        this._disconnectPlaceView();
        this._buttons.child = this._createRouteButtons(canNavigate);
        this._buttons.visible = true;
        this._searchButton.visible = true;
        this._closeButton.tooltip_text = _("Clear Current Route");
        this._setLabels(duration, details);
    }

    // the route planner, as long as there is no route
    showPlanner() {
        this._disconnectPlaceView();
        this._buttons.child = null;
        this._buttons.visible = false;
        // the entries of the planner search
        this._searchButton.visible = false;
        this._closeButton.tooltip_text = _("Close");
        this._setLabels(_("Route Planner"), '');
    }

    _createRouteButtons(canNavigate) {
        const box = new Gtk.Box({ spacing: 6 });

        if (canNavigate) {
            box.append(new Gtk.Button({
                label: _("Start Navigation"),
                hexpand: true,
                action_name: 'win.toggle-navigation',
                css_classes: ['pill', 'touch-target', 'suggested-action'] }));
        }
        box.append(new Gtk.Button({
            icon_name: 'document-print-symbolic',
            tooltip_text: _("Print Route"),
            hexpand: !canNavigate,
            halign: Gtk.Align.END,
            valign: Gtk.Align.CENTER,
            action_name: 'win.print-route',
            css_classes: ['circular', 'touch-target'] }));

        return box;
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
    }
}

GObject.registerClass({
    Template: 'resource:///org/gnome/Maps/ui/sheet-bar.ui',
    InternalChildren: [ 'handleButton', 'titles', 'title', 'subtitle',
                        'searchButton', 'closeButton', 'backButton', 'buttons' ],
    Signals: {
        // the button to dismiss the place or the route was clicked
        'dismissed': {},
        'search': {},
        // the button to go back from the route to the place was clicked
        'back': {}
    }
}, SheetBar);
