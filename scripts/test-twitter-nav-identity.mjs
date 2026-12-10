import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./twitter.user.js", import.meta.url), "utf8");
const start = source.indexOf("    const canonicalNavPath =");
const end = source.indexOf("    // extrai {key,label,href,testid,icon,el}", start);
assert.ok(start >= 0 && end > start, "navigation identity helpers exist");

const context = { URL, location: { origin: "https://x.com" } };
const helpers = vm.runInNewContext(source.slice(start, end) + "\n({ canonicalNavPath, navIdentity, navKeyOf, dedupeNavConfig })", context);
assert.equal(helpers.canonicalNavPath("/"), "/home");
assert.equal(helpers.canonicalNavPath("/home/"), "/home");
assert.equal(helpers.navKeyOf({ href: "https://x.com/", testid: "old-home", label: "Home" }), "p:/home");
assert.equal(helpers.navIdentity({ href: "/home", testid: "new-home" }), "p:/home");

const config = [
    { key: "legacy-home-root", place: "bar" },
    { key: "legacy-home-route", place: "hidden" },
    { key: "notifications", place: "bar" },
];
const registry = {
    "legacy-home-root": { href: "/", label: "Página Inicial", testid: "old-home" },
    "legacy-home-route": { href: "/home/", label: "Home", testid: "new-home" },
    notifications: { href: "/notifications", label: "Notificações", testid: "notifications" },
};
assert.equal(helpers.dedupeNavConfig(config, registry), true);
assert.deepEqual(JSON.parse(JSON.stringify(config)), [
    { key: "legacy-home-root", place: "bar" },
    { key: "notifications", place: "bar" },
]);
assert.equal(helpers.dedupeNavConfig(config, registry), false, "repeated refreshes do not re-migrate aliases");

const selStart = source.indexOf("    function navSelFor(item) {");
const selEnd = source.indexOf("\n    // ---- render:", selStart);
assert.ok(selStart >= 0 && selEnd > selStart, "navigation selector helper exists");
const selectorContext = { NAV_SEL: "nav", URL, location: context.location, canonicalNavPath: helpers.canonicalNavPath };
const navSelFor = vm.runInNewContext(source.slice(selStart, selEnd).split("\n\n")[0] + "\nnavSelFor", selectorContext);
assert.equal(
    navSelFor({ href: "/", testid: "stale-home-id" }),
    'nav a[href$="/home"]:not([data-tw-inj])',
    "legacy Home route targets the current native Home link instead of injecting a clone",
);

const liveStart = source.indexOf("    function findLive(nav, key) {");
const liveEnd = source.indexOf("\n    // clona um item nativo", liveStart);
assert.ok(liveStart >= 0 && liveEnd > liveStart, "live navigation lookup exists");
const liveNavItem = { href: "/home", testid: "current-home", label: "Página inicial" };
const findLive = vm.runInNewContext(
    source.slice(liveStart, liveEnd) + "\nfindLive",
    {
        NAV_ITEM_SEL: "items",
        navReg: () => registry,
        skipNavEl: () => false,
        readEl: (node) => ({ ...node, key: helpers.navKeyOf(node) }),
        navIdentity: helpers.navIdentity,
    },
);
assert.equal(findLive({ querySelectorAll: () => [liveNavItem] }, "legacy-home-root"), liveNavItem,
    "a migrated Home preference resolves to the native current Home action");
console.log("Twitter navigation identity: 12 assertions passed.");
