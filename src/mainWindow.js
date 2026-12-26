/* -*- Mode: JS2; indent-tabs-mode: nil; js2-basic-offset: 4 -*- */
/* vim: set et ts=4 sw=4: */
/*
 * Copyright (c) 2011, 2012, 2013 Red Hat, Inc.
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
 * Author: Cosimo Cecchi <cosimoc@redhat.com>
 *         Zeeshan Ali (Khattak) <zeeshanak@gnome.org>
 */

import gettext from 'gettext';

import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import Adw from 'gi://Adw';
import Shumate from 'gi://Shumate';

import {Application} from './application.js';
import {AuxillaryView} from './auxillaryView.js';
import {DeletedItems} from './deletedItems.js';
import './detentSheet.js';
import {ExportViewDialog} from './exportViewDialog.js';
import * as Geoclue from './geoclue.js';
import * as GeocodeFactory from './geocode.js';
import {HeaderBarLeft, HeaderBarRight} from './headerBar.js';
import {MapView} from './mapView.js';
import {setMenuSheet} from './menuSheet.js';
import './navigationBanner.js';
import './navigationBar.js';
import {NavigationMode} from './navigationMode.js';
import {PrintOperation} from './printOperation.js';
import {SearchBar} from './searchBar.js';
import {ShapeLayer} from './shapeLayer.js';
import './sheetBar.js';
import {Speech} from './speech.js';
import * as Utils from './utils.js';
import {RouteQuery} from './routeQuery.js';
import {ZoomAndRotateControls} from './zoomAndRotateControls.js';
import {PreferencesDownloads} from './preferencesDownloads.js';
import {PreferencesDialog} from './preferences.js';

const _ = gettext.gettext;

const _CONFIGURE_ID_TIMEOUT = 100; // msecs
const _PLACE_ENTRY_MARGIN = 36;
const _PLACE_ENTRY_LOW_MARGIN = 6;
// what to do next beside the map, in sp and at most in px
const _NAVIGATION_WIDTH = 320;
const _NAVIGATION_MAX_WIDTH = 420;

// space around the buttons on the map
// the least that libadwaita gives a toast with a button, and its margin in that
const _TOAST_WIDTH = 450;
const _TOAST_MARGIN = 12;
const _CONTROLS_MARGIN = 18;

/* the results of a search take this part of the window at half height, also
 * above an on-screen keyboard
 */
const _RESULTS_FRACTION = 0.5;

export class MainWindow extends Adw.ApplicationWindow {

    get mapView() {
        return this._mapView;
    }

    get searchBar() {
        return this._searchBar;
    }

    get auxillaryView() {
        return this._auxillaryView;
    }

    constructor(params) {
        super(params);

        this._configureId = 0;

        this._mapView = new MapView({ mainWindow: this,
                                      hexpand: true,
                                      vexpand: true });

        /* couldn't get the CSS styling to apply to the licemse widget
         * when defining it in the .ui defintion
         */
        this._license = new Shumate.License({ halign: Gtk.Align.END,
                                              valign: Gtk.Align.START });
        this._licenseRevealer.child = this._license;

        // init license for the initial map source
        this._license.append_map_source(this._mapView.mapSource);
        this._revealLicense();
        this._mapOverlay.child = this._mapView;

        this._controls = new ZoomAndRotateControls({ mapView: this._mapView });
        this._mapOverlay.add_overlay(this._controls);

        this._mapView.gotoUserLocation(false);

        this._auxillaryView = this._createAuxillaryView();

        if (pkg.name.endsWith('.Devel'))
            this.get_style_context().add_class('devel');

        this._initActions();
        this._initHeaderbar();
        this._initSignals();
        this._initSheet();
        this._initNavigation();
        this._restoreWindowGeometry();
        this._initDND();

        this._auxillaryViewContainer.child = this._auxillaryView;

        /* for some reason, setting the title of the window through the .ui
         * template does not work anymore (maybe has something to do with
         * setting a custom title on the headerbar). Setting it programmatically
         * here works though. And yields a proper label in the gnome-shell
         * overview.
         */
        this.title = _("Maps");

        this._breakpoint.connect('apply', () => this._onBreakpointApplied());
        this._breakpoint.connect('unapply', () => this._onBreakpointUnapplied());
        this._lowBreakpoint.connect('apply', () => this._onLowChanged(true));
        this._lowBreakpoint.connect('unapply', () => this._onLowChanged(false));

        this._mapView.bind_property('routeShowing', this._printRouteButton,
                                    'visible', GObject.BindingFlags.DEFAULT);

        /* Wait for the map view to be loaded, then check for updates
           to offline maps */
        const mapLoadedId = this.mapView.connect('map-loaded', () => {
            Application.downloads.processQueue();
            this.mapView.disconnect(mapLoadedId);
        });
    }

    // what a toast can bring back
    get deletedItems() {
        this._deletedItems ??=
            new DeletedItems({ widget:   this,
                               getWidth: () => this._getToastPlace().width,
                               addToast: toast => this.addToast(toast) });

        return this._deletedItems;
    }

    showToast(message) {
        this.addToast(new Adw.Toast({ title: message }));
    }

