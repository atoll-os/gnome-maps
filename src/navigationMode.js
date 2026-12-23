/* -*- Mode: JS2; indent-tabs-mode: nil; js2-basic-offset: 4 -*- */

import gettext from 'gettext';

import Gdk from 'gi://Gdk';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

const _ = gettext.gettext;

const MOVE_DURATION = 200; // msecs

const PAN_KEYS = [Gdk.KEY_Left, Gdk.KEY_Right, Gdk.KEY_Up, Gdk.KEY_Down];

/**
 * Lets the map follow the position during a navigation, until it is touched,
 * and keeps the screen on.
 */
export class NavigationMode extends GObject.Object {

    constructor({ navigator, mapView, window }) {
        super();

        this._navigator = navigator;
        this._mapView = mapView;
        this._window = window;
        this._following = false;
        this._position = null;
        this._zoomLevel = 0;
        this._inhibitCookie = 0;

        navigator.connect('started', () => this._onStarted());
        navigator.connect('stopped', () => this._onStopped());
        navigator.connect('progress', (_navigator, _index, _toNext, _distance,
                                       _time, latitude, longitude) =>
            this._onMoved(latitude, longitude));
        navigator.connect('off-route', (_navigator, latitude, longitude) =>
            this._onMoved(latitude, longitude));

        this._initMapControllers();
    }

    get following() {
        return this._following;
    }

    set following(value) {
        if (this._following === value)
            return;

        this._following = value;
        this.notify('following');
    }

    // the map is moved by hand
    _initMapControllers() {
        const {map} = this._mapView;
        const capture = { propagation_phase: Gtk.PropagationPhase.CAPTURE };
        const press = new Gtk.GestureSingle({ button: 0, ...capture });
        const scroll = new Gtk.EventControllerScroll({
            flags: Gtk.EventControllerScrollFlags.BOTH_AXES, ...capture });
        const key = new Gtk.EventControllerKey(capture);

        press.connect('begin', () => this._letGo());
        scroll.connect('scroll', () => {
            this._letGo();
            return Gdk.EVENT_PROPAGATE;
        });
        key.connect('key-pressed', (_controller, keyval) => {
            if (PAN_KEYS.includes(keyval))
                this._letGo();
            return Gdk.EVENT_PROPAGATE;
        });

        [press, scroll, key].forEach(c => map.add_controller(c));
        this._mapControllers = { press, scroll, key };
    }

    _letGo() {
        if (!this._following)
            return;

        this.following = false;
        this._mapView.map.stop_go_to();
    }

    // go back to the position and follow it again
    center() {
        this.following = true;
        this._goToPosition();
    }

    // zoom while following keeps the position in the middle
    zoomTo(zoomLevel) {
        if (this._following)
            this._zoomLevel = zoomLevel;
    }

    _onStarted() {
        this._position = null;
        this._zoomLevel = this._navigator.params.followZoom;
        this.following = true;
        this._inhibit();
    }

    _onStopped() {
        this.following = false;
        this._uninhibit();
    }

    _onMoved(latitude, longitude) {
        this._position = [latitude, longitude];

        if (this._following)
            this._goToPosition();
    }

    _goToPosition() {
        if (this._position)
            this._mapView.map.go_to_full_with_duration(...this._position,
                                                       this._zoomLevel,
                                                       MOVE_DURATION);
    }

    _inhibit() {
        this._uninhibit();
        this._inhibitCookie =
            this._window.application.inhibit(this._window,
                                             Gtk.ApplicationInhibitFlags.IDLE |
                                             Gtk.ApplicationInhibitFlags.SUSPEND,
                                             _("Navigation is active"));
    }

    _uninhibit() {
        // zero if the session does not support it
        if (this._inhibitCookie)
            this._window.application.uninhibit(this._inhibitCookie);
        this._inhibitCookie = 0;
    }
}

GObject.registerClass({
    Properties: {
        // the map follows the position
        'following': GObject.ParamSpec.boolean('following', '', '',
                                               GObject.ParamFlags.READABLE,
                                               false)
    }
}, NavigationMode);
