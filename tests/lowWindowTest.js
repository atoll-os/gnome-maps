// The main window on a phone on its side

import Gtk from 'gi://Gtk?version=4.0';

const JsUnit = imports.jsUnit;

globalThis.windowSize = [780, 360];

const {application, LATITUDE, LONGITUDE, drive, findToast, mapView, newPlace, planRoute, run,
       planTransit, settled, showRoute, wait, window} = await import('./windowUtils.js');

// a phone has no buttons for the window
window.get_settings().gtk_decoration_layout = ':';

function assertLayoutWidth(comment) {
    const [width] = window.content.measure(Gtk.Orientation.HORIZONTAL, -1);

    JsUnit.assertTrue(`${comment}: ${width} px wide`, width <= 780);
}

function assertLayout(comment) {
    const {origin, size} = window._controls.compute_bounds(window)[1];

    JsUnit.assertFalse(`${comment}: sidebar`, application.adaptive_mode);
    assertLayoutWidth(comment);
    // the buttons on the map were below the edge of the screen
    JsUnit.assertTrue(`${comment}: ${origin.y + size.height} px high`,
                      origin.y + size.height <= 360);
}

async function assertAll(comment) {
    assertLayout(comment);
    mapView.showPlace(newPlace());
    await settled();
    assertLayout(`${comment}, place`);
    showRoute();
    await settled();
    assertLayout(`${comment}, route`);
}

// it covers none of the buttons on the map, and is not cut
function assertToast(comment) {
    const toast = findToast(window);
    const {origin, size} = toast.compute_bounds(window)[1];
    const [title] = [...toast];

    JsUnit.assertTrue(`${comment}: ${origin.x}, ${origin.y}`,
                      origin.x >= 0 && origin.y >= 0 &&
                      origin.y + size.height <= 360);
    for (const button of window._controls) {
        const {origin: start} = button.compute_bounds(window)[1];

        // there is no button for the rotation if the map is not rotated
        if (button.reveal_child !== false)
            JsUnit.assertTrue(`${comment}: over ${button.icon_name}`,
                              origin.x + size.width <= start.x);
    }
    JsUnit.assertFalse(`${comment}: cut`,
                       title.child.get_layout().is_ellipsized());
}

