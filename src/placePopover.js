/* -*- Mode: JS2; indent-tabs-mode: nil; js2-basic-offset: 4 -*- */
/* vim: set et ts=4 sw=4: */
/*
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
 * Author: Jonas Danielsson <jonas@threetimestwo.org>
 */

import gettext from 'gettext';

import Geocode from 'gi://GeocodeGlib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {Application} from './application.js';
import {Overpass} from './overpass.js';
import {PlaceListRow} from './placeListRow.js';
import {PlaceStoreItem} from './placeStore.js';
import * as PoiCategories from './poiCategories.js';
import {PoiCategoryGobackRow} from './poiCategoryGobackRow.js';
import {PoiCategoryRow} from './poiCategoryRow.js';
import {SearchPopover} from './searchPopover.js';

const _ = gettext.gettext;

// how many of the places viewed last are suggested
const MAX_RECENT = 8;

export class PlacePopover extends SearchPopover {

    constructor({maxChars, hasPoiBrowser = false, ...params}) {
        super(params);

        this._sheet = null;
        this._maxChars = maxChars;
        this._onlyFavorites = false;
        this._stack.connect('notify::visible-child', () => this.notify('title'));

        this.list.connect('row-activated', (list, row) => {
            if (row)
                this.emit('selected', row.place);
        });

        if (hasPoiBrowser) {
            this._overpass = new Overpass();
            this._createPoiCategories();
            this._initSuggestions();
        }

        // This silents warning at Maps exit about this widget being
        // visible but not mapped.
        this.connect('unmap', (popover) => popover.hide());
    }

    get isShowingPoiBrowser() {
        return this._stack.visible_child === this._poiMainCategories ||
               this._stack.visible_child === this._poiSubCategories;
    }

    get isShowingSuggestions() {
        return this._stack.visible_child === this._suggestions ||
               this._stack.visible_child === this._noFavorites;
    }

    // what a sheet with the content is about
    get title() {
        if (this.isShowingPoiBrowser)
            return _("Explore Nearby Places");

        return this.isShowingSuggestions && this._onlyFavorites ?
               _("Starred Places") : _("Search");
    }

    _initSuggestions() {
        const list = this._suggestionsListBox;

        list.connect('row-activated', (_list, row) => {
            if (row === this._exploreRow) {
                this._entry.grab_focus();
                this.showPoiMainCategories();
            } else {
                this.emit('selected', row.place);
            }
        });
        list.set_header_func((row, before) => {
            row.set_header(row.heading && row.heading !== before?.heading ?
                           new Gtk.Label({ label: row.heading,
                                           xalign: 0,
                                           css_classes: ['heading'] }) :
                           null);
        });
    }

    /**
     * Show the favorites, and the places viewed last unless they are not
     * wanted.
     * @param {object} params
     * @param {boolean} params.onlyFavorites opened with a button. The entry
     *                  does not get the focus, there is nothing to type
     */
    showSuggestions({ onlyFavorites = false } = {}) {
        const {placeStore} = Application;
        const list = this._suggestionsListBox;
        const append = (heading, places) => places.forEach(place => {
            const row = new PlaceListRow({ place, showSecondaryIcon: false });

            row.heading = heading;
            list.append(row);
        });

        list.remove_all();
        this._exploreRow = null;
        // the title says it already
        append(onlyFavorites ? null : _("Starred Places"),
               placeStore.getFavorites());
        if (!onlyFavorites) {
            append(_("Recent"), placeStore.getRecent(MAX_RECENT));
            if (this._entry.canExplore) {
                this._exploreRow =
                    new PoiCategoryRow({ label: _("Explore Nearby Places"),
                                         iconName: 'explore2-large-symbolic' });
                list.append(this._exploreRow);
            }
        }

        this._onlyFavorites = onlyFavorites;
        this.notify('title');

        const isEmpty = list.get_row_at_index(0) === null;

        if (isEmpty && !onlyFavorites) {
            this.popdown();
            return;
        }

        this._stack.visible_child = isEmpty ? this._noFavorites :
                                              this._suggestions;
        this._suggestions.vadjustment.value = 0;
        this._limitHeight();
        if (onlyFavorites) {
            this._sheet.open = true;
            list.get_row_at_index(0)?.grab_focus();
        } else if (!this.isShowing) {
            this._showPopover();
        }
    }

    // whether the results are in a sheet, see below
    get isSheet() {
        return this._sheet !== null;
    }