    _toggleNavigation() {
        const navigator = Application.navigator;

        if (navigator.active) {
            navigator.stop();
            return;
        }

        const route = Application.routingDelegator.route;
        const transportation = Application.routeQuery.transportation;

        if (!route.turnPoints || route.turnPoints.length === 0 ||
            !Application.routeQuery.isValid()) {
            /* In case user presses short cut for navigation, gentle abort */
            this.showToast(_("No route to navigate, plan a route first"));
            return;
        }

        if (transportation === RouteQuery.Transportation.TRANSIT) {
            /* We can only handle Pedestrian, Bike and Car */
            this.showToast(_("Navigation is not available for transit routes"));
            return;
        }

        Utils.debug('GeoClue check');
        if (Application.geoclue.state !== Geoclue.State.ON) {
            Application.geoclue.start(() => {
                switch(Application.geoclue.state) {
                case Geoclue.State.FAILED:
                    Utils.debug('Failed');
                    this.showToast(_("Failed to connect to location service"));
                    break;

                case Geoclue.State.DENIED:
                    Utils.debug('Denied');
                    let locationServiceToast =
                        new Adw.Toast({ title: _("Turn on location services"),
                                        button_label: _("Location Settings") });

                    locationServiceToast.connect('button-clicked', () => {
                        let privacyInfo =
                            Gio.DesktopAppInfo.new('gnome-privacy-panel.desktop');

                        try {
                            let display = Gdk.Display.get_default();

                            privacyInfo.launch([], display.get_app_launch_context());
                        } catch(e) {
                            Utils.debug('launching privacy panel failed: ' + e);
                        }
                    });

                    this.addToast(locationServiceToast);
                    break;

                default:
                    Utils.debug('Started');
                    this._toggleNavigation();
                    break;
                }
            });
            return;
        }
        navigator.start();
    }

    _initNavigation() {
        const navigator = Application.navigator;

        this._navigationBanner.connectNavigator(navigator);
        this._navigationBar.connectNavigator(navigator);
        this._speech = new Speech();
        this._speech.connectNavigator(navigator);
        this._navigationMode = new NavigationMode({ navigator,
                                                    mapView: this._mapView,
                                                    window:  this });

        const update = () => this._updateNavigation();

        navigator.connect('started', () => {
            this._endSearch();
            this._bottomSheet.open = false;
            update();
        });
        navigator.connect('stopped', update);
        navigator.connect('finished', () =>
            this.showToast(_("You have arrived at your destination")));
        this._navigationMode.connect('notify::following', update);
        this._centerButton.connect('clicked',
                                   () => this._navigationMode.center());
    }

    // the navigation replaces what is below the map on a narrow window
    _updateNavigation() {
        const {active} = Application.navigator;

        this._placeNavigation(this.has_css_class('low'));
        this._navigationBanner.visible = active;
        this._navigationBar.visible = active;
        this._searchRow.visible = !active;
        this._actionBar.visible = !active;
        this._updateLowNavigation();
        this._centerRevealer.reveal_child = active &&
                                            !this._navigationMode.following;
        this._updateSheetBar();
    }

    addToast(toast) {
        this._overlay.add_toast(toast);
        this._placeToasts();
    }

    // where a toast covers none of the buttons on the map
    _getToastPlace() {
        const width = this._overlay.get_width();
        const reach = this._controls.getReach(this._overlay);
        const between = width + 2 * _TOAST_MARGIN - 2 * reach;

        // above them, and with them above the sheet
        if (this.application.adaptive_mode) {
            const [ok, bounds] = this._mapView.compute_bounds(this._overlay);
            const [, controlsHeight] =
                this._controls.measure(Gtk.Orientation.VERTICAL, -1);

            // that height has the margin already
            return { width, end: 0,
                     bottom: !ok ? 0 : this._overlay.get_height() -
                                       bounds.origin.y - bounds.size.height +
                                       controlsHeight };
        }

        // in the middle of the window, or of what is beside them
        return between >= _TOAST_WIDTH ?
               { width: between, end: 0, bottom: 0 } :
               { width: width - reach, end: reach, bottom: 0 };
    }

    _placeToasts() {
        const {bottom, end} = this._getToastPlace();

        Utils.setToastMargins(this._overlay, bottom, end);
    }

    _createSearchBar() {
        let searchBar = new SearchBar({ mapView: this._mapView,
                                        margin_start: _PLACE_ENTRY_MARGIN,
                                        margin_end: _PLACE_ENTRY_MARGIN });
        searchBar.connect('notify::place', () => {
            if (searchBar.place) {
                this._mapView.showPlace(searchBar.place);
            }
        });

        let popover = searchBar.popover;
        popover.connect('selected', () => this._mapView.map.grab_focus());

        this._buttonPressGesture = new Gtk.GestureSingle();
        this._mapView.map.add_controller(this._buttonPressGesture);
        this._buttonPressGesture.connect('begin', () => this._endSearch());

        const keyController =
            new Gtk.EventControllerKey({ propagation_phase:
                                         Gtk.PropagationPhase.CAPTURE });

        keyController.connect('key-pressed', (controller, keyval) =>
                              this._onSearchKeyPressed(keyval));
        searchBar.add_controller(keyController);

        return searchBar;
    }

    _createAuxillaryView() {
        const auxillaryView = new AuxillaryView({ mapView: this._mapView });

        Application.routeQuery.connect('notify', () => this._onRouteQueryNotify());
        Application.application.connect('notify::selected-place',
                                        () => this._onSelectedPlace());

        this._backButton.connect('clicked',
                                 () => this._onBackButtonClicked());
        auxillaryView.stack.connect('notify::visible-child-name', () => {
            // hide the print button when the route view isn't showing
            if (auxillaryView.stack.visible_child_name === 'routeView')
                this._printRouteButton.visible = this._mapView.routeShowing;
            else
                this._printRouteButton.visible = false;
        });


        return auxillaryView;
    }

    _onRouteQueryNotify() {
        const query = Application.routeQuery;

        // reveal route planner if there are now filled points
        if (query.filledPoints.length > 0)
            this._showRouting();
    }

    _onSelectedPlace() {
        const place = Application.application.selected_place;

        if (place)
            this.showPlace(place, Gtk.StackTransitionType.CROSSFADE);
    }

