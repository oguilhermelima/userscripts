import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./twitter.user.js", import.meta.url), "utf8");

const skipStart = source.indexOf("    function skipNavEl(a) {");
const skipEnd = source.indexOf("\n    // acha o elemento nativo", skipStart);
assert.ok(skipStart >= 0 && skipEnd > skipStart, "sidebar filtering function exists");
const skipNavEl = vm.runInNewContext(
    `const isNativeMore = () => false; ${source.slice(skipStart, skipEnd)}\nskipNavEl`,
    {},
);
const navLink = (href) => ({
    closest: () => null,
    parentElement: null,
    getAttribute: (name) => (name === "href" ? href : null),
});
assert.equal(skipNavEl(navLink("/compose/articles")), false, "Articles remains a manageable navigation destination");
assert.equal(skipNavEl(navLink("/compose/post")), true, "the post composer action stays out of navigation settings");
assert.equal(skipNavEl(navLink("/compose/tweet")), true, "the legacy tweet composer action stays excluded");

assert.match(
    source,
    /tw-hideFloaters[\s\S]*?aria-label="Expandir o Grok"[\s\S]*?aria-label="Chat"/,
    "floaters target the current accessible X controls as well as legacy test ids",
);
// The responsive browser suite checks the real geometry of the current app frame.
assert.match(
    source,
    /div:has\(> div > button\[aria-label="Expandir o Grok"\]\) > div:has\(> button\[aria-label="Chat"\]\)/,
    "the whole floating Chat wrapper is hidden, including its background shell",
);
assert.doesNotMatch(
    source,
    /tw-hideFloaters :is\(button, \[role="button"\]\)\[aria-label="Chat"\]/,
    "the unrelated Chat destination in the left navigation is not selected",
);

const integrationStart = source.indexOf("    let inlineSettingsState = null;");
const integrationEnd = source.indexOf("\n    function syncSettingsShortcut()", integrationStart);
assert.ok(integrationStart >= 0 && integrationEnd > integrationStart, "native settings integration exists");

class ClassList {
    values = new Set();
    add(...names) {
        names.forEach((name) => this.values.add(name));
    }
    remove(...names) {
        names.forEach((name) => this.values.delete(name));
    }
    toggle(name, value) {
        if (value) this.values.add(name);
        else this.values.delete(name);
    }
}
const listeners = {};
const attrs = (initial = {}) => ({
    values: { ...initial },
    hasAttribute(name) {
        return name in this.values;
    },
    getAttribute(name) {
        return this.values[name] ?? null;
    },
    setAttribute(name, value) {
        this.values[name] = value;
    },
    removeAttribute(name) {
        delete this.values[name];
    },
    addEventListener(type, callback, capture) {
        (listeners[type] ||= []).push({ callback, capture });
    },
});
const nativeSection = { ...attrs(), isConnected: true };
const pane = {
    children: [],
    append(node) {
        node.parentElement?.children?.splice(node.parentElement.children.indexOf(node), 1);
        this.children.push(node);
        node.parentElement = this;
    },
    querySelector(selector) {
        return selector === ":scope > section" ? nativeSection : null;
    },
};
const nativeCurrent = { ...attrs({ "aria-current": "page" }), isConnected: true };
const customEntry = attrs();
const nav = {
    ...attrs(),
    parentElement: null,
    matches: () => false,
    querySelector: () => customEntry,
    querySelectorAll: () => (nativeCurrent.hasAttribute("aria-current") ? [nativeCurrent] : []),
};
const navWrapper = { children: [nav], parentElement: null, querySelector: () => null };
nav.parentElement = navWrapper;
const dialog = { ...attrs(), querySelector: (selector) => (selector === "nav" ? nav : null) };
const row = { children: [navWrapper, pane], parentElement: dialog };
navWrapper.parentElement = row;
const body = {
    children: [],
    append(node) {
        node.parentElement?.children?.splice(node.parentElement.children.indexOf(node), 1);
        this.children.push(node);
        node.parentElement = this;
    },
};
const NATIVE_SETTINGS_DIALOG = '[role="dialog"][aria-label="Configurações"]';
const document = {
    body,
    querySelector: (selector) => (selector === NATIVE_SETTINGS_DIALOG ? dialog : null),
    addEventListener(type, callback, capture) {
        (listeners[type] ||= []).push({ callback, capture });
    },
};
const panel = {
    ...attrs(),
    id: "tw-panel",
    classList: new ClassList(),
    parentElement: body,
    contains: () => false,
    querySelector: (selector) =>
        selector === ".tw-settings-title"
            ? {
                  focus() {
                      panel.focused = true;
                  },
              }
            : null,
};
body.children.push(panel);
const context = {
    document,
    NATIVE_SETTINGS_DIALOG,
    location: { pathname: "/settings" },
    MutationObserver: class {
        observe() {}
        disconnect() {}
    },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
};
const integration = vm.runInNewContext(
    `${source.slice(integrationStart, integrationEnd)}\n({ openSettingsPanelFromEntry, closeSettingsPanelContext })`,
    context,
);
assert.equal(integration.openSettingsPanelFromEntry(panel), true, "panel mounts inside native settings content");
assert.equal(panel.parentElement, pane);
assert.equal(panel.classList.values.has("open"), true);
assert.equal(panel.classList.values.has("tw-settings-context"), true);
assert.equal(panel.getAttribute("role"), "region", "the extension does not create a nested dialog");
assert.equal(
    nativeSection.hasAttribute("data-tw-settings-suspended"),
    true,
    "native section is suspended while editing",
);
assert.equal(panel.focused, true, "opening moves focus into the editor");
assert.equal(nativeCurrent.hasAttribute("aria-current"), false, "the underlying native item is deselected");
assert.equal(customEntry.getAttribute("aria-current"), "page", "the extension owns the visible selection");

const dismissListener = listeners.click.find((entry) => entry.capture)?.callback;
assert.equal(typeof dismissListener, "function", "native settings navigation has a dismiss handler");
dismissListener({ target: { nodeType: 1, closest: () => ({}) } });
assert.equal(
    nativeSection.hasAttribute("data-tw-settings-suspended"),
    false,
    "native content is restored when navigating away",
);
assert.equal(panel.parentElement, body, "the hidden editor returns to its normal host after dismissal");
assert.equal(panel.classList.values.has("open"), false, "the editor closes with the native section");
assert.equal(nativeCurrent.getAttribute("aria-current"), "page", "native selection is restored");
assert.equal(customEntry.hasAttribute("aria-current"), false);

console.log("Twitter current X DOM regression: 23 assertions passed.");
