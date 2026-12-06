import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./immich.user.js", import.meta.url), "utf8");
const failures = [];
const scenarioCount = 5;

function scenario(name, run) {
    try {
        run();
    } catch (error) {
        failures.push(`${name}: ${error.message}`);
    }
}

function extract(startMarker, endMarker, name, context = {}) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start);
    assert.ok(start >= 0 && end > start, `${name} exists`);
    return vm.runInNewContext(`${source.slice(start, end)}\n${name}`, context);
}

// An action's success, confirmation cancellation and request failure all keep
// the original selection. Explicit deselection remains the clear control's job.
scenario("selection", () => {
    const actionStart = source.indexOf("        async function runAction(view, action, ids) {");
    const actionEnd = source.indexOf("        async function setAlbumCover", actionStart);
    const addStart = source.indexOf("        async function addToAlbum(view, album, ids) {");
    const addEnd = source.indexOf("        function saveFile", addStart);
    const dropStart = source.indexOf("        function dropCards(view, ids) {");
    const dropEnd = source.indexOf("        let toastTimer", dropStart);
    assert.ok(!source.slice(actionStart, actionEnd).includes("clearSelection(view)"), "actions do not clear the owner's selection");
    assert.ok(!source.slice(addStart, addEnd).includes("clearSelection(view)"), "adding to an album does not clear selection");
    assert.ok(!source.slice(dropStart, dropEnd).includes("view.selected.delete(id)"), "removing a card does not erase its selection");
    assert.match(source, /case 'clear':\s*clearSelection\(view\)/, "the owner's clear control still clears selection");
});

// Album creation mirrors Immich's native two-request flow: POST the name,
// then PUT all selected IDs to the returned album. Invalid input is rejected.
scenario("create album request", () => {
    const createRequest = extract("        function createAlbumRequest(name) {", "        function addAssetsToAlbumRequest", "createAlbumRequest");
    const addRequest = extract("        function addAssetsToAlbumRequest(albumId, ids) {", "        async function pickAlbum", "addAssetsToAlbumRequest");
    assert.deepEqual(JSON.parse(JSON.stringify(createRequest("  Weekend  "))), {
        method: "POST",
        body: { albumName: "Weekend" },
    });
    assert.deepEqual(JSON.parse(JSON.stringify(addRequest("album-id", ["asset-a", "asset-b"]))), {
        path: "/albums/album-id/assets",
        method: "PUT",
        body: { ids: ["asset-a", "asset-b"] },
    });
    assert.throws(() => createRequest("  "), /name/i);
    assert.throws(() => addRequest("", ["asset-a"]), /album/i);
    assert.throws(() => addRequest("album-id", []), /asset/i);
    assert.throws(() => addRequest("album-id", ["asset-a", ""]), /asset/i);
});

// File deletion remains exclusively Immich-owned; album removal is a separate
// operation and does not count as deleting the underlying assets.
scenario("native deletion", () => {
    const action = source.slice(source.indexOf("        async function runAction(view, action, ids) {"), source.indexOf("        async function setAlbumCover", source.indexOf("        async function runAction(view, action, ids) {")));
    assert.doesNotMatch(action, /case 'trash'|confirm\(`Mover .* para a lixeira|api\('\/assets',\s*\{\s*method:\s*'DELETE'/);
    assert.doesNotMatch(source, /label: 'Mover para a lixeira'.*runAction\(view, 'trash'/);
    assert.match(source, /source\.click\(\)/, "native actions are invoked through Immich's own controls");
});

scenario("native delete filtering", () => {
    const menuStart = source.indexOf("        function moreEntries(view) {");
    const filterStart = source.indexOf("            const rest = [...others, ...items]", menuStart);
    const wrapStart = source.indexOf("const entry = sourceEntry(source)", filterStart);
    const nativeActions = source.slice(filterStart, wrapStart);
    assert.ok(
        filterStart > menuStart && wrapStart > filterStart && /.filter\(source\s*=>[\s\S]*?return !path\.startsWith\(DELETE_ICON\);/.test(nativeActions),
        "moreEntries filters native delete actions before sourceEntry wraps them",
    );
});

// Album options retain every native entry, including its title-edit action.
scenario("native album title edit", () => {
    const nativeEdit = {
        classList: { add() {} },
        closest: () => null,
        parentElement: null,
        nextSibling: null,
    };
    const originalParent = {
        insertBefore(node) {
            node.parentElement = this;
        },
    };
    nativeEdit.parentElement = originalParent;
    const target = {
        prepend(node) {
            node.parentElement = this;
        },
        querySelector: () => nativeEdit.parentElement === target ? nativeEdit : null,
    };
    const view = { root: { querySelector: () => target } };
    const locations = new WeakMap();
    const attach = extract("        function attachNativeAlbumTitle(view) {", "        function restoreNativeAlbumTitle", "attachNativeAlbumTitle", {
        document: { querySelector: () => nativeEdit },
        nativeAlbumTitleLocations: locations,
    });
    const restore = extract("        function restoreNativeAlbumTitle(view) {", "        async function startCards", "restoreNativeAlbumTitle", {
        nativeAlbumTitleLocations: locations,
    });
    assert.equal(attach(view), nativeEdit);
    assert.equal(nativeEdit.parentElement, target);
    restore(view);
    assert.equal(nativeEdit.parentElement, originalParent);
});

if (failures.length) {
    console.error(`Immich wave 1: ${failures.length}/${scenarioCount} scenarios failed.`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
} else {
    console.log(`Immich wave 1: ${scenarioCount} scenarios passed.`);
}