    _initDND() {
        this._dropTarget = Gtk.DropTarget.new(Gio.File, Gdk.DragAction.COPY);
        this.add_controller(this._dropTarget);

        this._dropTarget.connect('drop', (target, value, x, y, data) => {
            let list = new Gio.ListStore(Gio.File.Gtype);

            list.insert(0, value);

            return this._mapView.openShapeLayers(list);
        });
    }

    _revealLicense() {
        this._licenseRevealer.reveal_child = true;

        if (this._licenseRevealerTimeoutId)
            GLib.source_remove(this._licenseRevealerTimeoutId);

        this._licenseRevealerTimeoutId = GLib.timeout_add(null, 10000, () => {
            this._licenseRevealer.reveal_child = false;
            this._licenseRevealerTimeoutId = 0;

            return false;
        });
    }

    _setMapType(mapType) {
        const mapSource = this._mapView.mapSource;

        // remove previous map source from license
        if (mapSource)
            this._license.remove_map_source(mapSource);

        this._mapView.setMapType(mapType);

        // set license for new map source
        this._license.append_map_source(this._mapView.mapSource);
        this._revealLicense();
    }

    _initActions() {
        let actions = {
            'about': {
                onActivate: () => this._onAboutActivate()
            },
            'map-type-menu': {
                state: ['b', false],
                onActivate: () => this._onMapTypeMenuActivate()
            },
            'goto-user-location': {
                accels: ['<Primary>L'],
                onActivate: () => this._onGotoUserLocationActivate()
            },
            'show-map-center': {
                onActivate: () => this._mapView.showPlaceInTheMiddle()
            },
            'goto-antipode-location': {
                accels: ['<Primary>I'],
                onActivate: () => this._mapView.gotoAntipode()
            },
            'show-routing': {
                accels: ['<Primary>D'],
                onActivate: () => this._openRoutePlanner()
            },
            'toggle-navigation': {
                accels: ['<Primary>N'],
                onActivate: () => this._toggleNavigation()
            },
            'zoom-in': {
                accels: ['<Primary>plus', 'KP_Add', '<Primary>KP_Add', '<Primary>equal'],
                onActivate: () => this._navigationMode.zoomTo(this._mapView.zoomIn())
            },
            'zoom-out': {
                accels: ['<Primary>minus', 'KP_Subtract', '<Primary>KP_Subtract'],
                onActivate:  () => this._navigationMode.zoomTo(this._mapView.zoomOut())
            },
            'rotate-clockwise': {
                accels: ['<Alt>Right'],
                onActivate: () => this._rotateMap(Math.PI / 32)
            },
            'rotate-counter-clockwise': {
                accels: ['<Alt>Left'],
                onActivate: () => this._rotateMap(-Math.PI / 32)
            },
            'reset-rotation': {
                accels: ['<Alt>Up'],
                onActivate: () => { this._mapView.map.viewport.rotation = 0.0; }
            },
            'speak-instructions': {
                paramType: 'b',
                setting: 'speak-instructions'
            },
            'show-scale': {
                accels: ['<Shift><Primary>S'],
                paramType: 'b',
                setting: 'show-scale'
            },
            'find': {
                accels: ['<Primary>F'],
                onActivate: () => this._onFindActivate()
            },
            'browse': {
                accels: ['<Shift><Primary>F'],
                onActivate: () => this._onBrowseActivate()
            },
            'show-search-results': {
                accels: ['<Primary>R'],
                onActivate: () => this._onShowSearchResultsActivate()
            },
            'show-favorites': {
                onActivate: () => this._onShowFavoritesActivate()
            },
            'print-route': {
                accels: ['<Primary>P'],
                onActivate: () => this._printRouteActivate()
            },
            'open-shape-layer': {
                accels: ['<Primary>O'],
                onActivate: () => this._onOpenShapeLayer()
            },
            'export-as-image': {
                onActivate: () => this._onExportActivated()
            },
            'show-preferences': {
                accels: ['<Primary>comma'],
                onActivate: () => this._showPreferences(),
            },
            'set-measurement-system': {
                setting: 'measurement-system'
            },
            'show-location-marker': {
                accels: ['<Shift><Primary>L'],
                paramType: 'b',
                setting: 'show-location-marker'
            }
        };

        Utils.addActions(this, actions, Application.settings);
        // a wide window has the context menu of the map
        this.lookup_action('show-map-center').enabled = false;
    }

    _initSignals() {
        this.connect('close-request', () => this._quit());
        this.connect('notify::default-width', () => this._onSizeChanged());
        this.connect('notify::default-height', () => this._onSizeChanged());
        this.connect('notify::maximized', () => this._onMaximizedChanged());
        this.connect('notify::is-active', () => this._onIsActiveChanged());

        let viewport = this._mapView.map.viewport;

        viewport.connect('notify::zoom-level',
                         this._updateZoomButtonsSensitivity.bind(this));
        viewport.connect('notify::max-zoom-level',
                         this._updateZoomButtonsSensitivity.bind(this));
        viewport.connect('notify::min-zoom-level',
                         this._updateZoomButtonsSensitivity.bind(this));

        this._updateZoomButtonsSensitivity();

        /* reset the auxillary view to show the routing view
         * so that routing is shown next time if a gesture is used to bring
         * it back
         */
        this.splitView.connect('notify::show-sidebar', () => {
            if (this.application.adaptive_mode)
                return;

            if (this.splitView.show_sidebar) {
                // focus routing start entry if the aux showing route planner
                if (this._auxillaryView.stack.visible_chile_name === 'routeView')
                    this._auxillaryView.focusStartEntry();
            } else if (!this._sidebarAway) {
                this._onAuxillaryClosed();
            }
        });
        this._bottomSheet.connect('notify::open', () => {
            this._updateCoveredHeight();

            if (!this.application.adaptive_mode)
                return;

            if (this._bottomSheet.open) {
                this._auxillaryView.scrollToStart();
                // focus routing start entry if the aux showing route planner
                if (this._auxillaryView.stack.visible_chile_name === 'routeView')
                    this._auxillaryView.focusStartEntry();
            } else {
                // the bar at the bottom keeps the place or the route
                if (this._bottomSheet.reveal_bottom_bar)
                    this._mapView.map.grab_focus();
                else
                    this._onAuxillaryClosed();
            }
        });

        this._closeSidebarButton.connect('clicked',
                                         () => this.closeAuxillary());

        this._splitViewKeyPressed = new Gtk.EventControllerKey();
        this.splitView.sidebar.add_controller(this._splitViewKeyPressed);
        this._splitViewKeyPressed.connect('key-pressed', (controller, kv, kc) => {
            if (kv === Gdk.KEY_Escape) {
                Application.application.mainWindow.splitView.show_sidebar = false;
                this._mapView.grab_focus();

                return true;
            }

            return false;
        });
    }

