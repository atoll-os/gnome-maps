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

// Searching on a phone: the entry is at the bottom, the results are in a sheet

import Gdk from 'gi://Gdk?version=4.0';
import Gtk from 'gi://Gtk?version=4.0';

const JsUnit = imports.jsUnit;

globalThis.windowSize = [360, 780];

const {application, assertFits, getTop, isFocused, mapView, newPlace, pressKey,
       run, settled, sheet, showRoute, until, wait, window} =
    await import('./windowUtils.js');
const {Application} = await import('../src/application.js');

// results as if they came from the service
function search() {
    window.activate_action('find', null);
    window._searchBar.updateResults(
        [...Array(20).keys()].map(i => newPlace(i / 10000, `Ergebnis ${i}`)),
        'Ergebnis', false);
}

function pressArrow(keyval) {
    window._searchBar._keyController.emit('key-pressed', keyval, 0, 0);
}

const tests = {
    async searchBelowTheMap() {
        const top = getTop(window._searchBar);

        JsUnit.assertTrue(`search at ${top}`, top > window.get_height() / 2);
        JsUnit.assertTrue('main menu', window._searchRow.get_mapped());
    },

    async resultsInSheet() {
        const {popover} = window._searchBar;

        search();
        await until('results', () => popover.list.get_height() > 0);
        await settled();
        JsUnit.assertTrue('sheet', window._resultsSheet.open);
        JsUnit.assertFalse('popover', popover.visible);
        JsUnit.assertTrue('focus stays', isFocused(window._searchBar));
        assertFits('results');

        const share = popover.list.get_height() / mapView.get_height();
        const above = getTop(popover._stack) - getTop(mapView);

        JsUnit.assertTrue(`${share}`, share > 1);
        JsUnit.assertTrue(`${above} px of the map are left`,
                          above > mapView.get_height() / 4);

        JsUnit.assertTrue('half of the window',
                          window._resultsSheet.sheet_height > 300);
        // as when the on-screen keyboard makes the window lower
        const limit = window._resultsSheet.half_limit;

        window._resultsSheet.half_limit = 240;
        await settled();
        JsUnit.assertTrue('sheet got lower',
                          window._resultsSheet.sheet_height < 270);
        window._resultsSheet.half_limit = limit;

        popover.list.get_row_at_index(1).activate();
        await settled();
        JsUnit.assertFalse(window._resultsSheet.open);
        JsUnit.assertEquals('Ergebnis 1', window._sheetBar._title.label);
        JsUnit.assertTrue(sheet.reveal_bottom_bar);
    },

    async resultsInFullHeight() {
        const {_resultsSheet: results, _resultsHandle: handle} = window;
        const {popover} = window._searchBar;
        const {vadjustment} = popover._scrolledWindow;
        const drag = async distances => {
            const top = results.get_height() - results.sheet_height;

            results._beginDrag(180, top + 80, true);
            distances.forEach((y, i) => results._updateDrag(0, y, 1000 + i * 16));
            results._endDrag(2000);
            await settled();
        };

        search();
        await settled();
        const half = results.sheet_height;

        // the list gets longer before it scrolls
        await drag([-10, -100, -180]);
        JsUnit.assertTrue('full', results.full);
        JsUnit.assertTrue(`${results.sheet_height}`,
                          results.sheet_height > half + 150);
        JsUnit.assertEquals(0, vadjustment.value);
        JsUnit.assertTrue('can scroll', vadjustment.upper > vadjustment.page_size);

        await drag([10, 100, 230]);
        JsUnit.assertTrue('half', results.open && !results.full);
        await drag([10, 100, 380]);
        JsUnit.assertFalse('closed', popover.isShowing);

        // the same without a finger, and it starts at half height again
        search();
        await settled();
        JsUnit.assertEquals(half, results.sheet_height);
        handle.emit('clicked');
        await settled();
        JsUnit.assertTrue('full', results.full);
        handle.emit('clicked');
        await settled();
        JsUnit.assertFalse('closed', popover.isShowing);
    },

    async suggestions() {
        const {popover} = window._searchBar;
        const {placeStore} = Application;
        const names = () => [...popover._suggestionsListBox].filter(
            child => child instanceof Gtk.ListBoxRow).map(
            row => row.place?.name ?? 'explore');
        const [cafe, museum, pier] = ['Hafencafé', 'Museum', 'Mole'].map(
            (name, i) => newPlace(i / 1000, name, true));

        [cafe, museum, pier].forEach(place => placeStore.addPlace(place));
        placeStore.getPlaceItem(museum).isFavorite = true;
        // looked at again
        mapView.showPlace(cafe);
        await settled();
        sheet.step(false);
        await settled();

        window.activate_action('find', null);
        await settled();
        JsUnit.assertTrue('sheet', window._resultsSheet.open);
        JsUnit.assertTrue('focus stays', isFocused(window._searchBar));
        JsUnit.assertEquals('Museum Hafencafé Mole explore', names().join(' '));
        assertFits('suggestions');
        // the arrow keys pass the headings
        for (const index of [0, 1, 2, 3]) {
            pressArrow(Gdk.KEY_Down);
            JsUnit.assertEquals(index, popover._suggestionsListBox
                .get_selected_row().get_index());
        }
        pressArrow(Gdk.KEY_Down);
        JsUnit.assertNull(popover._suggestionsListBox.get_selected_row());

        // something is searched, and cleared again
        search();
        JsUnit.assertFalse(popover.isShowingSuggestions);
        window._searchBar.text = '';
        window._searchBar._onSearchChanged();
        await settled();
        JsUnit.assertTrue(popover.isShowing && popover.isShowingSuggestions);

        popover._suggestionsListBox.get_row_at_index(2).activate();
        await settled();
        JsUnit.assertEquals('Mole', window._sheetBar._title.label);
        JsUnit.assertFalse(window._resultsSheet.open);
        sheet.step(false);
        await settled();
        JsUnit.assertEquals('dismissed', '', window._searchBar.text);

        window.activate_action('show-favorites', null);
        await settled();
        // the entry tells late that it was emptied
        await wait(300);
        JsUnit.assertTrue('favorites', window._resultsSheet.open);
        JsUnit.assertEquals('Museum', names().join(' '));
        JsUnit.assertTrue('focus', isFocused(window._resultsSheet));
        // no keyboard on the screen, there is nothing to type
        JsUnit.assertFalse(isFocused(window._searchBar));
        pressKey(window._resultsSheet, Gdk.KEY_Escape);
        await settled();
        JsUnit.assertFalse(window._resultsSheet.open);

        placeStore.getPlaceItem(museum).isFavorite = false;
        window.activate_action('show-favorites', null);
        await settled();
        JsUnit.assertTrue('says so', popover._noFavorites.get_mapped());
        window._endSearch();
        placeStore._removeIf(() => true);
    },

    async resultsInRoutePlanner() {
        const {routeView} = window.auxillaryView;

        window.activate_action('show-routing', null);
        await settled();

        const {entry} = routeView._entryList.get_row_at_index(1).child;
        const {popover} = entry;

        entry.grab_focus();
        entry.setTextWithoutTriggeringSearch('Ergebnis');
        entry.set_position(-1);
        entry.updateResults(
            [...Array(20).keys()].map(i => newPlace(i / 10000, `Ergebnis ${i}`)),
            'Ergebnis', false);
        await settled();
        JsUnit.assertFalse('popover', popover.visible);
        JsUnit.assertTrue('in the planner', popover._stack.get_mapped());
        JsUnit.assertTrue(popover.isShowing);
        JsUnit.assertTrue('focus stays', isFocused(entry));
        // what is typed next would replace it
        JsUnit.assertFalse('text is selected', entry.get_selection_bounds()[0]);
        JsUnit.assertFalse('details', routeView._details.get_mapped());

        const height = popover._scrolledWindow.get_height();

        JsUnit.assertTrue(`room for some of them: ${height}`, height > 130);
        // and the handle
        JsUnit.assertTrue('at most half of the window',
                          sheet.sheet_height <= window.get_height() / 2 + 30);
        assertFits('results in the planner');

        // the list closes first, the planner after it
        pressKey(entry, Gdk.KEY_Escape);
        JsUnit.assertFalse(popover.isShowing);
        JsUnit.assertTrue('details again', routeView._details.get_mapped());

        popover.popup();
        popover.list.get_row_at_index(1).activate();
        await settled();
        JsUnit.assertEquals('Ergebnis 1', entry.place.name);
        JsUnit.assertFalse(popover.isShowing);
        JsUnit.assertTrue('planner is open', sheet.open);
    },

    async categoriesInSheet() {
        const {popover} = window._searchBar;

        window.activate_action('browse', null);
        await settled();
        JsUnit.assertTrue(window._resultsSheet.open);
        popover._poiMainCategoriesListBox.get_row_at_index(1).activate();
        await settled();
        JsUnit.assertTrue('still open', window._resultsSheet.open);
        JsUnit.assertTrue(getTop(popover._stack) - getTop(mapView) >
                          mapView.get_height() / 4);
    },

    async titles() {
        const {placeStore} = Application;
        const {_resultsTitle: title} = window;
        const place = newPlace(0, 'Museum', true);

        search();
        await settled();
        JsUnit.assertEquals('Search', title.label);
        JsUnit.assertTrue(title.get_mapped());
        // in the middle
        const {origin, size} = title.compute_bounds(window.content)[1];

        JsUnit.assertTrue(Math.abs(origin.x + size.width / 2 -
                                   window.content.get_width() / 2) < 2);
        window._endSearch();
        window.activate_action('browse', null);
        JsUnit.assertEquals('Explore Nearby Places', title.label);
        window._endSearch();

        placeStore.addPlace(place);
        placeStore.getPlaceItem(place).isFavorite = true;
        window.activate_action('show-favorites', null);
        await settled();
        JsUnit.assertEquals('Starred Places', title.label);
        // not twice
        const row = window._searchBar.popover._suggestionsListBox
                          .get_row_at_index(0);

        JsUnit.assertNull(row.get_header());
        window._searchBar.popover.showSuggestions();
        JsUnit.assertEquals('Search', title.label);
        window._endSearch();
        placeStore._removeIf(() => true);
    },

    async searchKeepsPlace() {
        const place = newPlace();

        mapView.showPlace(place);
        await settled();
        window._sheetBar._searchButton.emit('clicked');
        await settled();
        JsUnit.assertFalse('bar', sheet.reveal_bottom_bar);
        JsUnit.assertTrue('focus', isFocused(window._searchBar));

        pressKey(window._searchBar, Gdk.KEY_Escape);
        await settled();
        JsUnit.assertTrue('bar is back', sheet.reveal_bottom_bar);
        JsUnit.assertEquals(place, application.selected_place);
    },

    async searchKeepsRoute() {
        showRoute();
        await settled();
        window.activate_action('find', null);
        await settled();
        JsUnit.assertFalse('sheet', sheet.open);
        JsUnit.assertFalse('bar', sheet.reveal_bottom_bar);
        window._endSearch();
        await settled();
        JsUnit.assertTrue('route', mapView.routeShowing);
        JsUnit.assertTrue('bar is back', sheet.reveal_bottom_bar);
    }
};

await run(tests);
