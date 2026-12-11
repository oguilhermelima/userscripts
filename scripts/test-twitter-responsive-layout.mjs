import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const directory = mkdtempSync(join(tmpdir(), "twitter-responsive-layout-"));
const fixture = join(directory, "index.html");
const source = readFileSync(new URL("./twitter.user.js", import.meta.url), "utf8");
let page;

function orca(...args) {
    const output = execFileSync(process.env.ORCA_CLI_COMMAND || "orca", [...args, "--json"], {
        encoding: "utf8",
        maxBuffer: 1024 * 1024,
    });
    const response = JSON.parse(output);
    assert.equal(response.ok, true);
    return response.result;
}

const measure = `() => {
    const main = document.querySelector("main");
    const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect();
    const center = rect("[data-testid=primaryColumn], main:not([role=main])");
    const right = rect("main + aside, [data-testid=sidebarColumn]");
    const row = rect(".row, .legacy-row");
    const nav = rect("nav");
    return {
        viewport: innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        maximum: getComputedStyle(main).getPropertyValue("--x-main-column-width").trim(),
        center: center.width,
        post: rect("article").width,
        left: nav.width,
        leftGap: nav.width ? center.left - nav.right : 0,
        right: right.width,
        rightGap: right.width ? right.left - center.right : 0,
        rightEnd: right.width ? right.right : center.right,
        rowWidth: row.width,
        rowEnd: row.right,
        start: center.left,
        unrelatedAside: rect("main aside")?.width || 0,
        composerLabel: !!rect(".native-composer .tw-compose-label")?.width,
        composerIcon: !!rect(".native-composer .tw-compose-content svg")?.width,
    };
}`;

