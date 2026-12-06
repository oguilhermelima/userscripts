import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./immich.user.js", import.meta.url), "utf8");

function extract(startMarker, endMarker, name, context = {}) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, `${name} exists`);
    return vm.runInNewContext(`${source.slice(start, end)}\n${name}`, context);
}

const isAlbumDeleteEntry = extract("        function isAlbumDeleteEntry(", "        function ", "isAlbumDeleteEntry", { DELETE_ICON: "M9,3V4H4V6H5V19" });
const albumCatalogViewValue = extract("        function albumCatalogViewValue(", "        function ", "albumCatalogViewValue");
const albumCatalogDescription = extract("        function albumCatalogDescription(", "        function ", "albumCatalogDescription");
const albumCatalogRenderNeeded = extract("        function albumCatalogRenderNeeded(", "        function ", "albumCatalogRenderNeeded");
const albumCoverAspectRatioValue = extract("        function albumCoverAspectRatioValue(", "        function ", "albumCoverAspectRatioValue");
const groupStart = source.indexOf("        function albumCatalogGroupAlbums(");
const groupEnd = source.indexOf("        function albumCatalogSortAlbums(", groupStart);
const groupHelpers = vm.runInNewContext(`${source.slice(groupStart, groupEnd)}\n({ albumCatalogGroupAlbums, albumCatalogSortGroups })`, { compareText: (a, b) => a < b ? -1 : a > b ? 1 : 0 });
const groupAlbums = groupHelpers.albumCatalogGroupAlbums;
const sortGroups = groupHelpers.albumCatalogSortGroups;
const sortAlbums = extract("        function albumCatalogSortAlbums(", "        function ", "albumCatalogSortAlbums", { compareText: (a, b) => a < b ? -1 : a > b ? 1 : 0 });
const albumControlSections = extract("        function albumControlSections(", "        function ", "albumControlSections");
const toggleCollapsed = extract("        function albumCatalogToggleCollapsed(", "        function ", "albumCatalogToggleCollapsed");

assert.equal(isAlbumDeleteEntry({ iconPath: "M9,3V4H4V6H5V19", albumRoute: true, menuKind: "album-options" }), true);
assert.equal(isAlbumDeleteEntry({ iconPath: "M9,3V4H4V6H5V19", albumRoute: true, menuKind: "asset-selection" }), false);
assert.equal(isAlbumDeleteEntry({ iconPath: "M9,3V4H4V6H5V19", albumRoute: false, menuKind: "album-options" }), false);
assert.equal(isAlbumDeleteEntry({ iconPath: "M13 19C13 19.7", albumRoute: true, menuKind: "album-options" }), false);

for (const value of ["cards", "list", "immich"]) assert.equal(albumCatalogViewValue(value), value);
for (const value of ["covers", "small", "large", "unknown", undefined]) assert.equal(albumCatalogViewValue(value), "cards");
assert.equal(albumCatalogDescription("First line\n[[tags: hidden, metadata]]\nFinal line"), "First line\nFinal line");
assert.equal(albumCatalogRenderNeeded("same", "same", false), true);
assert.equal(albumCatalogRenderNeeded("old", "same", true), true);
assert.equal(albumCatalogRenderNeeded("same", "same", true), false);
assert.equal(albumCoverAspectRatioValue(undefined), "3:4");
assert.equal(albumCoverAspectRatioValue("2:3"), "2:3");
const albums = [
    { id: "mine", albumName: "Z", albumUsers: [{ user: { id: "me", name: "Me" } }], endDate: "2024-01-01", assetCount: 1 },
    { id: "shared-b", albumName: "B", albumUsers: [{ user: { id: "b", name: "Bea" } }], endDate: "2022-01-01", assetCount: 3 },
    { id: "unknown", albumName: "Unknown", albumUsers: [{ user: { id: "a", name: "Ana" } }], endDate: null, startDate: null, createdAt: "2020-01-01", assetCount: 0 },
    { id: "shared-a", albumName: "A", albumUsers: [{ user: { id: "a", name: "Ana" } }], endDate: "2023-05-01", assetCount: 2 },
    { id: "no-date", albumName: "No date", albumUsers: [{ user: { id: "b", name: "Bea" } }], endDate: null, startDate: null, createdAt: null, assetCount: 0 },
];
assert.deepEqual(JSON.parse(JSON.stringify(groupAlbums(albums, "owner", "me").map(group => [group.key, group.label]))), [["me", "Meus álbuns"], ["a", "Ana"], ["b", "Bea"]]);
assert.deepEqual(JSON.parse(JSON.stringify(sortGroups(groupAlbums(albums, "year", "me"), "newest", "year").map(group => group.key))), ["2024", "2023", "2022", "2020", "unknown"]);
assert.deepEqual(JSON.parse(JSON.stringify(sortGroups([{ key: "B", label: "B" }, { key: "A", label: "A" }, { key: "unknown", label: "Unknown" }], "az", "owner").map(group => group.key))), ["A", "B", "unknown"]);
assert.deepEqual(JSON.parse(JSON.stringify(sortGroups([{ key: "2022", label: "2022" }, { key: "2024", label: "2024" }, { key: "unknown", label: "Unknown" }], "oldest", "year").map(group => group.key))), ["2022", "2024", "unknown"]);
assert.deepEqual(JSON.parse(JSON.stringify(sortAlbums([{ id: "b", albumName: "B" }, { id: "a", albumName: "A" }], "title", "asc").map(album => album.id))), ["a", "b"]);
assert.deepEqual(JSON.parse(JSON.stringify(albumControlSections("cards"))), ["mode", "aspect", "columns"]);
assert.deepEqual(JSON.parse(JSON.stringify(albumControlSections("list"))), ["mode"]);
assert.deepEqual(JSON.parse(JSON.stringify(albumControlSections("immich"))), ["mode"]);
assert.deepEqual(JSON.parse(JSON.stringify(toggleCollapsed({}, "year", "2024"))), { year: ["2024"] });

console.log("Immich fix 5: 24 scenarios passed.");
