import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./immich.user.js", import.meta.url), "utf8");
const failures = [];
const scenarioCount = 12;

function scenario(name, run) {
    try { run(); } catch (error) { failures.push(`${name}: ${error.message}`); }
}

function extract(startMarker, endMarker, name, context = {}) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, `${name} exists`);
    return vm.runInNewContext(`${source.slice(start, end)}\n${name}`, context);
}

scenario("album cover aspect ratio defaults to square and rejects invalid storage", () => {
    const parse = extract("        function albumAspectRatioValue(value) {", "        function ", "albumAspectRatioValue");
    assert.equal(parse(undefined), "square");
    assert.equal(parse("narrow"), "square");
    assert.equal(parse("3:4"), "3:4");
});

scenario("album rename plans support prefix, remove and literal replacement", () => {
    const plan = extract("        function albumRenamePlan(albums, mode, search, replacement) {", "        function ", "albumRenamePlan");
    const albums = [{ id: "1", albumName: "Trip One" }, { id: "2", albumName: "Two" }, { id: "3", albumName: "Trip Trip" }];
    assert.deepEqual(JSON.parse(JSON.stringify(plan(albums, "add", "Trip ").updates)), [{ id: "2", name: "Trip Two" }]);
    assert.equal(plan(albums, "add", "Trip ").skipped, 2);
    assert.deepEqual(JSON.parse(JSON.stringify(plan(albums, "remove", "Trip ").updates)), [{ id: "1", name: "One" }, { id: "3", name: "Trip" }]);
    assert.deepEqual(JSON.parse(JSON.stringify(plan(albums, "replace", "Trip", "Journey").updates)), [{ id: "1", name: "Journey One" }, { id: "3", name: "Journey Journey" }]);
});

scenario("album rename rejects empty searches and empty resulting names", () => {
    const plan = extract("        function albumRenamePlan(albums, mode, search, replacement) {", "        function ", "albumRenamePlan");
    assert.throws(() => plan([{ id: "1", albumName: "A" }], "add", "  "), /prefix/i);
    assert.throws(() => plan([{ id: "1", albumName: "A" }], "remove", "A"), /empty/i);
    assert.throws(() => plan([{ id: "1", albumName: "A" }], "replace", " ", "B"), /find/i);
});

scenario("album rename preview is limited to five and reports skips", () => {
    const plan = extract("        function albumRenamePlan(albums, mode, search, replacement) {", "        function ", "albumRenamePlan");
    const albums = Array.from({ length: 8 }, (_, i) => ({ id: String(i), albumName: i === 1 ? "X1" : `A${i}` }));
    const result = plan(albums, "add", "X");
    assert.equal(result.preview.length, 5);
    assert.equal(result.updates.length, 7);
    assert.equal(result.skipped, 1);
});

scenario("album rename request uses Immich album PATCH shape", () => {
    const request = extract("        function renameAlbumRequest(id, name) {", "        async function ", "renameAlbumRequest");
    assert.deepEqual(JSON.parse(JSON.stringify(request("a/b", "New"))), { path: "/albums/a%2Fb", method: "PATCH", body: { albumName: "New" } });
});

scenario("asset tag creation and add requests match native payloads", () => {
    const create = extract("        function createAssetTagRequest(name) {", "        function addAssetTagsRequest", "createAssetTagRequest");
    const add = extract("        function addAssetTagsRequest(ids, tagIds) {", "        function removeAssetTagsRequest", "addAssetTagsRequest");
    assert.deepEqual(JSON.parse(JSON.stringify(create("Trip"))), { path: "/tags", method: "PUT", body: { tags: ["Trip"] } });
    assert.deepEqual(JSON.parse(JSON.stringify(add(["asset-a", "asset-b"], ["tag-a"]))), { path: "/tags/assets", method: "PUT", body: { assetIds: ["asset-a", "asset-b"], tagIds: ["tag-a"] } });
    assert.throws(() => create("  "), /name/i);
    assert.throws(() => add([], ["tag-a"]), /asset/i);
});

