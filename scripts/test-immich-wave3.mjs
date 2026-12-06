import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./immich.user.js", import.meta.url), "utf8");
const failures = [];
const scenarioCount = 3;

function scenario(name, run) {
    try { run(); } catch (error) { failures.push(`${name}: ${error.message}`); }
}

function extract(startMarker, endMarker, name, context = {}) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, `${name} exists`);
    return vm.runInNewContext(`${source.slice(start, end)}\n${name}`, context);
}

scenario("album tag line parses and rewrites only its line", () => {
    const unique = extract("        function uniqueAlbumTags(tags) {", "        function writeAlbumTags", "uniqueAlbumTags");
    const parse = extract("        function parseAlbumTags(description) {", "        function uniqueAlbumTags", "parseAlbumTags", { uniqueAlbumTags: unique });
    const write = extract("        function writeAlbumTags(description, tags) {", "        function filterAlbumsByTags", "writeAlbumTags", { uniqueAlbumTags: unique });
    assert.deepEqual(JSON.parse(JSON.stringify(parse("intro\n[[tags: Travel, family, TRAVEL]]\ntail"))), ["Travel", "family"]);
    assert.deepEqual(JSON.parse(JSON.stringify(parse("description"))), []);
    assert.deepEqual(JSON.parse(JSON.stringify(parse("[[tags:   ]]"))), []);
    assert.equal(write("before\n[[tags: old]]\nafter", ["Travel", "family"]), "before\n[[tags: Travel, family]]\nafter");
    assert.equal(write("before\n[[tags: old]]\nafter", []), "before\nafter");
    assert.equal(write("description", ["Tag"]), "description\n[[tags: Tag]]");
    assert.equal(write("", ["Tag"]), "[[tags: Tag]]");
    assert.equal(write("[[tags: last]]", []), "");
});

scenario("tag filtering and grouping include untagged", () => {
    const filter = extract("        function filterAlbumsByTags(albums, selectedTags, untagged) {", "        function ", "filterAlbumsByTags");
    const unique = extract("        function uniqueAlbumTags(tags) {", "        function writeAlbumTags", "uniqueAlbumTags");
    const group = extract("        function groupAlbumsByTag(albums) {", "        function prefixRenamePlan", "groupAlbumsByTag", { uniqueAlbumTags: unique });
    const albums = [{ id: "a", tags: ["travel", "family"] }, { id: "b", tags: ["TRAVEL"] }, { id: "c", tags: [] }];
    assert.deepEqual(Array.from(filter(albums, ["travel", "family"], false), album => album.id), ["a"]);
    assert.deepEqual(Array.from(filter(albums, [], true), album => album.id), ["c"]);
    assert.deepEqual(Array.from(filter(albums, ["family"], true), album => album.id), ["a", "c"]);
    const groups = group(albums);
    assert.deepEqual(Array.from(groups.keys()), ["travel", "family", "Sem tags"]);
    assert.deepEqual(Array.from(groups.get("travel"), album => album.id), ["a", "b"]);
});

scenario("batch rename previews five and skips exact existing prefix", () => {
    const plan = extract("        function prefixRenamePlan(items, prefix) {", "        function ", "prefixRenamePlan", { displayTitle: item => item.text || item.fileName });
    const items = Array.from({ length: 7 }, (_, index) => ({ id: String(index), text: index === 1 ? "Trip two" : `Photo ${index}`, fileName: `photo-${index}.jpg` }));
    const result = plan(items, "Trip ");
    assert.equal(result.preview.length, 5);
    assert.equal(result.skipped, 1);
    assert.equal(result.updates.length, 6);
    assert.deepEqual(JSON.parse(JSON.stringify(result.preview[0])), { id: "0", name: "Trip Photo 0" });
    assert.throws(() => plan(items, "  "), /prefix/i);
});

if (failures.length) {
    console.error(`Immich wave 3: ${failures.length}/${scenarioCount} scenarios failed.`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
} else console.log(`Immich wave 3: ${scenarioCount} scenarios passed.`);
