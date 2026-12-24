// The main window on a phone on its side

import Gtk from 'gi://Gtk?version=4.0';

const JsUnit = imports.jsUnit;

globalThis.windowSize = [780, 360];

const {application, mapView, newPlace, run, settled, showRoute, window} =
    await import('./windowUtils.js');

// a phone has no buttons for the window
window.get_settings().gtk_decoration_layout = ':';

function assertLayout(comment) {
    const [width] = window.content.measure(Gtk.Orientation.HORIZONTAL, -1);
    const {origin, size} = window._controls.compute_bounds(window)[1];

    JsUnit.assertFalse(`${comment}: sidebar`, application.adaptive_mode);
    JsUnit.assertTrue(`${comment}: ${width} px wide`, width <= 780);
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

const tests = {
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
        } finally {
            settings.gtk_xft_dpi = dpi;
        }
    },

    async buttonsForFingers() {
        await settled();
        for (const button of [window._mainMenuButton,
                              window._headerBarRight._layersButton,
                              window._headerBarLeft.get_first_child()]) {
            const {width, height} = button.compute_bounds(window)[1].size;

            JsUnit.assertTrue(`${width}×${height}`, width >= 44 && height >= 44);
        }
    }
};

await run(tests);
