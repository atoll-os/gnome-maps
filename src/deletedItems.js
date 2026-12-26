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
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';

const _ = gettext.gettext;
const ngettext = gettext.ngettext;

// seconds
const TIMEOUT = 5;
// msecs in which the toast goes away, and its button still works
const HIDE_DURATION = 500;
// what a toast has beside its two labels: margins, padding, the close button
const TOAST_PADDING = 120;

/**
 * What has been deleted and can still be brought back. A toast offers that,
 * the same one for all that is deleted while it shows.
 */
export class DeletedItems {
    /**
     * @param {object} params
     * @param {Gtk.Widget} params.widget the toast is shown in it
     * @param {() => number} [params.getWidth] what there is of it for a toast
     * @param {(toast: Adw.Toast) => void} params.addToast
     * @param {(n: number) => string} [params.getSharedTitle] for more than one
     */
    constructor({ widget, getWidth, addToast, getSharedTitle }) {
        this._widget = widget;
        this._getWidth = getWidth ?? (() => widget.get_width());
        this._addToast = addToast;
        this._getSharedTitle = getSharedTitle ?? getShortSharedTitle;
        this._items = [];
        this._toast = null;
        this._hideId = 0;
    }

    get items() {
        return this._items;
    }

    /**
     * Offer to bring back something that is gone from the screen.
     *
     * @param {object} item
     * @param {string} item.title says what has been deleted
     * @param {string} item.shortTitle one word, where the title does not fit
     * @param {() => void} item.undo
     * @param {() => void} [item.finish] called when it cannot come back anymore
     */
    add(item) {
        this._items.push(item);

        // this one is on its way out
        if (this._hideId)
            this._forgetToast();

        if (!this._toast)
            this._toast = this._createToast();

        this._updateTitle();
        // starts its time again if it shows already
        this._addToast(this._toast);
    }

    /** Bring back everything. */
    undo() {
        const items = this._take();

        // the last one first, for each to find its position
        for (const item of items.reverse())
            item.undo();
    }

    /** Something else took the place of this item. */
    drop(item) {
        if (!this._items.includes(item))
            return;

        this._items = this._items.filter(other => other !== item);
        item.finish?.();

        if (this._items.length > 0)
            this._updateTitle();
        else
            this._take();
    }

    /** Do not wait any longer, as when the window closes. */
    finish() {
        for (const item of this._take())
            item.finish?.();
    }

    _take() {
        const items = this._items;
        const toast = this._toast;

        this._items = [];
        this._forgetToast();
        toast?.dismiss();

        return items;
    }

    _forgetToast() {
        if (this._hideId)
            GLib.source_remove(this._hideId);
        this._hideId = 0;
        this._toast = null;
    }

    _createToast() {
        const toast = new Adw.Toast({ button_label: _("_Undo"),
                                      priority:     Adw.ToastPriority.HIGH,
                                      timeout:      TIMEOUT,
                                      use_markup:   false });

        toast.connect('button-clicked', () => {
            if (toast === this._toast)
                this.undo();
        });
        toast.connect('dismissed', () => {
            if (toast !== this._toast || this._hideId)
                return;

            this._hideId = GLib.timeout_add(null, HIDE_DURATION, () => {
                this._hideId = 0;
                this.finish();
                return GLib.SOURCE_REMOVE;
            });
        });

        return toast;
    }

    _updateTitle() {
        const n = this._items.length;
        const [title, shortTitle] = n === 1 ?
            [this._items[0].title, this._items[0].shortTitle] :
            [this._getSharedTitle(n), getShortSharedTitle(n)];

        this._toast.title = this._fits(title) ? title : shortTitle;
    }

    // a longer title would be cut, and what it says is at its end
    _fits(title) {
        const layout = this._widget.create_pango_layout(null);
        const font = layout.get_context().get_font_description().copy();
        let width = 0;

        font.set_weight(Pango.Weight.BOLD);
        layout.set_font_description(font);
        for (const text of [title, _("_Undo").replace('_', '')]) {
            layout.set_text(text, -1);
            width += layout.get_pixel_size()[0];
        }

        return width + TOAST_PADDING <= this._getWidth();
    }
}

function getShortSharedTitle(n) {
    // Translators: %d things were deleted. There is little space for this
    return ngettext("%d removed", "%d removed", n).format(n);
}