    _initSheet() {
        this._bottomMenuButton.menu_model = this._createNarrowMenu();
        setMenuSheet(this._bottomMenuButton, {
            getTitle: () => _("Main Menu") });
        this._sheetBar.connect('cleared', () => this._onSheetBarDismissed());
        this._bottomSheet.connect('dismissed',
                                  () => this._onSheetBarDismissed());
        this._sheetBar.connect('search', () => this._onFindActivate());
        this._sheetBar.connect('back', () => this._onBackButtonClicked());
        this._sheetBar.sheet = this._bottomSheet;
        this._resultsHandle.sheet = this._resultsSheet;
        this._searchBar.popover.bind_property('title', this._resultsTitle,
                                              'label',
                                              GObject.BindingFlags.SYNC_CREATE);
        this._auxillaryView.stack.connect('notify::visible-child-name',
                                          () => this._updateSheetBar());
        this._mapView.connect('notify::routeShowing',
                              () => this._updateSheetBar());

        this._bottomSheet.connect('notify::sheet-height',
                                  () => this._updateCoveredHeight());
        this.connect('realize', () => {
            const surface = this.get_surface();
            // follows the on-screen keyboard, too
            const update = () => {
                this._resultsSheet.half_limit =
                    surface.height * _RESULTS_FRACTION;
            };

            surface.connect('notify::height', update);
            update();
        });

        // without the focus in the entry
        const resultsController = new Gtk.EventControllerKey();

        resultsController.connect('key-pressed', (_controller, keyval) => {
            if (keyval !== Gdk.KEY_Escape || !this._searchBar.popover.isShowing)
                return false;

            this._endSearch();
            this._mapView.map.grab_focus();

            return true;
        });
        this._resultsSheet.add_controller(resultsController);

        const keyController = new Gtk.EventControllerKey();

        keyController.connect('key-pressed', (controller, keyval) => {
            if (keyval !== Gdk.KEY_Escape)
                return false;

            if (this._bottomSheet.open)
                this._bottomSheet.open = false;
            else
                this._onSheetBarDismissed();

            return true;
        });
        this._bottomSheet.header.add_controller(keyController);
    }

    // the main menu without the shortcuts, which nobody can press on a phone
    _createNarrowMenu() {
        const menu = new Gio.Menu();
        const model = this._mainMenuButton.menu_model;

        for (let i = 0; i < model.get_n_items(); i++) {
            const section = new Gio.Menu();
            const items = model.get_item_link(i, Gio.MENU_LINK_SECTION);

            for (let j = 0; j < items.get_n_items(); j++) {
                const action =
                    items.get_item_attribute_value(j, Gio.MENU_ATTRIBUTE_ACTION,
                                                   null);

                if (action?.unpack() !== 'app.shortcuts')
                    section.append_item(Gio.MenuItem.new_from_model(items, j));
            }
            menu.append_section(null, section);
        }

        return menu;
    }

    // show what the sheet is about in the bar that is left when it is closed
    _updateSheetBar() {
        const {route, plan} = Application.routingDelegator;
        const showing = this._auxillaryView.stack.visible_child_name;
        let reveal = true;

        // a route is cleared with its button, it would be lost by accident
        this._bottomSheet.dismissible = showing === 'placeView';
        this._sheetBar.canGoBack = showing !== 'placeView' &&
                                   this._hasBackTarget();
        if (showing === 'placeView') {
            this._sheetBar.showPlace(this._auxillaryView.placeView,
                                     this._mapView);
        } else if (this._mapView.routeShowing) {
            const itinerary = plan.selectedItinerary;

            if (itinerary)
                this._sheetBar.showRoute(itinerary.prettyPrintDuration(),
                                         itinerary.prettyPrintTimeInterval());
            else
                this._sheetBar.showRoute(Utils.prettyTime(route.time),
                                         Utils.prettyDistance(route.distance), true);
        } else {
            this._sheetBar.showPlanner();
            reveal = false;
        }

        // the search is below the bar
        if (this._searching || Application.navigator.active)
            reveal = false;

        // cover all of them, also with the lower bar of a route
        const [, barsHeight] =
            this._bottomBars.measure(Gtk.Orientation.VERTICAL, -1);

        this._sheetBar.height_request = !reveal ? -1 :
            Math.max(barsHeight - this._sheetBar.margin_top -
                     this._sheetBar.margin_bottom, -1);

        this._bottomSheet.reveal_bottom_bar = reveal;

        // on a narrow window, closing the place goes back to the route
        this._backButton.visible = this._hasBackTarget();
        // a low window has the name of the place next to the close button
        this._sidebarToolbarView.extend_content_to_top_edge =
            this.has_css_class('low') && showing === 'placeView' &&
            !this._backButton.visible;

        // the bar lies over the search and the action bar
        this._bottomBars.can_focus = !reveal;
        this._bottomBars.can_target = !reveal;
        this._bottomBars.update_state([Gtk.AccessibleState.HIDDEN], [reveal]);

        this._updateCoveredHeight();
    }

