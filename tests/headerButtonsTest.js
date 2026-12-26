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


/* The buttons in the header bars are for a finger while the window is narrow,
 * also after it was wide, and in a dialog that is open meanwhile
 */

import Gtk from 'gi://Gtk?version=4.0';

const JsUnit = imports.jsUnit;

globalThis.windowSize = [360, 700];

const {application, mapView, newPlace, run, settled, until, wait, window} =
    await import('./windowUtils.js');
const {available} = await import('../src/menuSheet.js');
const {OSMAccountDialog} = await import('../src/osmAccountDialog.js');
const {SendToDialog} = await import('../src/sendToDialog.js');

function findButtons(widget, bar = null) {
    return [...widget].filter(child => child.get_mapped()).flatMap(child => {
        // the search has icons that are no buttons
        if (child instanceof Gtk.Button)
            return bar ? [child] : [];

        return findButtons(child, child.css_name === 'headerbar' ? child : bar);
    });
}

async function assertButtons(comment, root) {
    for (const width of [360, 900, 360]) {
        window.set_default_size(width, 700);
        // without the border around the window
        await until(`${comment}: ${width} px wide, not ${window.get_width()}`,
                    () => Math.abs(window.get_width() - width) < 12 &&
                          application.adaptive_mode === (width === 360));
        await wait(300);

        // without Priel they have the size of the toolkit
        const size = available && width === 360 ? 44 : 34;
        const buttons = findButtons(root);

        JsUnit.assertTrue(`${comment}: buttons`, buttons.length > 0);
        for (const button of buttons) {
            const {size: {width: w, height: h}} = button.compute_bounds(button)[1];

            JsUnit.assertTrue(
                `${comment} at ${width} px: ${button.icon_name ?? button.label} ${w}×${h}`,
                h === size && (width !== 360 || w >= size));
        }
    }
}

async function assertDialog(comment, dialog) {
    dialog?.present(window);
    await settled();
    await wait(300);
    JsUnit.assertNotNull(comment, window.visible_dialog);
    try {
        await assertButtons(comment, window.visible_dialog);
    } finally {
        window.visible_dialog.force_close();
        await wait(300);
    }
}

const tests = {
    async inWindow() {
        const settings = window.get_settings();
        const layout = settings.gtk_decoration_layout;

        // a narrow window has a header bar only for these
        settings.gtk_decoration_layout = ':close';
        try {
            await assertButtons('window', window.content);
        } finally {
            settings.gtk_decoration_layout = layout;
        }
    },

    async inPreferences() {
        window.activate_action('show-preferences', null);
        await assertDialog('preferences');
    },

    async inAbout() {
        window.activate_action('about', null);
        await assertDialog('about');
    },

    async inShortcuts() {
        application.activate_action('shortcuts', null);
        await assertDialog('shortcuts');
    },

    async inExport() {
        window.activate_action('export-as-image', null);
        await assertDialog('export');
    },

    async inSendTo() {
        await assertDialog('send', new SendToDialog({ mapView,
                                                      place: newPlace() }));
    },

    async inAccount() {
        await assertDialog('account', new OSMAccountDialog({
            closeOnSignIn: false }));
    }
};

await run(tests);
