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
 */

const JsUnit = imports.jsUnit;

import { BoundingBox } from "../src/boundingBox.js";
import { DownloadManager } from "../src/downloads.js";

pkg.initGettext();

const storage = {
    _json: null,
    load() {
        return this._json;
    },
    save(json) {
        this._json = json;
    },
};

const downloadManager = new DownloadManager({ storage });

JsUnit.assertEquals(0, downloadManager.areas.n_items);

const area = downloadManager.addArea(
    "Test area",
    new BoundingBox({
        left: -89.77878,
        top: 25.28312,
        right: -89.73751,
        bottom: 25.24605,
    })
);

JsUnit.assertEquals(1, downloadManager.areas.n_items);
JsUnit.assertEquals("1", area.id);
JsUnit.assertEquals("Test area", area.name);
_assertArrayEquals(
    [
        "0/0/0",
        "1/0/0",
        "2/1/1",
        "3/2/3",
        "4/4/6",
        "5/8/13",
        "6/16/27",
        "7/32/54",
        "8/64/109",
        "9/128/218",
        "10/256/437",
        "11/513/875",
        "12/1026/1750",
        "13/2053/3501",
        "14/4106/7002",
        "14/4106/7003",
        "14/4107/7002",
        "14/4107/7003",
    ],
    area.getTiles()["vector"]
);

/* An area that can be brought back keeps its files and its position */
{
    const saved = { load: () => null, save(json) { this.json = json; } };
    const manager = new DownloadManager({ storage: saved });
    manager.processQueue = () => {};
    const bounds = new BoundingBox({ left: 5.3, top: 60.4, right: 5.31, bottom: 60.39 });
    const other = new BoundingBox({ left: 9.9, top: 53.6, right: 9.91, bottom: 53.59 });
    const [first, second, third] = [other, bounds, other].map((b, i) =>
        manager.addArea(`Map ${i}`, b));
    const names = () => [...manager.areas].map((a) => a.name).join();
    manager._downloadStore = {
        list_tilesets_async: async () => ["vector"],
        list_tiles_async: async () => first.getTiles().vector.concat(second.getTiles().vector),
    };
    const unneeded = async () => (await manager.getUnneededFiles()).vector.length;
    manager._downloadQueue = [];

    manager.withdrawArea(second);
    JsUnit.assertEquals("Map 0,Map 2", names());
    JsUnit.assertEquals("its files are kept", 0, await unneeded());
    manager.save();
    JsUnit.assertEquals("a crash does not lose it", "Map 0,Map 1,Map 2",
        saved.json.areas.map((a) => a.name).join());

    manager.restoreArea(second);
    JsUnit.assertEquals("Map 0,Map 1,Map 2", names());
    JsUnit.assertEquals("nothing to download", 0, manager._downloadQueue.length);

    /* it was still being downloaded */
    manager._downloadQueue = [second];
    manager.withdrawArea(first);
    manager.withdrawArea(second);
    JsUnit.assertEquals("no download for it", 0, manager._downloadQueue.length);
    JsUnit.assertEquals("4", manager.addArea("Map 3", other).id);
    manager._downloadQueue = [];
    manager.restoreArea(second);
    manager.restoreArea(first);
    JsUnit.assertEquals("Map 0,Map 1,Map 2,Map 3", names());
    JsUnit.assertTrue("goes on", manager._downloadQueue.includes(second));

    manager.withdrawArea(second);
    manager.removeArea(second);
    manager.restoreArea(second);
    JsUnit.assertEquals("gone for good", "Map 0,Map 2,Map 3", names());
    JsUnit.assertTrue("so are its files", (await unneeded()) > 0);

    manager.withdrawArea(third);
    manager.saveOnQuit();
    JsUnit.assertEquals("gone with the app", "Map 0,Map 3",
        saved.json.areas.map((a) => a.name).join());
}

function _assertArrayEquals(arr1, arr2) {
    JsUnit.assertEquals(arr1.length, arr2.length);
    for (let i = 0; i < arr1.length; i++) {
        JsUnit.assertEquals(arr1[i], arr2[i]);
    }
}