const tests = {
    // the sidebar is 360 px wide, and wider only with large text
    async transitPlannerFits() {
        const settings = window.get_settings();
        const dpi = settings.gtk_xft_dpi;
        const {routeView} = window._auxillaryView;
        const {child} = routeView._disclaimerLabel.get_ancestor(Gtk.Popover);

        try {
            for (const scale of [1, 1.5]) {
                settings.gtk_xft_dpi = scale * 96 * 1024;

                const panel = await planTransit();
                const [width] = panel.measure(Gtk.Orientation.HORIZONTAL, -1);

                JsUnit.assertTrue(`${scale}: ${width} px`, width <= 360);
                assertLayoutWidth(`${scale}, transit`);
                JsUnit.assertTrue(`${scale}: disclaimer`,
                    child.measure(Gtk.Orientation.HORIZONTAL, -1)[1] <= 360);
            }
        } finally {
            settings.gtk_xft_dpi = dpi;
        }
    },

    async toastFits() {
        const settings = window.get_settings();
        const dpi = settings.gtk_xft_dpi;

        try {
            for (const scale of [1, 1.5]) {
                settings.gtk_xft_dpi = scale * 96 * 1024;
                showRoute();
                await settled();
                window.clearRoute();
                await wait(400);
                assertToast(`route ${scale}`);

                for (const n of [10, 20, 30, 40, 60]) {
                    window.deletedItems.finish();
                    await wait(700);
                    window.deletedItems.add({ title: 'n'.repeat(n),
                                              shortTitle: 'Removed',
                                              undo: () => {} });
                    await wait(400);
                    assertToast(`${n} letters ${scale}`);
                }
                window.deletedItems.finish();
                await wait(700);

                // one button more
                mapView.map.viewport.rotation = 1;
                window.deletedItems.add({ title: 'n'.repeat(30),
                                          shortTitle: 'Removed',
                                          undo: () => {} });
                await wait(400);
                assertToast(`rotated ${scale}`);
                window.deletedItems.finish();
                await wait(700);
                mapView.map.viewport.rotation = 0;
            }
        } finally {
            settings.gtk_xft_dpi = dpi;
        }
    },

    async fits() {
        JsUnit.assertTrue(window.get_height() <= 360);
        await assertAll('normal text');
    },

    async fitsWithLargeText() {
        const settings = window.get_settings();
        const dpi = settings.gtk_xft_dpi;

        settings.gtk_xft_dpi = 1.5 * 96 * 1024;
        try {
            await settled();
            await assertAll('large text');

            // the hint in the search is all there
            const entry = window._searchBar;
            const [hint] = entry.create_pango_layout(entry.placeholder_text)
                                .get_pixel_size();
            const text = [...entry].find(child => child instanceof Gtk.Text);

            JsUnit.assertTrue(`${text.get_width()} px for ${hint} px`,
                              text.get_width() >= hint);

            // the sidebar goes away at the start, and needs no room meanwhile
            planRoute();
            drive(LATITUDE, LONGITUDE);
            await settled();
            JsUnit.assertTrue(window.splitView.show_sidebar);
            window.activate_action('toggle-navigation', null);
            assertLayoutWidth('start');
            await wait(100);
            assertLayoutWidth('while it moves');
            await settled();
            window.activate_action('toggle-navigation', null);
            await settled();
            JsUnit.assertTrue('back', window.splitView.show_sidebar &&
                                      !window.splitView.collapsed);
        } finally {
            settings.gtk_xft_dpi = dpi;
        }
    },

    // the planner and the search left a map of 420×140
    async mapWhileNavigating() {
        planRoute();
        drive(LATITUDE, LONGITUDE);
        window.closeAuxillary();
        window.splitView.show_sidebar = true;
        await settled();
        window.activate_action('toggle-navigation', null);
        // a line that is longer than the space for it
        window._navigationBanner._showNotice('Neben der Route, '.repeat(5));
        await settled();

        const {origin, size} = mapView.compute_bounds(window)[1];

        JsUnit.assertTrue(`${size.width}×${size.height}`,
                          size.width >= 430 && size.height >= 350);
        JsUnit.assertTrue(`beside: ${origin.x}`, origin.x >= 320);
        for (const widget of [window._navigationBanner, window._navigationBar]) {
            const bounds = widget.compute_bounds(window)[1];

            JsUnit.assertTrue('on the screen',
                              bounds.origin.y + bounds.size.height <= 360 &&
                              bounds.origin.x + bounds.size.width <= origin.x + 1);
        }

        window.activate_action('toggle-navigation', null);
        await settled();
        JsUnit.assertTrue('planner', window.splitView.show_sidebar);
        JsUnit.assertTrue('search', window._headerBar.visible);
        JsUnit.assertTrue('route', mapView.routeShowing);
        JsUnit.assertFalse('banner', window._navigationBanner.visible);
    },

    // turned upright and back, the planner does not cover the map
    async turnWhileNavigating() {
        planRoute();
        drive(LATITUDE, LONGITUDE);
        window.closeAuxillary();
        window.splitView.show_sidebar = true;
        await settled();
        window.activate_action('toggle-navigation', null);
        await settled();

        // what the breakpoints do; the window does not turn without a shell
        window._onLowChanged(false);
        window._onBreakpointApplied();
        await settled();
        JsUnit.assertFalse('planner', window._bottomSheet.open);
        JsUnit.assertFalse(window._bottomSheet.reveal_bottom_bar);
        window._onBreakpointUnapplied();
        window._onLowChanged(true);
        // back in the popover, as visible as before the sheet
        JsUnit.assertTrue('results', window._searchBar.popover._stack.visible);
        await settled();
        JsUnit.assertFalse('sidebar', window.splitView.show_sidebar);
        window.activate_action('toggle-navigation', null);
        await settled();
        JsUnit.assertTrue('planner is back', window.splitView.show_sidebar);
    },

    async buttonsForFingers() {
        await settled();
        for (const button of [window._mainMenuButton,
                              window._headerBarRight._layersButton,
                              window._headerBarLeft.get_first_child()]) {
            const {width, height} = button.compute_bounds(window)[1].size;

            JsUnit.assertTrue(`${width}×${height}`, width >= 44 && height >= 44);
        }

        const rows = [];
        const find = widget => {
            for (const child of widget) {
                if (child.css_name === 'modelbutton' && child.get_mapped())
                    rows.push(child.get_height());
                find(child);
            }
        };

        window._mainMenuButton.popup();
        await settled();
        find(window._mainMenuButton.popover);
        window._mainMenuButton.popdown();
        JsUnit.assertTrue(`rows: ${rows}`,
                          rows.length > 0 && Math.min(...rows) >= 44);
    }
};

await run(tests);
