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

// What has been deleted comes back with the button of a toast, on a phone

import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';

const JsUnit = imports.jsUnit;

globalThis.windowSize = [360, 780];

const {LATITUDE, LONGITUDE, findToast, getTop, mapView, newPlace,
       run, settled, sheet, showRoute, until, wait, window} =
    await import('./windowUtils.js');
const {Application} = await import('../src/application.js');
const {BoundingBox} = await import('../src/boundingBox.js');
const {PreferencesDownloads} = await import('../src/preferencesDownloads.js');
const {RouteQuery} = await import('../src/routeQuery.js');
const {Itinerary} = await import('../src/transit/itinerary.js');

const query = Application.routeQuery;
const {routingDelegator} = Application;
const {BIKE, CAR, TRANSIT} = RouteQuery.Transportation;

const directory = GLib.dir_make_tmp('maps-undo-XXXXXX');

function getNames() {
    return query.points.map(point => point.place?.name).join();
}


function findButton(widget) {
    for (const child of widget) {
        const found = child instanceof Gtk.Button && child.label ?
                      child : findButton(child);

        if (found)
            return found;
    }

    return null;
}

function findWidget(widget, type) {
    for (const child of widget) {
        const found = child instanceof type ? child : findWidget(child, type);

        if (found)
            return found;
    }

    return null;
}

function findLabels(widget, labels = []) {
    for (const child of widget) {
        if (child instanceof Gtk.Label)
            labels.push(child);
        findLabels(child, labels);
    }

    return labels;
}

function getTitle(root = window) {
    const toast = findToast(root);

    return toast ? findLabels(toast)[0].label : null;
}

async function clickUndo(root = window) {
    await until('toast', () => findToast(root));
    findButton(findToast(root)).emit('clicked');
}

async function untilGone(what = 'no toast', root = window) {
    await until(what, () => !findToast(root), 100);
}

// a route by bike with two stops
async function showLongRoute() {
    query.transportation = BIKE;
    showRoute();

    const {path, turnPoints, distance, time, bbox} = routingDelegator.route;

    for (const [i, name] of ['Markt', 'Fähre'].entries())
        query.addPoint(i + 1).place = newPlace(.002 * (i + 1), name);
    routingDelegator.route.update({ path, turnPoints, distance, time, bbox });
    await settled();
}

async function openOnly(names) {
    for (const layer of getLayers())
        mapView.removeShapeLayer(layer);
    window.deletedItems.finish();
    await untilGone();
    await openLayers(names);
}

async function openLayers(names) {
    const files = new Gio.ListStore({ item_type: Gio.File });

    for (const name of names) {
        const path = GLib.build_filenamev([directory, `${name}.geojson`]);

        GLib.file_set_contents(path, JSON.stringify({
            type: 'Feature', properties: {},
            geometry: { type: 'LineString',
                        coordinates: [[LONGITUDE, LATITUDE],
                                      [LONGITUDE + .01, LATITUDE + .01]] } }));
        files.append(Gio.File.new_for_path(path));
    }
    mapView.openShapeLayers(files);
    await until('layers', () => getLayers().every(layer => layer._fileContents));
}

function getLayers() {
    return [...mapView.shapeLayerStore];
}

// the names of the layers from the lowest to the topmost on the map
function getLayersOnMap() {
    const widgets = [...mapView.map];

    return getLayers()
        .map(layer => [widgets.indexOf(layer._overlayLayer), layer.getName()])
        .sort(([a], [b]) => a - b).map(([i, name]) => i < 0 ? '-' : name).join();
}

function assertToast(comment, limit, root = window) {
    const toast = findToast(root);
    const [title] = findLabels(toast);
    const {origin, size} = toast.compute_bounds(window)[1];

    for (const label of findLabels(toast))
        JsUnit.assertFalse(`${comment}: "${label.label}" is cut`,
                           label.get_layout().is_ellipsized());
    JsUnit.assertTrue(`${comment}: from ${origin.x}, ${size.width} of ${window.get_width()} px`,
                      origin.x >= 0 && origin.x + size.width <= window.get_width());
    JsUnit.assertTrue(`${comment}: down to ${origin.y + size.height} of ${limit}`,
                      origin.y + size.height <= limit);

    return title.label;
}

async function withTextScale(scale, callback) {
    const settings = window.get_settings();
    const dpi = settings.gtk_xft_dpi;

    settings.gtk_xft_dpi = scale * 96 * 1024;
    try {
        await settled();
        await callback();
    } finally {
        settings.gtk_xft_dpi = dpi;
    }
}

