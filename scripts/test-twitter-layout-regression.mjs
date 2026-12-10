import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./twitter.user.js", import.meta.url), "utf8");
// The responsive browser suite checks column and composer geometry.
assert.match(
    source,
    /\[data-testid="tweetText"\]\s*\{\s*font-size:\s*calc\(1em \* var\(--tw-center-scale, 1\)\)/,
    "post text scales at the tweetText container",
);
const triggerStart = source.indexOf("    function findAccountMenuTrigger() {");
const triggerEnd = source.indexOf("\n    const setProxyAttribute", triggerStart);
assert.ok(triggerStart >= 0 && triggerEnd > triggerStart, "account trigger lookup can be tested independently");
const lookup = source.slice(triggerStart, triggerEnd).trim();
const currentTrigger = { label: "Menu da conta", popup: "menu", visible: true };
const englishTrigger = { label: "Account menu", popup: "menu", visible: true };
const hiddenTrigger = { label: "Menu da conta", popup: "menu", visible: false };
const lookupContext = {
    document: {
        querySelector() {
            return null;
        },
        querySelectorAll() {
            return [hiddenTrigger, currentTrigger];
        },
    },
};
for (const trigger of [currentTrigger, englishTrigger, hiddenTrigger]) {
    trigger.getAttribute = (name) =>
        name === "aria-label" ? trigger.label : name === "aria-haspopup" ? trigger.popup : null;
    trigger.getClientRects = () => (trigger.visible ? [{}] : []);
}
const findAccountMenuTrigger = vm.runInNewContext(`${lookup}\nfindAccountMenuTrigger`, lookupContext);
assert.equal(findAccountMenuTrigger(), currentTrigger, "visible current X account control wins over hidden duplicate");
lookupContext.document.querySelectorAll = () => [englishTrigger];
assert.equal(findAccountMenuTrigger(), englishTrigger, "the English accessible account control is supported");
const legacyTrigger = { legacy: true };
lookupContext.document.querySelector = () => legacyTrigger;
lookupContext.document.querySelectorAll = () => [];
assert.equal(findAccountMenuTrigger(), legacyTrigger, "legacy account switcher test id remains supported");
assert.match(
    source,
    /html\.tw-hideLeftSidebar header\[role="banner"\] \[data-tw-account-menu-source="avatar"\] svg/,
    "compact mode hides adjacent account glyphs without hiding the avatar trigger",
);
assert.match(
    source,
    /aria-label\*="conta" i/,
    "compact mode targets the live account menu even without the old test id",
);
assert.match(
    source,
    /data-tw-account-settings-entry[\s\S]*?entry\.setAttribute\("href", "\/settings"\)/,
    "the account menu entry opens the settings dialog",
);

console.log("Twitter post text and compact account regression: 8 assertions passed.");
