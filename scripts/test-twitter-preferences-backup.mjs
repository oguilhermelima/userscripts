import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("./twitter.user.js", import.meta.url), "utf8");
const section = (start, end) => {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from + start.length);
    assert.ok(from >= 0 && to > from);
    return source.slice(from, to);
};
let stored = JSON.stringify({ wide: false });
let rejectStorage = false;
let rejectApply = false;
const sandbox = {
    URL,
    localStorage: {
        getItem: () => stored,
        setItem(_key, value) {
            if (rejectStorage) throw new Error("Storage disabled");
            stored = value;
        },
    },
    syncScreen() {},
    applySettings() {
        if (rejectApply) {
            rejectApply = false;
            throw new Error("DOM update failed");
        }
    },
};
const {
    decodePreferences, exportPreferences, installImportedPreferences, readPreferencesFile, getSettings, assignNavSlot,
} = vm.runInNewContext([
    section("    const GROUPS", "    const PRIMARY_SEL"),
    section("    const DEFAULTS", "    try {\n        const { siteScale"),
    section("    const MORE_KEY", "    const HIST_KEY"),
    section("    const DROP_KEYS", "    const DROP_CSS"),
    section("    const canonicalNavPath", "    const navIdentity"),
    section("    const PLACES", "    function buildSidebarWidget"),
    section("    const BACKUP_FORMAT", "    function buildPanel"),
    'let APPLIED = null, curScreen = "";',
    "({ decodePreferences, exportPreferences, installImportedPreferences, readPreferencesFile, assignNavSlot, getSettings: () => settings })",
].join("\n"), sandbox);
const normalize = (value) => JSON.parse(JSON.stringify(value));

const old = {
    wide: true, centerW: 900, siteScale: 130, rightFont: false, rightScale: 150, capMedia: true,
    navReordered: true, moreIsNative: false,
    navConfig: [
        { key: "profile", place: "hidden" },
        { key: "legacy-home", place: "bar" },
        { key: "personal", place: "bar" },
        { key: "p:/explore", place: "more" },
        { key: "lists", place: "bar" },
        { key: "communities", place: "bar" },
        { key: "ads", place: "more" },
        { key: "_more", place: "hidden" },
        { key: "another", place: "hidden" },
    ],
    navRegistry: {
        profile: { href: "/private_user", label: "Perfil", icon: "<svg>private-icon</svg>" },
        "legacy-home": { href: "https://twitter.com/?token=private-token", label: "Private label" },
        "p:/explore": { href: "/explore", label: "Search" },
        lists: { href: "/private_user/lists", label: "Listas" },
        communities: { href: "/private_user/communities", label: "Comunidades" },
        ads: { href: "https://ads.x.com/?token=private-token", label: "Ads" },
        personal: { href: "/i/lists/123456", label: "Private list" },
        another: { href: "/private_team", label: "Private team" },
    },
    screens: { "1920x1080": { centerW: 1000 }, "1280x800": { centerW: 720 } },
};
const exported = normalize(exportPreferences({ ...old, authToken: "private-token" }));
assert.equal(exported.format, "x-userscript-preferences");
assert.equal(exported.version, 2);
assert.doesNotMatch(JSON.stringify(exported), /private|token|navRegistry|svg|personal|123456/i);
assert.deepEqual(exported.preferences.navConfig, [
    { key: "t:AppTabBar_Profile_Link", place: "hidden" },
    { key: "p:/home", place: "bar" },
    { key: "slot:1", place: "bar" },
    { key: "p:/explore", place: "more" },
    { key: "p:/i/lists", place: "bar" },
    { key: "p:/i/communities", place: "bar" },
    { key: "p:/i/ads", place: "more" },
    { key: "_more", place: "hidden" },
    { key: "slot:2", place: "hidden" },
]);
assert.deepEqual(exported.preferences.screens, old.screens);
assert.deepEqual(normalize(exportPreferences(decodePreferences(JSON.stringify(exported)))), exported);
const migrated = decodePreferences(JSON.stringify(old));
assert.equal(migrated.rightScale, 130);
assert.equal("capMedia" in migrated, false);
assert.equal("navRegistry" in migrated, false);
assert.deepEqual(normalize(migrated.navConfig), exported.preferences.navConfig);
assert.equal(decodePreferences('{"rightFont":true}').rightScale, 120);
assert.equal(decodePreferences('{"format":"x-userscript-preferences","version":1,"preferences":{"wide":true}}').wide, true);