scenario("asset tag removal matches native route and payload", () => {
    const remove = extract("        function removeAssetTagsRequest(tagId, ids) {", "        async function ", "removeAssetTagsRequest");
    assert.deepEqual(JSON.parse(JSON.stringify(remove("tag/a", ["asset-a", "asset-b"]))), { path: "/tags/tag%2Fa/assets", method: "DELETE", body: { ids: ["asset-a", "asset-b"] } });
    assert.throws(() => remove("", ["asset-a"]), /tag/i);
    assert.throws(() => remove("tag-a", []), /asset/i);
});

scenario("card column settings default to auto and constrain numeric values", () => {
    const parse = extract("        function cardColumnValue(value) {", "        function ", "cardColumnValue");
    assert.equal(parse(undefined), "auto");
    assert.equal(parse("1"), "auto");
    assert.equal(parse("9"), "auto");
    assert.equal(parse(4), 4);
});

scenario("Original thumbnail ratio preserves known item ratios and falls back to square", () => {
    const parse = extract("        function aspectRatioValue(value) {", "        function albumAspectRatioValue", "aspectRatioValue");
    const ratio = extract("        function itemThumbnailRatio(item) {", "        function ", "itemThumbnailRatio");
    assert.equal(parse("Original"), "Original");
    assert.equal(ratio({ ratio: 1.5 }), 1.5);
    assert.equal(ratio({ width: 0, height: 0 }), 1);
});

scenario("album tag picker lists in-use tags, selection state and typed creation", () => {
    const picker = extract("        function albumTagPickerOptions(albums, selectedIds, mode, query = '', typed = '') {", "        function ", "albumTagPickerOptions", { uniqueAlbumTags: tags => [...new Set(tags)], compareText: (a, b) => a.localeCompare(b) });
    const albums = [
        { id: "1", tags: ["Beach", "Family"] },
        { id: "2", tags: ["Beach"] },
        { id: "3", tags: [] },
    ];
    assert.deepEqual(JSON.parse(JSON.stringify(picker(albums, ["1"], "add", "", "New tag"))), [
        { name: "New tag", create: true, checked: false },
        { name: "Beach", create: false, checked: true },
        { name: "Family", create: false, checked: true },
    ]);
    assert.deepEqual(JSON.parse(JSON.stringify(picker(albums, ["1"], "remove"))), [
        { name: "Beach", create: false, checked: true },
        { name: "Family", create: false, checked: true },
    ]);
    assert.deepEqual(JSON.parse(JSON.stringify(picker(albums, ["1"], "add", "beach", "Beach"))), [
        { name: "Beach", create: false, checked: true },
    ]);
});

scenario("album grouping reads parsed tags and retains untagged albums", () => {
    const parse = extract("        function parseAlbumTags(description) {", "        function uniqueAlbumTags", "parseAlbumTags", { uniqueAlbumTags: tags => tags.map(tag => tag.trim()).filter(Boolean) });
    assert.deepEqual(JSON.parse(JSON.stringify(parse("[[tags: Coast, City]]"))), ["Coast", "City"]);
    assert.deepEqual(JSON.parse(JSON.stringify(parse(""))), []);
    assert.match(source, /album\.tags\.length \? uniqueAlbumTags\(album\.tags\) : \['Sem tags'\]/);
    assert.match(source, /if \(albumCatalogBusy\) return;/);
    assert.match(source, /if \(albumCatalogBusy\) albumCatalogRefreshPending = true;/);
    assert.match(source, /albumList = null; albumIndexAt = 0; albumCatalogGrouped = !albumCatalogGrouped/);
});

scenario("album card columns are independent from item columns", () => {
    assert.match(source, /setSetting\('albumCardColumns'/);
    assert.match(source, /setSetting\('itemCardColumns'/);
});

if (failures.length) {
    console.error(`Immich wave 4: ${failures.length}/${scenarioCount} scenarios failed.`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
} else console.log(`Immich wave 4: ${scenarioCount} scenarios passed.`);
