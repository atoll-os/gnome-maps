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

import Gdk from 'gi://Gdk';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

const _ = gettext.gettext;

/**
 * The handle of a DetentSheet: everything a drag does, with a tap or the
 * keyboard.
 */
export class SheetHandle extends Gtk.Button {

    constructor(params) {
        super({ halign: Gtk.Align.CENTER,
                css_classes: ['flat', 'sheet-handle'],
                child: new Gtk.Box({ halign: Gtk.Align.CENTER,
                                     valign: Gtk.Align.CENTER }),
                ...params });

        const key = new Gtk.EventControllerKey();

        this.connect('clicked', () => this.sheet.cycle());
        key.connect('key-pressed', (_controller, keyval) => {
            if (keyval !== Gdk.KEY_Up && keyval !== Gdk.KEY_Down)
                return Gdk.EVENT_PROPAGATE;

            this.sheet.step(keyval === Gdk.KEY_Up);

            return Gdk.EVENT_STOP;
        });
        this.add_controller(key);
    }

    get sheet() {
        return this._sheet;
    }

    set sheet(sheet) {
        this._sheet = sheet;
        for (const name of ['open', 'full', 'sheet-height'])
            sheet.connect(`notify::${name}`, () => this._update());
        this._update();
    }

    // what it does next
    _update() {
        const {open, full, can_grow, reveal_bottom_bar} = this._sheet;
        const label = !open ? _("Show Details") :
                      !full && can_grow ? _("Show in Full Height") :
                      reveal_bottom_bar ? _("Hide Details") : _("Close");

        if (label === this._label)
            return;

        this._label = label;
        this.update_property([Gtk.AccessibleProperty.LABEL], [label]);
    }
}

GObject.registerClass(SheetHandle);
