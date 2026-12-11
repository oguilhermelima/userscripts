import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("./twitter.user.js", import.meta.url), "utf8");
const model = source.slice(source.indexOf("    const GROUPS"), source.indexOf("    const PRIMARY_SEL"));
const load = source.slice(source.indexOf("    const DEFAULTS"), source.indexOf("    // ---- preferências POR MONITOR"));
assert.ok(model.includes("minimalCompose") && load.includes("legacyV3"));

const key = "tw-panel-settings-v1";
function boot(storage) {
    const writes = [];
    const localStorage = {
        getItem: (name) => storage.get(name),
        setItem(name, value) { writes.push(name); storage.set(name, value); },
    };
    const runtime = vm.runInNewContext(model + load + "\n({ settings, save })", { localStorage });
    return { ...runtime, writes };
}

// v3.13.0 saved the full defaults, then merged the user's nav and display settings.
const v3 = {
    capMedia: true, mediaHeight: 60, blurMedia: false, rightFont: true, rightScale: 140,
    wide: true, centerW: 1000, hideLeftSidebar: true, hideRightSidebar: true, navReordered: true,
    navConfig: [{ key: "p:/settings", place: "bar" }, { key: "_more", place: "hidden" }],
    navRegistry: { "p:/settings": { href: "/settings", label: "Configurações", icon: "" } },
    screens: { "1920x1080": { centerW: 1000 } },
};
const storage = new Map([[key, JSON.stringify(v3)], ["another-script", "keep"], ["x-native-theme", "keep"]]);
const migrated = boot(storage);
assert.deepEqual(migrated.writes, [key]);
assert.equal(migrated.settings.wide, false);
assert.equal(migrated.settings.hideLeftSidebar, false);
assert.equal(migrated.settings.rightScale, 100);
assert.equal(migrated.settings.minimalCompose, true);
assert.equal(JSON.parse(storage.get(key)).settingsVersion, 4);
for (const retired of ["navConfig", "navRegistry", "screens", "capMedia", "blurMedia", "mediaHeight", "rightFont"]) {
    assert.equal(retired in migrated.settings, false);
}
assert.equal(storage.get("another-script"), "keep");
assert.equal(storage.get("x-native-theme"), "keep");

migrated.settings.hideLeftSidebar = true;
migrated.settings.centerW = 840;
migrated.save();
const reloaded = boot(storage);
assert.deepEqual(reloaded.writes, []);
assert.equal(reloaded.settings.hideLeftSidebar, true);
assert.equal(reloaded.settings.centerW, 840);

const earlierV4 = { ...v3, minimalCompose: false };
const unmarked = boot(new Map([[key, JSON.stringify(earlierV4)]]));
assert.equal(unmarked.settings.minimalCompose, false);
assert.equal(unmarked.settings.hideLeftSidebar, true);
assert.equal(JSON.stringify(unmarked.settings.navConfig), JSON.stringify(v3.navConfig));
const marked = boot(new Map([[key, JSON.stringify({ ...v3, settingsVersion: 4 })]]));
assert.equal(marked.settings.hideLeftSidebar, true);

console.log("Twitter v4 upgrade: one v3 preference reset, untouched unrelated storage, preserved v4 preferences and reload.");
