import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./immich.user.js", import.meta.url), "utf8");

function extract(startMarker, endMarker, expression, context = {}) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, `${startMarker} exists`);
    return vm.runInNewContext(`${source.slice(start, end)}\n${expression}`, context);
}

const toggleSort = extract("        function albumCatalogToggleSortOrder(", "        function ", "albumCatalogToggleSortOrder");
const groupChoice = extract("        function albumCatalogGroupChoice(", "        function ", "albumCatalogGroupChoice");
const groupLabel = extract("        function albumCatalogGroupChipLabel(", "        function ", "albumCatalogGroupChipLabel");
const columnsAtWidth = extract("        function albumCatalogColumnsAtWidth(", "        function ", "albumCatalogColumnsAtWidth");

let saved = "asc";
const persist = value => { saved = value; };
let order = toggleSort(saved, persist);
assert.equal(order, "desc", "first click reverses ascending sort");
assert.equal(saved, "desc", "first reversal persists");
order = toggleSort(order, persist);
assert.equal(order, "asc", "second click reverses again");
assert.equal(saved, "asc", "second reversal persists");
assert.equal(toggleSort("unexpected", persist), "desc", "invalid saved direction recovers safely");

for (const choice of ["owner", "year", "none"]) {
    assert.deepEqual(JSON.parse(JSON.stringify(groupChoice(choice))), { mode: choice, tags: false });
}
assert.deepEqual(JSON.parse(JSON.stringify(groupChoice("tags"))), { mode: "none", tags: true });
assert.equal(groupLabel("owner", false), "Group by owner");
assert.equal(groupLabel("year", false), "Group by year");
assert.equal(groupLabel("none", false), "Group by none");
assert.equal(groupLabel("owner", true), "Group by tag");

assert.equal(columnsAtWidth("auto", 390), 2, "auto uses two columns on a phone");
assert.equal(columnsAtWidth(5, 390), 2, "manual columns are capped on a phone");
assert.equal(columnsAtWidth(5, 769), 5, "manual preference applies above mobile breakpoint");
assert.equal(columnsAtWidth("auto", 769), "auto", "desktop auto remains responsive");

console.log("Immich fix 6: 17 scenarios passed.");
