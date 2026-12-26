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

/* https://github.com/atoll-os/priel. Only this file knows it. Without it the
 * menus are popovers in all windows
 */
let Priel = null;

if (pkg.priel) {
    try {
        imports.gi.versions.Priel = '0';
        Priel = imports.gi.Priel;
    } catch (e) {
        console.warn(`No menus as sheets: ${e.message}`);
    }
}

/**
 * Load the style classes of Priel. A header bar can be on the screen before
 * the first of its widgets.
 */
export function initStyle() {
    Priel?.init();
}

export const available = Priel !== null;

/**
 * Let a menu button open its menu as a sheet, with rows for a finger, on a
 * narrow window. On any other one it opens the popover.
 *
 * @param {Gtk.MenuButton} button
 * @param {object} params
 * @param {() => string} params.getTitle what the menu is about, translated
 * @param {() => void} params.update called before the menu opens
 * @param {object} params.groups the action groups by prefix, but win and app
 * @param {object} params.children functions that create the widget of an item
 *                                 with this "custom" attribute
 */
export function setMenuSheet(button, { getTitle, update, groups = {},
                                       children = {} }) {
    const {popover, menu_model: model} = button;

    button.set_create_popup_func(() => {
        update?.();

        if (!available || !Application.application.adaptive_mode) {
            if (button.popover !== popover)
                button.popover = popover;
            return;
        }

        const sheet = new Priel.MenuSheet({ menu_model: model ??
                                                        popover.menu_model,
                                            title: getTitle() });

        for (const [prefix, group] of Object.entries(groups))
            sheet.add_action_group(prefix, group);
        for (const [id, create] of Object.entries(children))
            sheet.set_custom_child(id, create(sheet));

        // nothing for the button to open, and it is not pressed meanwhile
        button.popover = null;
        sheet.connect('closed', () => {
            button.active = false;
            button.popover = popover;
        });
        sheet.present(button);
    });
}
