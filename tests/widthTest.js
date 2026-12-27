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

/* Everything that Maps shows fits a phone, 360 px wide, also with large text.
 * It measures the widgets, so nothing has to be active or in front.
 */

import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango?version=1.0';

const JsUnit = imports.jsUnit;

// with the border that a window has without a window manager
globalThis.windowSize = [370, 790];

const {LATITUDE, LONGITUDE, application, drive, mapView, navigationRoute,
       newPlace, planRoute, planTransit, run, settled, sheet, showRoute, wait, window} =
    await import('./windowUtils.js');
const {Application} = await import('../src/application.js');
const {BoundingBox} = await import('../src/boundingBox.js');
const {OSMAccountDialog} = await import('../src/osmAccountDialog.js');
const {OSMDiscardDialog} = await import('../src/osmDiscardDialog.js');
const {OSMEditDialog} = await import('../src/osmEditDialog.js');
const {PreferencesDialog} = await import('../src/preferences.js');
const {PreferencesDownloadNew} = await import('../src/preferencesDownloadNew.js');
const {RouteQuery} = await import('../src/routeQuery.js');
const {SendToDialog} = await import('../src/sendToDialog.js');
const {Departure} = await import('../src/transit/departure.js');
const {Itinerary} = await import('../src/transit/itinerary.js');
const {Leg} = await import('../src/transit/leg.js');
const {Route} = await import('../src/transit/route.js');
const {RouteType} = await import('../src/transit/routeType.js');
const {Stop} = await import('../src/transit/stop.js');
const {TransitJunctureRow} = await import('../src/transitJunctureRow.js');
const Time = await import('../src/time.js');

const WIDTH = 360;
const POPOVER_PADDING = 18;
/* The text of a phone is Adwaita Sans at 11 pt. Its width in pixels at 96 dpi is
 * known, regular and bold together. Another font, where that is not installed,
 * gets the size that makes text as wide, so that the limit means the same.
 */
const FONT = 'Adwaita Sans';
const SAMPLE = 'Universitätsklinikum und Museum 0123456789';
const SAMPLE_WIDTH = 668;

function setFont() {
    const getWidth = font => {
        const layout = window.create_pango_layout(SAMPLE);

        layout.set_font_description(Pango.FontDescription.from_string(font));

        return layout.get_pixel_size()[0];
    };
    const settings = window.get_settings();
    const hasFont = window.get_pango_context().list_families()
        .some(family => family.get_name() === FONT);

    settings.gtk_xft_dpi = 96 * 1024;

    const size = hasFont ? 11 : 11 * SAMPLE_WIDTH /
        (getWidth(`${FONT} 11`) + getWidth(`${FONT} Bold 11`));

    settings.gtk_font_name = `${FONT} ${size.toFixed(1)}`;
    print(`# ${settings.gtk_font_name}, ${hasFont ? '' : 'not '}installed`);
}
setFont();
// the longer one, German has 24 hours
Time._setIs12HourFunction(() => GLib.getenv('LANGUAGE') !== 'de');

const query = Application.routeQuery;
const {routingDelegator} = Application;
const {routeView} = window._auxillaryView;
const LONG = 'Universitätsklinikum und Naturkundemuseum am Hafen';

const getMinimum = widget => widget.measure(Gtk.Orientation.HORIZONTAL, -1)[0];
const getNatural = widget => widget.measure(Gtk.Orientation.HORIZONTAL, -1)[1];

// the innermost widgets that are too wide
function findWide(widget, getWidth, limit) {
    const found = [...widget]
        .filter(child => child.visible && !(child instanceof Gtk.Popover) &&
                         getWidth(child) > limit)
        .flatMap(child => findWide(child, getWidth, limit));

    return found.length > 0 ? found :
           [`${widget.constructor.name} ${widget.name} ` +
            [...widget].map(child => [getWidth(child), child.label ?? child.name])
                       .sort(([a], [b]) => b - a).slice(0, 6)
                       .map(([width, name]) => `${name} ${width}`).join(', ')];
}

function findAll(widget, type) {
    return [...widget].flatMap(child =>
        (child instanceof type ? [child] : []).concat(findAll(child, type)));
}

class Report {
    constructor() {
        this._found = new Map();
    }

    check(name, widget, getWidth = getMinimum, limit = WIDTH) {
        const width = getWidth(widget);

        if (width > limit)
            this._found.set(name, `${name}: ${width} px, ${limit} fit: ` +
                            findWide(widget, getWidth, WIDTH - 24).join('; '));
    }

    // a popover gets the size it asks for
    checkPopovers(name, root) {
        for (const popover of findAll(root, Gtk.Popover)) {
            const parent = popover.get_parent();

            /* it has no size itself while it is closed. A menu is a sheet on
             * a phone, see menus
             */
            if (popover.child && !(popover instanceof Gtk.PopoverMenu))
                this.check(`${name}, popover of ` +
                           `${parent.tooltip_text ?? parent.name}`,
                           popover.child, getNatural, WIDTH - POPOVER_PADDING);
        }
    }