    /* make the search accessible while there is a place or a route. They are
     * kept, and come back unless another place is chosen
     */
    _startSearch() {
        if (!this.application.adaptive_mode || this._searching)
            return;

        this._bottomSheet.open = false;
        this._searching = true;
        this._updateSheetBar();
    }

    _endSearch() {
        this._searchBar.popover.popdown();

        if (!this._searching)
            return;

        this._searching = false;
        this._updateSheetBar();
    }

    _onSearchKeyPressed(keyval) {
        const {popover} = this._searchBar;

        // the entry closes the results itself. Nobody asked for the suggestions
        if (keyval !== Gdk.KEY_Escape || !this._searching ||
            (popover.isShowing && !popover.isShowingSuggestions))
            return false;

        this._endSearch();
        this._mapView.map.grab_focus();

        return true;
    }

    _onSheetBarDismissed() {
        if (this._auxillaryView.stack.visible_child_name === 'placeView') {
            this._onAuxillaryClosed();
            // its name
            this._searchBar.place = null;
        } else {
            this.clearRoute();
            this._bottomSheet.open = false;
        }
    }

    clearRoute() {
        const {routeQuery, routingDelegator} = Application;
        const hasPlaces = routeQuery.filledPoints.length > 0;
        const state = routingDelegator.saveState();
        const wasOpen = this._bottomSheet.open;

        routeQuery.reset();
        // the route itself, and the stops on its way
        routingDelegator.reset();
        if (!hasPlaces)
            return;

        const item = {
            title:      _("Route cleared"),
            shortTitle: _("Removed"),
            undo:       () => {
                routeQuery.disconnect(changedId);
                routingDelegator.restoreState(state);
                // a route that was only in the bar does not open the sheet
                if (this.application.adaptive_mode && !wasOpen) {
                    this._bottomSheet.open = false;
                    this._mapView.map.grab_focus();
                }
            },
            finish:     () => routeQuery.disconnect(changedId)
        };
        // another route has been started, do not replace that one
        const changedId = routeQuery.connect('notify::points', () => {
            if (routeQuery.filledPoints.length > 0)
                this.deletedItems.drop(item);
        });

        this.deletedItems.add(item);
    }

    // tell the map how much of it is covered, and keep its buttons above that
    _updateCoveredHeight() {
        const sheet = this._bottomSheet;
        const height = sheet.get_height();

        if (!this.application?.adaptive_mode || height === 0) {
            this._mapView.coveredHeight = 0;
            this._setControlsOffset(0);
            return;
        }

        const [ok, bounds] = this._mapView.compute_bounds(sheet);

        if (!ok)
            return;

        // the action bar is below the map
        const below = height - bounds.origin.y - bounds.size.height;
        /* the height the sheet will have, not the one during the animation.
         * There is no map to look at next to a sheet in full height, it stays
         * where it is for when the sheet gets lower again
         */
        const sheetHeight = sheet.half_target_height;

        // the buttons on the map are above the sheet, not over the place
        if (sheetHeight > below) {
            const [, controlsHeight] =
                this._controls.measure(Gtk.Orientation.VERTICAL, -1);

            this._mapView.coveredHeight = sheetHeight - below + controlsHeight -
                                          this._controls.margin_bottom;
        } else {
            this._mapView.coveredHeight = 0;
        }
        this._setControlsOffset(Math.max(0, Math.min(sheet.sheet_height,
                                                     sheet.half_limit) - below));
    }

    _setControlsOffset(offset) {
        this._controls.margin_bottom = _CONTROLS_MARGIN + offset;
        this._mapView.scaleOffset = offset;
        this._placeToasts();
    }

    _onIsActiveChanged() {
        if (this._inactiveId) {
            GLib.source_remove(this._inactiveId);
            this._inactiveId = 0;
        }

        /* reveal the license when the window gets active if it has
         * been inactive for at least 10 s inbetween
         */
        if (this.is_active) {
            if (this._isIdle)
                this._revealLicense();
            this._isIdle = false;
        } else {
            this._inactiveId = GLib.timeout_add(null, 10000, () => {
                this._isIdle = true;
                this._inactiveId = 0;
                return false;
            });
        }
    }

    _updateZoomButtonsSensitivity() {
        let zoomLevel = this._mapView.map.viewport.zoom_level;
        let maxZoomLevel = this._mapView.map.viewport.max_zoom_level;
        let minZoomLevel = this._mapView.map.viewport.min_zoom_level;
        let zoomInAction = this.lookup_action("zoom-in");
        let zoomOutAction = this.lookup_action("zoom-out");

        if (zoomLevel >= maxZoomLevel)
            zoomInAction.set_enabled(false);
        else
            zoomInAction.set_enabled(true);

        if (zoomLevel <= minZoomLevel)
            zoomOutAction.set_enabled(false);
        else
            zoomOutAction.set_enabled(true);
    }

    _updateLocationSensitivity() {
        let sensitive = Application.geoclue.state !== Geoclue.State.INITIAL;

        this.lookup_action("goto-user-location").set_enabled(sensitive);
    }

