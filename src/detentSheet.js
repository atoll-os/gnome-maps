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

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

// the part of the height an open sheet takes, but at least the minimum
const HALF_FRACTION = 0.5;
const HALF_MIN_HEIGHT = 320;

// what stays free above a sheet in full height
const TOP_PADDING = 30;

// two heights that are closer than this are one
const MIN_STEP = 48;

// how far a finger moves before it is a drag, as in GTK
const DRAG_THRESHOLD = 8;

// a faster drag goes on to the next height, in px per msec
const FLING_VELOCITY = 0.4;

// what counts for the velocity at the end of a drag, in msec
const VELOCITY_TIME = 100;

/**
 * A sheet beside content that stays usable, with three heights: its header,
 * half of the window, and full. The names of the properties are the ones of
 * Adw.BottomSheet, which has no height between its bar and its open sheet.
 *
 * The header stays the same in all heights. The body gets what is left below
 * it. A drag moves the sheet with the finger; what remains when the sheet is
 * in full height scrolls the body.
 */
export class DetentSheet extends Gtk.Widget {

    constructor(params) {
        super({ overflow: Gtk.Overflow.HIDDEN, ...params });

        this._open = false;
        this._full = false;
        this._revealBottomBar = false;
        this._dismissible = false;
        this._dismissing = false;
        // the height now, and what moves it
        this._height = 0;
        this._drag = null;
        this._animation = null;
        this._notifyId = 0;

        this._frame = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL,
                                    overflow: Gtk.Overflow.HIDDEN,
                                    css_classes: ['detent-sheet'] });
        this._frame.set_child_visible(false);
        this._frame.set_parent(this);

        /* on this widget and not on the sheet, whose own coordinates change
         * when it moves
         */
        const drag = new Gtk.GestureDrag({
            propagation_phase: Gtk.PropagationPhase.CAPTURE });

        drag.connect('drag-begin', (gesture, x, y) => {
            if (!this._beginDrag(x, y, this._isTouch(gesture)))
                gesture.set_state(Gtk.EventSequenceState.DENIED);
        });
        drag.connect('drag-update', (gesture, x, y) => {
            const state = this._updateDrag(x, y, gesture.get_current_event_time());

            if (state !== Gtk.EventSequenceState.NONE)
                gesture.set_state(state);
        });
        drag.connect('drag-end', (gesture) =>
            this._endDrag(gesture.get_current_event_time()));
        drag.connect('cancel', () => this._endDrag(0));
        this.add_controller(drag);
    }

    vfunc_dispose() {
        this._animation?.pause();
        this._animation = null;
        if (this._notifyId)
            GLib.source_remove(this._notifyId);
        this._notifyId = 0;
        this._content?.unparent();
        this._content = null;
        this._frame?.unparent();
        this._frame = null;
        super.vfunc_dispose();
    }

    get content() {
        return this._content ?? null;
    }

    set content(widget) {
        this._content?.unparent();
        this._content = widget;
        // below the sheet
        widget?.insert_before(this, this._frame);
    }

    get header() {
        return this._header ?? null;
    }

    set header(widget) {
        if (this._header)
            this._frame.remove(this._header);
        this._header = widget;
        if (widget)
            this._frame.prepend(widget);
    }

    get body() {
        return this._body ?? null;
    }

    set body(widget) {
        if (this._body) {
            this._frame.remove(this._body);
            // as it was, for its next parent
            this._body.visible = true;
        }
        this._body = widget;
        if (widget) {
            widget.vexpand = true;
            widget.visible = this._open;
            this._frame.append(widget);
        }
    }

    // more than the header is shown
    get open() {
        return this._open;
    }

    set open(value) {
        this._setState(value, value && this._full);
    }

    // in full height
    get full() {
        return this._full;
    }

    set full(value) {
        this._setState(value || this._open, value);
    }

    // the header stays when the sheet is closed
    get reveal_bottom_bar() {
        return this._revealBottomBar;
    }

    set reveal_bottom_bar(value) {
        if (this._revealBottomBar === value)
            return;

        this._revealBottomBar = value;
        this.notify('reveal-bottom-bar');
        if (!this._open)
            this._moveTo();
    }

    /* whether a swipe takes the header away, too. Only one that starts when
     * nothing else is shown: the header is where any other one ends
     */
    get dismissible() {
        return this._dismissible;
    }

    set dismissible(value) {
        this._dismissible = value;
    }

    // the height now, also while it moves
    get sheet_height() {
        return this._height;
    }

    // the height of the header
    get bottom_bar_height() {
        return this._header?.measure(Gtk.Orientation.VERTICAL,
                                     this.get_width() || -1)[1] ?? 0;
    }

    // the height it will have when it does not move anymore
    get target_height() {
        return this._dismissing ? 0 : this._getHeight(this._open, this._full);
    }

    // the target, but what a sheet in full height would have at half
    get half_target_height() {
        return this._getHeight(this._open, false);
    }

    // the largest height at half of the window, for any body
    get half_limit() {
        return this._halfLimit ??
               Math.max(this.get_height() * HALF_FRACTION, HALF_MIN_HEIGHT);
    }

    // a height in px, or null for the default
    set half_limit(value) {
        this._halfLimit = value;
        this.queue_allocate();
    }

    // whether the full height shows more than half of it
    get can_grow() {
        return this._getHeight(true, true) > this._getHeight(true, false);
    }

    // the next height, and from the last one back to the header
    cycle() {
        if (!this._open)
            this.open = true;
        else if (!this._full && this.can_grow)
            this.full = true;
        else
            this.open = false;
    }

    // one height up or down
    step(up) {
        if (!up && !this._open && this._dismissible)
            this._dismiss();
        else if (!up)
            this._setState(this._full && this.can_grow, false);
        else if (!this._open)
            this.open = true;
        else if (this.can_grow)
            this.full = true;
    }

    _getHeight(open, full) {
        const bar = this._revealBottomBar ? this.bottom_bar_height : 0;

        if (!open)
            return bar;

        const available = this.get_height() - TOP_PADDING;
        const natural = this._measureNatural();
        const half = this.half_limit;
        const largest = Math.max(Math.min(natural, available), bar);

        return !full && largest - half >= MIN_STEP ?
               Math.max(half, bar) : largest;
    }

    // with the body, also when it is hidden now
    _measureNatural() {
        const width = this.get_width() || -1;
        const visible = this._body?.visible ?? true;

        if (visible)
            return this._frame.measure(Gtk.Orientation.VERTICAL, width)[1];

        this._body.visible = true;
        const [, natural] = this._frame.measure(Gtk.Orientation.VERTICAL, width);
        this._body.visible = false;

        return natural;
    }

    _dismiss(velocity = 0) {
        this._dismissing = true;
        this._moveTo(velocity);
    }

    _setState(open, full) {
        const [wasOpen, wasFull] = [this._open, this._full];

        this._dismissing = false;
        this._open = open;
        this._full = full;
        if (!this._drag)
            this._moveTo();
        if (full !== wasFull)
            this.notify('full');
        if (open !== wasOpen)
            this.notify('open');
    }

    /* move to the height of the state, with the velocity of a finger in px per
     * sec
     */
    _moveTo(velocity = 0) {
        this._animation?.pause();
        this._animation = null;

        if (this._open && this._body)
            this._body.visible = true;

        // the first allocation will do
        if (!this.get_mapped() || this.get_height() === 0) {
            this._settle();
            return;
        }

        const from = this._height;
        const target = this.target_height;

        if (from === target) {
            this._settle();
            return;
        }

        const animation = new Adw.SpringAnimation({
            widget: this,
            value_from: from,
            value_to: target,
            initial_velocity: velocity,
            spring_params: Adw.SpringParams.new(1, 0.5, 300),
            clamp: true,
            target: Adw.CallbackAnimationTarget.new(
                value => this._setHeight(value)) });

        this._animation = animation;
        animation.connect('done', () => {
            if (this._animation !== animation)
                return;
            this._animation = null;
            this._settle();
        });
        animation.play();
    }

    // what cannot be seen cannot have the focus, and is not read out
    _settle() {
        if (this._body)
            this._body.visible = this._open;
        this.queue_resize();

        if (this._dismissing) {
            this._dismissing = false;
            this.emit('dismissed');
            // the header comes back if there is something else to show
            if (!this._animation)
                this._moveTo();
        }
    }

    _setHeight(height) {
        if (this._height === height)
            return;

        this._height = height;
        this.queue_allocate();
        this.notify('sheet-height');
    }

    vfunc_get_request_mode() {
        return Gtk.SizeRequestMode.CONSTANT_SIZE;
    }

    vfunc_measure(orientation, forSize) {
        const [minimum, natural] = this._content?.measure(orientation, -1) ??
                                   [0, 0];

        // the sheet is lower than the content, its body scrolls
        if (orientation === Gtk.Orientation.VERTICAL)
            return [minimum, natural, -1, -1];

        const [sheetMinimum, sheetNatural] = this._frame.measure(orientation, -1);

        return [Math.max(minimum, sheetMinimum),
                Math.max(natural, sheetNatural), -1, -1];
    }

    vfunc_size_allocate(width, height, baseline) {
        this._content?.allocate(width, height, baseline, null);

        // the header or the content can have changed
        if (!this._drag) {
            const target = this.target_height;

            if (this._animation) {
                if (this._animation.value_to !== target)
                    this._animation.value_to = target;
            } else if (target !== this._height) {
                this._height = target;
                // others move with it, which is too late in here
                this._notifyId ||= GLib.idle_add(GLib.PRIORITY_HIGH_IDLE, () => {
                    this._notifyId = 0;
                    this.notify('sheet-height');
                    return GLib.SOURCE_REMOVE;
                });
            }
        }

        const sheetHeight = Math.round(this._height);

        this._frame.set_child_visible(sheetHeight > 0);
        if (sheetHeight === 0)
            return;

        const [minimum] = this._frame.measure(Gtk.Orientation.VERTICAL, width);
        const allocation = new Gdk.Rectangle({ x: 0,
                                               y: height - sheetHeight,
                                               width,
                                               height: Math.max(sheetHeight,
                                                                minimum) });

        this._frame.size_allocate(allocation, -1);
    }

    _isTouch(gesture) {
        return gesture.get_device()?.get_source() === Gdk.InputSource.TOUCHSCREEN;
    }

    // whether a drag from there can move the sheet
    _beginDrag(x, y, touch) {
        const top = this.get_height() - this._height;

        if (this._height === 0 || y < top)
            return false;

        const inHeader = y < top + (this._header?.get_height() ?? 0);

        // a mouse selects text in the body, and has a wheel
        if (!inHeader && !touch)
            return false;

        let scrolledWindow = null;

        for (let widget = this.pick(x, y, Gtk.PickFlags.DEFAULT);
             widget && widget !== this; widget = widget.get_parent()) {
            // has a drag of its own
            if (widget.has_css_class('drag-handle'))
                return false;
            if (!scrolledWindow && widget instanceof Gtk.ScrolledWindow &&
                widget.vscrollbar_policy !== Gtk.PolicyType.NEVER)
                scrolledWindow = widget;
        }

        const canDismiss = this._dismissible && !this._open;

        this._dismissing = false;
        this._drag = { adjustment: scrolledWindow?.vadjustment ?? null,
                       claimed: false,
                       samples: [],
                       height: this._height,
                       offset: 0,
                       low: canDismiss ? 0 : this._getHeight(false, false),
                       high: this._getHeight(true, true) };

        // caught while it moves
        if (this._animation) {
            this._animation.pause();
            this._animation = null;
            this._drag.moving = true;
        }

        return true;
    }

    _updateDrag(x, y, time) {
        const {NONE, CLAIMED, DENIED} = Gtk.EventSequenceState;
        const drag = this._drag;

        if (!drag)
            return NONE;

        if (!drag.claimed) {
            if (Math.max(Math.abs(x), Math.abs(y)) < DRAG_THRESHOLD)
                return NONE;

            const {adjustment} = drag;
            const scrolls = y < 0 ? drag.height >= drag.high :
                                    adjustment?.value > adjustment?.lower;

            if (Math.abs(x) > Math.abs(y) || (scrolls && !drag.moving)) {
                this._endDrag(0);
                return DENIED;
            }

            drag.claimed = true;
            // starts where the sheet is, not a threshold away
            drag.offset = y;
            if (this._body)
                this._body.visible = true;
        }

        const height = drag.height - (y - drag.offset);

        drag.samples.push({ time, height });
        while (time - drag.samples[0].time > VELOCITY_TIME)
            drag.samples.shift();

        this._setHeight(Math.min(Math.max(height, drag.low), drag.high));
        if (drag.adjustment && height > drag.high)
            drag.adjustment.value = drag.adjustment.lower + height - drag.high;

        return CLAIMED;
    }

    _endDrag(time) {
        const drag = this._drag;

        if (!drag)
            return;

        this._drag = null;
        if (!drag.claimed) {
            if (drag.moving)
                this._moveTo();
            return;
        }

        const first = drag.samples[0];
        const last = drag.samples[drag.samples.length - 1];
        const duration = last.time - first.time;
        // a finger that rests before it is lifted has no velocity
        const velocity = duration > 0 && time - last.time < VELOCITY_TIME ?
                         (last.height - first.height) / duration : 0;

        // below the header there is only one way to go
        const barHeight = this._getHeight(false, false);

        if (drag.low < barHeight && this._height < barHeight &&
            (velocity < -FLING_VELOCITY ||
             (velocity <= FLING_VELOCITY && this._height < barHeight / 2))) {
            this._dismiss(velocity * 1000);
            return;
        }

        const [open, full] = this._getStateFor(this._height, velocity);

        if (open !== this._open || full !== this._full) {
            const [wasOpen, wasFull] = [this._open, this._full];

            [this._open, this._full] = [open, full];
            this._moveTo(velocity * 1000);
            if (full !== wasFull)
                this.notify('full');
            if (open !== wasOpen)
                this.notify('open');
        } else {
            this._moveTo(velocity * 1000);
        }
    }

    // the nearest height, or the next one in the direction of a fast drag
    _getStateFor(height, velocity) {
        const states = [[false, false], [true, false]];

        if (this.can_grow)
            states.push([true, true]);

        const heights = states.map(state => this._getHeight(...state));

        if (velocity > FLING_VELOCITY) {
            const next = heights.findIndex(h => h > height);

            return states[next < 0 ? states.length - 1 : next];
        }
        if (velocity < -FLING_VELOCITY)
            return states[Math.max(heights.findLastIndex(h => h < height), 0)];

        const distances = heights.map(h => Math.abs(h - height));

        return states[distances.indexOf(Math.min(...distances))];
    }
}

GObject.registerClass({
    CssName: 'detentsheet',
    Properties: {
        'content': GObject.ParamSpec.object('content', '', '',
                                            GObject.ParamFlags.READWRITE,
                                            Gtk.Widget),
        'header': GObject.ParamSpec.object('header', '', '',
                                           GObject.ParamFlags.READWRITE,
                                           Gtk.Widget),
        'body': GObject.ParamSpec.object('body', '', '',
                                         GObject.ParamFlags.READWRITE,
                                         Gtk.Widget),
        'open': GObject.ParamSpec.boolean('open', '', '',
                                          GObject.ParamFlags.READWRITE, false),
        'full': GObject.ParamSpec.boolean('full', '', '',
                                          GObject.ParamFlags.READWRITE, false),
        'reveal-bottom-bar':
            GObject.ParamSpec.boolean('reveal-bottom-bar', '', '',
                                      GObject.ParamFlags.READWRITE, false),
        'sheet-height': GObject.ParamSpec.double('sheet-height', '', '',
                                                 GObject.ParamFlags.READABLE,
                                                 0, GLib.MAXINT32, 0)
    },
    Signals: {
        // the header went away with a swipe
        'dismissed': {}
    }
}, DetentSheet);
