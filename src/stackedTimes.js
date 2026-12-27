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

import Gtk from 'gi://Gtk';

import {Application} from './application.js';

/**
 * On a phone, have the planned time above the new one. Next to each other they
 * leave no room for a name with large text.
 *
 * @param {Gtk.Widget} row
 * @param {Gtk.Box} box contains the two labels
 * @param {Gtk.Label} scheduledTimeLabel
 * @param {Gtk.Label} timeLabel
 * @param {(isSmall: boolean) => void} [update] for what else is different
 */
export function stackTimes(row, box, scheduledTimeLabel, timeLabel, update) {
    const {margin_bottom: bottom, margin_end: end} = scheduledTimeLabel;
    const {margin_top: top} = timeLabel;
    const {valign} = box;

    // also when it moves between the sidebar and the sheet
    row.connect('notify::root', () => {
        if (!row.root)
            return;

        const isSmall = Application.application.adaptive_mode ||
                        row.root.has_css_class('low');

        box.orientation = isSmall ? Gtk.Orientation.VERTICAL :
                                    Gtk.Orientation.HORIZONTAL;
        box.valign = isSmall ? Gtk.Align.CENTER : valign;
        scheduledTimeLabel.margin_bottom = isSmall ? 0 : bottom;
        scheduledTimeLabel.margin_end = isSmall ? timeLabel.margin_end : end;
        timeLabel.margin_top = isSmall ? 0 : top;
        update?.(isSmall);
    });
}
