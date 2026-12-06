import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./immich.user.js", import.meta.url), "utf8");
const failures = [];
const scenarioCount = 6;

function scenario(name, run) {
    try { run(); } catch (error) { failures.push(`${name}: ${error.message}`); }
}

function extract(startMarker, endMarker, name, context = {}) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, `${name} exists`);
    return vm.runInNewContext(`${source.slice(start, end)}\n${name}`, context);
}

const unique = extract("        function uniqueAlbumTags(tags) {", "        function writeAlbumTags", "uniqueAlbumTags");
const group = extract("        function groupAlbumsByTag(albums) {", "        function prefixRenamePlan", "groupAlbumsByTag", { uniqueAlbumTags: unique });
const label = extract("        function albumCatalogGroupLabel(name) {", "        function prefixRenamePlan", "albumCatalogGroupLabel");

scenario("mixed tags place untagged albums last in Sem tag", () => {
    const albums = [{ id: "a", tags: ["viagem"] }, { id: "b", tags: [] }];
    const groups = group(albums);
    assert.deepEqual(Array.from(groups.keys()), ["viagem", "Sem tags"]);
    assert.equal(label(Array.from(groups.keys()).at(-1)), "Sem tag");
    assert.deepEqual(Array.from(groups.get("Sem tags"), album => album.id), ["b"]);
});

scenario("all untagged albums form one Sem tag group", () => {
    const groups = group([{ id: "a", tags: [] }, { id: "b", tags: [] }]);
    assert.deepEqual(Array.from(groups.keys()), ["Sem tags"]);
    assert.equal(label(Array.from(groups.keys())[0]), "Sem tag");
    assert.equal(groups.get("Sem tags").length, 2);
});

scenario("albums with several tags appear in each matching group", () => {
    const groups = group([{ id: "a", tags: ["viagem", "família"] }]);
    assert.deepEqual(Array.from(groups.keys()), ["viagem", "família"]);
    assert.equal(groups.get("viagem")[0].id, "a");
    assert.equal(groups.get("família")[0].id, "a");
});

scenario("tags differing only by case share a group", () => {
    const groups = group([{ id: "a", tags: ["Viagem"] }, { id: "b", tags: ["VIAGEM"] }]);
    assert.deepEqual(Array.from(groups.keys()), ["Viagem"]);
    assert.deepEqual(Array.from(groups.get("Viagem"), album => album.id), ["a", "b"]);
});

scenario("grouping setting reads from userscript storage", () => {
    const getSetting = extract("    function getSetting(key, fallback) {", "    function setSetting", "getSetting", {
        GM_getValue: undefined,
        localStorage: { getItem: key => key === "immich-player:albumGroupByTag" ? "true" : null },
    });
    assert.equal(getSetting("albumGroupByTag", false), true);
});

scenario("catalog selection toggles one album id once", () => {
    const toggle = extract("        function toggleAlbumCatalogSelection(selection, id) {", "        function syncAlbumCatalogSelection", "toggleAlbumCatalogSelection");
    const selected = new Set();
    toggle(selected, "album-a");
    assert.equal(selected.has("album-a"), true);
    toggle(selected, "album-a");
    assert.equal(selected.has("album-a"), false);
});

if (failures.length) {
    console.error(`Immich group by tag: ${failures.length}/${scenarioCount} scenarios failed.`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
} else console.log(`Immich group by tag: ${scenarioCount} scenarios passed.`);
