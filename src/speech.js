/* -*- Mode: JS2; indent-tabs-mode: nil; js2-basic-offset: 4 -*- */
/* vim: set et ts=4 sw=4: */
/*
 * Copyright (c) 2026 Jan-Michael Brummer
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
 * Author: Jan-Michael Brummer <jan.brummer@tabos.org>
 */

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import {Application} from './application.js';
import * as Utils from './utils.js';

const PROGRAM = 'espeak-ng';

/**
 * Speaks the instructions of the navigation, if that was built in, the program
 * for it is installed, and it is wanted.
 */
export class Speech {

    constructor() {
        this._subprocess = null;
    }

    static get available() {
        return !!pkg.speech && GLib.find_program_in_path(PROGRAM) !== null;
    }

    connectNavigator(navigator) {
        let arrived = false;

        navigator.connect('started', () => arrived = false);
        navigator.connect('announcement',
                          (_navigator, text) => this.speak(text));
        navigator.connect('finished', () => arrived = true);
        navigator.connect('stopped', () => {
            // the last instruction is the one for the destination
            if (!arrived)
                this.cancel();
        });
        Application.settings.connect('changed::speak-instructions', () => {
            if (!Application.settings.get('speak-instructions'))
                this.cancel();
        });
    }

    _getLanguage() {
        const locale = GLib.get_language_names()[0].split(/[.@]/)[0];

        return locale === 'C' || locale === 'POSIX' ?
               'en' : locale.replace('_', '-').toLowerCase();
    }

    speak(text) {
        if (!text || !Speech.available ||
            !Application.settings.get('speak-instructions'))
            return;

        // what comes next is more important than the rest of the last one
        this.cancel();

        try {
            const subprocess =
                Gio.Subprocess.new([PROGRAM, '-v', this._getLanguage(), '--',
                                    text],
                                   Gio.SubprocessFlags.STDOUT_SILENCE |
                                   Gio.SubprocessFlags.STDERR_SILENCE);

            this._subprocess = subprocess;
            subprocess.wait_async(null, (source, res) => {
                source.wait_finish(res);
                if (this._subprocess === subprocess)
                    this._subprocess = null;
            });
        } catch (e) {
            Utils.debug('Speech failed: ' + e.message);
        }
    }

    cancel() {
        this._subprocess?.force_exit();
        this._subprocess = null;
    }
}
