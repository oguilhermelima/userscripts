import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./immich.user.js", import.meta.url), "utf8");
const failures = [];
const scenarioCount = 4;

function scenario(name, run) {
    try {
        run();
    } catch (error) {
        failures.push(`${name}: ${error.message}`);
    }
}

function extract(startMarker, endMarker, name, context = {}) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, `${name} exists`);
    return vm.runInNewContext(`${source.slice(start, end)}\n${name}`, context);
}

scenario("aspect ratio preference", () => {
    const parse = extract("        function aspectRatioValue(value) {", "        function ", "aspectRatioValue");
    assert.equal(parse("3:4"), "3:4");
    assert.equal(parse("2:3"), "2:3");
    assert.equal(parse("9:16"), "9:16");
    assert.equal(parse("square"), "square");
    assert.equal(parse(null), "3:4");
    assert.equal(parse("4:3"), "3:4");
    assert.equal(parse("bogus"), "3:4");
});

scenario("list row data tolerates optional metadata", () => {
    const row = extract("        function listRowData(item) {", "        function ", "listRowData");
    assert.deepEqual(JSON.parse(JSON.stringify(row({
        id: "video", isVideo: true, fileName: "clip.mp4", takenAt: "2025-01-02", duration: null, size: 0,
    }))), {
        id: "video", title: "clip.mp4", date: "2025-01-02", duration: "", size: "",
    });
    assert.deepEqual(JSON.parse(JSON.stringify(row({
        id: "photo", isVideo: false, fileName: "photo.jpg", takenAt: "2025-01-03", duration: 12.5, size: 1024,
    }))), {
        id: "photo", title: "photo.jpg", date: "2025-01-03", duration: "12.5", size: "1 KB",
    });
});

scenario("native smart search request", () => {
    const request = extract("        function searchRequest(query, page) {", "        function ", "searchRequest", {
        navigator: { language: "pt-BR" },
    });
    assert.deepEqual(JSON.parse(JSON.stringify(request(" beach ", 1))), {
        path: "/search/smart",
        method: "POST",
        body: { visibility: "timeline", page: 1, withExif: true, query: "beach", language: "pt-BR" },
    });
    assert.throws(() => request(" ", 1), /query/i);
    assert.throws(() => request("beach", 0), /page/i);
});

scenario("search pagination follows Immich page numbers", () => {
    const next = extract("        function nextSearchPage(response, page) {", "        function ", "nextSearchPage");
    assert.equal(next({ assets: { nextPage: "2" } }, 1), 2);
    assert.equal(next({ assets: { nextPage: null } }, 1), null);
    assert.equal(next({ assets: { nextPage: "3" } }, 2), 3);
    assert.equal(next({ assets: {} }, 2), null);
});

if (failures.length) {
    console.error(`Immich wave 2: ${failures.length}/${scenarioCount} scenarios failed.`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
} else {
    console.log(`Immich wave 2: ${scenarioCount} scenarios passed.`);
}