    _updateDistances() {
        let viewport = this._entry.mapView.map.viewport;
        let location = new Geocode.Location({ latitude:  viewport.latitude,
                                              longitude: viewport.longitude,
                                              accuracy:  0 });

        for (let row of this.list) {
            row.setDistanceFrom(location);
        }
    }

    _createPoiCategories() {
        let categoryStructure = PoiCategories.getCategoryStructure();

        for (let mainCategory of categoryStructure) {
            let row = new PoiCategoryRow({ label:    mainCategory.label,
                                           iconName: mainCategory.icon ??
                                                     'map-marker-symbolic' });

            this._poiMainCategoriesListBox.insert(row, -1);
            row.mainCategory = mainCategory;
        }

        this._poiMainCategoriesListBox.connect('row-activated', (list, row) => {
            let subcategoryListBox =
                this._createSubcategoryListBox(row.mainCategory, row);

            this._subcategoryListBox = subcategoryListBox;
            this._poiSubCategories.child = subcategoryListBox;
            this._stack.set_visible_child_full('poiSubCategories',
                                               Gtk.StackTransitionType.SLIDE_LEFT);
            // unselect current main category
            this._poiMainCategoriesListBox.unselect_all();

            // grab focus on entry to enable continued keyboard navigation
            this._entry.grab_focus();
        });
    }

    _createSubcategoryListBox(mainCategory, row) {
        let listBox = new Gtk.ListBox();

        // insert "go back" row
        let goBackRow = new PoiCategoryGobackRow();

        listBox.insert(goBackRow, -1);

        for (let subcategory of mainCategory.subcategories) {
            let row = new PoiCategoryRow({ label:    subcategory.label,
                                           iconName: subcategory.icon ??
                                                     'map-marker-symbolic' });

            listBox.insert(row, -1);
        }

        listBox.connect('row-activated', (list, row) => {
            // grab focus on entry to enable continued keyboard navigation
            this._entry.grab_focus();

            if (row === goBackRow) {
                // slide back to main
                this._stack.set_visible_child_full('poiMainCategories',
                                                   Gtk.StackTransitionType.SLIDE_RIGHT);

                // unselect, so the "go back" row is not highlighted when going back
                listBox.unselect_all();

                return;
            }

            // the index of the selected category, subtract one for the "go back"
            let index = row.get_index() - 1;
            let selectedCategory = mainCategory.subcategories[index];
            this.showSpinner(Gtk.StackTransitionType.SLIDE_LEFT);
            this._performPoiSearch(selectedCategory);
        });

        return listBox;
    }

    _performPoiSearch(category) {
        let viewport = this._entry.mapView.map.viewport;

        this._poiSearchCancellable = new Gio.Cancellable();
        this._overpass.searchPois(viewport.latitude, viewport.longitude,
                                  category, this._poiSearchCancellable,
                                  (results) => {
            this._poiSearchCancellable = null;

            if (!results) {
                this.showError();
            } else if (results.length === 0) {
                this.showNoResult();
            } else {
                this.updateResult(results, '');
                this._updateDistances();
                this.showResult();
                this._entry.grab_focus();
            }
        });
    }

    _showPopover() {
        this._limitHeight();

        if (!this._sheet) {
            let {x, y, width, height} = this.get_parent().get_allocation();

            // Magic number to make the alignment pixel perfect.
            this.width_request = width + 20;
        }

        this.popup();
    }

    // the lists scroll instead of getting higher than the map
    _limitHeight() {
        // a sheet has a height of its own
        const height = this._sheet ? -1 : this._entry?.mapView?.get_height();

        if (!height)
            return;

        for (const scrolledWindow of [this._scrolledWindow,
                                      this._suggestions,
                                      this._mainCategoriesScrolledWindow,
                                      this._poiSubCategories]) {
            scrolledWindow.max_content_height = height;
        }
    }

    /* show the content as the body of this sheet, or in the popover if it is null.
     * The sheet is used just like the popover: the entry keeps the focus
     */
    set sheet(sheet) {
        if (this._sheet === sheet)
            return;

        this.popdown();

        if (this._sheet)
            this._sheet.body = null;
        else
            this.child = null;

        this._sheet = sheet;
        this._limitHeight();

        if (sheet)
            sheet.body = this._stack;
        else
            this.child = this._stack;
    }

    // whether the content is shown, wherever it is
    get isShowing() {
        return this._sheet ? this._sheet.open : this.visible;
    }

    popup() {
        if (this._sheet) {
            this._sheet.open = true;
            // opening it can move the focus
            if (!this._entry.has_focus && !this._entry.get_focus_child())
                this._entry.grab_focus();
        } else {
            super.popup();
        }
    }