    _initHeaderbar() {
        this._headerBarLeft = new HeaderBarLeft({ mapView: this._mapView });
        this._headerBar.pack_start(this._headerBarLeft);

        this._headerBarRight = new HeaderBarRight({ mapView: this._mapView });
        this._headerBar.pack_end(this._headerBarRight);

        this._searchBar = this._createSearchBar();
        this._headerBar.title_widget = this._searchBar;
        this.get_settings().connect('notify::gtk-decoration-layout',
                                    () => this._updateHeaderBar());

        Application.geoclue.connect('notify::state',
                                    this._updateLocationSensitivity.bind(this));

        // action bar, for when the window is too narrow for the full headerbar
        this._actionBarLeft =  new HeaderBarLeft({ mapView: this._mapView });
        this._actionBar.pack_start(this._actionBarLeft);

        this._actionBarRight = new HeaderBarRight({ mapView: this._mapView });
        this._actionBarRight.useFavoritesSheet();
        this._actionBar.pack_end(this._actionBarRight);
    }

    _onBreakpointApplied() {
        this.application.adaptive_mode = true;
        // a place starts small, so that the map is what is seen first
        this._bottomSheet.open =
            this.splitView.show_sidebar && !Application.navigator.active &&
            this._auxillaryView.stack.visible_child_name !== 'placeView';
        this._updateSheetBar();
        this._headerBarLeft.hide();
        this._headerBarRight.hide();
        this._searchBar.set_margin_start(0);
        this._searchBar.set_margin_end(0);
        // the search is in reach of the thumb, its results open above it
        this._headerBar.title_widget = null;
        this._searchRow.prepend(this._searchBar);
        this._searchBar.popover.sheet = this._resultsSheet;
        this._auxillaryView.routeView.resultsBelow = true;
        this._auxillaryView.routeView.scrollsAsOne = true;
        this._updateHeaderBar();
        this.lookup_action('show-map-center').enabled = true;
        this.add_css_class('narrow');
        // the header bars in here and in every dialog, with Priel
        this.add_css_class('priel-touch');
    }

    // following a route on a phone on its side
    _isLowNavigation() {
        return Application.navigator.active && this.has_css_class('low');
    }

    /* The planner and the search would leave a map of a few lines then. They
     * are back at the end, or once there is more room.
     */
    _updateLowNavigation() {
        const low = this._isLowNavigation();

        this.splitView.enable_show_gesture = !low;
        if (low && this.splitView.show_sidebar) {
            this._sidebarAway = true;
            /* this hides it, too. It lies over the map meanwhile, there is no
             * room for it beside what to do next
             */
            this.splitView.collapsed = true;
        } else if (!low && this._sidebarAway) {
            this.splitView.collapsed = false;
            this._sidebarAway = false;
        }
        this._updateHeaderBar();
    }

    /* what to do next is beside the map on a phone on its side, above it
     * otherwise
     */
    _placeNavigation(beside) {
        const layout = this._grid.layout_manager;
        const banner = layout.get_layout_child(this._navigationBanner);
        const map = layout.get_layout_child(this._resultsSheet);
        const width = Math.min(_NAVIGATION_MAX_WIDTH, Adw.LengthUnit.to_px(
            Adw.LengthUnit.SP, _NAVIGATION_WIDTH, this.get_settings()));

        banner.row_span = beside ? 3 : 1;
        map.column = beside ? 1 : 0;
        map.row = beside ? 0 : 1;
        map.row_span = beside ? 4 : 1;
        for (const widget of [this._navigationBanner, this._navigationBar]) {
            widget.hexpand = !beside;
            widget.width_request = beside ? width : -1;
            widget.clamp.unit = beside ? Adw.LengthUnit.PX : Adw.LengthUnit.SP;
            widget.clamp.maximum_size = beside ? width - 24 : 600;
        }
    }

    // a wide window as high as a phone on its side has large buttons, too
    _onLowChanged(low) {
        const margin = low ? _PLACE_ENTRY_LOW_MARGIN : _PLACE_ENTRY_MARGIN;

        if (low)
            this.add_css_class('low');
        else
            this.remove_css_class('low');
        this._updateNavigation();

        // the narrow layout has the search somewhere else
        if (this.application.adaptive_mode)
            return;

        this._searchBar.margin_start = margin;
        this._searchBar.margin_end = margin;
        this._auxillaryView.routeView.scrollsAsOne = low;
        this._headerBar.centering_policy =
            low ? Adw.CenteringPolicy.LOOSE : Adw.CenteringPolicy.STRICT;
        this._updateSheetBar();
    }

    // without the search it is only needed for the buttons of the window
    _updateHeaderBar() {
        const layout = this.get_settings().gtk_decoration_layout ?? '';

        this._headerBar.visible = (!this.application.adaptive_mode &&
                                   !this._isLowNavigation()) ||
                                  /close|minimize|maximize/.test(layout);
    }

    _onBreakpointUnapplied() {
        this._endSearch();
        this.application.adaptive_mode = false;
        // the bar of the route is away while navigating
        this.splitView.show_sidebar = this._bottomSheet.open ||
                                      this._bottomSheet.reveal_bottom_bar ||
                                      Application.navigator.active;
        this._updateSheetBar();
        this._headerBarLeft.show();
        this._headerBarRight.show();
        this._searchBar.set_margin_start(_PLACE_ENTRY_MARGIN);
        this._searchBar.set_margin_end(_PLACE_ENTRY_MARGIN);
        this._searchBar.popover.sheet = null;
        this._auxillaryView.routeView.resultsBelow = false;
        this._auxillaryView.routeView.scrollsAsOne =
            this.has_css_class('low');
        this._searchRow.remove(this._searchBar);
        this._headerBar.title_widget = this._searchBar;
        this._updateNavigation();
        this.lookup_action('show-map-center').enabled = false;
        this.remove_css_class('narrow');
        this.remove_css_class('priel-touch');
    }

    _saveWindowGeometry() {
        if (this.maximized)
            return;

        // GLib.Variant.new() can handle arrays just fine
        Application.settings.set('window-size',
                                 [this.default_width, this.default_height]);
    }