try {
    // The fixture mirrors the structural classes and custom properties observed in X.
    // Run the complete script in the head, before any of the columns exist.
    writeFileSync(
        fixture,
        `<!doctype html><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Twitter layout regression</title>
        <style>
            body { margin: 0 }
            [class~="group/app-frame"] {
                width: 100%; max-width: 1024px; margin-inline: auto;
                --x-main-column-width: 600px; --x-sidebar-wide: 0;
            }
            .outer { display: grid; justify-content: center;
                grid-template-columns: auto minmax(0, var(--x-main-column-width)); }
            .rail { display: none }
            .rail > div { --x-sidebar-open: 1;
                --x-sidebar-expanded: calc(var(--x-sidebar-wide) * var(--x-sidebar-open));
                container-type: inline-size;
                width: calc(72px + 184px * var(--x-sidebar-wide) * var(--x-sidebar-open)); }
            .rail nav { padding-block-end: 12px; }
            .rail nav > button { display: block; height: 48px; }
            .fixture-rail-footer { padding-inline: 8px; }
            #fixture-avatar { width: 56px; padding: 8px; border: 0; text-align: start; }
            #fixture-avatar img { display: block; width: 40px; height: 40px; }
            .text-headline1 { font-size: 20px; line-height: 24px; }
            .native-composer > span:nth-child(2) { display: none; }
            @container (min-width: 200px) { .native-composer > span:nth-child(2) { display: inline; } }
            .native-composer { background: rgb(25, 25, 25); }
            .row { display: grid; grid-column-start: 2; min-width: 0; }
            main { width: 100%; max-width: var(--x-main-column-width); margin-inline: auto; }
            .timeline { max-width: var(--x-timeline-max-width, 600px); margin-inline: auto; }
            ul { margin: 0; padding: 0; list-style: none; }
            main + aside { display: none; }
            @media (min-width: 640px) { .rail { display: block; } }
            @media (min-width: 1024px) {
                .outer { grid-template-columns: auto 1fr; }
                .row { grid-template-columns: var(--x-main-column-width) minmax(0, 1fr); }
                main + aside { display: block; }
            }
            @media (min-width: 1280px) {
                [class~="group/app-frame"] { --x-sidebar-wide: 1; max-width: 1280px; }
            }
            .legacy-shell { display: flex; }
            .legacy-shell header > div { width: 72px; }
            .legacy-shell header a { display: inline-block; width: 100%; min-height: 44px; }
            .legacy-row { display: flex; }
            .legacy-primary { width: 600px; }
            .legacy-sidebar { width: 350px; margin-inline: 20px 60px; }
            .legacy-shell svg { width: 16px; height: 16px; }
            @media (min-width: 1265px) {
                .legacy-shell header > div { width: 256px; }
            }
            .settings-fixture { position: fixed; inset: 64px; z-index: 100;
                background: var(--x-bg-modal); color: var(--x-fg-primary); }
            .settings-fixture nav { width: 160px; }
            .settings-fixture nav a { display: block; }
            .settings-row { display: flex; height: 100%; }
            .settings-pane { position: relative; flex: 1; }
            .settings-pane > section { height: 100%; }
        </style>
        <script>
            const readLayout = ${measure};
            {
                const defaultPrefs = { wide: true, centerW: 940, minimalCompose: true, siteScale: 110, rightFont: true, rightScale: 120,
                    capMedia: true, mediaHeight: 40, blurMedia: true };
                const {fixturePath = "/home", ...pref} = window.location.hash
                    ? JSON.parse(decodeURIComponent(window.location.hash.slice(1)))
                    : defaultPrefs;
                const saved = JSON.stringify(pref);
                const localStorage = { getItem: (key) => key === "tw-panel-settings-v1" ? saved : null,
                    setItem(_key, text) { window.savedFixturePrefs = JSON.parse(text); } };
                const navigator = { clipboard: { writeText(value) {
                    if (window.rejectClipboard) return Promise.reject(new Error("Clipboard blocked"));
                    window.copiedFixtureLink = value;
                    return Promise.resolve();
                } } };
                window.fixturePath = fixturePath;
                const location = { get pathname() { return window.fixturePath; }, origin: "https://x.com" };
                ${source.replace(/<\/script/gi, "<\\/script")}
            }
            document.addEventListener("DOMContentLoaded", () => {
                document.addEventListener("mousedown", (event) => {
                    if (event.target.closest("[data-engagement-action=share]")) {
                        window.nativeSharePresses = (window.nativeSharePresses || 0) + 1;
                    }
                });
                document.addEventListener("click", (event) => {
                    const tab = event.target.closest("#fixture-tabs [role=tab]");
                    if (tab) {
                        window.fixtureTabClicks = (window.fixtureTabClicks || 0) + 1;
                        for (const peer of tab.parentElement.querySelectorAll("[role=tab]")) {
                            peer.setAttribute("aria-selected", String(peer === tab));
                            peer.tabIndex = peer === tab ? 0 : -1;
                        }
                    }
                    if (event.target.closest("[data-engagement-action=share]")) {
                        window.clipboardNativeFallback = (window.clipboardNativeFallback || 0) + 1;
                    }
                    if (event.target.closest("#sidebar-compose-post")) {
                        event.preventDefault();
                        window.nativeComposeActivations = (window.nativeComposeActivations || 0) + 1;
                    }
                });
                window.firstLayout = readLayout();
                requestAnimationFrame(() => {
                    window.firstFrame = readLayout();
                    document.documentElement.dataset.firstFrame = "";
                });
                window.openThread = () => {
                    const row = document.querySelector(".row");
                    const next = row.cloneNode(true);
                    next.querySelector("#tw-toggle-right-btn")?.remove();
                    next.querySelector("#fixture-post").textContent = "Thread";
                    row.replaceWith(next);
                    return readLayout();
                };
                window.mountLegacy = () => {
                    const legacy = document.querySelector("#legacy-layout").content.cloneNode(true);
                    document.querySelector(".outer").parentElement.replaceWith(legacy);
                };
                window.setFixturePath = (pathname) => {
                    window.fixturePath = pathname;
                    navigation.dispatchEvent(new Event("currententrychange"));
                };
                window.openNativeSettings = () => {
                    const returnPath = window.fixturePath;
                    setFixturePath("/settings");
                    const template = document.querySelector("#native-settings");
                    const dialog = template.content.firstElementChild.cloneNode(true);
                    const close = () => {
                        setFixturePath(returnPath);
                        dialog.remove();
                    };
                    dialog.querySelector("section button").addEventListener("click", close);
                    dialog.addEventListener("keydown", (event) => { if (event.key === "Escape") close(); });
                    document.body.append(dialog);
                };
                window.setPanelControl = (label, value) => {
                    const control = document.querySelector('#tw-panel [aria-label="' + label + '"]') ||
                        [...document.querySelectorAll("#tw-panel label")].find((node) => node.textContent.trim() === label)?.querySelector("input");
                    if (control.type === "checkbox") {
                        if (control.checked !== value) control.click();
                    } else {
                        control.value = value;
                        control.dispatchEvent(new Event("input", { bubbles: true }));
                    }
                };
            });
        </script>
        <div class="group/app-frame"><div class="outer">
            <div class="rail"><div class="[transition-property:--x-sidebar-open]"><div>
                <nav aria-label="Principal"><button>Home</button><button id="fixture-last-nav">More</button></nav>
                <div><a id="sidebar-compose-post" class="native-composer" href="/compose/post" aria-label="Post"><span><svg></svg></span><span>Post</span></a></div>
            </div><div class="fixture-rail-footer"><button id="fixture-avatar" aria-label="Menu da conta" aria-haspopup="menu"><img alt="Avatar"></button></div></div></div>
            <div class="row"><main class="max-w-(--x-main-column-width)">
                <div id="fixture-tabs" role="tablist">
                    <button id="fixture-for-you" role="tab" aria-selected="true" tabindex="0"><span aria-hidden="true">For you</span><span>For you</span></button>
                    <button id="fixture-following" role="tab" aria-selected="false" tabindex="-1"><span aria-hidden="true">Following</span><span>Following</span></button>
                    <button id="fixture-sports" role="tab" aria-selected="false" tabindex="-1"><span aria-hidden="true">NBA</span><span>NBA</span></button>
                </div>
                <div class="timeline"><ul><li><div role="article" data-href="/synthetic/status/12345?s=20&t=test">
                    <article><span id="fixture-post">Post</span><a href="/quoted/status/67890"><time>Yesterday</time></a>
                    <div id="fixture-media" data-testid="tweetPhoto" style="width:100px;height:600px"><div style="background-image:linear-gradient(red, blue)"></div></div>
                    <button id="fixture-share" data-engagement-action="share" aria-label="Compartilhar"><svg></svg></button></article>
                </div></li></ul></div>
                <aside>Article context</aside>
            </main><aside><div id="fixture-search"><form role="search"><input aria-label="Buscar"></form></div><h2 id="fixture-right-text" class="text-headline1">Right column</h2></aside></div>
        </div></div>
        <template id="native-settings">
            <div role="dialog" aria-label="Paramètres" data-slot="xds-modal-surface" class="settings-fixture">
                <div class="settings-row"><nav>
                    <a href="/settings/account" aria-current="page"><span>Account</span></a>
                    <a href="/settings/security"><span>Security</span></a>
                    <a href="/settings/display"><span>Appearance</span></a>
                    <a href="/settings/more"><span>More</span></a>
                </nav><div class="settings-pane"><section><button aria-label="Fermer"><svg data-icon="icon-close-md"></svg></button></section></div></div>
            </div>
        </template>
        <template id="legacy-layout">
            <div class="legacy-shell">
                <header role="banner"><div><div><div>
                    <nav role="navigation">Navigation</nav>
                    <a href="/compose/post" aria-label="Post"><svg></svg></a>
                </div></div></div></header>
                <main role="main"><div><div class="legacy-row">
                    <div class="legacy-primary" data-testid="primaryColumn"><article>Post</article></div>
                    <div class="legacy-sidebar" data-testid="sidebarColumn">Right column</div>
                </div></div></main>
            </div>
        </template>`,
    );

    page = orca("tab", "create", "--headless", "--url", pathToFileURL(fixture).href).browserPageId;
    const browser = (...args) => orca(...args, "--page", page);
    const evaluate = (expression) => {
        const { result } = browser("eval", "--expression", expression);
        try {
            return JSON.parse(result);
        } catch {
            return result;
        }
    };
    const setWidth = (width) => browser("viewport", "--width", String(width), "--height", "900");
    const current = () => evaluate("readLayout()");
    const toggle = (side) => {
        browser("wait", "--fn", `() => !!document.querySelector("#tw-toggle-${side}-btn")`);
        return evaluate(`(document.querySelector("#tw-toggle-${side}-btn").click(), readLayout())`);
    };

    const first = evaluate("window.firstLayout");
    assert.equal(first.maximum, "940px", "the preferred width applies when the columns first exist");
    assert.equal(first.post, first.center, "the actual post expands on initial load");
    browser("wait", "--selector", "html[data-first-frame]");
    assert.deepEqual(evaluate("window.firstFrame"), first, "the first frame keeps the startup geometry");
    assert.deepEqual(
        evaluate(
            '({cap:document.documentElement.classList.contains("tw-capMedia"), blur:document.documentElement.classList.contains("tw-blurMedia"), size:document.querySelector("#fixture-media").getBoundingClientRect().height})',
        ),
        { cap: false, blur: false, size: 600 },
        "obsolete settings leave native media geometry alone",
    );
    browser("reload");
    assert.deepEqual(evaluate("window.firstLayout"), first, "reload starts with the same geometry");

    const widths = [390, 768, 1000, 1023, 1024, 1244, 1264, 1265, 1279, 1280, 1600, 1920];
    setWidth(1920);
    for (const compact of [false, true]) {
        for (const viewport of widths) {
            setWidth(viewport);
            const layout = current();
            const scenario = `${viewport}px, compact preference ${compact}`;
            const expectedNav = viewport < 640 ? 0 : viewport < 1280 || compact ? 72 : 256;
            assert.equal(layout.viewport, viewport, scenario);
            assert.equal(layout.left, expectedNav, `${scenario}: keeps the native nav breakpoint`);
            assert.equal(layout.composerLabel, expectedNav === 256, `${scenario}: the composer follows the nav mode`);
            assert.equal(layout.composerIcon, expectedNav > 0, `${scenario}: the composer always has an icon when the rail is visible`);
            assert.ok(
                layout.scrollWidth <= viewport && layout.rightEnd <= viewport,
                `${scenario}: no horizontal overflow`,
            );
            assert.ok(layout.center <= 940, `${scenario}: center respects the pixel preference`);
            assert.equal(layout.post, layout.center, `${scenario}: posts fill the center`);
            assert.equal(layout.right > 0, viewport >= 1024, `${scenario}: uses X's sidebar breakpoint`);
            assert.ok(layout.right <= viewport / 3, `${scenario}: right rail stays bounded`);
            if (viewport >= 1280)
                assert.equal(layout.right, 340, `${scenario}: the right rail keeps its desktop width`);
            assert.equal(
                layout.rowWidth,
                layout.center + layout.rightGap + layout.right,
                `${scenario}: row contains its tracks`,
            );
            assert.equal(layout.rightEnd, layout.rowEnd, `${scenario}: no trailing margin is reserved`);
        }
        toggle("left");
    }

    const desktop = current();
    assert.equal(desktop.center, 940);
    assert.ok(desktop.post > 600, "the timeline can grow beyond its previous 600px cap");
    assert.equal(desktop.left, 256);
    assert.equal(desktop.right, 340);
    assert.equal(
        evaluate('getComputedStyle(document.querySelector("#fixture-right-text")).fontSize'),
        "24px",
        "legacy enabled sidebar font wins over the old global font",
    );
    assert.equal(
        evaluate('getComputedStyle(document.querySelector("#fixture-sports")).display'),
        "none",
        "duplicated accessible markup does not keep sports tabs visible",
    );
    assert.equal(
        evaluate(`(() => {
        const composer = document.querySelector("#sidebar-compose-post").getBoundingClientRect();
        const last = document.querySelector("#fixture-last-nav").getBoundingClientRect();
        return composer.top - last.bottom;
    })()`),
        0,
        "the composer follows the same vertical rhythm as the preceding nav items",
    );
    assert.equal(desktop.rightGap, 16, "a visible rail is separated by one grid gap");
    assert.equal(desktop.leftGap, desktop.rightGap, "the two rails share a gutter size");
    assert.equal(
        evaluate('document.querySelector("#fixture-avatar").previousElementSibling?.id === "tw-toggle-left-btn"'),
        true,
    );
    assert.equal(
        evaluate('document.querySelector("#fixture-search form").nextElementSibling?.id === "tw-toggle-right-btn"'),
        true,
    );
    assert.equal(
        evaluate('({bg:getComputedStyle(document.querySelector("#sidebar-compose-post")).backgroundColor}).bg'),
        "rgba(0, 0, 0, 0)",
    );
    for (let replacement = 0; replacement < 3; replacement++) {
        assert.deepEqual(evaluate("openThread()"), desktop, "replacing the row preserves geometry synchronously");
        browser("wait", "--selector", "#tw-toggle-left-btn");
        assert.equal(
            evaluate('document.querySelectorAll("#tw-toggle-right-btn").length'),
            1,
            "refresh mounts one control pair",
        );
    }
    const compact = toggle("left");
    assert.equal(compact.left, 72);
    assert.equal(
        evaluate(`(() => {
        const bounds = (selector) => document.querySelector(selector).getBoundingClientRect();
        const center = ({left, width}) => left + width / 2;
        return center(bounds("#tw-toggle-left-btn")) - center(bounds("#fixture-avatar img"));
    })()`),
        0,
        "the sidebar button aligns with the avatar in compact mode",
    );
    assert.equal(compact.right, desktop.right);
    evaluate('(document.querySelector("#tw-toggle-right-btn").focus(), true)');
    const hidden = toggle("right");
    assert.equal(hidden.right, 0);
    assert.equal(hidden.center, 940);
    assert.equal(hidden.rowWidth, hidden.center, "hiding the rail removes its track and gap");
    assert.equal(hidden.unrelatedAside, 940, "hiding the rail preserves asides within the reading column");
    assert.equal(
        evaluate("({focus:document.activeElement.id}).focus"),
        "tw-toggle-right-btn",
        "the reopener retains focus",
    );
    assert.equal(
        evaluate('document.querySelector("main").contains(document.querySelector("#tw-toggle-right-btn"))'),
        true,
    );
    assert.deepEqual(
        evaluate(
            '(document.querySelector("#tw-toggle-right-btn").click(), document.querySelector("#tw-toggle-left-btn").click(), readLayout())',
        ),
        desktop,
    );

    const openSettings = () => {
        evaluate("(openNativeSettings(), true)");
        browser("wait", "--selector", "[data-tw-settings-entry]");
        evaluate('(document.querySelector("[data-tw-settings-entry] a, a[data-tw-settings-entry]").click(), true)');
        browser("wait", "--selector", "#tw-panel.open");
    };
    const setControl = (label, value) =>
        evaluate(`(setPanelControl(${JSON.stringify(label)}, ${JSON.stringify(value)}), readLayout())`);
    assert.equal(
        evaluate("(openNativeSettings(), readLayout())").center,
        940,
        "native settings keeps the reading width from opening",
    );
    browser("wait", "--selector", "[data-tw-settings-entry]");
    assert.equal(evaluate('document.querySelector("[data-tw-settings-entry]").previousElementSibling.getAttribute("href")'), "/settings/display");
    evaluate(`(() => {
        const nav = document.querySelector(".settings-fixture nav");
        const languages = document.createElement("a");
        languages.href = "/settings/languages";
        languages.textContent = "Langues";
        nav.append(languages);
        return true;
    })()`);
    browser("wait", "--selector", '.settings-fixture a[href="/settings/languages"] + [data-tw-settings-entry]');
    assert.equal(evaluate('document.querySelectorAll("[data-tw-settings-entry]").length'), 1);
    evaluate('(document.querySelector("[data-tw-settings-entry] a, a[data-tw-settings-entry]").click(), true)');
    browser("wait", "--selector", "#tw-panel.open");
    assert.equal(
        evaluate('document.querySelector(".settings-fixture nav [aria-current=page]").textContent'),
        "Personalização",
    );
    assert.equal(evaluate("document.activeElement.className"), "tw-settings-title");
    assert.equal(evaluate('document.querySelector("#tw-panel .tw-settings-title").textContent'), "Personalização");
    const composer = () => evaluate(`(() => {
        const button = document.querySelector("#sidebar-compose-post");
        return {
            label: button.getAttribute("aria-label"),
            background: getComputedStyle(button).backgroundColor,
            custom: !!button.querySelector(".tw-compose-content"),
            text: button.querySelector(".tw-compose-label")?.getBoundingClientRect().width > 0,
            href: button.getAttribute("href"),
        };
    })()`);
    const minimalComposer = { label: "Novo post", background: "rgba(0, 0, 0, 0)", custom: true, text: true, href: "/compose/post" };
    const nativeComposer = { label: "Post", background: "rgb(25, 25, 25)", custom: false, text: false, href: "/compose/post" };
    assert.deepEqual(composer(), minimalComposer);
    setControl("Botão de novo post minimalista", false);
    assert.deepEqual(composer(), nativeComposer);
    setControl("Navegação compacta (só ícones)", true);
    assert.deepEqual(composer(), nativeComposer);
    setControl("Botão de novo post minimalista", true);
    assert.deepEqual(composer(), { ...minimalComposer, text: false });
    assert.equal(evaluate("window.savedFixturePrefs.minimalCompose"), true);
    setControl("Navegação compacta (só ícones)", false);
    assert.deepEqual(composer(), minimalComposer);
    evaluate(`(() => {
        const search = document.querySelector("#tw-panel input[type=search]");
        search.value = "largura";
        search.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
    })()`);
    assert.deepEqual(
        evaluate(
            '[...document.querySelectorAll("#tw-panel .tw-sec:not([hidden]) .tw-row:not([hidden]), #tw-panel .tw-sec:not([hidden]) .tw-slider:not([hidden])")].map(row => row.querySelector(".tw-option-title").textContent)',
        ),
        ["Largura ampla", "Largura máxima central (px)"],
    );
    evaluate(`(() => {
        const search = document.querySelector("#tw-panel input[type=search]");
        search.value = "";
        search.dispatchEvent(new Event("input", { bubbles: true }));
        document.querySelector(".tw-section-link").focus();
        return true;
    })()`);
    browser("keypress", "--key", "Enter");
    assert.equal(evaluate('document.querySelector("#tw-panel .tw-settings-title").textContent'), "Conteúdo");
    assert.deepEqual(
        evaluate(
            '[...document.querySelectorAll("#tw-panel .tw-sec:not([hidden]) .tw-subsection h3")].map(h => h.textContent)',
        ),
        ["Layout e fonte", "Contadores e botões", "Preferências do feed"],
    );
    assert.equal(
        evaluate(
            'getComputedStyle(document.querySelector("#tw-panel .tw-sec:not([hidden]) .tw-subsection")).borderTopWidth',
        ),
        "0px",
    );
    assert.equal(
        evaluate(
            'getComputedStyle(document.querySelector("#tw-panel .tw-sec:not([hidden]) .tw-subsection + .tw-subsection")).borderTopWidth',
        ),
        "1px",
        "subsections have a single divider",
    );
    assert.equal(
        evaluate(`[...document.querySelectorAll("#tw-panel .tw-sec :is(input,select)[aria-describedby]")].every(input =>
        !!document.getElementById(input.getAttribute("aria-describedby"))?.textContent.trim())`),
        true,
    );
    evaluate('(document.querySelector(".tw-settings-back").click(), true)');
    assert.equal(evaluate("document.activeElement.className"), "tw-section-link");
    for (const [background, foreground, accent] of [
        ["rgb(250, 250, 250)", "rgb(15, 20, 25)", "rgb(29, 155, 240)"],
        ["rgb(30, 39, 50)", "rgb(247, 249, 249)", "rgb(255, 173, 31)"],
        ["rgb(20, 20, 20)", "rgb(255, 255, 255)", "rgb(249, 24, 128)"],
    ]) {
        const colors = evaluate(`(() => {
            const dialog = document.querySelector(".settings-fixture");
            dialog.style.setProperty("--x-bg-modal", "${background}");
            dialog.style.setProperty("--x-fg-primary", "${foreground}");
            dialog.style.setProperty("--x-btn-brand", "${accent}");
            const panel = getComputedStyle(document.querySelector("#tw-panel"));
            return [panel.backgroundColor, panel.color, getComputedStyle(document.querySelector(".tw-slider input")).accentColor];
        })()`);
        assert.deepEqual(
            colors,
            [background, foreground, accent],
            "the mounted panel follows native theme tokens live",
        );
    }
    const readFonts = () =>
        evaluate(`(() => {
        const font = (selector) => getComputedStyle(document.querySelector(selector)).fontSize;
        return {post: font("#fixture-post"), control: font(".tw-rowlbl"), right: font("#fixture-right-text"), left: font("#fixture-last-nav")};
    })()`);
    const fontBefore = readFonts();
    assert.equal(
        setControl("Largura máxima central (px)", 820).center,
        820,
        "the background width updates while the editor is mounted",
    );
    assert.equal(setControl("Navegação compacta (só ícones)", true).left, 72);
    assert.equal(setControl("Ocultar sidebar direita", true).right, 0);
    setControl("Tamanho da fonte (%)", 150);
    const fontAfter = readFonts();
    assert.deepEqual(
        fontAfter,
        { ...fontBefore, right: "30px" },
        "only the right sidebar scales while settings is open",
    );
    assert.equal(evaluate("window.savedFixturePrefs.rightScale"), 150);
    assert.equal(evaluate('"siteScale" in window.savedFixturePrefs'), false);
    setControl("Esconder abas de esporte (NBA…)", false);
    assert.equal(evaluate('getComputedStyle(document.querySelector("#fixture-sports")).display') === "none", false);
    evaluate('(document.querySelector("#fixture-sports").click(), true)');
    assert.equal(evaluate('document.querySelector("#fixture-sports").getAttribute("aria-selected") === "true"'), true);
    setControl("Esconder abas de esporte (NBA…)", true);
    assert.equal(evaluate('getComputedStyle(document.querySelector("#fixture-sports")).display'), "none");
    assert.equal(evaluate('document.querySelector("#fixture-sports").getAttribute("aria-selected") === "true"'), true);
    assert.equal(evaluate("window.fixtureTabClicks"), 1, "hiding even a selected sports tab makes no navigation click");
    assert.equal(
        evaluate('document.querySelector("#fixture-for-you").tabIndex'),
        0,
        "a visible tab remains keyboard reachable",
    );
    setControl("Esconder abas de esporte (NBA…)", false);
    assert.equal(
        evaluate('document.querySelector("#fixture-for-you").tabIndex'),
        -1,
        "showing the selected tab restores the original tab order",
    );
    setControl("Esconder abas de esporte (NBA…)", true);
    assert.equal(evaluate("window.savedFixturePrefs.hideSportsTabs"), true);
    browser("click", "--selector", "#tw-panel .tw-x");
    browser("wait", "--selector", ".settings-fixture", "--state", "hidden");
    assert.equal(current().center, 820);
    assert.equal(current().left, 72);
    assert.equal(current().right, 0);
    assert.deepEqual(readFonts(), fontAfter);
    openSettings();
    const groups = evaluate('[...document.querySelectorAll("#tw-panel .tw-section-link")].map(tab => tab.textContent)');
    assert.deepEqual(groups, ["Conteúdo", "Topbar", "Navegação principal", "Sidebar", "Compartilhar"]);
    assert.equal(
        evaluate(
            '!![...document.querySelectorAll("#tw-panel .tw-sec")].find(section => section.querySelector(".tw-result-title").textContent === "Conteúdo" && section.textContent.includes("Esconder botão salvar") && section.textContent.includes("Bypass de idade"))',
        ),
        true,
    );
    assert.equal(
        evaluate('["capMedia", "mediaHeight", "blurMedia"].some(key => key in window.savedFixturePrefs)'),
        false,
    );
    assert.equal(
        evaluate('getComputedStyle(document.querySelector("#fixture-sports")).display'),
        "none",
        "reopening the panel keeps the persisted choice applied",
    );
    browser("keypress", "--key", "Escape");
    browser("wait", "--selector", ".settings-fixture", "--state", "hidden");
    browser("click", "--selector", "#fixture-share");
    assert.equal(evaluate("window.copiedFixtureLink"), "https://x.com/synthetic/status/12345");
    assert.equal(evaluate("window.clipboardNativeFallback || 0"), 0);
    assert.equal(evaluate("window.nativeSharePresses || 0"), 0, "the native menu cannot open on mousedown");
    evaluate('(window.rejectClipboard = true, document.querySelector("#fixture-share").click(), true)');
    browser("wait", "--fn", "() => window.clipboardNativeFallback === 1");
    evaluate(`(() => {
        const action = document.querySelector("#fixture-share");
        action.setAttribute("aria-haspopup", "menu");
        action.click();
        return true;
    })()`);
    browser("wait", "--fn", "() => window.nativeSharePresses === 1");
    assert.equal(evaluate("window.nativeSharePresses"), 1, "the current X share button replays mousedown when copying fails");
    assert.equal(evaluate("window.clipboardNativeFallback"), 1, "the current X share button needs no additional click");
    evaluate(`(() => {
        window.rejectClipboard = false;
        window.copiedFixtureLink = null;
        const action = document.querySelector("#fixture-share");
        const entry = action.closest("[role=article]");
        entry.setAttribute("data-href", "https://example.com/synthetic/status/12345");
        action.click();
        entry.removeAttribute("data-href");
        entry.setAttribute("data-navigation-stop", "");
        setFixturePath("/synthetic/status/2468");
        action.click();
        return true;
    })()`);
    assert.equal(evaluate("window.clipboardNativeFallback"), 2, "a foreign permalink leaves the native menu available");
    assert.equal(
        evaluate("window.copiedFixtureLink"),
        "https://x.com/synthetic/status/2468",
        "a focused thread copies its own URL without taking a quoted link",
    );
    evaluate(`(() => {
        const entry = document.querySelector("#fixture-share").closest("[role=article]");
        entry.removeAttribute("data-navigation-stop");
        entry.setAttribute("data-href","/synthetic/status/12345?s=20&t=test");
        setFixturePath("/home");
        return true;
    })()`);
    openSettings();
    setControl("Remover rastreadores dos links", false);
    evaluate('(document.querySelector("#fixture-share").click(), true)');
    assert.equal(evaluate("window.copiedFixtureLink"), "https://x.com/synthetic/status/12345?s=20&t=test");
    setControl("Copiar link diretamente", false);
    evaluate(`(() => {
        const action = document.querySelector("#fixture-share");
        action.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        action.click();
        return true;
    })()`);
    assert.equal(evaluate("window.nativeSharePresses"), 2, "disabled Direct Copy preserves native mousedown");
    assert.equal(
        evaluate("window.clipboardNativeFallback"),
        3,
        "turning off Direct Copy leaves the native menu available",
    );
    evaluate('(document.querySelector("#tw-panel .tw-reset").click(), true)');
    browser("wait", "--selector", ".settings-fixture #tw-panel.open");
    assert.equal(current().center, 600, "reset applies the native width while keeping the editor mounted");
    assert.equal(current().left, 256);
    assert.ok(current().right > 0);
    setControl("Largura ampla", true);
    setControl("Largura máxima central (px)", 940);
    setControl("Navegação compacta (só ícones)", false);
    setControl("Ocultar sidebar direita", false);
    setControl("Tamanho da fonte (%)", 100);
    browser("keypress", "--key", "Escape");
    browser("wait", "--selector", ".settings-fixture", "--state", "hidden");
    assert.deepEqual(current(), desktop, "closing via the native Escape flow preserves live changes");
    browser("focus", "--selector", "#sidebar-compose-post");
    browser("keypress", "--key", "Enter");
    assert.equal(evaluate("window.nativeComposeActivations"), 1, "the original composer link still responds to keyboard activation");
    assert.equal(evaluate('(setFixturePath("/messages"), readLayout())').center, 600);
    assert.equal(
        evaluate("(openNativeSettings(), readLayout())").center,
        600,
        "settings over a workspace preserves its native layout",
    );
    evaluate('(document.querySelector(".settings-fixture section button").click(), setFixturePath("/home"), true)');

    evaluate("(mountLegacy(), true)");
    browser("wait", "--selector", ".legacy-shell .tw-compose-label");
    const legacy = current();
    assert.equal(legacy.center, 940);
    assert.equal(legacy.right, 340);
    assert.equal(legacy.rightEnd, legacy.rowEnd, "legacy sidebar margins do not consume layout space");
    assert.equal(legacy.rightGap, 0, "no legacy sidebar margin is added between the columns");
    assert.equal(toggle("right").rowWidth, 940, "hiding the legacy sidebar leaves only the reading column");
    toggle("right");
    setWidth(1264);
    browser("wait", "--selector", ".legacy-shell .tw-compose-label", "--state", "hidden");
    assert.ok(evaluate('document.querySelector(".legacy-shell .tw-compose-content svg").getBoundingClientRect().width > 0'));
    setWidth(1265);
    browser("wait", "--selector", ".legacy-shell .tw-compose-label");
    assert.equal(evaluate('({label: document.querySelector(".tw-compose-label").textContent})').label, "Novo post");
    toggle("left");
    assert.equal(
        evaluate('document.querySelector(".legacy-shell .tw-compose-label").getBoundingClientRect().width'),
        0,
        "compact nav has no fallback text",
    );
    assert.ok(evaluate('document.querySelector(".legacy-shell .tw-compose-content svg").getBoundingClientRect().width > 0'));
    const previousPrefs = {
        wide: true,
        centerW: 940,
        rightFont: false,
        rightScale: 160,
        siteScale: 125,
        hideSportsTabs: true,
        minimalCompose: false,
        fixturePath: "/settings/account",
    };
    browser("goto", "--url", pathToFileURL(fixture).href + "#" + encodeURIComponent(JSON.stringify(previousPrefs)));
    browser("reload");
    setWidth(1920);
    assert.deepEqual(composer(), nativeComposer, "reloading keeps the native composer preference");
    toggle("left");
    assert.deepEqual(composer(), nativeComposer, "the saved native composer is restored in compact navigation");
    toggle("left");
    assert.equal(
        evaluate('getComputedStyle(document.querySelector("#fixture-right-text")).fontSize'),
        "25px",
        "reloading old settings migrates the global font when the old sidebar scale was disabled",
    );
    browser("wait", "--fn", '() => getComputedStyle(document.querySelector("#fixture-sports")).display === "none"');
    const routePrefs = {
        ...previousPrefs,
        fixturePath: "/home",
        homeDefault: "following",
        hideTrending: true,
        minimalCompose: true,
        navReordered: true,
        moreIsNative: true,
        navConfig: [
            { key: "p:/about", place: "bar" },
            { key: "p:/explore", place: "hidden" },
            { key: "p:/home", place: "bar" },
        ],
        navRegistry: {
            "p:/about": { label: "About", href: "/about", icon: "<svg></svg>" },
            "p:/explore": { label: "Explore", href: "/explore" },
            "p:/home": { label: "Home", href: "/home" },
        },
    };
    browser("goto", "--url", pathToFileURL(fixture).href + "#" + encodeURIComponent(JSON.stringify(routePrefs)));
    browser("reload");
    setWidth(1920);
    evaluate(`(() => {
        const homePath = "/home", postPath = "/synthetic/status/2468";
        const left = document.querySelector("#tw-toggle-left-btn"), right = document.querySelector("#tw-toggle-right-btn");
        const tabs = document.querySelector("#fixture-tabs");
        const cleanTabs = tabs.cloneNode(true);
        const selectForYou = () => {
            for (const tab of cleanTabs.querySelectorAll('[role="tab"]')) {
                tab.setAttribute("aria-selected", String(tab.id === "fixture-for-you"));
                tab.tabIndex = tab.id === "fixture-for-you" ? 0 : -1;
                tab.removeAttribute("data-tw-sport");
            }
        };
        const pulse = document.createElement("div");
        document.querySelector("article").append(pulse);
        const timer = setInterval(() => { pulse.textContent = String(performance.now()); }, 25);
        const savedUrl = window.location.href;
        history.replaceState({ route: homePath }, "", savedUrl);
        history.pushState({ route: postPath }, "", savedUrl);
        setFixturePath(postPath);
        tabs.remove();
        window.addEventListener("popstate", (event) => {
            if (event.state?.route !== homePath) return;
            window.fixturePath = homePath;
            const start = performance.now(), frames = [];
            setTimeout(() => {
                selectForYou();
                document.querySelector("main").prepend(cleanTabs);
                const nav = document.querySelector(".rail nav");
                nav.innerHTML = '<a href="/home">Home</a><a href="/explore">Explore</a>';
                const card = document.createElement("section");
                card.innerHTML = "<h2>What's happening</h2>";
                document.querySelector("main + aside").append(card);
                const mounted = performance.now();
                const read = () => ({
                    at: Math.round(performance.now() - mounted),
                    following: document.querySelector("#fixture-following").getAttribute("aria-selected"),
                    sport: getComputedStyle(document.querySelector("#fixture-sports")).display,
                    card: getComputedStyle(card).display,
                    explore: getComputedStyle(nav.querySelector('[href="/explore"]')).display,
                    sameLeft: document.querySelector("#tw-toggle-left-btn") === left,
                    sameRight: document.querySelector("#tw-toggle-right-btn") === right,
                    main: readLayout().center,
                });
                requestAnimationFrame(() => {
                    frames.push(read());
                    const clone = nav.querySelector('[data-tw-inj="p:/about"]');
                    clone?.focus();
                    const native = document.createElement("a");
                    native.href = "/about";
                    native.textContent = "About";
                    nav.append(native);
                    requestAnimationFrame(() => {
                        const handoff = { count: nav.querySelectorAll('[href="/about"]').length,
                            focus: document.activeElement === native, order: getComputedStyle(native).order };
                        document.querySelector("#fixture-for-you").click();
                        setTimeout(() => {
                            clearInterval(timer);
                            frames.push(read());
                            window.routeProbe = { frames, handoff, lateMount: Math.round(mounted - start),
                                tabClicks: window.fixtureTabClicks };
                            document.documentElement.dataset.routeProbe = "done";
                        }, 760);
                    });
                });
            }, 920);
        }, { once: true });
        window.fixtureTabClicks = 0;
        history.back();
        return true;
    })()`);
    browser("wait", "--selector", 'html[data-route-probe="done"]');
    const probe = evaluate("window.routeProbe");
    assert.ok(probe.lateMount >= 900, "the Home tablist arrives beyond the former retry window");
    const state = { sport: "none", card: "none", explore: "none", sameLeft: true, sameRight: true, main: 940 };
    const [firstMountedFrame, finalFrame] = probe.frames;
    assert.deepEqual(firstMountedFrame, { ...state, at: firstMountedFrame.at, following: "true" });
    assert.deepEqual(finalFrame, { ...state, at: finalFrame.at, following: "false" });
    assert.deepEqual(probe.handoff, { count: 1, focus: true, order: "0" });
    assert.equal(probe.tabClicks, 2, "the script applies the default once and preserves the user's switch");
    console.log("Twitter SPA late mount under continuous mutations", JSON.stringify(probe));
    const sourceNav = {
        fixturePath: "/home", navReordered: true, moreIsNative: true,
        navConfig: [
            { key: "p:/home", place: "bar" },
            { key: "private-list", place: "bar" },
            { key: "p:/explore", place: "bar" },
            { key: "private-shortcut", place: "hidden" },
        ],
        navRegistry: {
            "p:/home": { href: "/home", label: "Home" },
            "p:/explore": { href: "/explore", label: "Explore" },
            "private-list": { href: "/i/lists/123456789", label: "Private list" },
            "private-shortcut": { href: "/secret_user", label: "Private shortcut" },
        },
    };
    const fixtureUrl = pathToFileURL(fixture).href;
    browser("goto", "--url", fixtureUrl + "#" + encodeURIComponent(JSON.stringify(sourceNav)));
    browser("reload");
    openSettings();
    evaluate(`(() => {
        const create = URL.createObjectURL.bind(URL);
        URL.createObjectURL = (blob) => {
            blob.text().then((text) => {
                window.customBackup = text;
                document.documentElement.dataset.backupExported = "";
            });
            return create(blob);
        };
        document.addEventListener("click", (event) => {
            if (event.target.matches('a[download="x-preferencias.json"]')) event.preventDefault();
        }, true);
        document.querySelectorAll(".tw-backup-action")[1].click();
        return true;
    })()`);
    browser("wait", "--selector", "html[data-backup-exported]");
    const backup = JSON.stringify(evaluate("JSON.parse(window.customBackup)"));
    assert.doesNotMatch(backup, /123456789|secret_user|private|navRegistry/i);
    assert.deepEqual(JSON.parse(backup).preferences.navConfig.slice(0, 4), [
        { key: "p:/home", place: "bar" }, { key: "slot:1", place: "bar" },
        { key: "p:/explore", place: "bar" }, { key: "slot:2", place: "hidden" },
    ]);

    orca("tab", "close", "--page", page);
    page = orca("tab", "create", "--headless", "--url", fixtureUrl).browserPageId;
    browser("wait", "--selector", "html[data-first-frame]");
    openSettings();
    evaluate(`(() => {
        const input = document.querySelector('#tw-panel input[type="file"]');
        const transfer = new DataTransfer();
        transfer.items.add(new File([${JSON.stringify(backup)}], "x-preferencias.json", { type: "application/json" }));
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
    })()`);
    browser("wait", "--text", "Vincule os espaços dos itens personalizados em Navegação principal.");
    const openNavigation = () => evaluate(`([...document.querySelectorAll(".tw-section-link")]
        .find((button) => button.textContent.trim() === "Navegação principal").click(), true)`);
    openNavigation();
    assert.equal(evaluate('document.querySelectorAll(".tw-sbm-slot").length'), 2);
    assert.equal(evaluate('document.querySelectorAll(".tw-sbm-slot select").length'), 0);
    assert.doesNotMatch(JSON.stringify(evaluate("window.savedFixturePrefs")), /123456789|secret_user/i);
    browser("keypress", "--key", "Escape");
    browser("wait", "--selector", ".settings-fixture", "--state", "hidden");
    evaluate(`(() => {
        const nav = document.querySelector(".rail nav");
        nav.innerHTML = '<a href="/home" aria-label="Home">Home</a><a href="/explore" aria-label="Explore">Explore</a>' +
            '<a href="/i/lists/987654321" aria-label="Local list">Local list</a>' +
            '<a href="/local_shortcut" aria-label="Local shortcut">Local shortcut</a>';
        return true;
    })()`);
    openSettings();
    openNavigation();
    browser("wait", "--selector", ".tw-sbm-slot select");
    const linkSlot = (slot, key) => evaluate(`(() => {
        const picker = document.querySelector('select[aria-label="Espaço para item personalizado ${slot}"]');
        picker.value = ${JSON.stringify(key)};
        picker.dispatchEvent(new Event("change"));
        picker.nextElementSibling.click();
        return true;
    })()`);
    linkSlot(1, "p:/i/lists/987654321");
    assert.equal(evaluate('document.activeElement.textContent'), "Item vinculado à posição salva.");
    assert.equal(evaluate('document.querySelectorAll(".tw-sbm-slot select option[value=" + CSS.escape("p:/i/lists/987654321") + "]").length'), 0);
    linkSlot(2, "p:/local_shortcut");
    assert.equal(evaluate('document.querySelectorAll(".tw-sbm-slot").length'), 0);
    assert.deepEqual(evaluate(`["/home", "/i/lists/987654321", "/explore"].map((href) =>
        Number(getComputedStyle(document.querySelector('.rail nav a[href="' + href + '"]')).order))`), [0, 1, 2]);
    assert.equal(evaluate('getComputedStyle(document.querySelector(\'.rail nav a[href="/local_shortcut"]\')).display'), "none");
    assert.deepEqual(evaluate('window.savedFixturePrefs.navConfig.filter((item) => item.slotAssigned)'), [
        { key: "p:/i/lists/987654321", place: "bar", slotAssigned: true },
        { key: "p:/local_shortcut", place: "hidden", slotAssigned: true },
    ]);
    console.log("Twitter preferences backup UI: clean browser, anonymous positions, local linking, sidebar order, and hidden placement.");
    const accountPrefs = {
        settingsVersion: 4, hideLeftSidebar: true, moreIsNative: true,
        navConfig: [{ key: "l:home", place: "bar" }, { key: "p:/settings", place: "bar" }, { key: "l:old", place: "bar" }],
        navRegistry: {
            "l:home": { href: "/", label: "Home" },
            "p:/settings": { href: "/settings", label: "Settings" },
            "l:old": { href: "", label: "Old account action" },
        },
    };
    browser("goto", "--url", fixtureUrl + "#" + encodeURIComponent(JSON.stringify(accountPrefs)));
    browser("reload");
    setWidth(1920);
    evaluate(`(() => {
        document.querySelector(".rail nav").innerHTML =
            '<a href="/home?source=fixture" aria-label="Home"><span><span class="opacity-0"><svg data-icon="icon-home"></svg></span>' +
            '<span><svg data-icon="icon-home-fill"></svg></span></span><span data-label="Home">Home</span></a>' +
            '<a href="/explore" aria-label="Explore"><svg data-icon="icon-search"></svg></a>';
        const install = (legacy) => {
            const host = document.querySelector(".fixture-rail-footer");
            host.innerHTML = legacy
                ? '<a href="/account_a"><img alt=""></a><button data-testid="SideNav_AccountSwitcher_Button">Account A</button>'
                : '<button aria-label="Menú de la cuenta" aria-haspopup="menu" aria-expanded="false" aria-controls="account-b"><img alt=""></button>';
            const trigger = host.querySelector("button");
            trigger.addEventListener("click", () => {
                trigger.setAttribute("aria-expanded", "true");
                const container = document.createElement("div");
                container.setAttribute("data-fixture-account-menu", "");
                if (legacy) {
                    container.setAttribute("data-testid", "UserFlyout");
                    container.innerHTML = '<button role="menuitem">Add account</button>' +
                        '<button role="menuitem" data-testid="AccountSwitcher_Logout_Button">Sign out</button>';
                } else {
                    container.id = "account-b";
                    container.innerHTML = '<div role="menu"><a role="menuitem" href="/logout">Cerrar sesión</a></div>';
                }
                document.body.append(container);
            });
        };
        window.installFixtureAccount = install;
        install(true);
        document.body.insertAdjacentHTML("beforeend", '<div id="unrelated-menu" role="menu"><a role="menuitem" href="/settings">Other action</a></div>');
        document.addEventListener("click", (event) => {
            if (!event.target.closest('[data-tw-account-settings-entry]')) return;
            event.preventDefault();
            event.target.closest('[data-fixture-account-menu]').remove();
            openNativeSettings();
        });
        return true;
    })()`);
    browser("wait", "--selector", '[data-tw-inj="p:/settings"]');
    assert.deepEqual(evaluate(`[...document.querySelectorAll('.rail nav a')].map((link) =>
        [link.getAttribute("aria-label"), [...link.querySelectorAll("svg")].map((icon) => icon.dataset.icon)])`), [
        ["Home", ["icon-home", "icon-home-fill"]], ["Explore", ["icon-search"]], ["Settings", ["tw-link"]],
        ["História", [null]],
    ]);
    assert.equal(evaluate('!!document.querySelector(\'[data-tw-inj="l:old"]\')'), false);
    browser("focus", "--selector", "[data-tw-account-menu-proxy]");
    browser("keypress", "--key", "Enter");
    const accountShortcut = '[data-fixture-account-menu] [data-tw-account-settings-entry]';
    browser("wait", "--selector", accountShortcut);
    assert.equal(evaluate('document.querySelectorAll("#unrelated-menu [data-tw-account-settings-entry]").length'), 0);
    browser("focus", "--selector", '[data-testid="AccountSwitcher_Logout_Button"]');
    browser("keypress", "--key", "ArrowDown");
    assert.equal(evaluate('document.activeElement.getAttribute("href")'), "/settings");
    browser("keypress", "--key", "Enter");
    browser("wait", "--selector", "[data-tw-settings-entry]");
    evaluate('(document.querySelector(".settings-fixture section button").click(), installFixtureAccount(false), true)');
    browser("click", "--selector", 'button[aria-controls="account-b"]');
    browser("wait", "--selector", accountShortcut);
    assert.equal(evaluate('document.querySelectorAll("[data-tw-account-menu-proxy]").length'), 0);
    assert.equal(evaluate('document.querySelectorAll("#account-b [data-tw-account-settings-entry]").length'), 1);
    console.log("Twitter account upgrade UI: two account DOM variants, account-only settings, keyboard, and route-specific icons.");
    console.log(
        "Twitter responsive layout: 24 viewport/mode combinations, 3 row replacements, localized settings order, composer styles and persistence, sidebar alignment, settings migration, sports tabs, and synthetic Direct Copy.",
    );
} finally {
    if (page) orca("tab", "close", "--page", page);
    rmSync(directory, { recursive: true, force: true });
}
