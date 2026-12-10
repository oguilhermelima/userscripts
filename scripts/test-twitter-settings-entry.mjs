import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./twitter.user.js", import.meta.url), "utf8");
const start = source.indexOf("    function syncSettingsShortcut() {");
const end = source.indexOf("    // snapshot do config APLICADO", start);
assert.ok(start >= 0 && end > start, "settings shortcut implementation exists");

const settingsNav = {
    entries: [],
    querySelector(selector) {
        if (selector === "[data-tw-settings-entry]") return this.entries.find((link) => link.attrs["data-tw-settings-entry"] != null) || null;
        const href = selector.match(/href="([^"]+)"/)?.[1];
        return this.entries.find((link) => href ? link.href === href : link.href.startsWith("/settings/")) || null;
    },
    append(entry) {
        this.entries.push(entry);
    },
    insertBefore(entry, target) {
        const current = this.entries.indexOf(entry);
        if (current >= 0) this.entries.splice(current, 1);
        const index = this.entries.indexOf(target);
        this.entries.splice(index < 0 ? this.entries.length : index, 0, entry);
    },
};
let opened = false,
    focused = false;
let settingsClickHandler = null;
const textSpan = () => ({ textContent: "Mais", querySelector: () => null });
function makeLink(href) {
    const icon = { innerHTML: "native" };
    const span = textSpan();
    const link = {
        href,
        attrs: { href },
        parentElement: settingsNav,
        get nextSibling() {
            return settingsNav.entries[settingsNav.entries.indexOf(this) + 1] || null;
        },
        closest(selector) {
            return selector === 'nav, [role="navigation"]' || selector === 'nav, [role="navigation"]'
                ? settingsNav
                : null;
        },
        matches(selector) {
            return selector === "a";
        },
        getAttribute(name) {
            return this.attrs[name] || null;
        },
        setAttribute(name, value) {
            this.attrs[name] = value;
        },
        removeAttribute(name) {
            delete this.attrs[name];
        },
        querySelector(selector) {
            return selector === "svg" ? icon : null;
        },
        querySelectorAll(selector) {
            return selector === "span" ? [span] : [];
        },
        cloneNode() {
            const clone = makeLink(href);
            clone.icon = clone.querySelector("svg");
            clone.span = clone.querySelectorAll("span")[0];
            return clone;
        },
        addEventListener(type, fn) {
            if (type === "click") this.click = fn;
        },
        append() {
            this.appendedText = true;
        },
    };
    link.icon = icon;
    link.span = span;
    return link;
}
const links = ["account", "security", "privacy", "display", "more"].map((name) => makeLink(`/settings/${name}`));
settingsNav.entries = [...links];
const panel = {
    classList: {
        values: new Set(),
        add(...names) {
            names.forEach((name) => this.values.add(name));
        },
    },
    querySelector: () => ({
        focus() {
            focused = true;
        },
    }),
};
const document = {
    querySelector(selector) {
        return selector === "[data-tw-settings-entry]" && settingsNav.entries.length ? settingsNav.entries[0] : null;
    },
    querySelectorAll() {
        return links;
    },
    getElementById(id) {
        return id === "tw-panel" ? panel : null;
    },
    createTextNode(text) {
        return { text };
    },
    addEventListener(type, handler, capture) {
        if (type === "click" && capture) settingsClickHandler = handler;
    },
};
const context = {
    document,
    GEAR: "<gear />",
    NATIVE_SETTINGS_DIALOG: '[role="dialog"][aria-label="Configurações"]',
    settingsShortcutList: () => settingsNav,
    settingsShortcutBound: false,
    openSettingsPanelFromEntry() {
        opened = true;
        panel.classList.add("tw-settings-context", "open");
        panel.querySelector(".tw-settings-title")?.focus();
    },
};
const syncSettingsShortcut = vm.runInNewContext(source.slice(start, end) + "\nsyncSettingsShortcut", context);

syncSettingsShortcut();
assert.equal(settingsNav.entries.length, 6, "entry is added to the settings navigation");
const entry = settingsNav.querySelector("[data-tw-settings-entry]");
assert.equal(links[3].nextSibling, entry, "Appearance is the fallback when Languages has not mounted");
assert.equal(entry.attrs.href, "#tw-panel");
assert.equal(entry.attrs["aria-label"], "Personalização");
assert.equal(entry.span.textContent, "Personalização");
assert.equal(entry.icon.innerHTML, "<gear />");
const languages = makeLink("/settings/languages");
languages.span.textContent = "Langues";
settingsNav.insertBefore(languages, links[4]);
syncSettingsShortcut();
assert.equal(languages.nextSibling, entry, "the same entry follows Languages regardless of its translated label");
assert.equal(entry.nextSibling, links[4], "the new position preserves native item order");
syncSettingsShortcut();
assert.equal(settingsNav.entries.length, 7, "repeated DOM refreshes do not duplicate the entry");
assert.equal(opened, false, "the shortcut appears without building the editor");

let prevented = false,
    stopped = false;
settingsClickHandler({
    target: {
        nodeType: 1,
        closest(selector) {
            return selector === "[data-tw-settings-entry]" ? entry : null;
        },
    },
    preventDefault() {
        prevented = true;
    },
    stopImmediatePropagation() {
        stopped = true;
    },
});
assert.equal(prevented && stopped, true, "opening the panel intercepts X navigation before it can consume the link");
assert.equal(panel.classList.values.has("open") && panel.classList.values.has("tw-settings-context"), true);
assert.equal(opened && focused, true, "opening the entry moves focus into the newly created editor");
console.log("Twitter settings entry: 14 assertions passed.");