    _restoreWindowGeometry() {
        let size = Application.settings.get('window-size');
        if (size.length === 2) {
            let [width, height] = size;
            this.set_default_size(width, height);
        }

        if (Application.settings.get('window-maximized'))
            this.maximize();
    }

    _onSizeChanged() {
        if (this._configureId !== 0) {
            GLib.source_remove(this._configureId);
            this._configureId = 0;
        }

        this._configureId = GLib.timeout_add(null, _CONFIGURE_ID_TIMEOUT, () => {
            this._saveWindowGeometry();
            this._configureId = 0;
            return false;
        });
    }

    _onMaximizedChanged() {
        Application.settings.set('window-maximized', this.maximized);
    }

    _quit() {
        // remove configure event handler if still there
        if (this._configureId !== 0) {
            GLib.source_remove(this._configureId);
            this._configureId = 0;
        }

        this.deletedItems.finish();

        // always save geometry before quitting
        this._saveWindowGeometry();

        return false;
    }

    _onFindActivate() {
        this._startSearch();
        this._searchBar.grab_focus();
        this._searchBar.select_region(0, this._searchBar.text.length);
        this._searchBar.suggest();
    }

    _onBrowseActivate() {
        this._startSearch();
        this._searchBar.browsePois();
    }

    _onShowFavoritesActivate() {
        const {popover} = this._searchBar;

        if (popover.isSheet)
            popover.showSuggestions({ onlyFavorites: true });
    }

    _onShowSearchResultsActivate() {
        if (this._searchBar.popover.numResults > 0) {
            this._startSearch();
            this._searchBar.popover.showResult();
            this._searchBar.grab_focus();
        }
    }

    _onGotoUserLocationActivate() {
        let message;

        if (Application.navigator.active) {
            this._navigationMode.center();
            return;
        }

        if (Application.geoclue.state === Geoclue.State.ON) {
            this._mapView.gotoUserLocation(true);
            return;
        }

        Application.geoclue.start(() => {
            switch(Application.geoclue.state) {
            case Geoclue.State.FAILED:
                this.showToast(_("Failed to connect to location service"));
                break;

            case Geoclue.State.DENIED:
                let locationServiceToast =
                    new Adw.Toast({ title: _("Turn on location services"),
                                    button_label: _("Location Settings") });

                locationServiceToast.connect('button-clicked', () => {
                    let privacyInfo =
                        Gio.DesktopAppInfo.new('gnome-privacy-panel.desktop');

                    try {
                        let display = Gdk.Display.get_default();

                        privacyInfo.launch([], display.get_app_launch_context());
                    } catch(e) {
                        Utils.debug('launching privacy panel failed: ' + e);
                    }
                });

                this.addToast(locationServiceToast);

                break;

            default:
                this._mapView.gotoUserLocation(true);
                break;
            }
        });
    }

    _onExportActivated() {
        let {x, y, width, height} = this._mapView.get_allocation();
        let paintable = new Gtk.WidgetPaintable({ widget: this._mapView });
        let [latitude, longitude] =
            this._mapView.map.viewport.widget_coords_to_location(this._mapView.map,
                                                                 width / 2,
                                                                 height / 2);

        let dialog = new ExportViewDialog({
            parentWindow: this,
            paintable: paintable,
            latitude: latitude,
            longitude: longitude,
            width: width,
            height: height,
            mapView: this._mapView
        });

        dialog.connect('response', () => dialog.close());
        dialog.present(this);
    }

    _rotateMap(angle) {
        let rotation = this._mapView.map.viewport.rotation;

        rotation += angle;

        // keep the rotation in [0..2 * PI)
        if (rotation < 0)
            rotation += 2 * Math.PI
        else if (rotation >= 2 * Math.PI)
            rotation -= 2 * Math.PI;

        /* if the resulting angle is close to 0, snap back to 0 to avoid
         * rounding errors adding when doing multiple rotations
         */
        if (rotation < 0.01 || 2 * Math.PI - rotation < 0.01)
            rotation = 0;

        this._mapView.map.viewport.rotation = rotation;
    }

    _printRouteActivate() {
        if (this._mapView.routeShowing) {
            let operation = new PrintOperation({ mainWindow: this });
        }
    }

    _onMapTypeMenuActivate(action) {
        let state = action.get_state().get_boolean();
        action.set_state(GLib.Variant.new('b', !state));
    }

    _openRoutePlanner() {
        /* clear the place marker when showing the route planner from
         * the headerbar button (as opposed to when accessing it from
         * an already showing place
         */
        Application.application.selected_place = null;

        this._showRouting(Gtk.StackTransitionType.CROSSFADE);
        this._auxillaryView.focusStartEntry();
    }

    _showRouting(transitionType) {
        this._backButton.tooltip_text = _("View Place Information");
        this._auxillaryView.showRouting(transitionType);
        this._openAuxillary(true);
    }

    /* open the sidebar. On a narrow window that is the bottom sheet, which
     * starts small unless expand is set
     */
    _openAuxillary(expand) {
        this._searching = false;
        this._updateSheetBar();
        if (!this.application.adaptive_mode)
            this.splitView.show_sidebar = true;
        else
            // also when it is there, it can be on its way out
            this._bottomSheet.open = expand || this._bottomSheet.open;
    }

    closeAuxillary() {
        if (!this.application.adaptive_mode) {
            this.splitView.show_sidebar = false;
        } else {
            if (this._auxillaryView.stack.visible_child_name === 'placeView')
                this._onAuxillaryClosed();
            this._bottomSheet.open = false;
        }
    }