    assert() {
        const lines = [...this._found.values()].map(line => `\n  ${line}`);

        JsUnit.assertEquals(`too wide:${lines.join('')}\n `, 0, lines.length);
    }
}

// with normal and with large text
async function atBothSizes(callback) {
    const settings = window.get_settings();
    const dpi = settings.gtk_xft_dpi;
    const report = new Report();

    try {
        for (const scale of [1, 1.5]) {
            settings.gtk_xft_dpi = scale * 96 * 1024;
            await settled();
            await callback(new Proxy(report, {
                get: (target, key) => typeof target[key] !== 'function' ?
                    target[key] : (name, ...args) =>
                        target[key](`${name} at ${scale}`, ...args) }));
        }
    } finally {
        settings.gtk_xft_dpi = dpi;
    }
    report.assert();
}

function newStop(name, time) {
    return new Stop({ name, location: newPlace().location, id: name,
                      arrival: time, scheduledArrival: time.add_minutes(-3),
                      departure: time, scheduledDeparture: time.add_minutes(-3),
                      track: '12a', scheduledTrack: '3', modes: new Set() });
}

function newTransitRoute(displayName) {
    return new Route({ displayName, tripShortName: displayName,
                       routeType: RouteType.TRAIN,
                       agencyName: 'Verkehrsverbund Hafen und Inseln am Fjord mbH',
                       agencyUrl: 'https://example.org', realtime: true });
}

// two trains with long names, and a walk between them
function newItinerary() {
    const start = GLib.DateTime.new_local(2031, 5, 28, 20, 48, 0);
    const legs = ['Regionalexpress 4711', 'IC 2222', null].map((name, i) => {
        const from = newStop(LONG, start.add_minutes(40 * i));
        const to = newStop(`${LONG} ${i}`, start.add_minutes(40 * i + 30));

        return new Leg({
            isTransit: !!name, route: name ? newTransitRoute(name) : undefined,
            departure: from.departure, scheduledDeparture: from.scheduledDeparture,
            arrival: to.arrival, scheduledArrival: to.scheduledArrival, from, to,
            polyline: navigationRoute().path, headsign: LONG,
            intermediateStops: name ? [newStop(LONG, start), to] : [],
            walkingInstructions: name ? null : navigationRoute().turnPoints,
            duration: 1800, distance: 12345, departureTrack: '12a',
            scheduledDepartureTrack: '3', arrivalTrack: '7',
            scheduledArrivalTrack: '7' });
    });

    return new Itinerary({ legs, departure: start, arrival: start.add_hours(13),
                           duration: 46800 + 1740, transfers: 1 });
}

// also what is not shown at the moment
function checkWindow(report, name) {
    report.check(name, window.content);
    report.checkPopovers(name, window.content);
}

async function checkDialog(report, name, dialog) {
    if (dialog !== window.visible_dialog)
        dialog.present(window);
    await wait(300);
    report.check(name, dialog.child ?? dialog);
    for (const page of findAll(dialog, Adw.NavigationPage))
        report.check(`${name}, page ${page.title}`, page);
    report.checkPopovers(name, dialog);
    dialog.can_close = true;
    dialog.force_close();
    await wait(300);
}