    popdown() {
        if (this._sheet)
            this._sheet.open = false;
        else
            super.popdown();
    }

    handleArrowKey(direction) {
        let listBox = this._getCurrentListBox();
        let row = listBox.get_selected_row();
        let idx;

        let length = 0;

        // not the headers
        while (listBox.get_row_at_index(length))
            length++;

        if (!row)
            idx = (direction === 1) ? 0 : length - 1;
        else
            idx = row.get_index() + direction;

        let inBounds = 0 <= idx && idx < length;

        if (inBounds)
            this.selectRow(listBox, listBox.get_row_at_index(idx));
        else
            listBox.unselect_all();
    }

    handleActivate() {
        // if the popover is visible and we have a selected item, activate it
        let listBox = this._getCurrentListBox();
        let row = listBox.get_selected_row();

        if (this.isShowing && row)
            row.activate();
    }

    _getCurrentListBox() {
        if (this._stack.visible_child === this._poiMainCategories)
            return this._poiMainCategoriesListBox;
        else if (this._stack.visible_child === this._poiSubCategories)
            return this._subcategoryListBox;
        else if (this._stack.visible_child === this._suggestions)
            return this._suggestionsListBox;
        else
            return this.list;
    }

    showPoiMainCategories() {
        let firstRow = this._poiMainCategoriesListBox.get_row_at_index(0);

        if (this._poiSearchCancellable &&
            !this._poiSearchCancellable.is_cancelled()) {
            this._poiSearchCancellable.cancel();
            this._poiSearchCancellable = null;
        }

        this._stack.visible_child = this._poiMainCategories;
        this._poiMainCategoriesListBox.select_row(firstRow);

        if (!this.isShowing)
            this._showPopover();
    }

    showSpinner(transitionType = Gtk.StackTransitionType.CROSSFADE) {
        this._stack.set_visible_child_full('spinner', transitionType);

        if (!this.isShowing)
            this._showPopover();

        this._numResults = 0;
    }

    showResult() {
        this._stack.visible_child = this._scrolledWindow;

        this._limitHeight();

        let row = this.list.get_row_at_index(0);
        if (row)
            this.list.select_row(row);

        if (!this.isShowing)
            this._showPopover();
    }

    showNoResult() {
        this._stack.visible_child = this._noResultsLabel;
        this._numResults = 0;
    }

    showError() {
        this._stack.visible_child = this._errorLabel;
        this._numResults = 0;
    }

    updateResult(places, searchString) {
        let i = 0;

        places.forEach((p) => {
            let row = this.list.get_row_at_index(i);

            // update existing row, if there is one, otherwise create new
            if (row)
                row.update(p, searchString);
            else
                this._addRow(p, searchString);

            i++;
        });

        this._numResults = i;

        // remove remaining rows
        let row = this.list.get_row_at_index(i);

        while (row) {
            this.list.remove(row);
            row = this.list.get_row_at_index(i);
        }
    }

    /* Selects given row and ensures that it is visible. */
    selectRow(listBox, row) {
        listBox.select_row(row);
        let adjustment = listBox.get_adjustment();
        if (adjustment) {
            let allocation = row.get_allocation();
            adjustment.clamp_page(allocation.y, allocation.y + allocation.height);
        }
    }

    /**
     * @param {Place} placeItem
     * @param {string} searchString
     */
    _addRow(place, searchString) {
        let row = new PlaceListRow({ place,
                                     searchString: searchString,
                                     sizeGroup:    this._distanceLabelSizeGroup,
                                     can_focus:    true });
        this.list.insert(row, -1);
    }
}

GObject.registerClass({
    Properties: {
        'title': GObject.ParamSpec.string('title', '', '',
                                          GObject.ParamFlags.READABLE, '')
    },
    Signals : {
        'selected' : { param_types: [ GObject.TYPE_OBJECT ] }
    },
    Template: 'resource:///org/gnome/Maps/ui/place-popover.ui',
    Children: [ 'list' ],
    InternalChildren: [ 'scrolledWindow',
                        'stack',
                        'suggestions',
                        'suggestionsListBox',
                        'noFavorites',
                        'spinner',
                        'noResultsLabel',
                        'errorLabel',
                        'poiMainCategories',
                        'mainCategoriesScrolledWindow',
                        'poiMainCategoriesListBox',
                        'poiSubCategories',
                        'distanceLabelSizeGroup' ],
}, PlacePopover);