    // forget the place, the routing view is shown next time
    _onAuxillaryClosed() {
        this._auxillaryView.showRouting(Gtk.StackTransitionType.NONE);
        this._mapView.map.grab_focus();
        Application.application.selected_place = null;
        this._updateSheetBar();
    }

    // whether there is a place to go back to from the route, or the other way
    _hasBackTarget() {
        return this._auxillaryView.stack.visible_child_name === 'placeView' ?
               this._mapView.routeShowing :
               !!Application.application.selected_place;
    }

    _onBackButtonClicked() {
        if (this._auxillaryView.stack.visible_child_name === 'routeView') {
            this.showPlace(Application.application.selected_place,
                           Gtk.StackTransitionType.SLIDE_RIGHT);
        } else {
            Application.application.selected_place = null;
            this._showRouting(Gtk.StackTransitionType.SLIDE_RIGHT);
        }
    }

    showPlace(place, transitionType) {
        this._backButton.tooltip_text = _("Show Route Planner");
        this._auxillaryView.showPlace(place, transitionType);
        this._openAuxillary(false);
    }

    _onAboutActivate() {
        let about = Adw.AboutDialog.new_from_appdata(`/org/gnome/Maps/org.gnome.Maps.metainfo.xml`, pkg.version);
        about.set_designers([ 'Jakub Steiner <jimmac@gmail.com>',
            'Andreas Nilsson <nisses.mail@home.se>' ]);
        about.set_developers([ 'Zeeshan Ali (Khattak) <zeeshanak@gnome.org>',
            'Mattias Bengtsson <mattias.jc.bengtsson@gmail.com>',
            'Jonas Danielsson <jonas@threetimestwo.org>',
            'Marcus Lundblad <ml@dfupdate.se>']);
        about.set_copyright(_("Copyright © 2011 – 2026 Red Hat, Inc. and The GNOME Maps authors"));
        about.set_translator_credits(_("translator-credits"));
        this._addAttribution(about);

        about.present(this);
    }

    _addAttribution(about) {
        let attribution = _("Map data by %s and contributors").format('<a href="https://www.openstreetmap.org">OpenStreetMap</a>');
        about.add_legal_section(_("Map Data Provider"), null, Gtk.License.CUSTOM, attribution);

        about.add_legal_section(
            _("Map Tile Provider"),
            null,
            Gtk.License.CUSTOM,
            /* Translators: this is an attribution string giving credit to the
            * tile provider where the %s placeholder is replaced by either
            * the bare name of the tile provider, or a linkified URL if one
            * is available
            */
            _("Map tiles provided by %s").format('OpenMapTiles')
        );

        let provider = GeocodeFactory.getGeocoder().attribution;
        let providerUrl = GeocodeFactory.getGeocoder().attributionUrl;
        let geocoderName = GeocodeFactory.getGeocoder().name;
        let geocoderUrl = GeocodeFactory.getGeocoder().url;

        let providerString;
        if (providerUrl) {
            providerString =
                '<a href="' + providerUrl + '">' + provider + '</a>';
        } else {
            providerString = provider;
        }

        let geocoderLink =
            '<a href="%s">%s</a>'.format(geocoderUrl, geocoderName);

        /* Translators: this is an attribution string giving credit to the
         * search provider where the first %s placeholder is replaced by either
         * the bare name of the geocoder provider, or a linkified URL if one
         * is available, and the second %s placeholder is replaced by the
         * URL to the geocoder project page. These placeholders
         * can be swapped, if needed using the %n$s positional syntax
         * (i.e. "%2$s ... %1$s ..." for positioning the project URL
         * before the provider).
         */
        about.add_legal_section(
            _("Search Provider"),
            null,
            Gtk.License.CUSTOM,
            _("Search provided by %s using %s").format(providerString, geocoderLink)
        );

        return attribution;
    }

    _onOpenShapeLayer() {
        let filters = new Gio.ListStore(Gtk.FileFilter.Gtype);

        let allFilter = new Gtk.FileFilter({ name: _("All Layer Files") });
        filters.append(allFilter);

        ShapeLayer.SUPPORTED_TYPES.forEach((layerClass) => {
            let filter = new Gtk.FileFilter({ name: layerClass.displayName });
            layerClass.mimeTypes.forEach((type) => {
                filter.add_mime_type(type);
                allFilter.add_mime_type(type);
            });

            filters.append(filter);
        });

        let fileDialog = new Gtk.FileDialog({ title: _("Open Shape Layers"),
                                              filters: filters });
        fileDialog.open_multiple(this, null, (fileDialog, result) => {
            try {
                this._mapView.openShapeLayers(fileDialog.open_multiple_finish(result));
                this._headerBarRight.popdownLayersPopover();
                this._actionBarLeft.popdownLayersPopover();
            } catch {
                // do nothing if the file dialog is dismissed
            }
        });
    }

    _showPreferences() {
        const win = new PreferencesDialog();
        win.present(this);
    }
}

GObject.registerClass({
    Template: 'resource:///org/gnome/Maps/ui/main-window.ui',
    Children: ['splitView'],
    InternalChildren: [ 'headerBar',
                        'mainMenuButton',
                        'grid',
                        'actionBar',
                        'sidebarToolbarView',
                        'overlay',
                        'mapOverlay',
                        'auxillaryViewContainer',
                        'bottomMenuButton',
                        'bottomSheet',
                        'sheetBar',
                        'resultsSheet',
                        'resultsHandle',
                        'resultsTitle',
                        'bottomBars',
                        'searchRow',
                        'navigationBanner',
                        'navigationBar',
                        'centerRevealer',
                        'centerButton',
                        'closeSidebarButton',
                        'breakpoint',
                        'lowBreakpoint',
                        'licenseRevealer',
                        'printRouteButton',
                        'backButton' ]
}, MainWindow);