for (const invalid of [
    "{", "null", "[]", "{}", '{"__proto__":{"polluted":true}}', '{"wide":"true"}',
    '{"centerW":1801}', '{"centerW":1e999}', '{"homeDefault":"sports"}',
    '{"screens":{"1920x1080":{"centerW":300}}}', '{"screens":{"profile":{"centerW":700}}}',
    '{"screens":{"1920x1080":{"hideRightSidebar":true}}}', '{"navConfig":{}}',
    '{"navConfig":[{"key":"_more","place":"more"}]}',
    '{"navRegistry":{"p:/home":{"href":"javascript:alert(1)"}}}',
    '{"navRegistry":{"p:/home":{"token":"private"}}}',
    '{"format":"x-userscript-preferences","version":3,"preferences":{"wide":true}}',
    '{"format":"x-userscript-preferences","version":1,"preferences":{"navConfig":[{"key":"slot:1","place":"bar"}]}}',
    '{"format":"x-userscript-preferences","version":2,"preferences":{"navConfig":[{"key":"slot:2","place":"bar"}]}}',
    '{"format":"x-userscript-preferences","version":2,"preferences":{"navConfig":[{"key":"slot:1","place":"bar","label":"private"}]}}',
    '{"format":"x-userscript-preferences","version":1,"preferences":{"navRegistry":{}}}',
    '{"format":"x-userscript-preferences","version":1,"preferences":{"navConfig":[{"key":"p:/unknown","place":"bar"}]}}',
    '{"format":"x-userscript-preferences","version":1,"preferences":{"navConfig":[{"key":"p:/home","place":"bar"},{"key":"p:/home","place":"hidden"}]}}',
]) {
    const before = stored;
    assert.throws(() => installImportedPreferences(decodePreferences(invalid)));
    assert.equal(stored, before);
    assert.equal(getSettings().wide, false);
}
await assert.rejects(readPreferencesFile(new File(["{}"], "backup.png", { type: "application/json" })), /JSON/);
await assert.rejects(readPreferencesFile(new File(["{}"], "backup.json", { type: "image/png" })), /JSON/);
await assert.rejects(readPreferencesFile(new File([], "backup.json")), /128 KB/);
await assert.rejects(readPreferencesFile(new File([" ".repeat(128 * 1024 + 1)], "backup.json")), /128 KB/);
await assert.rejects(readPreferencesFile({ name: "backup.json", type: "", size: 8, text: () => Promise.reject() }), /ler/);
const decoded = await readPreferencesFile(new File(["\uFEFF", JSON.stringify(exported)], "backup.JSON"));
assert.equal(decoded.centerW, 900);
rejectStorage = true;
assert.throws(() => installImportedPreferences(decoded), /salvar/);
assert.equal(getSettings().wide, false);
assert.equal(stored, '{"wide":false}');
rejectStorage = false;
rejectApply = true;
assert.throws(() => installImportedPreferences(decoded), /aplicar/);
assert.equal(getSettings().wide, false);
assert.equal(stored, '{"wide":false}');
installImportedPreferences(decoded);
assert.equal(getSettings().wide, true);
assert.deepEqual(JSON.parse(stored).screens, old.screens);
assert.equal(JSON.parse(stored).moreIsNative, true);
assert.doesNotMatch(stored, /private|token|svg|javascript/i);
assert.deepEqual(JSON.parse(stored).navConfig, exported.preferences.navConfig);
assert.equal(JSON.parse(stored).navRegistry["slot:1"], undefined);
const cleanBrowser = getSettings();
cleanBrowser.navRegistry.local = { href: "/i/lists/99999", label: "Local list" };
cleanBrowser.navConfig.push({ key: "local", place: "more" });
assert.equal(assignNavSlot(cleanBrowser.navConfig, cleanBrowser.navRegistry, "slot:1", "p:/home"), false);
assert.equal(assignNavSlot(cleanBrowser.navConfig, cleanBrowser.navRegistry, "slot:1", "local"), true);
assert.deepEqual(normalize(cleanBrowser.navConfig[2]), { key: "local", place: "bar", slotAssigned: true });
assert.equal(assignNavSlot(cleanBrowser.navConfig, cleanBrowser.navRegistry, "slot:2", "local"), false);
assert.deepEqual(normalize(exportPreferences(cleanBrowser)), exported, "linking on the destination never changes what leaves the browser");
console.log("Twitter preferences backup: anonymous custom positions, clean-browser reassignment, round trip, legacy migration, 22 invalid payloads, file validation and atomic storage.");