async function openDownloads(names) {
    for (const [i, name] of names.entries())
        Application.downloads.addArea(name, new BoundingBox({
            left: 5.3 + i, right: 5.31 + i, top: 60.4, bottom: 60.39 }));
    window._showPreferences();

    const dialog = window.visible_dialog;
    const page = findWidget(dialog, PreferencesDownloads);

    dialog.visible_page = page;
    await settled();
    await until('rows', () => page._downloadsAreasBox.get_row_at_index(0));

    return { dialog, row: i => page._downloadsAreasBox.get_row_at_index(i) };
}

async function closeDownloads(dialog) {
    dialog.force_close();
    await until('no dialog', () => !window.visible_dialog);
    for (const area of [...Application.downloads.areas])
        Application.downloads.removeArea(area);
}

const areaNames = () => [...Application.downloads.areas].map(a => a.name).join();
const savedNames = () => Application.downloads.toJSON().areas.map(a => a.name).join();

const tests = {
    async routeComesBack() {
        await showLongRoute();

        const {path} = routingDelegator.route;

        sheet.open = false;
        await settled();
        window._sheetBar._clearButton.emit('clicked');
        await settled();
        JsUnit.assertEquals('cleared', ',', getNames());
        JsUnit.assertEquals('Route cleared', getTitle());

        // choosing how to travel is not another route yet
        query.transportation = CAR;
        let requests = 0;
        routingDelegator._graphHopper.fetchRoute = () => requests++;
        await clickUndo();
        await settled();
        JsUnit.assertEquals('Kai,Markt,Fähre,Museum', getNames());
        JsUnit.assertEquals(BIKE, query.transportation);
        JsUnit.assertEquals('nobody asked for it again', 0, requests);
        JsUnit.assertEquals(path, routingDelegator.route.path);
        JsUnit.assertTrue('on the map', mapView.routeShowing);
        JsUnit.assertTrue('in the bar', sheet.reveal_bottom_bar);
        JsUnit.assertFalse('and only there', sheet.open);
        await untilGone('the toast is gone');

        // it still follows the query
        query.points[0].place = newPlace(.001, 'Turm');
        JsUnit.assertEquals('another start', 1, requests);
        query.transportation = CAR;
    },

    async routeFromTheMenuOfTheMap() {
        showRoute();
        await settled();
        mapView.activate_action('view.clear-route', null);
        await clickUndo();
        JsUnit.assertEquals('Kai,Museum', getNames());
        JsUnit.assertTrue(mapView.routeShowing);
    },

    async routeWithoutAnAnswer() {
        showRoute();
        // from here on it is the route of another query
        query.points[1].place = newPlace(.004, 'Markt');
        window.clearRoute();
        let requests = 0;
        routingDelegator._graphHopper.fetchRoute = () => requests++;
        await clickUndo();
        JsUnit.assertEquals('Kai,Markt', getNames());
        JsUnit.assertEquals(1, requests);
        JsUnit.assertFalse(mapView.routeShowing);
    },

    async nothingToClear() {
        await untilGone();
        window.clearRoute();
        await wait(100);
        JsUnit.assertNull(getTitle());
    },

    async anotherRouteStays() {
        showRoute();
        window.clearRoute();
        await until('toast', () => findToast(window));
        query.points[0].place = newPlace(.001, 'Turm');
        await untilGone('no undo for the other one');
        JsUnit.assertEquals('Turm,', getNames());
        JsUnit.assertEquals(0, window.deletedItems.items.length);
    },

    async transitComesBack() {
        const {plan} = routingDelegator;
        const now = GLib.DateTime.new_now_local();
        const itinerary = new Itinerary({ departure: now,
                                          arrival: now.add_minutes(20),
                                          duration: 1200, legs: [] });
        const populated = [];
        const view = window._auxillaryView.routeView;
        const populate = view._populateTransitItinerary;
        let requests = 0;

        view._populateTransitItinerary = i => populated.push(i);
        mapView._showTransitItinerary = () => {};
        mapView._showTransitPlan = () => {};
        view._populateTransitItineraryOverview = () => {};
        routingDelegator._transitous.fetchFirstResults = () => requests++;
        try {
            query.transportation = TRANSIT;
            query.points[0].place = newPlace(0, 'Kai');
            query.points[1].place = newPlace(.008, 'Museum');
            query.time = '08:15';
            query.date = '2031-05-04';
            query.arriveBy = true;
            plan.update([itinerary]);
            plan.selectItinerary(itinerary);
            window.clearRoute();
            query.transportation = CAR;
            requests = 0;
            await clickUndo();

            JsUnit.assertEquals('Kai,Museum', getNames());
            JsUnit.assertEquals(TRANSIT, query.transportation);
            JsUnit.assertEquals('08:15 2031-05-04 true',
                                `${query.time} ${query.date} ${query.arriveBy}`);
            JsUnit.assertEquals(0, requests);
            JsUnit.assertEquals(itinerary, plan.selectedItinerary);
            JsUnit.assertEquals(itinerary, populated.at(-1));
            JsUnit.assertEquals('itinerary',
                                view._transitListStack.visible_child_name);

            const panel = view._transitOptionsPanel;

            JsUnit.assertEquals('Arrive by', 2,
                                panel._transitTimeOptionsDropDown.selected);
            JsUnit.assertEquals(15, panel._transitTimeMinuteSpinButton.value);
            JsUnit.assertEquals(4, panel._transitDateButton.popover.get_child().day);
        } finally {
            view._populateTransitItinerary = populate;
            delete mapView._showTransitItinerary;
            delete mapView._showTransitPlan;
            delete view._populateTransitItineraryOverview;
            delete view._populateTransitItinerary;
            view._transitOptionsPanel.reset();
            query.transportation = CAR;
        }
    },

    async layersComeBack() {
        await openOnly(['Bucht', 'Hafen', 'Insel']);

        const [bay, harbour] = getLayers();

        harbour.visible = false;
        mapView.removeShapeLayer(bay);
        mapView.removeShapeLayer(harbour);
        JsUnit.assertEquals('Insel', getLayersOnMap());
        await until('toast', () => findToast(window));
        JsUnit.assertEquals('2 removed', getTitle());
        await clickUndo();
        JsUnit.assertEquals('Bucht,Hafen,Insel',
                            getLayers().map(layer => layer.getName()).join());
        JsUnit.assertEquals('Bucht,Hafen,Insel', getLayersOnMap());
        JsUnit.assertFalse('hidden', harbour._overlayLayer.visible);
        JsUnit.assertTrue(bay._overlayLayer.visible);

        // they follow the zoom, which makes them anew
        mapView.map.viewport.zoom_level -= 1;
        JsUnit.assertEquals('Bucht,Hafen,Insel', getLayersOnMap());
        JsUnit.assertFalse('still hidden', harbour._overlayLayer.visible);

        const row = window._headerBarRight._layersPopover._layersListBox
                          .get_row_at_index(1);

        JsUnit.assertEquals('layer-not-visible-symbolic',
                            row._visibleButton.icon_name);
    },

    async layerOpenedAgain() {
        await openOnly(['Bucht', 'Hafen', 'Insel']);

        const [bay] = getLayers();

        mapView.removeShapeLayer(bay);
        await openLayers(['Bucht']);
        await clickUndo();
        JsUnit.assertEquals('Hafen,Insel,Bucht',
                            getLayers().map(layer => layer.getName()).join());
    },

    async layerRemovedInTheSheet() {
        await openOnly(['Bucht', 'Hafen', 'Insel']);
        window._actionBarRight._layersButton.activate();
        await until('sheet', () => window.visible_dialog ??
                                   window._actionBarRight._layersPopover.visible);
        if (window.visible_dialog) {
            const find = widget => {
                for (const child of widget) {
                    const found = child.closeButton ?? find(child);
                    if (found)
                        return found;
                }
                return null;
            };

            await settled();
            find(window.visible_dialog).emit('clicked');
        } else {
            window._actionBarRight._layersPopover._layersListBox
                  .get_row_at_index(0).closeButton.emit('clicked');
        }
        // it would lie over the toast
        await until('closed', () => !window.visible_dialog &&
                                    !window._actionBarRight._layersPopover.visible);
        await clickUndo();
        JsUnit.assertEquals(3, getLayers().length);
    },

    async oneToastForAll() {
        await openOnly(['Bucht', 'Hafen', 'Insel']);
        showRoute();
        window.clearRoute();
        await until('toast', () => findToast(window));
        mapView.removeShapeLayer(getLayers()[0]);
        await wait(50);
        JsUnit.assertEquals('2 removed', getTitle());
        await clickUndo();
        JsUnit.assertEquals('Kai,Museum', getNames());
        JsUnit.assertEquals(3, getLayers().length);
    },

    async timeStartsAgain() {
        const {deletedItems} = window;
        const log = [];
        const add = name => deletedItems.add({ title: name, shortTitle: name,
                                               undo:   () => log.push(`undo ${name}`),
                                               finish: () => log.push(`finish ${name}`) });
        add('a');
        await wait(3500);
        add('b');
        await wait(3500);
        JsUnit.assertEquals('both wait', '', log.join());
        await until('time is up', () => log.length === 2, 120);
        JsUnit.assertEquals('finish a,finish b', log.join());
        JsUnit.assertEquals(0, deletedItems.items.length);
    },

    async whileTheToastGoesAway() {
        const {deletedItems} = window;
        const log = [];
        const add = name => deletedItems.add({ title: name, shortTitle: name,
                                               undo:   () => log.push(`undo ${name}`),
                                               finish: () => log.push(`finish ${name}`) });
        add('a');
        await until('toast', () => findToast(window));

        const button = findButton(findToast(window));

        deletedItems._toast.dismiss();
        await wait(100);
        JsUnit.assertEquals('the button is still there', '', log.join());
        add('b');
        await wait(900);
        JsUnit.assertEquals('b keeps a', '', log.join());
        JsUnit.assertEquals('2 removed', getTitle());
        await clickUndo();
        JsUnit.assertEquals('undo b,undo a', log.join());

        // the button of a toast that goes away
        add('c');
        await until('toast', () => getTitle() === 'c');
        const late = findButton(findToast(window));
        deletedItems._toast.dismiss();
        await wait(100);
        late.emit('clicked');
        await wait(700);
        JsUnit.assertEquals('undo b,undo a,undo c', log.join());
    },

    async closingTheWindow() {
        let finished = 0;

        window.deletedItems.add({ title: 'a', shortTitle: 'a', undo: () => {},
                                  finish: () => finished++ });
        window._quit();
        JsUnit.assertEquals(1, finished);
    },

    async toastFits() {
        for (const scale of [1, 1.5]) {
            await withTextScale(scale, async () => {
                showRoute();
                await settled();
                window.clearRoute();
                await settled();
                await wait(400);
                // the buttons on the map, which are above the bars
                const top = getTop(window._controls);

                assertToast(`route ${scale}`, top);
                // the longest words of a translation
                window.deletedItems._toast.button_label = 'Rückgängig';
                window.deletedItems._toast.title = 'Entfernt';
                await wait(100);
                assertToast(`German ${scale}`, top);
                await clickUndo();
                await untilGone();

                await openOnly(['Hafen', 'Radtour rund um die große Bucht']);
                mapView.removeShapeLayer(getLayers().at(-1));
                await wait(400);
                JsUnit.assertEquals('Removed', assertToast(`layer ${scale}`, top));
                mapView.removeShapeLayer(getLayers().at(-1));
                await wait(100);
                assertToast(`shared ${scale}`, top);
                await clickUndo();
                await untilGone();
            });
        }
    },

    async longestTitleThatFits() {
        const {deletedItems} = window;
        let short = 0;

        for (let n = 5; n < 40; n += 5) {
            const title = 'n'.repeat(n);

            deletedItems.add({ title, shortTitle: 'Removed', undo: () => {} });
            await wait(350);
            if (assertToast(title, 780) !== title)
                short++;
            deletedItems.finish();
            await untilGone();
        }
        JsUnit.assertTrue(`${short} are short`, short > 1 && short < 6);
    },

    async toastAboveTheSheet() {
        await openOnly(['Hafen']);
        for (const show of [() => mapView.showPlace(newPlace()), showRoute]) {
            show();
            sheet.open = false;
            await settled();
            mapView.removeShapeLayer(getLayers()[0]);
            await wait(400);
            assertToast('bar', getTop(window._controls));
            // it moves with the sheet
            sheet.open = true;
            await settled();
            assertToast('sheet', getTop(window._controls));
            await clickUndo();
            await untilGone();
        }
    },

    async mapsComeBack() {
        const {dialog, row} = await openDownloads(['Hafen', 'Bucht', 'Insel']);

        row(1).delete();
        await until('toast', () => findToast(dialog));
        // no question first
        JsUnit.assertEquals(dialog, window.visible_dialog);
        JsUnit.assertEquals('“Bucht” removed', getTitle(dialog));
        JsUnit.assertEquals('Hafen,Insel', areaNames());
        JsUnit.assertEquals('nothing is lost yet', 'Hafen,Bucht,Insel', savedNames());
        row(0).delete();
        await wait(50);
        JsUnit.assertEquals('2 maps removed', getTitle(dialog));
        await clickUndo(dialog);
        JsUnit.assertEquals('Hafen,Bucht,Insel', areaNames());
        await untilGone('no toast', dialog);

        // the time is up
        row(0).delete();
        await until('toast', () => findToast(dialog));
        const page = row(1).get_ancestor(PreferencesDownloads);
        page.deletedItems._toast.dismiss();
        await until('final', () => savedNames() === 'Bucht,Insel');

        // closing the dialog does not wait
        row(0).delete();
        JsUnit.assertEquals('Bucht,Insel', savedNames());
        dialog.force_close();
        await until('final', () => savedNames() === 'Insel');
        await closeDownloads(dialog);
    },

    async toastInPreferencesFits() {
        for (const scale of [1, 1.5]) {
            await withTextScale(scale, async () => {
                const {dialog, row} =
                    await openDownloads(['Die Inseln vor der Küste', 'Hafen']);

                row(0).delete();
                await wait(600);
                const bar = getTop(findWidget(dialog, Adw.ViewSwitcherBar));

                assertToast(`map ${scale}`, bar, dialog);
                row(0).delete();
                await wait(100);
                assertToast(`maps ${scale}`, bar, dialog);
                await closeDownloads(dialog);
            });
        }
    }
};

await run(tests);