const tests = {
    // else the run in German says nothing
    language() {
        if (GLib.getenv('LANGUAGE') === 'de')
            JsUnit.assertEquals('Hauptmenü', window._bottomMenuButton.tooltip_text);
    },

    async places() {
        const place = newPlace(0, LONG);

        await atBothSizes(async report => {
            checkWindow(report, 'map');
            mapView.showPlace(place);
            await settled();
            checkWindow(report, 'place');
            sheet.open = true;
            await settled();
            checkWindow(report, 'open place');
        });
    },

    async search() {
        // one that was looked at
        Application.placeStore.addPlace(newPlace(.0033, LONG));

        await atBothSizes(async report => {
            window.activate_action('find', null);
            await settled();
            checkWindow(report, 'suggestions');
            window._searchBar.updateResults([newPlace(0, LONG)], LONG, false);
            await settled();
            checkWindow(report, 'results');
            window._endSearch();
            await settled();
            window.activate_action('browse', null);
            await settled();
            checkWindow(report, 'categories');
            window._endSearch();
            await settled();
        });
    },

    async planner() {
        await atBothSizes(async report => {
            window._openRoutePlanner();
            await settled();
            checkWindow(report, 'planner');
            showRoute();
            query.addPoint(1).place = newPlace(.002, LONG);
            routingDelegator.route.update(navigationRoute());
            sheet.open = true;
            await settled();
            checkWindow(report, 'route');
            routingDelegator.route.error('No route found.');
            await settled();
            checkWindow(report, 'no route');
        });
    },

    async transit() {
        const panel = routeView._transitOptionsPanel;

        try {
            await atBothSizes(async report => {
                await planTransit();
                query.points[0].place = newPlace(0, 'Kai');
                query.points[1].place = newPlace(.008, 'Museum');
                for (const selected of [0, 1, 2]) {
                    panel._transitTimeOptionsDropDown.selected = selected;
                    await settled();
                    checkWindow(report, `transit options ${selected}`);
                }
                routingDelegator.plan.update([newItinerary()]);
                await settled();
                checkWindow(report, 'itineraries');
                routingDelegator.plan.selectItinerary(newItinerary());
                await settled();
                for (const row of findAll(routeView._transitItineraryListBox,
                                          Gtk.ListBoxRow))
                    row._setExpanded?.(true);
                await wait(400);
                checkWindow(report, 'itinerary');
                // no lines of the desktop in between
                for (const line of routeView._disclaimerLabel.label.split('\n'))
                    JsUnit.assertTrue(line, line.endsWith('.'));
            });
        } finally {
            panel.reset();
            query.transportation = RouteQuery.Transportation.CAR;
        }
    },

    async menus() {
        const {available} = await import('../src/menuSheet.js');

        if (!available) {
            print('# skipped, there is no Priel');
            return;
        }
        mapView.showPlace(newPlace(.0031, LONG));
        await settled();

        const buttons = { main: window._bottomMenuButton,
                          layers: window._actionBarRight._layersButton,
                          place: window._sheetBar._buttons.child._moreButton };

        await atBothSizes(async report => {
            for (const [name, button] of Object.entries(buttons)) {
                button.popup();
                await settled();

                const menu = window.visible_dialog;

                report.check(`menu ${name}`, menu.child ?? menu);
                menu.force_close();
                await settled();
            }
        });
    },

    async departures() {
        const list = new Gtk.ListBox();
        const time = GLib.DateTime.new_local(2031, 5, 28, 20, 48, 0);
        const row = new TransitJunctureRow({
            place: newPlace(),
            juncture: new Departure({
                route: newTransitRoute('Regionalexpress 4711'),
                place: newPlace(.004, LONG), designation: LONG, time,
                scheduledTime: time.add_minutes(-3), track: '12a',
                scheduledTrack: '3' }) });

        // for the view of places
        mapView.showPlace(newPlace());
        await settled();
        list.append(row);
        row._agencyRevealer.reveal_child = true;
        await atBothSizes(async report => {
            // it has to be in the window to have its style
            window._auxillaryView.placeView._infoStack.add_named(list, 'test');
            await settled();
            report.check('departures', list);
            window._auxillaryView.placeView._infoStack.remove(list);
        });
    },

    async navigation() {
        await atBothSizes(async report => {
            planRoute();
            Application.navigator.start();
            drive(LATITUDE, LONGITUDE);
            await settled();
            checkWindow(report, 'navigation');
            Application.navigator.stop();
        });
    },

    async dialogs() {
        application.activate_action('shortcuts', null);
        await wait(300);

        const shortcuts = window.visible_dialog;

        shortcuts.force_close();
        await wait(300);
        window.activate_action('about', null);
        await wait(300);

        const about = window.visible_dialog;

        about.force_close();
        await wait(300);

        Application.downloads.addArea(LONG, new BoundingBox({
            left: 5.3, right: 5.31, top: 60.4, bottom: 60.39 }));

        await atBothSizes(async report => {
            await checkDialog(report, 'shortcuts', shortcuts);
            await checkDialog(report, 'about', about);
            window.activate_action('export-as-image', null);
            await wait(300);
            await checkDialog(report, 'export', window.visible_dialog);
            await checkDialog(report, 'account',
                              new OSMAccountDialog({ closeOnSignIn: false }));
            await checkDialog(report, 'edit', new OSMEditDialog({
                addLocation: true, latitude: LATITUDE, longitude: LONGITUDE }));
            await checkDialog(report, 'discard', new OSMDiscardDialog());
            await checkDialog(report, 'send', new SendToDialog({
                mapView, place: newPlace(0, LONG) }));

            const preferences = new PreferencesDialog();

            preferences.present(window);
            await wait(200);
            for (const page of findAll(preferences, Adw.PreferencesPage)) {
                preferences.visible_page = page;
                await wait(200);
                report.check(`preferences ${page.title}`, preferences.child ?? preferences);
                report.check(`preferences page ${page.title}`, page);
            }
            for (const row of findAll(preferences, Adw.ExpanderRow))
                row.expanded = true;
            await wait(300);
            report.check('downloaded map', preferences);

            const select = new PreferencesDownloadNew();

            preferences.push_subpage(select);
            await wait(200);
            select._estimationStack.visible_child = select._estimationTooLarge;
            await wait(200);
            report.check('new map', select);
            preferences.force_close();
            await wait(300);
        });
    }
};

await run(tests);
