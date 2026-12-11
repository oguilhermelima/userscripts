// ==UserScript==
// @name         X (Twitter) — Control Panel, Wide Layout & Age Bypass
// @namespace    x-declutter-wide
// @version      4.0.1
// @updateURL    https://raw.githubusercontent.com/oguilhermelima/userscripts/main/dist/twitter.user.js
// @downloadURL  https://raw.githubusercontent.com/oguilhermelima/userscripts/main/dist/twitter.user.js
// @author       oguilhermelima
// @description  X/Twitter control panel for a wider layout, decluttered sidebars, live preferences, and sensitive-content handling.
// @match        https://x.com/*
// @match        https://twitter.com/*
// @run-at       document-start
// @grant        GM_addStyle
// @grant        GM_setClipboard
// @grant        unsafeWindow
// ==/UserScript==
// NOTE: precisa de unsafeWindow (NÃO @grant none). A CSP do X (script-src 'nonce-...')
// BLOQUEIA injeção inline, então @grant none cai no contexto isolado do gerenciador e os
// hooks (fetch/XHR) patcham globais que NÃO são os da página → no Firefox o script "roda" mas
// não tem efeito. Com unsafeWindow o sandbox enxerga a window real. E NUNCA mutamos objeto da
// página (no Firefox a escrita vira "expando" invisível pro Xray): reescrevemos a STRING da
// resposta e, no fetch, devolvemos um Response NOVO da própria página com o corpo já corrigido.

((start) => {
    "use strict";

    if (window.top !== window.self) return;
    if (document.documentElement) start();
    else {
        const observer = new MutationObserver(() => {
            if (!document.documentElement) return;
            observer.disconnect();
            start();
        });
        observer.observe(document, { childList: true });
    }
})(function () {
    "use strict";

    // ---- tiny helpers ---------------------------------------------------- //
    const addStyle = (css) => {
        if (typeof GM_addStyle === "function") return GM_addStyle(css);
        const s = document.createElement("style");
        s.textContent = css;
        (document.head || document.documentElement).appendChild(s);
    };
    const el = (tag, props = {}, ...kids) => {
        const n = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) {
            if (v == null) continue;
            if (k === "class") n.className = v;
            else if (k === "html") n.innerHTML = v;
            else if (k === "style" && typeof v === "object") Object.assign(n.style, v);
            else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2).toLowerCase(), v);
            else n.setAttribute(k, v);
        }
        for (const kid of kids) if (kid != null) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
        return n;
    };

    // Material gear glyph (filled — reads correctly inside X's fill:currentColor svgs).
    const GEAR = '<g><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84a.484.484 0 0 0-.48.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.488.488 0 0 0-.59.22L2.74 8.87a.49.49 0 0 0 .12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"></path></g>';

    // Category icons follow the order in GROUPS.
    const ICONS = [
        "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5zm2 0v14h6V5H5zm8 0v14h6V5h-6z",
        "M3 5h18v2H3V5zm0 6h18v2H3v-2zm0 6h12v2H3v-2z",
        "M3 4h18v16H3V4zm2 2v12h5V6H5z",
        "M3 4h18v16H3V4zm16 2h-5v12h5V6z",
        "M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.66 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z",
    ];

    // ===================================================================== //
    //  Settings model — the single source of truth for the panel + behaviour //
    // ===================================================================== //
    // `hide:true` items map to an html.tw-<key> class that gates a CSS rule below.
    const GROUPS = [
        { title: "Conteúdo", items: [
            { heading: "Layout e fonte", key: "wide",        label: "Largura ampla", description: "Expande a área de leitura quando há espaço na janela.",            type: "toggle", def: false },
            // px da COLUNA DE LEITURA, não % da tela: 80% quer dizer coisas opostas num 14" e num
            // 32", enquanto "700px de timeline" quer dizer a mesma coisa nos dois. perScreen: o
            // valor é guardado por monitor (settings.screens), então ajustar no notebook não mexe
            // no que ficou bom no monitor grande.
            { key: "centerW",     label: "Largura máxima central (px)", description: "Define o limite da coluna de leitura neste monitor.", type: "slider", min: 500, max: 1800, step: 20, def: 700, dep: "wide", perScreen: true },
            { key: "centerFont",  label: "Ampliar conteúdo central", description: "Aumenta o texto e os ícones da área de leitura.",  type: "toggle", def: false },
            { key: "centerScale", label: "Tamanho central (%)", description: "Ajusta a ampliação da área de leitura.",       type: "slider", min: 100, max: 160, def: 120, dep: "centerFont" },
            { heading: "Contadores e botões", key: "hideViews",       label: "Esconder contador de views", description: "Oculta o número de visualizações nos posts.",   type: "toggle", def: false, hide: true },
            { key: "hideCounts",      label: "Esconder contadores (resp/RT/like)", description: "Oculta os números junto aos botões de resposta, repost e curtida.", type: "toggle", def: false, hide: true },
            { key: "hideGrokActions", label: "Esconder botão Grok nos posts", description: "Retira o atalho do Grok da barra de ações dos posts.", type: "toggle", def: false, hide: true },
            { key: "hideBookmark",    label: "Esconder botão salvar", description: "Retira o atalho para salvar posts da barra de ações.",        type: "toggle", def: false, hide: true },
            { key: "hideShare",       label: "Esconder botão compartilhar", description: "Retira o botão de compartilhar da barra de ações.",  type: "toggle", def: false, hide: true },
            { heading: "Preferências do feed", key: "hideParody",      label: "Esconder selo de paródia", description: "Oculta o selo exibido pelo X em contas de paródia.",     type: "toggle", def: false, hide: true },
            { key: "hideDiscover",    label: "Esconder posts sugeridos nas threads", description: "Oculta a seção de recomendações no fim das conversas.",  type: "toggle", def: false },
            { key: "ageBypass", label: "Bypass de idade / sensível", description: "Aplica o tratamento de avisos de conteúdo sensível após recarregar o X.", type: "toggle", def: false },
        ] },
        { title: "Topbar", items: [
            { key: "homeDefault",     label: "Timeline padrão (home)", description: "Escolhe qual timeline abrir ao acessar a página inicial.",       type: "select", def: "foryou",
              options: [{ value: "foryou", label: "Para você" }, { value: "following", label: "Seguindo" }] },
            { key: "hideForYou",      label: 'Esconder aba "Para você"', description: "Oculta a aba de recomendações na página inicial.",     type: "toggle", def: false, hide: true },
            { key: "hideSportsTabs",  label: "Esconder abas de esporte (NBA…)", description: "Oculta abas esportivas da página inicial sem trocar o feed aberto.", type: "toggle", def: true, hide: true },
        ] },
        { title: "Navegação principal", items: [
            { key: "hideLeftSidebar", label: "Navegação compacta (só ícones)", description: "Exibe somente os ícones da navegação quando o menu expandido está disponível.", type: "toggle", def: false },
            { key: "minimalCompose", label: "Botão de novo post minimalista", description: "Exibe o botão de compor sem fundo, com o mesmo alinhamento dos itens da navegação.", type: "toggle", def: true },
            { key: "leftFont",        label: "Ampliar (esta sidebar)", description: "Aumenta o texto dos itens da navegação principal.",      type: "toggle", def: false },
            { key: "leftScale",       label: "Tamanho (%)", description: "Ajusta a ampliação do texto da navegação.",                 type: "slider", min: 100, max: 160, def: 120, dep: "leftFont" },
            { key: "sidebarMgr",      label: "Itens da sidebar", description: "Escolha quais itens aparecem na navegação ou no menu Mais.",            type: "sidebar" },
        ] },
        { title: "Sidebar", items: [
            { key: "hideRightSidebar",  label: "Ocultar sidebar direita", description: "Recolhe a coluna com busca e recomendações quando ela estiver disponível.",      type: "toggle", def: false, hide: true },
            { key: "hidePremiumRight",  label: "Esconder card Premium", description: "Oculta o convite para assinar o Premium na coluna direita.",        type: "toggle", def: false, hide: true },
            { key: "hideTrending",      label: "Esconder Assuntos do momento", description: "Oculta os cartões de tendências da coluna direita.", type: "toggle", def: false, hide: true },
            { key: "hideWhoToFollow",   label: "Esconder Quem seguir", description: "Oculta as sugestões de contas na coluna direita.",         type: "toggle", def: false, hide: true },
            { key: "hideSports",        label: "Esconder placares de esporte (NBA…)", description: "Oculta cartões com placares esportivos na coluna direita.", type: "toggle", def: true, hide: true },
            { key: "rightScale",        label: "Tamanho da fonte (%)", description: "Ajusta o tamanho do texto dos cartões e controles da coluna direita.",         type: "slider", min: 100, max: 160, def: 100 },
            { key: "hideFloaters",    label: "Esconder botões flutuantes à direita (Grok/chat)", description: "Oculta os atalhos flutuantes de Grok e bate-papo no canto da página.", type: "toggle", def: false, hide: true },
        ] },
        { title: "Compartilhar", items: [
            { key: "directShare",     label: "Copiar link diretamente", description: "Copia o endereço do post ao clicar em Compartilhar.",               type: "toggle", def: true },
            { key: "shareNoTrackers", label: "Remover rastreadores dos links", description: "Remove parâmetros de rastreamento ao copiar links do X.",  type: "toggle", def: true },
        ] },
    ];
    const ITEMS = GROUPS.flatMap((g) => g.items);
    const PRIMARY_SEL = ':is([data-testid="primaryColumn"], main)';
    const RIGHT_SEL = ':is([data-testid="sidebarColumn"], main + aside)';
    const NATIVE_SETTINGS_DIALOG = '[role="dialog"]:is([aria-label="Configurações"], [aria-label="Settings"], ' +
        '[data-slot="xds-modal-surface"]:has(a[href="/settings/account"]):has(a[href="/settings/display"]))';
    const HIDE_KEYS = ITEMS.filter((i) => i.hide).map((i) => i.key);
    const DEFAULTS = Object.fromEntries(ITEMS.map((i) => [i.key, i.def]));

    const LS_KEY = "tw-panel-settings-v1";
    const SETTINGS_VERSION = 4;
    function migrateRightScale({ siteScale, rightFont, rightScale }) {
        const scale = rightFont === true ? rightScale ?? 120
            : rightFont === false ? siteScale
            : rightScale ?? siteScale;
        return Math.min(160, Math.max(100, Number(scale) || 100));
    }
    let settings = { ...DEFAULTS };
    function persistSettings(value) {
        localStorage.setItem(LS_KEY, JSON.stringify({ ...value, settingsVersion: SETTINGS_VERSION }));
    }
    const save = () => { try { persistSettings(settings); } catch (e) {} };
    try {
        const stored = JSON.parse(localStorage.getItem(LS_KEY) || "{}");
        // v3 wrote its full set of defaults. Unmarked v4 already writes minimalCompose.
        const legacyV3 = stored.settingsVersion === undefined && !Object.hasOwn(stored, "minimalCompose") &&
            ["capMedia", "mediaHeight", "blurMedia", "rightFont"].every((key) => Object.hasOwn(stored, key));
        const { settingsVersion, siteScale, rightFont, rightScale, ...saved } = stored;
        const retiredMedia = ["capMedia", "mediaHeight", "blurMedia"].filter((key) => Object.hasOwn(saved, key));
        for (const key of retiredMedia) delete saved[key];
        if (!legacyV3) {
            Object.assign(settings, saved);
            settings.rightScale = migrateRightScale({ siteScale, rightFont, rightScale });
        }
        if (legacyV3 || retiredMedia.length) save();
    } catch (e) {}

    // ---- preferências POR MONITOR (hoje só a largura) ---------------------- //
    // A chave é o tamanho da TELA (não o da janela): mover a janela ou redimensioná-la não troca
    // de perfil, mas arrastar pro outro monitor troca. Uma tela ainda sem registro herda o valor
    // corrente — o primeiro ajuste feito nela é que grava o dela.
    const PER_SCREEN = ITEMS.filter((i) => i.perScreen).map((i) => i.key);
    const screenKey = () => ((screen && screen.width) || 0) + "x" + ((screen && screen.height) || 0);
    let curScreen = "";
    function syncScreen() {
        const k = screenKey();
        if (k === curScreen) return false;
        curScreen = k;
        const saved = (settings.screens && settings.screens[k]) || null;
        for (const key of PER_SCREEN) if (saved && typeof saved[key] === "number") settings[key] = saved[key];
        return true;
    }
    function saveScreenPrefs() {
        const box = settings.screens || (settings.screens = {});
        const cur = box[screenKey()] || (box[screenKey()] = {});
        for (const key of PER_SCREEN) cur[key] = settings[key];
        save();
    }
    syncScreen();   // já no document-start: a largura desta tela entra antes do primeiro paint

    // ===================================================================== //
    //  BYPASS de idade / conteúdo sensível — porta Firefox-safe do            //
    //  "Pure Twitter (X) Age Bypass" (que só roda no Chromium).               //
    //  Por que o original morre no Firefox: ele usa @grant none → a CSP do X  //
    //  (script-src 'nonce-…') BLOQUEIA a injeção na página → cai no contexto   //
    //  isolado → os hooks (fetch/XHR) patcham globais que NÃO são os da página.//
    //  Aqui rodamos no sandbox com unsafeWindow (alcança a window real) e      //
    //  NUNCA mutamos objeto da página (no Firefox isso vira "expando" invisível//
    //  pro Xray): interceptamos fetch + XHR e reescrevemos a STRING da         //
    //  resposta, desembrulhando TweetWithVisibilityResults → Tweet. Opt-in;    //
    //  ligar/desligar pede RELOAD.                                             //
    // ===================================================================== //
    let ageBypassInstalled = false;
    function installAgeBypass() {
        const W = (typeof unsafeWindow !== "undefined") ? unsafeWindow : window;
        // RE-TENTÁVEL: só pula se os patches de protótipo estão MESMO aplicados. No F5, a 1ª tentativa
        // pode perder a corrida pro bundle do X; aí applySettings/refresh re-chamam e isto reaplica o
        // que faltou (cada bloco abaixo se auto-guarda por __twAge/__twAgeX). O patch lê settings.ageBypass ao vivo.
        const okR = !!(W.Response && W.Response.prototype && W.Response.prototype.__twAge);
        const okX = !!(W.XMLHttpRequest && W.XMLHttpRequest.prototype && W.XMLHttpRequest.prototype.__twAgeX);
        if (ageBypassInstalled && okR && okX) return;
        ageBypassInstalled = true;
        const TARGET = "TweetWithVisibilityResults";
        const GQL = "/graphql/";
        // Firefox: pra CRUZAR função/objeto pro realm da página precisamos de exportFunction/cloneInto.
        // (No Chrome eles não existem — página e userscript dividem o realm, então dispensam.)
        const hasExport = (typeof exportFunction === "function");
        const hasClone  = (typeof cloneInto === "function");

        // DIAGNÓSTICO: digite  twAgeStats()  no console do x.com.
        //  • env.respHook/xhrHook:true → os patches de PROTÓTIPO entraram.
        //  • respGql/xhrGql > 0    → estamos VENDO as respostas GraphQL (transporte certo, timing-immune).
        //  • wrappersSeen > 0      → o invólucro de idade CHEGA na resposta → dá pra desembrulhar (deve funcionar).
        //  • respGql/xhrGql > 0 mas wrappersSeen = 0 → conteúdo NÃO vem na resposta (gate no servidor → só VPN).
        const stats = {
            env: { exportFn: hasExport, cloneInto: hasClone, respHook: false, xhrHook: false },  // ambiente / hooks
            respCalls: 0, xhrReads: 0,                            // TOTAL de .text()/.json() e leituras de XHR pelos nossos protótipos
            respGql: 0, xhrGql: 0,                                // respostas GraphQL interceptadas (fetch / XHR)
            rewrites: 0,                                          // respostas efetivamente reescritas (houve unwrap)
            wrappersSeen: 0, unwraps: 0,                          // invólucros vistos / desembrulhados
            ops: [], respSample: [], xhrSample: [],               // operations / amostra de URLs vistas em cada protótipo
        };
        // O LEITOR precisa ser EXPORTADO: senão o console (realm da página) não consegue chamar uma
        // função do sandbox → "Permission denied to access object". Devolve STRING (primitivo atravessa ok).
        const reader = function () { const s = JSON.stringify(stats); console.log("[tw-age]", s); return s; };
        try { W.twAgeStats = hasExport ? exportFunction(reader, W) : reader; } catch (e) {}
        // export realm-aware: no FF, função que cruza pra página vai por exportFunction; no Chrome passthrough.
        const xfn = hasExport ? (f) => exportFunction(f, W) : (f) => f;
        const recOp = (url) => { try { const op = url.split("?")[0].split("/").pop(); if (op && stats.ops.indexOf(op) === -1) stats.ops.push(op); } catch (e) {} };
        const recSample = (arr, url) => { try { const p = String(url || "").split("?")[0].replace(/^https?:\/\/[^/]+/, ""); if (p && arr.length < 10 && arr.indexOf(p) === -1) arr.push(p); } catch (e) {} };

        // reviver do JSON.parse: troca { __typename:"TweetWithVisibilityResults", tweet:{...} }
        // pelo tweet cru — é ESSE invólucro que esconde o post atrás do interstício "Mostrar"→QR.
        const reviver = (key, value) => {
            if (value && typeof value === "object" && value.__typename === TARGET) {
                stats.wrappersSeen++;
                if (value.tweet && typeof value.tweet === "object") {
                    value.tweet.__typename = "Tweet";
                    stats.unwraps++;
                    return value.tweet;
                }
            }
            return value;
        };
        // reescreve uma STRING JSON e devolve STRING (atravessa pra página sem Xray). Sem o marcador,
        // devolve os bytes ORIGINAIS intactos (não re-serializa à toa). Usa o JSON do SANDBOX (não
        // W.JSON): a árvore parseada é limpa, sem Xray, e o stringify produz uma string pura.
        const rewrite = (raw) => {
            if (typeof raw !== "string" || raw.indexOf(TARGET) === -1) return raw;
            try {
                const before = stats.unwraps;
                const obj = JSON.parse(raw, reviver);
                return stats.unwraps > before ? JSON.stringify(obj) : raw;
            } catch (e) { return raw; }
        };
        // ===== PATCH NO PROTÓTIPO (timing-immune) — a sacada que faltava =====
        // O X CAPTURA a referência de window.fetch/XMLHttpRequest ANTES do nosso override entrar (no
        // Firefox o sandbox entra tarde) → sobrescrever os GLOBAIS não pega o GraphQL. MAS toda resposta,
        // venha de qual fetch/instância vier, passa pelo MESMO protótipo. Patchando Response.prototype
        // .text()/.json() e XMLHttpRequest.prototype responseText/response (a camada que o PHR usa no XHR),
        // pegamos a resposta independente de QUEM a criou — imune a timing. Só transformamos a STRING do
        // corpo (zero reconstrução de Response → zero "Permission denied"). Guard por URL: fora de
        // /graphql/, devolve o original intacto (não tocamos em nada que não seja GraphQL).

        // ---------- fetch: Response.prototype.text / .json ----------
        try {
            const Rproto = W.Response && W.Response.prototype;
            if (Rproto && !Rproto.__twAge) {
                const origText = Rproto.text, origJson = Rproto.json;
                const urlOf = (r) => { try { return r.url || ""; } catch (e) { return ""; } };
                // defineAs cruza o Xray corretamente (a página passa a enxergar nosso método no protótipo).
                const defM = (name, fn) => { try { if (hasExport) exportFunction(fn, Rproto, { defineAs: name }); else Object.defineProperty(Rproto, name, { configurable: true, writable: true, value: fn }); } catch (e) {} };
                defM("text", function () {
                    const self = this, url = urlOf(self);
                    stats.respCalls++; recSample(stats.respSample, url);
                    if (!settings.ageBypass || url.indexOf(GQL) === -1) return origText.call(self);
                    stats.respGql++; recOp(url);
                    return new W.Promise(xfn(function (resolve, reject) {
                        origText.call(self).then(xfn(function (text) {
                            try { const out = (text && text.indexOf(TARGET) !== -1) ? rewrite(text) : text; if (out !== text) stats.rewrites++; resolve(out); }
                            catch (e) { resolve(text); }
                        }), xfn(function (e) { reject(e); }));
                    }));
                });
                defM("json", function () {
                    const self = this, url = urlOf(self);
                    stats.respCalls++; recSample(stats.respSample, url);
                    if (!settings.ageBypass || url.indexOf(GQL) === -1) return origJson.call(self);
                    stats.respGql++; recOp(url);
                    return new W.Promise(xfn(function (resolve, reject) {
                        origText.call(self).then(xfn(function (text) {
                            try { const out = (text && text.indexOf(TARGET) !== -1) ? rewrite(text) : text; if (out !== text) stats.rewrites++; resolve(W.JSON.parse(out)); }
                            catch (e) { origJson.call(self).then(xfn(function (o) { resolve(o); }), xfn(function (er) { reject(er); })); }
                        }), xfn(function (e) { reject(e); }));
                    }));
                });
                try { Rproto.__twAge = true; stats.env.respHook = true; } catch (e) {}
            }
        } catch (e) {}

        // ---------- XHR: XMLHttpRequest.prototype responseText / response (getters) ----------
        // Patcha o GETTER no protótipo (não subclassa o construtor — isso o X capturava cedo e furava).
        try {
            const Xproto = W.XMLHttpRequest && W.XMLHttpRequest.prototype;
            if (Xproto && !Xproto.__twAgeX) {
                const dText = Object.getOwnPropertyDescriptor(Xproto, "responseText");
                const dResp = Object.getOwnPropertyDescriptor(Xproto, "response");
                const dURL  = Object.getOwnPropertyDescriptor(Xproto, "responseURL");
                const tgt   = hasExport ? (Xproto.wrappedJSObject || Xproto) : Xproto;   // FF: define no protótipo CRU
                const urlOf = (xhr) => { try { return (dURL && dURL.get.call(xhr)) || ""; } catch (e) { return ""; } };
                // Desembrulha IN-PLACE no objeto JÁ PARSEADO (responseType 'json'). Escreve no
                // wrappedJSObject (waived) pra mutação ser VISÍVEL à página — no FF escrever no objeto
                // Xray-wrapped viraria expando invisível. Só rearranja objetos da própria página.
                const unwrapObj = (root) => {
                    const obj = (root && root.wrappedJSObject) ? root.wrappedJSObject : root;
                    let count = 0;
                    const walk = (node, depth) => {
                        if (!node || typeof node !== "object" || depth > 60) return;
                        let keys; try { keys = Object.keys(node); } catch (e) { return; }
                        for (let i = 0; i < keys.length; i++) {
                            const k = keys[i];
                            let child; try { child = node[k]; } catch (e) { continue; }
                            if (!child || typeof child !== "object") continue;
                            if (child.__typename === TARGET && child.tweet && typeof child.tweet === "object") {
                                stats.wrappersSeen++;
                                try { child.tweet.__typename = "Tweet"; node[k] = child.tweet; count++; walk(child.tweet, depth + 1); continue; } catch (e) {}
                            }
                            walk(child, depth + 1);
                        }
                    };
                    try { walk(obj, 0); } catch (e) {}
                    stats.unwraps += count;
                    return count;
                };
                const make = (native) => function () {
                    const raw = native.get.call(this);   // pode LANÇAR (responseText em XHR 'json') → propaga = nativo
                    if (!settings.ageBypass) return raw;
                    let url = ""; try { url = urlOf(this); } catch (e) { return raw; }
                    if (this.readyState === 4) { stats.xhrReads++; recSample(stats.xhrSample, url); }
                    if (url.indexOf(GQL) === -1) return raw;
                    // STRING (responseType '' ou 'text') → reescreve a string
                    if (typeof raw === "string") {
                        if (!raw || raw.indexOf(TARGET) === -1) return raw;
                        stats.xhrGql++; recOp(url);
                        try { const out = rewrite(raw); if (out !== raw) stats.rewrites++; return out; } catch (e) { return raw; }
                    }
                    // OBJETO (responseType 'json') → desembrulha in-place no objeto da página (1x por XHR)
                    if (raw && typeof raw === "object" && !this.__twUnwrapped) {
                        stats.xhrGql++; recOp(url);
                        try { if (unwrapObj(raw) > 0) stats.rewrites++; } catch (e) {}
                        try { this.__twUnwrapped = true; } catch (e) {}
                    }
                    return raw;
                };
                const defG = (name, native) => { if (!native || !native.get) return; try { Object.defineProperty(tgt, name, { configurable: true, get: xfn(make(native)) }); } catch (e) {} };
                defG("responseText", dText);
                defG("response", dResp);
                try { Xproto.__twAgeX = true; stats.env.xhrHook = true; } catch (e) {}
            }
        } catch (e) {}
    }
    if (settings.ageBypass) installAgeBypass();   // JÁ no document-start (antes do bundle do X pegar os hooks)

    // ===================================================================== //
    //  CSS — every hide is gated on an html.tw-<key> class, so toggling a    //
    //  preference just flips a class (instant, no re-injection). Hashed X    //
    //  class names are never used; only data-testid / href / aria / role.    //
    // ===================================================================== //
    addStyle(`
        /* ---------- decluttering hides (apply at every width) ---------- */
        /* o card inteiro (wrapper com borda), não só o <aside>: sozinho, sobrava a borda vazia = uma linha */
        html.tw-hidePremiumRight [data-testid="sidebarColumn"] div:has(> div > aside a[href*="/i/premium_sign_up"]),
        html.tw-hidePremiumRight [data-testid="sidebarColumn"] div:has(> aside a[href*="/i/premium_sign_up"]),
        html.tw-hidePremiumRight [role="complementary"]:has(a[href*="/i/premium_sign_up"]),
        html.tw-hidePremiumRight aside[aria-label="Assine o Premium"] { display: none !important; }
        /* esportes: marcados por markSports() (o X não dá atributo estável, só texto/links) */
        html.tw-hideSports [data-tw-sport="card"],
        html.tw-hideSportsTabs [data-tw-sport="tab"] {
            display: none !important;
        }
        html.tw-hideTrending [aria-label="Assuntos do Momento"] { display: none !important; }
        /* Who-to-follow: hide the whole card (the bordered/bg wrapper), not just the
           inner <aside> — otherwise an empty card is left behind. */
        html.tw-hideWhoToFollow div:has(> div > aside[aria-label="Quem seguir"]),
        html.tw-hideWhoToFollow aside[aria-label="Quem seguir"] { display: none !important; }

        /* ---------- TAMANHO por região: 3 controles de % (central / esquerda / direita) ----------
           "Aumentar a fonte" = só texto (ícones e larguras das colunas ficam intactos). Escala
           PROPORCIONAL via calc(1em * --scale), aplicada só nos nós-FOLHA de texto (span/time/input
           SEM filho elemento):
            • 1em = tamanho herdado do contexto → cada texto cresce na MESMA proporção, mantendo a
              hierarquia (título continua maior que corpo) sem precisar saber o px de cada um;
            • :not(:has(*)) garante 1 nível só → não compõe 1.2×1.2×… em spans aninhados do X;
            • scale ≥ 1 → nunca encolhe. Gated na classe: toggle off = fonte nativa. */
        /* CENTRAL: pega TODO o texto do primaryColumn (header da página, input de busca/compose, tweetText,
           bio, trends, quem-seguir, contadores…) — antes só o tweetText/User-Name pegavam. svg = ícones em
           "em" (a maioria do X é 1.25em → font-size no <svg> escala o ícone junto). line-height relativo p/
           a fonte grande não encavalar em texto multi-linha. Mídia/avatares (img/bg, não em) ficam intactos
           */
        html.tw-centerFont :is([data-testid="primaryColumn"], main) :is(span, time, input, textarea, [dir]):not(:has(*)):not(:is([data-testid="tweetText"] *)) {
            font-size: calc(1em * var(--tw-center-scale, 1)) !important; line-height: 1.3 !important;
        }
        html.tw-centerFont :is([data-testid="primaryColumn"], main) [data-testid="tweetText"] {
            font-size: calc(1em * var(--tw-center-scale, 1)) !important;
            line-height: 1.3 !important;
        }
        html.tw-centerFont :is([data-testid="primaryColumn"], main) svg { font-size: calc(1em * var(--tw-center-scale, 1)) !important; }
        html.tw-leftFont header[role="banner"] :is(span, time):not(:has(*)) {
            font-size: calc(1em * var(--tw-left-scale, 1)) !important;
        }
        html.tw-rightFont [data-testid="sidebarColumn"] :is(span, time, input):not(:has(*)) {
            font-size: calc(1em * var(--tw-right-scale, 1)) !important;
        }

        /* Hide the complete floating controls (including their 52px card shells).
           The fixed dock is the only direct parent of these wrappers; targeting the
           button label globally also hides the separate Chat item in the left nav. */
        html.tw-hideFloaters [data-testid="GrokDrawer"],
        html.tw-hideFloaters [data-testid="chat-drawer-root"],
        html.tw-hideFloaters div:has(> div > button[aria-label="Expandir o Grok"]) > div:has(> button[aria-label="Expandir o Grok"]),
        html.tw-hideFloaters div:has(> div > button[aria-label="Expand Grok"]) > div:has(> button[aria-label="Expand Grok"]),
        html.tw-hideFloaters div:has(> div > button[aria-label="Expandir o Grok"]) > div:has(> button[aria-label="Chat"]),
        html.tw-hideFloaters div:has(> div > button[aria-label="Expand Grok"]) > div:has(> button[aria-label="Chat"]) { display: none !important; }
        html.tw-home.tw-hideForYou [data-testid="primaryColumn"] [role="tablist"] [role="presentation"]:first-child { display: none !important; }
        html.tw-hideViews [data-testid="primaryColumn"] a[href$="/analytics"] { display: none !important; }
        html.tw-hideGrokActions [data-testid="primaryColumn"] [aria-label="Ações do Grok"] { display: none !important; }
        html.tw-hideBookmark [data-testid="primaryColumn"] [data-testid="bookmark"] { display: none !important; }
        html.tw-hideShare [data-testid="primaryColumn"] button[aria-label="Compartilhar post"] { display: none !important; }
        /* reply / repost / like counts (keep the buttons, drop the numbers) */
        html.tw-hideCounts [data-testid="primaryColumn"] [data-testid="reply"] [data-testid="app-text-transition-container"],
        html.tw-hideCounts [data-testid="primaryColumn"] [data-testid="retweet"] [data-testid="app-text-transition-container"],
        html.tw-hideCounts [data-testid="primaryColumn"] [data-testid="like"] [data-testid="app-text-transition-container"] { display: none !important; }
        /* "Parody account" label under the name */
        html.tw-hideParody [data-testid="primaryColumn"] a[href*="rules-and-policies/authenticity"] { display: none !important; }


        @media (min-width: 1000px) {
            /* Legacy nav controls inside the compact rail. */
            html.tw-hideLeftSidebar header[role="banner"] {
                flex: 0 0 auto !important;
                align-items: center !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] > div,
            html.tw-hideLeftSidebar header[role="banner"] > div > div,
            html.tw-hideLeftSidebar header[role="banner"] > div > div > div {
                width: 72px !important;
                min-width: 0 !important;
            }

            /* Topo: Logo, Nav e Botão Postar alinhados na mesma coluna de 50px à direita */
            html.tw-hideLeftSidebar header[role="banner"] div:has(> h1) {
                width: 50px !important;
                min-width: 50px !important;
                max-width: 50px !important;
                display: flex !important;
                justify-content: center !important;
                align-items: center !important;
                align-self: flex-end !important;
                margin-left: auto !important;
                margin-right: 0 !important;
                padding: 0 !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] h1 {
                width: 50px !important;
                min-width: 50px !important;
                max-width: 50px !important;
                display: flex !important;
                justify-content: center !important;
                align-items: center !important;
                align-self: flex-end !important;
                margin: 0 !important;
                padding: 0 !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] h1 a {
                box-sizing: border-box !important;
                width: 50px !important;
                height: 50px !important;
                min-width: 50px !important;
                max-width: 50px !important;
                display: flex !important;
                justify-content: center !important;
                align-items: center !important;
                margin: 4px 0 !important;
                padding: 0 !important;
                border-radius: 9999px !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] h1 a > div {
                box-sizing: border-box !important;
                width: 50px !important;
                height: 50px !important;
                display: flex !important;
                justify-content: center !important;
                align-items: center !important;
                padding: 0 !important;
                margin: 0 !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] h1 a svg {
                width: 26px !important;
                height: 26px !important;
                max-width: 26px !important;
                max-height: 26px !important;
                margin: auto !important;
                display: block !important;
            }

            /* Nav de navegação: mesma coluna de 50px */
            html.tw-hideLeftSidebar header[role="banner"] nav[role="navigation"] {
                align-items: flex-end !important;
                align-self: flex-end !important;
                width: 50px !important;
                min-width: 50px !important;
                max-width: 50px !important;
                display: flex !important;
                flex-direction: column !important;
                margin-left: auto !important;
                margin-right: 0 !important;
                padding: 0 !important;
            }

            /* Itens da navegação: apenas ícone centralizado nos 50px */
            html.tw-hideLeftSidebar header[role="banner"] nav a span,
            html.tw-hideLeftSidebar header[role="banner"] nav button span,
            html.tw-hideLeftSidebar header[role="banner"] nav div[dir] {
                display: none !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] nav a,
            html.tw-hideLeftSidebar header[role="banner"] nav button,
            html.tw-hideLeftSidebar header[role="banner"] nav div[role="button"] {
                box-sizing: border-box !important;
                width: 50px !important;
                height: 50px !important;
                min-width: 50px !important;
                max-width: 50px !important;
                margin: 4px 0 !important;
                padding: 0 !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                border-radius: 9999px !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] nav a > div,
            html.tw-hideLeftSidebar header[role="banner"] nav button > div {
                width: 50px !important;
                height: 50px !important;
                padding: 0 !important;
                margin: 0 !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] nav svg {
                width: 26px !important;
                height: 26px !important;
                margin: 0 auto !important;
                display: block !important;
            }

            /* Card de Conta/Perfil no rodapé: avatar circular limpo e alinhado */
            html.tw-hideLeftSidebar header[role="banner"] div:has(> [data-testid="SideNav_AccountSwitcher_Button"]) {
                width: 50px !important;
                min-width: 50px !important;
                max-width: 50px !important;
                display: flex !important;
                justify-content: center !important;
                align-items: center !important;
                align-self: flex-end !important;
                margin-left: auto !important;
                margin-right: 0 !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] [data-testid="SideNav_AccountSwitcher_Button"] {
                box-sizing: border-box !important;
                width: 44px !important;
                height: 44px !important;
                min-width: 44px !important;
                max-width: 44px !important;
                min-height: 44px !important;
                max-height: 44px !important;
                margin: 8px auto 14px auto !important;
                padding: 0 !important;
                border-radius: 50% !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                overflow: hidden !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] [data-testid="SideNav_AccountSwitcher_Button"] img {
                width: 36px !important;
                height: 36px !important;
                min-width: 36px !important;
                min-height: 36px !important;
                border-radius: 50% !important;
                margin: auto !important;
                display: block !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] [data-testid="SideNav_AccountSwitcher_Button"] svg,
            html.tw-hideLeftSidebar header[role="banner"] [data-testid="SideNav_AccountSwitcher_Button"] span,
            html.tw-hideLeftSidebar header[role="banner"] [data-testid="SideNav_AccountSwitcher_Button"] div[dir] {
                display: none !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] [data-tw-account-menu-source="proxy"] {
                display: none !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] [data-tw-account-menu-source="avatar"] {
                box-sizing: border-box !important;
                width: 44px !important; height: 44px !important;
                min-width: 44px !important; max-width: 44px !important;
                min-height: 44px !important; max-height: 44px !important;
                padding: 0 !important; border-radius: 50% !important;
                display: flex !important; align-items: center !important; justify-content: center !important;
                overflow: hidden !important; cursor: pointer !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] [data-tw-account-menu-source="avatar"] img {
                width: 36px !important; height: 36px !important;
                min-width: 36px !important; min-height: 36px !important;
                border-radius: 50% !important; margin: auto !important; display: block !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] [data-tw-account-menu-source="avatar"] svg,
            html.tw-hideLeftSidebar header[role="banner"] [data-tw-account-menu-source="avatar"] [aria-label*="conta" i],
            html.tw-hideLeftSidebar header[role="banner"] [data-tw-account-menu-source="avatar"] [aria-label*="account" i] {
                display: none !important;
            }
            html.tw-hideLeftSidebar header[role="banner"] [data-tw-account-menu-proxy] {
                box-sizing: border-box !important;
                width: 44px !important; height: 44px !important;
                min-width: 44px !important; min-height: 44px !important;
                border-radius: 50% !important; cursor: pointer !important;
            }
        }

        /* ---------- TEMA: tokens da nossa UI nas 3 paletas do X (claro / dim / escuro) ----------
           html[data-tw-theme] vem da cor de fundo do <body> (syncTheme). Escuro é o padrão. */
        :root {
            --tw-ui-page: #000000; --tw-ui-bg: #16181c; --tw-ui-fg: #e7e9ea; --tw-ui-fg2: #d0d3d6;
            --tw-ui-muted: #71767b; --tw-ui-muted2: #5b5f63; --tw-ui-border: #2f3336; --tw-ui-line: #23262b;
            --tw-ui-input: #202327; --tw-ui-hover: #1c1f23; --tw-ui-track: #3e4144; --tw-ui-glass: rgba(22, 24, 28, .88);
            --tw-ui-shadow: rgba(0, 0, 0, .6);
        }
        html[data-tw-theme="dim"] {
            --tw-ui-page: #15202b; --tw-ui-bg: #1e2732; --tw-ui-fg: #f7f9f9; --tw-ui-fg2: #d9dee2;
            --tw-ui-muted: #8b98a5; --tw-ui-muted2: #6e7d8b; --tw-ui-border: #38444d; --tw-ui-line: #2c3640;
            --tw-ui-input: #273340; --tw-ui-hover: #273340; --tw-ui-track: #4a5662; --tw-ui-glass: rgba(21, 32, 43, .88);
            --tw-ui-shadow: rgba(0, 0, 0, .5);
        }
        html[data-tw-theme="light"] {
            --tw-ui-page: #ffffff; --tw-ui-bg: #ffffff; --tw-ui-fg: #0f1419; --tw-ui-fg2: #2f3336;
            --tw-ui-muted: #536471; --tw-ui-muted2: #8b98a5; --tw-ui-border: #cfd9de; --tw-ui-line: #eff3f4;
            --tw-ui-input: #eff3f4; --tw-ui-hover: #f7f9f9; --tw-ui-track: #cfd9de; --tw-ui-glass: rgba(255, 255, 255, .88);
            --tw-ui-shadow: rgba(101, 119, 134, .28);
        }

        .tw-sidebar-toggle {
            display: inline-flex; align-items: center; justify-content: center;
            box-sizing: border-box; width: 40px; height: 40px; flex: none; padding: 0;
            border: 0; border-radius: 50%; background: transparent;
            color: var(--x-fg-primary, var(--tw-ui-fg)); cursor: pointer;
        }
        .tw-sidebar-toggle:hover { background: var(--x-btn-ghost-hover, var(--tw-ui-hover)); }
        .tw-sidebar-toggle:focus-visible { outline: 2px solid var(--x-fg-brand, #1d9bf0); outline-offset: 2px; }
        .tw-sidebar-toggle svg { width: 22px; height: 22px; fill: none; stroke: currentColor; pointer-events: none; }
        .tw-sidebar-toggle-left { display: flex; margin-inline-start: 8px; }
        .tw-sidebar-toggle-right { justify-self: end; align-self: flex-end; }
        .tw-sidebar-toggle-dock {
            position: sticky; top: calc(var(--safe-area-top, 0px) + 8px);
            height: 0; align-self: stretch; z-index: 15;
        }
        .tw-sidebar-toggle-dock > button { position: absolute; inset-inline-start: calc(100% + 4px); }

        @media (min-width: 1000px) {
            html.tw-wide [data-testid="primaryColumn"] a[href$="/header_photo"] > div {
                max-height: 200px !important; overflow: hidden !important;
            }

        }

        /* Preserve the native video player's fullscreen geometry across Chromium and WebKit. */
        :fullscreen:not(#_),
        :fullscreen:not(#_) * {
            max-width: none !important; max-height: none !important;
        }
        :-webkit-full-screen:not(#_),
        :-webkit-full-screen:not(#_) * {
            max-width: none !important; max-height: none !important;
        }

        /* Player, wrappers intermediários e <video> ocupam a tela cheia inteira */
        :fullscreen:not(#_),
        :fullscreen:not(#_) [data-testid="videoComponent"],
        :fullscreen:not(#_) [data-testid="videoPlayer"],
        :fullscreen:not(#_) [data-testid="videoPlayer"] > div,
        :fullscreen:not(#_) [data-testid="videoComponent"] > div,
        :fullscreen:not(#_) video {
            width: 100% !important;
            height: 100% !important;
            max-width: 100vw !important;
            max-height: 100vh !important;
        }

        :-webkit-full-screen:not(#_),
        :-webkit-full-screen:not(#_) [data-testid="videoComponent"],
        :-webkit-full-screen:not(#_) [data-testid="videoPlayer"],
        :-webkit-full-screen:not(#_) [data-testid="videoPlayer"] > div,
        :-webkit-full-screen:not(#_) [data-testid="videoComponent"] > div,
        :-webkit-full-screen:not(#_) video {
            width: 100% !important;
            height: 100% !important;
            max-width: 100vw !important;
            max-height: 100vh !important;
        }

        :fullscreen:not(#_) video,
        :-webkit-full-screen:not(#_) video {
            object-fit: contain !important;
            position: absolute !important;
            inset: 0 !important;
            margin: auto !important;
        }

        /* Bug do X / Chromium: popovers manuais vazios no top-layer quebram o layout
           do player em tela cheia, deixando o vídeo ocupando apenas metade da tela */
        :root:has(:fullscreen) div[popover="manual"],
        :root:has(:fullscreen) .contents:has(> section:empty),
        :root:has(:-webkit-full-screen) div[popover="manual"],
        :root:has(:-webkit-full-screen) .contents:has(> section:empty) {
            display: none !important;
        }
        :root:has(:fullscreen) [popover="manual"],
        :root:has(:-webkit-full-screen) [popover="manual"] {
            border: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            background: transparent !important;
            pointer-events: none !important;
        }

        /* ===================== Salvos (Bookmarks) ===================== */
        /* Toolbar sticky dos salvos */
        .tw-bm-bar {
            position: sticky;
            top: 106px;
            z-index: 5;
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 8px 14px;
            background: var(--tw-ui-glass);
            backdrop-filter: blur(12px) saturate(1.2);
            border-bottom: 1px solid var(--tw-ui-border);
            margin-bottom: 8px;
            box-sizing: border-box;
            font: 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            color: var(--tw-ui-fg);
        }
        html:not(:has([data-testid="primaryColumn"] [role="tablist"])) .tw-bm-bar {
            top: 53px;
        }
        .tw-bm-sp { flex: 1 1 auto; }
        .tw-bm-count { font-size: 13px; color: var(--tw-ui-muted); font-weight: 500; }

        .tw-bm-btn {
            all: unset;
            box-sizing: border-box;
            cursor: pointer;
            padding: 6px 14px;
            border-radius: 999px;
            font: 700 13px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            color: #fff;
            background: #1d9bf0;
            transition: filter .15s ease, background .15s ease, opacity .15s ease;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            white-space: nowrap;
        }
        .tw-bm-btn:hover { filter: brightness(1.1); }
        .tw-bm-btn[disabled] { opacity: .45; pointer-events: none; }
        .tw-bm-ghost {
            background: transparent;
            color: var(--tw-ui-fg);
            border: 1px solid var(--tw-ui-border);
        }
        .tw-bm-ghost:hover {
            background: var(--tw-ui-hover);
        }
        .tw-bm-danger {
            background: #f4212e;
            color: #fff;
        }
        .tw-bm-danger:hover {
            background: #dc1e29;
        }

        .tw-bm-prog {
            display: none;
            flex: 2 1 180px;
            height: 6px;
            border-radius: 999px;
            overflow: hidden;
            background: rgba(128, 128, 128, .28);
        }
        .tw-bm-bar.busy .tw-bm-prog { display: block; }
        .tw-bm-progfill {
            height: 100%;
            width: 0%;
            border-radius: 999px;
            background: #1d9bf0;
            transition: width .18s ease;
        }

        /* Visibilidade de botões por modo */
        .tw-bm-bar .tw-bm-all-btn,
        .tw-bm-bar .tw-bm-cancel-btn,
        .tw-bm-bar .tw-bm-remove-btn,
        .tw-bm-bar .tw-bm-stop-btn,
        .tw-bm-bar .tw-bm-count {
            display: none;
        }
        .tw-bm-bar.on .tw-bm-sel-btn { display: none; }
        .tw-bm-bar.on .tw-bm-all-btn,
        .tw-bm-bar.on .tw-bm-cancel-btn,
        .tw-bm-bar.on .tw-bm-remove-btn,
        .tw-bm-bar.on .tw-bm-count {
            display: inline-flex;
        }
        .tw-bm-bar.busy .tw-bm-sel-btn,
        .tw-bm-bar.busy .tw-bm-all-btn,
        .tw-bm-bar.busy .tw-bm-cancel-btn,
        .tw-bm-bar.busy .tw-bm-remove-btn {
            display: none;
        }
        .tw-bm-bar.busy .tw-bm-stop-btn {
            display: inline-flex;
        }
        .tw-bm-bar.busy .tw-bm-count {
            display: inline;
        }

        /* Cards no modo de seleção */
        html.tw-bm-selecting [data-testid="primaryColumn"] [data-testid="cellInnerDiv"]:has(article):not(.tw-bm-gone) {
            cursor: pointer !important;
            user-select: none !important;
        }
        html.tw-bm-selecting [data-testid="primaryColumn"] [data-testid="cellInnerDiv"]:has(article):not(.tw-bm-gone):hover {
            background: rgba(29, 155, 240, .04) !important;
        }

        /* Checkbox circular no canto superior direito */
        .tw-bm-check {
            display: none;
            position: absolute;
            top: 10px;
            right: 10px;
            width: 24px;
            height: 24px;
            border-radius: 50%;
            border: 2px solid rgba(255, 255, 255, .7);
            background: rgba(0, 0, 0, .45);
            box-shadow: 0 2px 6px rgba(0, 0, 0, .5);
            box-sizing: border-box;
            z-index: 10;
            pointer-events: none;
            transition: background .15s ease, border-color .15s ease, transform .15s ease;
        }
        html.tw-bm-selecting .tw-bm-check {
            display: block;
        }
        html.tw-bm-selecting [data-testid="cellInnerDiv"]:has(article):not(.tw-bm-gone):hover .tw-bm-check {
            border-color: #1d9bf0;
            transform: scale(1.08);
        }
        .tw-bm-sel {
            outline: 2px solid #1d9bf0 !important;
            outline-offset: -2px !important;
        }
        .tw-bm-sel .tw-bm-check {
            background: #1d9bf0 !important;
            border-color: #1d9bf0 !important;
        }
        .tw-bm-sel .tw-bm-check::after {
            content: "";
            position: absolute;
            left: 7px;
            top: 3px;
            width: 5px;
            height: 10px;
            border: solid #fff;
            border-width: 0 2.5px 2.5px 0;
            transform: rotate(45deg);
        }

        /* REMOVIDO dos salvos: não sai do DOM, fica opaco com selo */
        .tw-bm-gone {
            opacity: .35 !important;
            filter: grayscale(.75) !important;
            pointer-events: none !important;
            transition: opacity .25s ease, filter .25s ease !important;
        }
        .tw-bm-gone:hover { opacity: .5 !important; }
        .tw-bm-gone::before {
            content: "REMOVIDO";
            position: absolute;
            z-index: 10;
            top: 10px;
            left: 10px;
            padding: 3px 10px;
            border-radius: 999px;
            pointer-events: none;
            background: rgba(0, 0, 0, .82);
            color: #fff;
            font: 700 11px/1.7 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            letter-spacing: .03em;
            box-shadow: 0 2px 6px rgba(0, 0, 0, .4);
        }
        .tw-bm-gone .tw-bm-check { display: none !important; }

        /* FALHOU na remoção */
        .tw-bm-failed {
            outline: 2px solid #f4212e !important;
            outline-offset: -2px !important;
        }
        .tw-bm-failed::before {
            content: "FALHOU";
            position: absolute;
            z-index: 10;
            top: 10px;
            left: 10px;
            padding: 3px 10px;
            border-radius: 999px;
            pointer-events: none;
            background: #f4212e;
            color: #fff;
            font: 700 11px/1.7 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            letter-spacing: .03em;
            box-shadow: 0 2px 6px rgba(0, 0, 0, .4);
        }

        /* ===================== settings panel in X settings navigation ===================== */
        #tw-panel {
            --k-bg: var(--tw-ui-bg); --k-fg: var(--tw-ui-fg); --k-muted: var(--tw-ui-muted); --k-border: var(--tw-ui-border);
            --k-line: var(--tw-ui-line); --k-hover: var(--tw-ui-hover); --k-input: var(--tw-ui-input); --k-track: var(--tw-ui-track);
            --k-shadow: var(--tw-ui-shadow); --k-accent: #1d9bf0; --k-accent-soft: rgba(29, 155, 240, .14);
            --k-card: color-mix(in srgb, var(--k-fg) 4%, var(--k-bg));
            position: fixed; right: 16px; bottom: 72px; z-index: 2147483647;
            /* tamanho FIXO: não muda conforme a aba, a busca ou a página */
            width: min(600px, calc(100vw - 32px)); height: min(640px, calc(100vh - 96px));
            flex-direction: column; overflow: hidden; box-sizing: border-box;
            background: var(--k-bg); color: var(--k-fg); border: 1px solid var(--k-border);
            border-radius: 20px; box-shadow: 0 24px 64px var(--k-shadow);
            font: 14px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; text-transform: none; letter-spacing: normal; text-align: left;
            transform-origin: bottom right;
        }
        #tw-panel *, #tw-panel *::before, #tw-panel *::after { box-sizing: border-box; }
        #tw-panel [hidden] { display: none !important; }
        .tw-head {
            display: grid; align-items: center; grid-template-columns: minmax(36px, 1fr) minmax(0, auto) minmax(36px, 1fr);
            min-height: 64px; flex: none; padding: 8px 16px;
        }
        .tw-settings-title {
            margin: 0; color: var(--k-fg); font-size: 20px; line-height: 1.2; font-weight: 700;
            text-align: center; overflow-wrap: anywhere;
        }
        .tw-x, .tw-settings-back {
            display: grid; place-items: center; box-sizing: border-box; width: 36px; height: 36px;
            padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--k-fg); cursor: pointer;
        }
        .tw-x { justify-self: end; }
        .tw-x svg, .tw-settings-back svg { width: 18px; height: 18px; fill: currentColor; }
        .tw-x:hover, .tw-settings-back:hover { background: var(--k-hover); }
        #tw-panel[data-tw-settings-index]:not(.tw-settings-mobile) .tw-settings-back { visibility: hidden; }
        #tw-panel.tw-settings-context {
            --k-bg: var(--x-modal-bg, var(--x-bg-modal, var(--tw-ui-bg)));
            --k-fg: var(--x-fg-primary, var(--tw-ui-fg));
            --k-muted: var(--x-fg-secondary, var(--tw-ui-muted));
            --k-border: var(--x-border-normal, var(--tw-ui-border));
            --k-line: var(--x-border-divider, var(--tw-ui-line));
            --k-hover: var(--x-btn-ghost-hover, var(--tw-ui-hover));
            --k-input: var(--x-bg-inputs, var(--tw-ui-input));
            --k-track: var(--x-btn-tertiary-opaque, var(--tw-ui-track));
            --k-accent: var(--x-btn-brand, #1d9bf0);
            --k-accent-soft: var(--x-brand-subtle, color-mix(in srgb, var(--k-accent) 14%, var(--k-bg)));
            --k-card: var(--x-bg-quaternary, color-mix(in srgb, var(--k-fg) 4%, var(--k-bg)));
            position: absolute; inset: 0; z-index: 1;
            width: 100%; max-width: 100%; height: 100%; max-height: 100%;
            transform: none; transform-origin: top left;
            border: 0; border-radius: 0; box-shadow: none;
            font-family: inherit;
        }
        [data-tw-settings-suspended] { display: none !important; }
        .tw-search { padding: 0 20px 12px; flex: none; }
        .tw-search > div { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 14px; border-radius: 22px; background: var(--k-input); border: 1px solid transparent; }
        .tw-search > div:focus-within { border-color: var(--k-accent); background: var(--k-bg); }
        .tw-search svg { width: 17px; height: 17px; fill: var(--k-muted); color: var(--k-muted); }
        .tw-search input { all: unset; flex: 1; min-width: 0; color: var(--k-fg); font: inherit; }
        .tw-search input::placeholder { color: var(--k-muted); }
        .tw-content { flex: 1; min-height: 0; min-width: 0; overflow-y: auto; padding: 8px 12px 20px; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--k-track) transparent; }
        .tw-section-index { list-style: none; padding: 0; margin: 0; }
        .tw-section-link {
            display: grid; align-items: center; grid-template-columns: 24px minmax(0, 1fr) 18px; gap: 14px;
            width: 100%; min-height: 52px; padding: 8px 14px; border: 0; border-radius: 10px;
            background: transparent; color: var(--k-fg); font: inherit; font-weight: 600; text-align: start; cursor: pointer;
        }
        .tw-section-link:hover { background: var(--k-hover); }
        .tw-section-link svg { display: block; width: 20px; height: 20px; fill: currentColor; }
        .tw-section-chevron svg { width: 17px; height: 17px; color: var(--k-muted); }
        .tw-section-link:focus-visible, .tw-x:focus-visible, .tw-settings-back:focus-visible,
        .tw-reset:focus-visible, .tw-backup-action:focus-visible {
            outline: 2px solid var(--k-accent); outline-offset: -2px;
        }
        .tw-subsection:not([hidden]) ~ .tw-subsection:not([hidden]) {
            border-block-start: 1px solid var(--k-line); margin-block-start: 16px; padding-block-start: 12px;
        }
        .tw-sec + .tw-sec { margin-top: 20px; }
        .tw-sec-title { margin: 12px 14px 4px; font-size: 15px; line-height: 1.3; color: var(--k-fg); }
        .tw-result-title { font-size: 17px; }
        .tw-empty { color: var(--k-muted); text-align: center; padding: 32px 16px; }
        .tw-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 8px 16px; border-top: 1px solid var(--k-line); }
        :is(.tw-reset, .tw-backup-action) {
            all: unset; cursor: pointer; color: var(--k-fg); font-size: 13px; font-weight: 600; padding: 8px 10px; border-radius: 10px;
        }
        .tw-reset { color: var(--k-muted); }
        .tw-reset:hover { color: #f4212e; background: rgba(244, 33, 46, .1); }
        .tw-backup-action:hover { background: var(--k-hover); }
        .tw-backup-action:disabled { opacity: .55; cursor: default; }
        .tw-backup-status { flex-basis: 100%; margin: 0; color: var(--k-fg); font-size: 13px; }
        .tw-backup-status:not(:empty) { padding: 4px 10px; }

        #tw-panel { display: none; }
        #tw-panel.open { display: flex; }

        .tw-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 48px; padding: 10px 14px; cursor: pointer; transition: background .12s; }
        .tw-row:hover { background: var(--k-hover); border-radius: 8px; }
        .tw-rowlbl { flex: 1; min-width: 0; color: var(--k-fg); }
        .tw-option-title, .tw-option-description { display: block; }
        .tw-option-description { color: var(--k-muted); font-size: 13px; line-height: 1.4; margin-block-start: 4px; }
        [data-tw-account-settings-entry]:hover { background: var(--x-hover-subtle, var(--x-btn-ghost-hover, transparent)); }
        .tw-row select { background: var(--k-input); color: var(--k-fg); border: 1px solid var(--k-border); border-radius: 9px; padding: 6px 10px; font: inherit; font-size: 13px; cursor: pointer; }
        .tw-row.dim, .tw-slider.dim { opacity: .4; pointer-events: none; }

        .tw-sw { position: relative; width: 40px; height: 24px; flex: none; }
        .tw-sw input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
        .tw-sw i { position: absolute; inset: 0; border-radius: 999px; background: var(--k-track); transition: .18s; pointer-events: none; }
        .tw-sw i::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: .18s; box-shadow: 0 1px 3px rgba(0,0,0,.35); }
        .tw-sw input:checked + i { background: var(--k-accent); }
        .tw-sw input:checked + i::after { transform: translateX(16px); }
        .tw-sw input:focus-visible + i { outline: 2px solid var(--k-accent); outline-offset: 2px; }

        .tw-slider { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px 14px; }
        .tw-slider .lab { display: flex; justify-content: space-between; align-items: center; color: var(--k-fg); }
        .tw-slider .lab .val { color: var(--k-accent); font-weight: 700; background: var(--k-accent-soft); border-radius: 7px; padding: 2px 8px; font-size: 12.5px; min-width: 40px; text-align: center; font-variant-numeric: tabular-nums; }
        .tw-slider input[type=range] { width: 100%; margin: 0; accent-color: var(--k-accent); cursor: pointer; }
        .tw-foot small { flex: 1; text-align: right; color: var(--k-muted); font-size: 12px; }

        /* ---------- itens da sidebar: três listas, arrastar pra reordenar/mover ---------- */
        .tw-sbm { display: flex; flex-direction: column; gap: 16px; margin-top: 22px; }
        .tw-sbm-hd { display: flex; align-items: baseline; gap: 8px; margin: 0 2px 8px; }
        .tw-sbm-hd b { font-size: 14px; font-weight: 700; color: var(--k-fg); }
        .tw-sbm-hd em { font-style: normal; font-size: 12px; font-weight: 700; color: var(--k-muted); background: var(--k-hover); border-radius: 99px; padding: 1px 7px; }
        .tw-sbm-hd span { margin-left: auto; font-size: 12px; color: var(--k-muted); }
        .tw-sbm-list { background: var(--k-card); border: 1px solid var(--k-line); border-radius: 14px; overflow: hidden; transition: border-color .15s, background .15s; }
        .tw-sbm-list.over { border-color: var(--k-accent); background: var(--k-accent-soft); }
        .tw-sbm-empty { padding: 14px; color: var(--k-muted); font-size: 13px; text-align: center; }
        .tw-sbm-row { position: relative; display: flex; align-items: center; gap: 8px; height: 48px; padding: 0 8px 0 4px; transition: background .12s; }
        .tw-sbm-row + .tw-sbm-row { border-top: 1px solid var(--k-line); }
        .tw-sbm-row:hover { background: var(--k-hover); }
        .tw-sbm-row.dragging { opacity: .35; }
        .tw-sbm-row.drop-before::before, .tw-sbm-row.drop-after::after { content: ""; position: absolute; left: 10px; right: 10px; height: 2px; border-radius: 2px; background: var(--k-accent); z-index: 1; }
        .tw-sbm-row.drop-before::before { top: -1px; }
        .tw-sbm-row.drop-after::after { bottom: -1px; }
        .tw-sbm-grip { width: 22px; height: 32px; flex: none; display: flex; align-items: center; justify-content: center; color: var(--k-muted); cursor: grab; opacity: .5; transition: opacity .12s; }
        .tw-sbm-row:hover .tw-sbm-grip { opacity: 1; }
        .tw-sbm-grip svg { width: 16px; height: 16px; fill: currentColor; }
        .tw-sbm-ic { width: 26px; height: 26px; flex: none; display: flex; align-items: center; justify-content: center; color: var(--k-fg); }
        .tw-sbm-ic svg { width: 22px !important; height: 22px !important; max-width: none !important; margin: 0 !important; position: static !important; flex: none; fill: currentColor; }
        .tw-sbm-lbl { flex: 1; min-width: 0; color: var(--k-fg); font-size: 14px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .tw-sbm-lbl small { margin-left: 6px; color: var(--k-muted); font-size: 12px; font-weight: 400; }
        .tw-sbm-list[data-place="hidden"] .tw-sbm-ic, .tw-sbm-list[data-place="hidden"] .tw-sbm-lbl { opacity: .5; }
        .tw-sbm-act { all: unset; box-sizing: border-box; width: 34px; height: 34px; flex: none; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: var(--k-muted); cursor: pointer; opacity: .6; transition: opacity .12s, background .12s, color .12s; }
        .tw-sbm-row:hover .tw-sbm-act { opacity: 1; }
        .tw-sbm-act:hover { background: var(--k-accent-soft); color: var(--k-accent); }
        .tw-sbm-act:focus-visible { opacity: 1; outline: 2px solid var(--k-accent); }
        .tw-sbm-act svg { width: 19px; height: 19px; fill: currentColor; }
        .tw-sbm-slot { height: auto; min-height: 48px; padding: 8px; flex-wrap: wrap; }
        .tw-sbm-slot > span { flex: 1 0 100%; }
        .tw-sbm-slot select {
            flex: 1; min-width: 0; color: var(--k-fg); background: var(--k-input);
            border: 1px solid var(--k-line); border-radius: 8px; padding: 6px; font: inherit;
        }
        .tw-sbm > [role="status"]:empty { position: absolute; }
        .tw-sbm-tip { color: var(--k-muted); font-size: 12px; line-height: 1.45; margin: -4px 2px 0; }

        /* toast de feedback (ex.: "Link copiado") */
        #tw-toast {
            position: fixed; left: 50%; bottom: 80px; transform: translateX(-50%) translateY(8px);
            z-index: 2147483647; background: var(--tw-ui-bg); color: var(--tw-ui-fg); border: 1px solid var(--tw-ui-border);
            border-radius: 999px; padding: 8px 16px; font: 14px/1 -apple-system, "Segoe UI", system-ui, sans-serif;
            box-shadow: 0 6px 20px var(--tw-ui-shadow); opacity: 0; pointer-events: none;
            transition: opacity .2s, transform .2s;
        }
        #tw-toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
    `);

    // Current X uses a named app frame, a two-track outer grid, and a main/aside grid.
    // Match the structural utility tokens so these rules apply as the grids mount.
    const APP_FRAME = '[class~="group/app-frame"]';
    const APP_MAIN = 'main[class~="max-w-(--x-main-column-width)"]';
    const READING_FRAME = APP_FRAME + ':has(> div > div > ' + APP_MAIN + ')';
    const APP_RAIL = APP_FRAME + ' [class~="[transition-property:--x-sidebar-open]"]';
    const APP_GRID = APP_FRAME + ' > div:has(> div > ' + APP_MAIN + ')';
    const APP_ROW = APP_GRID + ' > div:has(> ' + APP_MAIN + ')';
    const LEGACY_COLUMN = '[data-testid="primaryColumn"]';
    const LEGACY_SIDEBAR = '[data-testid="sidebarColumn"]';
    const LEGACY_MAIN = 'main[role="main"]:has(' + LEGACY_COLUMN + ')';
    const LEGACY_SHELL = 'div:has(> header[role="banner"]):has(> main[role="main"] ' + LEGACY_COLUMN + ')';
    const LEGACY_ROW = LEGACY_MAIN + ' div:has(> ' + LEGACY_COLUMN + ')';
    const READING_COLUMN = APP_ROW + ' > ' + APP_MAIN + ', ' + LEGACY_MAIN + ' ' + LEGACY_COLUMN;
    const LEGACY_COMPOSE = ':is([data-testid="SideNav_NewTweet_Button"], a[href$="/compose/post"], a[href$="/compose/tweet"])';
    const COMPOSE_BUTTON = ':is(' + APP_RAIL + ' #sidebar-compose-post, header[role="banner"] ' + LEGACY_COMPOSE + ')';
    const MINIMAL_COMPOSE = COMPOSE_BUTTON + ':has(> .tw-compose-content)';
    // Some of X's text utilities inline the default size while keeping their line-height token.
    const RIGHT_TEXT_SIZES = {
        body: [15, 20], headline1: [20, 24], headline2: [17, 20],
        subtext1: [14, 16], subtext2: [13, 16], subtext3: [11, 14],
    };

    addStyle(`
        /* Keep the native sticky rail and its width-dependent buttons and labels. */
        ${APP_RAIL} {
            transition-property: none !important;
        }
        html.tw-hideLeftSidebar ${APP_RAIL} {
            --x-sidebar-open: 0 !important;
        }
        ${APP_RAIL} nav:has(+ div > #sidebar-compose-post > .tw-compose-content) { padding-block-end: 0 !important; }
        ${MINIMAL_COMPOSE} {
            box-sizing: border-box;
            display: flex !important; align-items: center; justify-content: flex-start;
            min-inline-size: 48px; inline-size: 48px !important;
            min-block-size: 48px; block-size: 48px !important;
            padding-inline: 12px !important;
            background: transparent !important; border-color: transparent !important;
            color: var(--x-fg-primary, var(--tw-ui-fg)) !important;
            overflow: hidden; font-size: 0;
        }
        ${APP_RAIL} #sidebar-compose-post:has(> .tw-compose-content) {
            inline-size: calc(48px + (100% - 48px) * var(--x-sidebar-expanded, 0)) !important;
        }
        ${MINIMAL_COMPOSE}:hover {
            background-color: var(--x-btn-ghost-hover, var(--tw-ui-hover)) !important;
        }
        ${MINIMAL_COMPOSE}:focus-visible {
            outline: 2px solid currentColor; outline-offset: 2px;
        }
        ${MINIMAL_COMPOSE} > :not(.tw-compose-content) { display: none !important; }
        ${MINIMAL_COMPOSE} > .tw-compose-content {
            display: flex !important; align-items: center;
            font-size: 20px; font-weight: 700; line-height: 24px;
            color: inherit; pointer-events: none; white-space: nowrap;
        }
        .tw-compose-content > svg {
            flex: none; width: 24px; height: 24px; fill: currentColor;
        }
        .tw-compose-content > .tw-compose-label {
            display: block !important; overflow: hidden;
            max-inline-size: calc(170px * var(--x-sidebar-expanded, 0));
            margin-inline-start: calc(12px * var(--x-sidebar-expanded, 0));
            visibility: hidden;
        }
        ${APP_RAIL} .tw-compose-label {
            visibility: visible; opacity: var(--x-sidebar-expanded, 0);
        }
        @media (min-width: 1265px) {
            html:not(.tw-hideLeftSidebar) header[role="banner"] ${LEGACY_COMPOSE}:not(#sidebar-compose-post):has(> .tw-compose-content) {
                --x-sidebar-expanded: 1;
                inline-size: 100% !important;
            }
            html:not(.tw-hideLeftSidebar) header[role="banner"] ${LEGACY_COMPOSE}:not(#sidebar-compose-post) .tw-compose-label {
                visibility: visible;
            }
        }

        html.tw-hideRightSidebar:not(.tw-native-workspace) ${APP_ROW} > aside,
        html.tw-hideRightSidebar:not(.tw-native-workspace) ${LEGACY_ROW} > ${LEGACY_SIDEBAR} {
            display: none !important;
        }

        html.tw-reading-layout ${APP_GRID} {
            --tw-reading-max: 600px;
            --tw-right-space: 0px;
            --tw-column-gap: 16px;
            grid-template-columns: auto minmax(0, calc(var(--tw-reading-max) + var(--tw-right-space))) !important;
        }
        html.tw-wide ${READING_FRAME} {
            max-width: none !important;
        }
        html.tw-wide ${APP_GRID} {
            --tw-reading-max: var(--tw-center-max);
        }
        html.tw-reading-layout ${APP_ROW} {
            grid-template-columns: minmax(0, 1fr) !important;
        }
        html.tw-reading-layout ${APP_ROW} > ${APP_MAIN} {
            --x-main-column-width: var(--tw-reading-max) !important;
            --x-timeline-max-width: var(--tw-reading-max) !important;
        }
        @media (min-width: 640px) {
            html.tw-reading-layout ${APP_GRID} { column-gap: var(--tw-column-gap) !important; }
        }
        @media (min-width: 1000px) {
            html.tw-reading-layout ${READING_FRAME} {
                box-sizing: border-box !important;
                padding-inline-start: max(24px, var(--safe-area-start, 0px)) !important;
                padding-inline-end: max(24px, var(--safe-area-end, 0px)) !important;
            }
        }
        @media (min-width: 1024px) {
            html.tw-hideRightSidebar.tw-reading-layout ${READING_FRAME} {
                padding-inline-end: max(48px, var(--safe-area-end, 0px)) !important;
            }
            html.tw-wide:not(.tw-hideRightSidebar) ${APP_GRID} {
                --tw-right-width: min(340px, 28vw);
                --tw-right-space: calc(var(--tw-right-width) + var(--tw-column-gap));
            }
            html.tw-wide:not(.tw-hideRightSidebar) ${APP_ROW} {
                grid-template-columns: minmax(0, 1fr) var(--tw-right-width) !important;
                column-gap: var(--tw-column-gap) !important;
            }
            ${APP_ROW} > aside :has(> form[role="search"]),
            ${LEGACY_SIDEBAR} :has(> form[role="search"]) {
                display: grid; align-items: center; grid-template-columns: minmax(0, 1fr) 40px; column-gap: 8px;
            }
            html.tw-reading-layout ${APP_ROW} > aside [class~="[--sidebar-pad:--spacing(6)]"] {
                --sidebar-pad: 12px !important;
            }
        }
        @media (width < 1024px) {
            .tw-sidebar-toggle-right { display: none !important; }
            html.tw-wide ${LEGACY_ROW} > ${LEGACY_SIDEBAR} { display: none !important; }
        }
        @media (width < 1280px) {
            ${APP_FRAME} .tw-sidebar-toggle-left { display: none !important; }
        }
        @media (width < 1000px) {
            .tw-sidebar-toggle-left { display: none !important; }
        }

        /* Legacy X places its primary and sidebar test IDs inside main. */
        @media (min-width: 1000px) {
            html.tw-reading-layout ${LEGACY_SHELL} {
                display: flex !important;
                width: 100% !important;
                max-width: none !important;
                justify-content: center !important;
            }
            html.tw-reading-layout ${LEGACY_SHELL} > header[role="banner"] {
                flex: 0 0 auto !important;
            }
            html.tw-reading-layout ${LEGACY_SHELL} > main[role="main"] {
                flex: 0 1 auto !important;
                min-width: 0 !important;
                width: calc(var(--tw-legacy-center) + var(--tw-legacy-right, 0px)) !important;
                max-width: none !important;
                --tw-legacy-center: 600px;
            }
            html.tw-wide ${LEGACY_SHELL} > main[role="main"] {
                --tw-legacy-center: var(--tw-center-max);
            }
            html.tw-reading-layout ${LEGACY_MAIN} div:has(${LEGACY_COLUMN}) {
                box-sizing: border-box !important;
                width: 100% !important;
                min-width: 0 !important;
                max-width: none !important;
            }
            html.tw-reading-layout ${LEGACY_ROW} {
                display: grid !important;
                grid-template-columns: minmax(0, 1fr) var(--tw-legacy-right, 0px) !important;
            }
            html.tw-reading-layout ${LEGACY_ROW} > :is(${LEGACY_COLUMN}, ${LEGACY_SIDEBAR}) {
                box-sizing: border-box !important;
                width: 100% !important;
                min-width: 0 !important;
                max-width: none !important;
                margin-inline: 0 !important;
            }
            html.tw-wide ${LEGACY_COLUMN} div:has(> section) { max-width: none !important; }
        }
        @media (min-width: 1024px) {
            html.tw-wide:not(.tw-hideRightSidebar) ${LEGACY_MAIN} {
                --tw-legacy-right: min(340px, 28vw);
            }
            html.tw-hideRightSidebar.tw-reading-layout ${LEGACY_SHELL} {
                box-sizing: border-box !important;
                padding-inline-end: 48px !important;
            }
        }
    `);

    addStyle(`
        html.tw-centerFont main :is(span, time, input, textarea, [dir]):not(:has(*)):not(:is([data-testid="tweetText"] *)) {
            font-size: calc(1em * var(--tw-center-scale, 1)) !important; line-height: 1.3 !important;
        }
        html.tw-centerFont main svg { font-size: calc(1em * var(--tw-center-scale, 1)) !important; }
        html.tw-leftFont nav[aria-label="Principal"] :is(span, time):not(:has(*)) {
            font-size: calc(1em * var(--tw-left-scale, 1)) !important;
        }
        html.tw-rightFont ${APP_ROW} > aside { font-size: calc(1em * var(--tw-right-scale)) !important; }
        ${Object.entries(RIGHT_TEXT_SIZES).map(([name, [size, line]]) => `
            html.tw-rightFont ${APP_ROW} > aside .text-${name} {
                font-size: calc(var(--text-${name}, ${size / 16}rem) * var(--tw-right-scale)) !important;
                line-height: calc(var(--text-${name}--line-height, ${line / 16}rem) * var(--tw-right-scale)) !important;
            }
        `).join("")}
        html.tw-hidePremiumRight aside [data-tw-right-card="premium"],
        html.tw-hideTrending aside [data-tw-right-card="trending"],
        html.tw-hideWhoToFollow aside [data-tw-right-card="follow"] { display: none !important; }
        html.tw-hideSports aside [data-tw-sport="card"] { display: none !important; }
        html.tw-home.tw-hideForYou main [role="tablist"] [role="tab"]:first-child { display: none !important; }
        html.tw-hideForYou [data-tw-for-you] { display: none !important; }
    `);

    // ===================================================================== //
    //  Apply settings — flip the html classes + run the JS-driven features   //
    // ===================================================================== //
    const isHomePath = (path) => path === "/home" || path === "/";
    const isHome = () => isHomePath(location.pathname);
    const isSettingsRoute = (path) => /^\/settings(?:\/|$)/.test(path);
    const isWorkspaceRoute = (path) => /^\/(messages|i\/chat|i\/grok)(\/|$)/.test(path);
    const centerWidthSetting = ITEMS.find(({ key }) => key === "centerW");
    const centerMax = () => Math.min(centerWidthSetting.max, Math.max(centerWidthSetting.min,
        Number(settings.centerW) || centerWidthSetting.def));
    let layoutPath, backgroundPath = location.pathname;
    function syncLayoutRoute() {
        layoutPath = location.pathname;
        const settingsRoute = isSettingsRoute(layoutPath);
        if (!settingsRoute) backgroundPath = layoutPath;
        const classes = document.documentElement.classList;
        // X changes the URL for settings overlays but keeps the reading frame underneath.
        const nativeWorkspace = isWorkspaceRoute(backgroundPath) ||
            (settingsRoute && !document.querySelector(READING_FRAME));
        classes.toggle("tw-home", isHomePath(backgroundPath) && !nativeWorkspace);
        classes.toggle("tw-native-workspace", nativeWorkspace);
        classes.toggle("tw-wide", !nativeWorkspace && !!settings.wide);
        classes.toggle("tw-reading-layout", !nativeWorkspace && !!(settings.wide || settings.hideRightSidebar));
    }
    function applyLayoutPreferences() {
        const root = document.documentElement;
        root.classList.toggle("tw-hideLeftSidebar", !!settings.hideLeftSidebar);
        root.style.setProperty("--tw-center-max", centerMax() + "px");
        syncLayoutRoute();
    }

    function applySettings() {
        const de = document.documentElement;
        if (settings.ageBypass) installAgeBypass();   // liga ao vivo (idempotente); efeito total só após reload
        HIDE_KEYS.forEach((k) => de.classList.toggle("tw-" + k, !!settings[k]));
        applyLayoutPreferences();
        syncCompactAccountMenuTrigger();
        de.classList.toggle("tw-centerFont", !!settings.centerFont);   // 3 regiões, MESMO modelo de % (calc(1em*scale) no texto-folha): central / esquerda / direita
        de.classList.toggle("tw-leftFont", !!settings.leftFont);
        de.classList.toggle("tw-rightFont", settings.rightScale > 100);
        de.style.setProperty("--tw-center-scale", String((settings.centerScale || 120) / 100));
        de.style.setProperty("--tw-left-scale", String((settings.leftScale || 120) / 100));
        de.style.setProperty("--tw-right-scale", String(settings.rightScale / 100));
        syncTheme();
        markRightCards();
        markSports();
        syncHomeTabs();
        hideDiscover(true);   // mudança de setting → re-aplica display em todas as células "discover"
        applySidebar();       // gerenciador da sidebar (esconde/move/injeta itens conforme navConfig)
        applyBookmarksClasses();
        syncComposeButton();
        syncSidebarButtons();
    }

    // ---- TEMA: o X pinta a cor da paleta no <body> (branco / #15202b / preto) ---------------- //
    function syncTheme() {
        if (!document.body) return;
        const m = (getComputedStyle(document.body).backgroundColor || "").match(/\d+/g);
        if (!m || m.length < 3) return;
        const [r, g, b] = m.map(Number);
        const theme = (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? "light" : (b - r > 12 ? "dim" : "dark");
        if (document.documentElement.dataset.twTheme !== theme) document.documentElement.dataset.twTheme = theme;
    }

    const sidebarToggles = {};
    function sidebarToggle(side, preference) {
        let button = sidebarToggles[side];
        if (!button) {
            button = sidebarToggles[side] = el("button", {
                id: "tw-toggle-" + side + "-btn",
                class: "tw-sidebar-toggle tw-sidebar-toggle-" + side,
                type: "button",
                onclick: () => {
                    settings[preference] = !settings[preference];
                    save();
                    applySettings();
                },
            });
        }
        const expanded = String(!settings[preference]);
        if (button.getAttribute("aria-expanded") === expanded) return button;
        const label = (settings[preference] ? "Expandir barra " : "Recolher barra ") + (side === "left" ? "esquerda" : "direita");
        button.title = label;
        button.setAttribute("aria-label", label);
        button.setAttribute("aria-expanded", expanded);
        const arrow = ((side === "left") === !settings[preference]) ? "M15 9l-3 3 3 3" : "M12 9l3 3-3 3";
        button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
            '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="' +
            (side === "left" ? "M8 5v14 " : "M16 5v14 ") + arrow + '"/></svg>';
        return button;
    }

    const nativeComposeLabels = new WeakMap();
    function syncComposeButton() {
        for (const button of document.querySelectorAll(COMPOSE_BUTTON)) {
            const content = button.querySelector(":scope > .tw-compose-content");
            if (!settings.minimalCompose) {
                if (nativeComposeLabels.has(button) && button.getAttribute("aria-label") === "Novo post") {
                    const label = nativeComposeLabels.get(button);
                    if (label === null) button.removeAttribute("aria-label");
                    else button.setAttribute("aria-label", label);
                }
                nativeComposeLabels.delete(button);
                content?.remove();
                continue;
            }
            const label = button.getAttribute("aria-label");
            if (label !== "Novo post" || !nativeComposeLabels.has(button)) {
                nativeComposeLabels.set(button, label);
                button.setAttribute("aria-label", "Novo post");
            }
            if (content) continue;
            const icon = button.querySelector("svg");
            const decoration = el("span", { class: "tw-compose-content", "aria-hidden": "true" });
            if (icon) {
                const copy = icon.cloneNode(true);
                copy.removeAttribute("id");
                decoration.append(copy);
            } else {
                decoration.innerHTML = '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M6 3v8M2 7h8m4 1 4 4m-9 8-4 1 1-4L17 6a2.8 2.8 0 0 1 4 4Z"/></svg>';
            }
            decoration.append(el("span", { class: "tw-compose-label" }, "Novo post"));
            button.append(decoration);
        }
    }

    function syncSidebarButtons() {
        const rail = document.querySelector(APP_RAIL + ', header[role="banner"]:has(nav)');
        if (rail) {
            const left = sidebarToggle("left", "hideLeftSidebar");
            const account = findAccountMenuTrigger();
            if (rail.contains(account)) {
                if (account.previousElementSibling !== left) account.before(left);
            } else if (left.parentElement !== rail) rail.append(left);
        }

        const primary = document.documentElement.classList.contains("tw-native-workspace")
            ? null
            : document.querySelector(READING_COLUMN);
        if (!primary) {
            sidebarToggles.right?.remove();
            return;
        }

        const sidebar = primary.parentElement.querySelector(
            primary.matches(APP_MAIN) ? ":scope > aside" : ":scope > " + LEGACY_SIDEBAR,
        );
        const search = sidebar?.querySelector('form[role="search"]');
        const right = sidebarToggle("right", "hideRightSidebar");
        const restoreFocus = document.activeElement === right;
        let dock = primary.querySelector(":scope > .tw-sidebar-toggle-dock");
        if (sidebar && !settings.hideRightSidebar) {
            const host = search?.parentElement || sidebar;
            if (right.parentElement !== host) {
                if (search) search.after(right);
                else host.prepend(right);
            }
            dock?.remove();
        } else {
            if (!dock) {
                dock = el("div", { class: "tw-sidebar-toggle-dock" });
                primary.prepend(dock);
            }
            if (right.parentElement !== dock) dock.append(right);
        }
        if (restoreFocus && document.activeElement !== right) right.focus({ preventScroll: true });
    }

    let widthValEl = null, widthInputEl = null;
    window.addEventListener("resize", () => {
        if (!syncScreen()) return;
        const value = String(centerMax());
        document.documentElement.style.setProperty("--tw-center-max", value + "px");
        if (widthInputEl) widthInputEl.value = value;
        if (widthValEl) widthValEl.textContent = value;
    });

    // Hide the "Discover more" / "Descubra mais" suggested-posts header cell (status
    // pages). No stable testid, so matched by heading text; tagged once per cell.
    function hideDiscover(full) {
        document.querySelectorAll(PRIMARY_SEL + ' [data-testid="cellInnerDiv"]:not([data-tw-disc])').forEach((c) => {
            const h = c.querySelector('[role="heading"]');
            const disc = h && /discover more|descubra mais/i.test(h.textContent);
            c.dataset.twDisc = disc ? "hide" : "1";
            if (disc) c.style.display = settings.hideDiscover ? "none" : "";   // aplica já ao marcar
        });
        // re-aplica em TODAS as "hide" só quando o toggle muda (full) — no refresh basta marcar as novas,
        // senão era um querySelectorAll + write por refresh à toa.
        if (full) document.querySelectorAll(PRIMARY_SEL + ' [data-tw-disc="hide"]').forEach((c) => { c.style.display = settings.hideDiscover ? "none" : ""; });
    }

    // ===================================================================== //
    //  GERENCIADOR DA SIDEBAR — controle completo.                           //
    //  Captura TODOS os itens (nav + menu "Mais") num registro persistente,   //
    //  esconde o "Mais" nativo e renderiza o NOSSO, e deixa cada item em       //
    //  Sidebar / Mais / Oculto + reordenável. (Substitui os hides fixos, o     //
    //  pruneMore e o moveSettings.)                                            //
    //  --- SELETORES do X num lugar só (ajuste aqui se o X mudar o DOM) ---     //
    const NAV_SEL = ':is(header[role="banner"] nav[role="navigation"], nav[aria-label="Principal"])';
    const ACCOUNT_TRIGGER_SEL = '[data-testid="SideNav_AccountSwitcher_Button"], [aria-haspopup="menu"]:is([aria-label*="conta" i], [aria-label*="account" i])';
    const ACCOUNT_MENU_SEL = '[role="menu"], [data-testid="UserFlyout"]';
    const ACCOUNT_LOGOUT_SEL = '[data-testid="AccountSwitcher_Logout_Button"], a:is([href="/logout"], [href^="/logout?"], [href^="/i/flow/logout"])';
    // botões também: "Chamadas" não é link, então ficava fora da lista
    const NAV_ITEM_SEL = 'a[role="link"], a[href], [role="link"], button';
    // o "Mais" nativo muda de testid/rótulo entre versões do X: isNativeMore() o acha e marca com
    // data-tw-native-more, e as regras de CSS miram só a marca. Nunca pega o nosso (#tw-our-more).
    // especificidade alta de propósito: o modo compacto força display:flex !important em "nav button"
    const MORE_NATIVE_SEL = 'html ' + NAV_SEL + ' [data-tw-native-more][data-tw-native-more]';
    const isNativeMore = (n) => {
        if (n.closest("[data-tw-inj], [data-tw-account-menu-proxy]") || n.matches(ACCOUNT_TRIGGER_SEL)) return false;
        if (/More_Menu/.test(n.getAttribute("data-testid") || "")) return true;
        return /^(mais|more)\b/i.test((n.getAttribute("aria-label") || "").trim()) || n.getAttribute("aria-haspopup") === "menu";
    };
    function markNativeMore() {
        const nav = document.querySelector(NAV_SEL);
        if (!nav) return;
        for (const n of nav.querySelectorAll('[data-testid*="More_Menu"], [aria-haspopup="menu"], a, button, [role="link"], [role="button"]')) {
            if (isNativeMore(n) && !n.hasAttribute("data-tw-native-more")) n.setAttribute("data-tw-native-more", "");
        }
    }
    function linkedMenu(trigger) {
        const controlled = document.getElementById(trigger.getAttribute("aria-controls") || "");
        if (controlled) {
            if (controlled.matches(ACCOUNT_MENU_SEL)) return controlled;
            const menu = controlled.querySelector(ACCOUNT_MENU_SEL);
            if (menu) return menu;
        }
        if (trigger.id) {
            return document.querySelector('[role="menu"][aria-labelledby~="' + CSS.escape(trigger.id) + '"]');
        }
        return null;
    }
    const isAccountMenu = (menu) => menu.matches('[data-testid="UserFlyout"]') || !!menu.querySelector(ACCOUNT_LOGOUT_SEL);
    let markedMoreMenu = null;
    function getNativeMoreMenu() {
        const trigger = document.querySelector(MORE_NATIVE_SEL + '[aria-expanded="true"]');
        let menu = trigger && linkedMenu(trigger);
        if (menu && isAccountMenu(menu)) menu = null;
        if (trigger && !menu) {
            const candidates = [...document.querySelectorAll('[role="menu"]')]
                .filter((candidate) => !isAccountMenu(candidate) && candidate.getClientRects().length);
            if (candidates.length === 1) menu = candidates[0];
        }
        if (markedMoreMenu !== menu) {
            markedMoreMenu?.removeAttribute("data-tw-more-menu");
            menu?.setAttribute("data-tw-more-menu", "");
            markedMoreMenu = menu;
        }
        return menu;
    }
    const MORE_KEY = "_more";
    const PROFILE_KEY = "t:AppTabBar_Profile_Link";
    const HIST_KEY = "p:/i/history";
    // "Itens salvos" virou "História" (HIST_KEY): o antigo sai do registro e da sidebar
    const DROP_KEYS = ["p:/i/bookmarks"];
    // ações de POST que versões antigas capturavam do menu "…" de um tweet (não são itens de navegação)
    const POST_ACTION_RE = /\/status\/\d|\/i\/lists\/add_member|\/i\/birdwatch|communitynotes|\/i\/report/;
    const isDropKey = (k) => DROP_KEYS.includes(k) || POST_ACTION_RE.test(k);
    const DROP_CSS = NAV_SEL + ' a[href$="/i/bookmarks"]{display:none !important;}';
    const DOTS_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><g><circle cx="5" cy="12" r="2.2"></circle><circle cx="12" cy="12" r="2.2"></circle><circle cx="19" cy="12" r="2.2"></circle></g></svg>';
    const HIST_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><g><path d="M4 4.5C4 3.12 5.119 2 6.5 2h11C18.881 2 20 3.12 20 4.5v18.44l-8-5.71-8 5.71V4.5z"></path></g></svg>';
    let APPLIED = null;   // snapshot do config aplicado (o painel troca ao editar)

    // registro + config moram em settings (persistem no localStorage junto)
    const navReg = () => settings.navRegistry || (settings.navRegistry = {});
    const navCfg = () => settings.navConfig || (settings.navConfig = []);
    const canonicalNavPath = (pathname) => {
        const path = String(pathname || "").replace(/\/+$/, "") || "/";
        // X has used both URLs for the same Home destination. Legacy configs can contain either.
        return path === "/" || path === "/home" ? "/home" : path;
    };
    function isProfileNav({ href, label, testid, icon }) {
        return testid === "AppTabBar_Profile_Link" || (
            /^\/[\w]{1,15}\/?$/.test(href || "") &&
            (/^(perfil|profile)$/i.test(label || "") || /\bdata-icon="icon-person"/.test(icon || ""))
        );
    }
    const accountMenuPath = (pathname) => {
        const match = pathname.match(/^\/[\w]{1,15}\/(lists|communities)\/?$/);
        return match ? "/i/" + match[1] : "";
    };
    const navIdentity = (info) => {
        if (!info) return "";
        if (isProfileNav(info)) return PROFILE_KEY;
        if (info?.href) {
            try {
                const url = new URL(info.href, location.origin);
                if (url.origin === "https://ads.x.com" && url.pathname === "/") return "p:/i/ads";
                const accountPath = url.origin === location.origin && accountMenuPath(url.pathname);
                return "p:" + (accountPath || (url.origin === location.origin ? canonicalNavPath(url.pathname) : url.origin + url.pathname));
            } catch (e) {}
        }
        if (info.testid === "tw-account-lists") return "p:/i/lists";
        if (info.testid === "tw-account-communities") return "p:/i/communities";
        if (info?.testid) return "t:" + info.testid;
        return info.label ? "l:" + info.label.toLowerCase() : "";
    };
    const navKeyOf = (info) => {
        if (info.href) return navIdentity(info);
        if (info.testid) return "t:" + info.testid;
        return "l:" + (info.label || "").toLowerCase();
    };
    function dedupeNavConfig(cfg, reg) {
        const seen = new Set();
        let changed = false;
        for (let i = 0; i < cfg.length; i++) {
            const entry = cfg[i];
            const identity = navIdentity(reg[entry.key]) || entry.key;
            if (seen.has(identity)) { cfg.splice(i--, 1); changed = true; }
            else seen.add(identity);
        }
        return changed;
    }
    // extrai {key,label,href,testid,icon,el} de um link/menuitem da nav ou do menu
    function readEl(node) {
        const a = (node.closest && node.closest('a,button,[role="link"],[role="menuitem"]')) || node;
        const href = (a.getAttribute && a.getAttribute("href")) || "";
        const testid = (a.getAttribute && a.getAttribute("data-testid")) || "";
        let label = (a.getAttribute && (a.getAttribute("aria-label") || a.getAttribute("title"))) || "";
        if (!label && a.querySelectorAll) { const s = [...a.querySelectorAll("span")].find((x) => x.textContent.trim() && !x.querySelector("*")); label = s ? s.textContent.trim() : ""; }
        let svg = a.querySelector && a.querySelector("svg");
        if (svg) { svg = svg.cloneNode(true); svg.removeAttribute("class"); svg.removeAttribute("style"); }
        const info = { href, testid, label: (label || "").replace(/\s*\(.*\)\s*$/, "").trim(), icon: svg ? svg.outerHTML : "" };
        info.key = navKeyOf(info); info.el = a;
        return info;
    }
    // varre nav + qualquer menu aberto, mescla no registro e adiciona novos ao config
    function captureSidebar() {
        const reg = navReg(), cfg = navCfg();
        const nativeItems = new Map();
        let touched = false;
        const add = (info, place) => {
            if (!info.key || info.key === "l:" || isDropKey(info.key) || POST_ACTION_RE.test(info.href)) return;
            const identity = navIdentity(info);
            const existing = cfg.find((entry) => {
                const previous = reg[entry.key];
                return navIdentity(previous) === identity ||
                    (!!info.testid && !previous?.href && previous?.testid === info.testid);
            });
            const key = existing?.key || info.key;
            const prev = reg[key] || {};
            if (!info.label && !prev.label) return;
            const icon = info.icon || prev.icon || "";
            if (!prev.label || (info.label && prev.label !== info.label) || (info.icon && prev.icon !== info.icon) ||
                prev.href !== info.href || prev.testid !== info.testid) touched = true;
            reg[key] = { label: info.label || prev.label, href: info.href || prev.href || "", testid: info.testid || prev.testid || "", icon };
            if (!cfg.some((c) => c.key === key)) { cfg.push({ key, place }); if (APPLIED) APPLIED.push({ key, place }); touched = true; }
            if (place === "bar" && !nativeItems.has(key)) nativeItems.set(key, info);
        };

        for (const k of [...new Set([...DROP_KEYS, ...Object.keys(reg).filter((x) => isDropKey(x) || POST_ACTION_RE.test(reg[x].href || ""))])]) {
            if (reg[k]) { delete reg[k]; touched = true; }
            const drop = (list) => { for (let i = list.length - 1; i >= 0; i--) if (list[i].key === k) { list.splice(i, 1); touched = true; } };
            drop(cfg); if (APPLIED) drop(APPLIED);
        }
        const nav = document.querySelector(NAV_SEL);
        if (nav) for (const a of nav.querySelectorAll(NAV_ITEM_SEL)) {
            if (skipNavEl(a)) continue;
            add(readEl(a), "bar");
        }
        if (!reg[HIST_KEY] || !reg[HIST_KEY].label || !reg[HIST_KEY].icon) {
            reg[HIST_KEY] = { label: "História", href: "/i/history", testid: "", icon: HIST_SVG };
            touched = true;
        }
        if (!cfg.some((c) => c.key === HIST_KEY)) {
            const moreIdx = cfg.findIndex((c) => c.key === MORE_KEY);
            if (moreIdx !== -1) cfg.splice(moreIdx, 0, { key: HIST_KEY, place: "bar" });
            else cfg.push({ key: HIST_KEY, place: "bar" });
            if (APPLIED) {
                const appMoreIdx = APPLIED.findIndex((c) => c.key === MORE_KEY);
                if (appMoreIdx !== -1) APPLIED.splice(appMoreIdx, 0, { key: HIST_KEY, place: "bar" });
                else APPLIED.push({ key: HIST_KEY, place: "bar" });
            }
            touched = true;
        }

        // o "Mais" (do X) entra DEPOIS de já existir algum item de barra (pra cair no fim, não no topo)
        if (!reg[MORE_KEY]) { reg[MORE_KEY] = { label: "Mais", href: "", testid: "", icon: DOTS_SVG }; touched = true; }
        // a entrada "Mais" é o botão do X: mesmo ícone e nome dele (antes era o nosso, de três pontos)
        markNativeMore();
        const native = document.querySelector(MORE_NATIVE_SEL);
        if (native) {
            const info = readEl(native), label = native.querySelector("span") ? native.querySelector("span").textContent.trim() : "";
            const m = reg[MORE_KEY];
            if (info.icon && m.icon !== info.icon) { m.icon = info.icon; touched = true; }
            if (label && m.label !== label) { m.label = label; touched = true; }
        }
        // "Ocultar" o Mais escondia o NOSSO botão; agora esconde o do X → quem tinha ocultado volta a ver
        if (!settings.moreIsNative) {
            settings.moreIsNative = true; touched = true;
            for (const list of [cfg, APPLIED]) if (list) for (const c of list) if (c.key === MORE_KEY) c.place = "bar";
        }
        if (!cfg.some((c) => c.key === MORE_KEY) && cfg.some((c) => c.place === "bar")) {
            cfg.push({ key: MORE_KEY, place: "bar" }); if (APPLIED) APPLIED.push({ key: MORE_KEY, place: "bar" }); touched = true;
        }
        const menu = getNativeMoreMenu();
        if (menu) for (const m of menu.querySelectorAll('a[href]:not([data-tw-menu-inj])')) add(readEl(m), "more");
        if (dedupeNavConfig(cfg, reg)) touched = true;
        if (APPLIED) dedupeNavConfig(APPLIED, reg);
        if (touched) save();
        return nativeItems;
    }

    // fora da lista: nossos injetados, um aninhado em outro item, o "Mais" nativo e o "Postar"
    function skipNavEl(a) {
        if (a.closest("[data-tw-inj]")) return true;
        if (a.parentElement && a.parentElement.closest('a,button,[role="link"]')) return true;
        if (a.matches?.(ACCOUNT_TRIGGER_SEL) || isNativeMore(a) || a.getAttribute("data-testid") === "SideNav_NewTweet_Button") return true;
        // Articles is a real navigation destination under /compose/articles; only exclude
        // the post composer shortcuts that are actions rather than sidebar destinations.
        return /\/compose\/(?:post|tweet)(?:[/?#]|$)/.test(a.getAttribute("href") || "");
    }
    // acha o elemento nativo (na nav) correspondente a uma key
    function findLive(nav, key) {
        const wanted = navIdentity(navReg()[key]);
        for (const a of nav.querySelectorAll(NAV_ITEM_SEL)) {
            if (skipNavEl(a)) continue;
            const info = readEl(a);
            if (info.key === key || navIdentity(info) === wanted) return a;
        }
        return null;
    }
    // clona um item nativo como template e troca href/label/ícone (herda o estilo exato do X)
    const NAV_LINK_SVG = '<svg data-icon="tw-link" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m10 13 4-4M8 15l-1 1a3 3 0 1 0 4 4l4-4a3 3 0 0 0 0-4m1-3 1-1a3 3 0 0 0-4-4l-4 4a3 3 0 0 0 0 4" stroke-linecap="round"/></svg>';
    const cloneMetadata = new WeakMap();
    function setShortcutAppearance(node, item) {
        const [first, ...otherIcons] = node.querySelectorAll("svg");
        if (first || node.hasAttribute("data-tw-inj")) {
            const icon = el("template", { html: item.icon || NAV_LINK_SVG });
            const glyph = icon.content.querySelector("svg") || el("template", { html: NAV_LINK_SVG }).content.firstElementChild;
            if (first) {
                for (const attr of ["viewBox", "data-icon", "fill", "stroke", "stroke-width"]) {
                    if (glyph.hasAttribute(attr)) first.setAttribute(attr, glyph.getAttribute(attr));
                    else first.removeAttribute(attr);
                }
                first.replaceChildren(...glyph.childNodes);
                first.parentElement.classList.remove("opacity-0");
                for (const old of otherIcons) old.remove();
            } else {
                glyph.setAttribute("width", "1em");
                glyph.setAttribute("height", "1em");
                node.prepend(glyph);
            }
        }
        if (item.label) {
            node.setAttribute("aria-label", item.label);
            const label = node.querySelector("[data-label]") ||
                [...node.querySelectorAll("span")].find((span) => span.textContent.trim() && !span.querySelector("*"));
            if (label) {
                label.textContent = item.label;
                if (label.hasAttribute("data-label")) label.setAttribute("data-label", item.label);
            }
        }
    }
    function shortcutDestination(href) {
        try {
            const url = href && new URL(href, location.origin);
            return url && ["https:", "http:"].includes(url.protocol) ? url.href : null;
        }
        catch { return null; }
    }
    function updateNavClone(node, item, destination) {
        const previous = cloneMetadata.get(node);
        if (previous?.destination === destination && previous.label === item.label && previous.icon === item.icon) return;
        node.href = destination;
        setShortcutAppearance(node, item);
        cloneMetadata.set(node, { destination, label: item.label, icon: item.icon });
    }
    function cloneNav(template, key) {
        const node = template.cloneNode(true);
        node.setAttribute("data-tw-inj", key);
        for (const attr of ["id", "data-testid", "aria-current", "data-status", "aria-describedby", "data-base-ui-tooltip-trigger"]) node.removeAttribute(attr);
        node.querySelectorAll("[id], [data-testid]").forEach((n) => { n.removeAttribute("id"); n.removeAttribute("data-testid"); });
        node.classList.remove("active");
        return node;
    }

    // ---- "Mais" é o do X: os itens mandados pra "Mais" entram no menu DELE quando ele abre ---- //
    let sbRender = null;
    const nativeMoreOpen = () => !!document.querySelector(NAV_SEL + ' [data-tw-native-more][aria-expanded="true"]');
    function fillMoreMenu() {
        const menu = getNativeMoreMenu(), nav = document.querySelector(NAV_SEL);
        if (!menu || !nav) return;
        const tpl = menu.querySelector('a[role="menuitem"]') || menu.querySelector("a[href]");
        if (!tpl) return;
        const reg = navReg();
        const nativeIdentities = new Set([...menu.querySelectorAll('a[href]:not([data-tw-menu-inj])')]
            .map((item) => navIdentity(readEl(item))));
        // só itens da barra (os nativos do menu já estão lá); clona um item do próprio menu → estilo do X
        for (const c of appliedCfg()) {
            const injected = menu.querySelector('[data-tw-menu-inj="' + CSS.escape(c.key) + '"]');
            if (c.place !== "more" || !reg[c.key] || nativeIdentities.has(navIdentity(reg[c.key])) || !findLive(nav, c.key)) {
                injected?.remove();
                continue;
            }
            if (injected) continue;
            const item = reg[c.key], node = tpl.cloneNode(true);
            node.setAttribute("data-tw-menu-inj", c.key);
            node.removeAttribute("data-testid");
            node.querySelectorAll("[data-testid]").forEach((n) => n.removeAttribute("data-testid"));
            if (item.href) node.setAttribute("href", item.href);
            setShortcutAppearance(node, item);
            node.addEventListener("click", (e) => {
                // o clone não é do React: navega pelo link nativo (escondido na barra) e fecha o menu
                e.preventDefault(); e.stopPropagation();
                const live = findLive(nav, c.key);
                document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
                if (live) live.click();
            });
            tpl.parentNode.insertBefore(node, tpl);
        }
    }

    // The native settings dialog has its own left navigation. Add the shortcut there,
    // alongside the X's settings sections, instead of putting it in the global More menu.
    let settingsShortcutBound = false;
    let inlineSettingsState = null;
    function settingsShortcutList(dialog) {
        if (!dialog) return null;
        return dialog.querySelector("nav") ||
            dialog.querySelector('section:has(a[href="/settings/account"]):has(a[href="/settings/display"])');
    }

    function nativeSettingsSurface() {
        const dialog = document.querySelector(NATIVE_SETTINGS_DIALOG);
        const list = settingsShortcutList(dialog);
        if (!dialog || !list) return null;
        if (list.matches("section")) return { dialog, list, pane: list.parentElement, section: list, mobile: true };
        // The desktop settings navigation sits inside a responsive wrapper.
        for (let row = list.parentElement; row && row !== dialog; row = row.parentElement) {
            const pane = [...row.children].find((child) => child !== list && child.querySelector(":scope > section"));
            const section = pane?.querySelector(":scope > section");
            if (section) return { dialog, list, pane, section, mobile: false };
        }
        return null;
    }

    const settingsSelectionObserver = new MutationObserver(syncSettingsSelection);
    function syncSettingsSelection() {
        const state = inlineSettingsState;
        if (!state) return;
        for (const current of state.list.querySelectorAll('a[href^="/settings/"][aria-current="page"]')) {
            state.displaced = current;
            current.removeAttribute("aria-current");
        }
        const entry = state.list.querySelector('[data-tw-settings-entry] a, a[data-tw-settings-entry]');
        if (entry && entry.getAttribute("aria-current") !== "page") entry.setAttribute("aria-current", "page");
        state.entry = entry;
    }

    function closeSettingsPanelContext(panel = document.getElementById("tw-panel")) {
        const state = inlineSettingsState;
        settingsSelectionObserver.disconnect();
        if (state) {
            state.section.removeAttribute("data-tw-settings-suspended");
            state.entry?.removeAttribute("aria-current");
            const current = state.displaced;
            if (current?.isConnected && !current.hasAttribute("aria-current")) current.setAttribute("aria-current", "page");
        }
        if (panel) {
            panel.classList.remove("open", "tw-settings-context", "tw-settings-mobile");
            panel.removeAttribute("role");
            panel.removeAttribute("aria-label");
            if (panel.parentElement !== document.body) document.body.append(panel);
        }
        inlineSettingsState = null;
    }
    function dismissSettingsDialog(panel) {
        const close = inlineSettingsState?.dialog.querySelector(
            'button:not(.tw-x):is([data-slot="xds-modal-close"], [aria-label="Fechar"], [aria-label="Close"], :has(svg[data-icon="icon-close-md"]))',
        );
        if (close) close.click();
        else closeSettingsPanelContext(panel);
    }
    function mountSettingsPanelInNativeSurface(panel, surface = nativeSettingsSurface()) {
        if (!surface) return false;
        if (inlineSettingsState && inlineSettingsState.section !== surface.section) closeSettingsPanelContext(panel);
        if (!inlineSettingsState) {
            inlineSettingsState = { ...surface, panel, path: location.pathname };
            surface.section.setAttribute("data-tw-settings-suspended", "");
            settingsSelectionObserver.observe(surface.list, { subtree: true, childList: true, attributeFilter: ["aria-current"] });
        }
        if (panel.parentElement !== surface.pane) surface.pane.append(panel);
        panel.setAttribute("role", "region");
        panel.setAttribute("aria-label", "Personalização");
        panel.classList.add("tw-settings-context", "open");
        panel.classList.toggle("tw-settings-mobile", surface.mobile);
        syncSettingsSelection();
        if (!surface.dialog.hasAttribute("data-tw-panel-dismiss-bound")) {
            surface.dialog.setAttribute("data-tw-panel-dismiss-bound", "");
            surface.dialog.addEventListener("click", (event) => {
                const activePanel = inlineSettingsState?.panel;
                const target = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
                if (!activePanel || !target || activePanel.contains(target)) return;
                if (target.closest('a[href^="/settings/"]')) closeSettingsPanelContext(activePanel);
            }, true);
        }
        return true;
    }
    function openSettingsPanelFromEntry(panel) {
        const surface = nativeSettingsSurface();
        if (!surface) return false;
        panel ||= buildPanel();
        if (!mountSettingsPanelInNativeSurface(panel, surface)) return false;
        if (panel.querySelector(".tw-sbm")?.getClientRects().length) {
            captureSidebar();
            sbRender?.();
        }
        panel.querySelector(".tw-settings-title")?.focus();
        return true;
    }
    function syncSettingsShortcut() {
        const nav = settingsShortcutList(document.querySelector(NATIVE_SETTINGS_DIALOG));
        if (!nav) return;
        // The href stays stable across locales. Reconcile again if X mounts or replaces the row.
        const template = nav.querySelector('a[href="/settings/languages"]') ||
            nav.querySelector('a[href="/settings/display"]') ||
            nav.querySelector('a[href="/settings/accessibility"]') ||
            nav.querySelector('a[href^="/settings/"]');
        if (!template) return;
        const templateItem = template.closest("[role=listitem], li") || template;
        const existing = nav.querySelector("[data-tw-settings-entry]");
        if (existing) {
            if (templateItem.nextSibling !== existing) {
                const focused = document.activeElement;
                const restoreFocus = focused && existing.contains(focused);
                templateItem.parentElement.insertBefore(existing, templateItem.nextSibling);
                if (restoreFocus) focused.focus({ preventScroll: true });
            }
            return;
        }
        const item = templateItem.cloneNode(true);
        const entry = item.matches("a") ? item : item.querySelector('a[href]');
        if (!entry) return;
        item.setAttribute("data-tw-settings-entry", "");
        entry.setAttribute("href", "#tw-panel");
        entry.setAttribute("aria-label", "Personalização");
        entry.removeAttribute("aria-current");
        entry.querySelectorAll("[data-testid]").forEach((n) => n.removeAttribute("data-testid"));
        const icon = entry.querySelector("svg");
        if (icon) icon.innerHTML = GEAR;
        const label = [...entry.querySelectorAll("span")].find((sp) => sp.textContent.trim() && !sp.querySelector("*"));
        if (label) label.textContent = "Personalização";
        else entry.append(document.createTextNode("Personalização"));
        if (templateItem.parentElement) templateItem.parentElement.insertBefore(item, templateItem.nextSibling);
        else nav.append(item);
        if (!settingsShortcutBound) {
            settingsShortcutBound = true;
            document.addEventListener("click", (e) => {
                const target = e.target?.nodeType === 1 ? e.target : e.target?.parentElement;
                const entry = target?.closest?.("[data-tw-settings-entry]");
                // Some remote/headless input adapters report page coordinates outside the viewport
                // with <html> as target; those coordinates cannot identify the clicked settings row.
                if (!entry && (e.target === document.documentElement) &&
                    (e.clientX < 0 || e.clientY < 0 || e.clientX >= innerWidth || e.clientY >= innerHeight)) return;
                if (!entry) return;
                e.preventDefault(); e.stopImmediatePropagation();
                openSettingsPanelFromEntry();
            }, true);
        }
    }

    // The compact account control is the reliable entry point when X collapses its settings
    // navigation. Add the shortcut only to the menu owned by that control (via aria-controls,
    // or while it is explicitly expanded), never to an unrelated tweet or More menu.
    let compactAccountProxy = null, compactAccountProxyBound = false;
    const compactAccountProxyOriginal = new WeakMap();
    function findAccountMenuTrigger() {
        const legacy = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]');
        if (legacy?.getClientRects?.().length) return legacy;
        const candidates = [...document.querySelectorAll('[aria-haspopup="menu"]:not([data-tw-account-menu-proxy])')]
            .filter((candidate) => /account|conta/i.test(candidate.getAttribute("aria-label") || "") ||
                (candidate.closest?.(APP_RAIL) && !candidate.closest("nav") && candidate.querySelector("img")));
        return candidates.find((candidate) => candidate.getClientRects?.().length) || legacy || candidates[0] || null;
    }
    const setProxyAttribute = (element, name, value) => {
        let original = compactAccountProxyOriginal.get(element);
        if (!original) { original = new Map(); compactAccountProxyOriginal.set(element, original); }
        if (!original.has(name)) original.set(name, element.hasAttribute(name) ? element.getAttribute(name) : null);
        if (element.getAttribute(name) !== value) element.setAttribute(name, value);
    };
    const restoreProxyAttributes = (element) => {
        const original = compactAccountProxyOriginal.get(element);
        if (!original) return;
        for (const [name, value] of original) {
            if (value == null) element.removeAttribute(name); else element.setAttribute(name, value);
        }
        compactAccountProxyOriginal.delete(element);
    };
    function syncCompactAccountMenuTrigger() {
        const trigger = findAccountMenuTrigger();
        const avatar = settings.hideLeftSidebar && trigger?.parentElement?.querySelector("img")?.closest('a, button, [role="button"]');
        if (compactAccountProxy && compactAccountProxy !== avatar) {
            compactAccountProxy.removeAttribute("data-tw-account-menu-proxy");
            restoreProxyAttributes(compactAccountProxy);
            compactAccountProxy = null;
        }
        if (!trigger) return;
        if (settings.hideLeftSidebar) {
            trigger.setAttribute("data-tw-account-menu-source", avatar && avatar !== trigger ? "proxy" : "avatar");
            if (avatar && avatar !== trigger) {
                avatar.setAttribute("data-tw-account-menu-proxy", "");
                setProxyAttribute(avatar, "role", "button");
                setProxyAttribute(avatar, "tabindex", "0");
                setProxyAttribute(avatar, "aria-label", "Abrir menu da conta");
                setProxyAttribute(avatar, "aria-haspopup", "menu");
                setProxyAttribute(avatar, "aria-expanded", trigger.getAttribute("aria-expanded") || "false");
                compactAccountProxy = avatar;
            }
            if (!compactAccountProxyBound) {
                compactAccountProxyBound = true;
                document.addEventListener("click", (event) => {
                    const target = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
                    const proxy = target?.closest?.("[data-tw-account-menu-proxy]");
                    if (!proxy || !settings.hideLeftSidebar) return;
                    event.preventDefault(); event.stopImmediatePropagation();
                    findAccountMenuTrigger()?.click();
                }, true);
                document.addEventListener("keydown", (event) => {
                    if ((event.key !== "Enter" && event.key !== " ") || !event.target?.closest?.("[data-tw-account-menu-proxy]")) return;
                    event.preventDefault();
                    event.target.closest("[data-tw-account-menu-proxy]").click();
                }, true);
            }
        } else {
            trigger.removeAttribute("data-tw-account-menu-source");
        }
    }
    const boundAccountMenus = new WeakSet();
    const accountMenuItems = (menu) => [...menu.querySelectorAll('[role="menuitem"], ' + ACCOUNT_LOGOUT_SEL)]
        .filter((item) => !item.closest('[data-tw-account-settings-entry]'));
    function syncAccountSettingsShortcut() {
        const trigger = findAccountMenuTrigger();
        if (!trigger) return;
        syncCompactAccountMenuTrigger();
        const linked = trigger.getAttribute("aria-expanded") !== "false" && linkedMenu(trigger);
        const menu = linked || [...document.querySelectorAll(ACCOUNT_MENU_SEL)]
            .find((candidate) => isAccountMenu(candidate) && candidate.getClientRects().length);
        if (!menu || menu.querySelector('[data-tw-account-settings-entry], a[href="/settings"]')) return;
        const items = accountMenuItems(menu);
        const template = items.at(-1);
        if (!template) return;

        // /settings is the same route as the X's native "Settings and privacy" item in More.
        const entry = el("a", { class: template.className, role: "menuitem" });
        entry.setAttribute("data-tw-account-settings-entry", "");
        entry.setAttribute("href", "/settings");
        entry.setAttribute("tabindex", "0");
        const label = template.firstElementChild?.cloneNode(false) || el("span");
        label.textContent = "Configurações e privacidade";
        entry.append(label);
        template.after(entry);

        // The native menu's arrow-key registry does not include DOM added by the userscript.
        if (boundAccountMenus.has(menu)) return;
        boundAccountMenus.add(menu);
        menu.addEventListener("keydown", (event) => {
            const entry = menu.querySelector("[data-tw-account-settings-entry]");
            if (!entry) return;
            const items = accountMenuItems(menu);
            const last = items.at(-1);
            const current = event.target.closest('[role="menuitem"], ' + ACCOUNT_LOGOUT_SEL);
            const destination = current === last && event.key === "ArrowDown" ? entry
                : current === entry && event.key === "ArrowUp" ? last
                : current === entry && event.key === "ArrowDown" ? items[0]
                : current === items[0] && event.key === "ArrowUp" ? entry : null;
            if (destination) {
                event.preventDefault();
                event.stopImmediatePropagation();
                destination.focus();
            } else if (current === entry && event.key === " ") {
                event.preventDefault();
                entry.click();
            }
        }, true);
    }

    // snapshot do config APLICADO — o que está na sidebar AGORA. O painel o troca a cada edição;
    // capturas de itens NOVOS entram nele na hora.
    const appliedCfg = () => APPLIED || navCfg();
    // seletor CSS estável de um item NATIVO (testid > href) — base da ordem/visibilidade declarativa
    function navSelFor(item) {
        if (item.href) {
            return NAV_SEL + ' a[href="' + CSS.escape(item.href) + '"]:not([data-tw-inj])';
        }
        if (item.testid) return NAV_SEL + ' [data-testid="' + item.testid + '"]:not([data-tw-inj])';
        if (item.label) return NAV_SEL + ' [aria-label="' + item.label.replace(/["\\]/g, "\\$&") + '"]:not([data-tw-inj])';
        return null;
    }

    // ---- render: ordem/visibilidade dos NATIVOS via CSS (declarativo → aplica no 1º paint de cada item,
    //      SEM o "pula-pula" do JS reordenando depois que o X hidrata). Nosso "Mais" + itens promovidos
    //      (menu-only) entram por JS. Lê o SNAPSHOT (appliedCfg) → edições não mexem ao vivo. ---- //
    function applySidebar() {
        const nav = document.querySelector(NAV_SEL);
        if (!nav) return;
        const nativeItems = captureSidebar();
        if (!APPLIED) APPLIED = JSON.parse(JSON.stringify(navCfg()));   // 1ª aplicação real → fixa o snapshot
        const cfg = APPLIED, reg = navReg();
        const template = nav.querySelector('a[role="link"]:not([data-tw-inj]), a[href]:not([data-tw-inj])');
        if (!template) return;
        nav.querySelectorAll("[data-tw-inj]").forEach((n) => {            // limpa injetados que saíram de "bar"
            const c = cfg.find((x) => x.key === n.getAttribute("data-tw-inj"));
            if (!c || c.place !== "bar") n.remove();
        });

        // `order` só é emitido se você REORDENOU (senão, ordem natural do DOM → zero pula-pula no load, e
        // itens não-gerenciados como "Postar"/troca de conta não saltam pro topo). Itens nossos (Mais +
        // promovidos) entram ANTES do botão "Postar".
        const reordered = !!settings.navReordered;
        const postBtn = nav.querySelector('[data-testid="SideNav_NewTweet_Button"], a[href$="/compose/post"], a[href$="/compose/tweet"]');
        const place = (node) => { if (postBtn && postBtn.parentNode === nav) nav.insertBefore(node, postBtn); else nav.appendChild(node); };
        let css = "", order = 0;
        for (const c of cfg) {
            if (c.key === MORE_KEY) {          // o "Mais" do X: só posição ou oculto
                if (c.place !== "bar") { css += MORE_NATIVE_SEL + "{display:none !important;}"; continue; }
                if (reordered) css += MORE_NATIVE_SEL + "{order:" + order + " !important;}";
                order++;
                continue;
            }
            const item = reg[c.key]; if (!item) continue;
            const native = nativeItems.get(c.key);
            const sel = navSelFor(native || item);
            // item nativo do menu "Mais" que foi pra barra ou pros ocultos: sai do menu
            if (c.place !== "more" && item.href) css += '[data-tw-more-menu] a[href="' + CSS.escape(item.href) + '"]:not([data-tw-menu-inj]){display:none !important;}';
            if (c.place !== "bar") { if (sel) css += sel + "{display:none !important;}"; continue; }
            if (sel && reordered) css += sel + "{order:" + order + " !important;}";
            const cur = order++;
            let inj = nav.querySelector('[data-tw-inj="' + CSS.escape(c.key) + '"]');
            if (native) {
                if (inj?.contains(document.activeElement)) native.el.focus({ preventScroll: true });
                inj?.remove();
            } else {                                     // sem elemento nativo → injeta um clone (menu-only promovido)
                const destination = shortcutDestination(item.href);
                if (!destination) { inj?.remove(); continue; }
                if (!inj) {
                    inj = cloneNav(template, c.key);
                    place(inj);
                }
                updateNavClone(inj, item, destination);
                inj.style.order = reordered ? String(cur) : "";
            }
        }
        // fora da config (ex.: "Postar") vai pro fim em vez de empatar com o 1º item em order 0
        if (reordered) css = NAV_SEL + " > *{order:900;}" + css;
        css += DROP_CSS;
        let st = document.getElementById("tw-sidebar-css");
        if (!st) { st = el("style", { id: "tw-sidebar-css" }); (document.head || document.documentElement).append(st); }
        if (st.textContent !== css) st.textContent = css;
    }

    // ---- widget do painel: três listas (Sidebar / Mais / Ocultos). Arrastar reordena e move entre
    //      listas; os botões da linha mandam o item pras outras duas. Aplica AO VIVO. ---- //
    const SBM_SVG = {
        grip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm0 6.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zM9 20a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm6-13a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm0 6.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm0 6.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z"/></svg>',
        bar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zm4 2v14h8a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-8zM6 5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h2V5H6z"/></svg>',
        more: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/></svg>',
        hidden: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.3 2.3 2 3.6l3.2 3.2A12.4 12.4 0 0 0 1.5 12c1.8 4 5.8 7 10.5 7 1.8 0 3.5-.4 5-1.2l3.4 3.4 1.3-1.3L3.3 2.3zM12 17a5 5 0 0 1-4.7-6.7l1.6 1.6a3 3 0 0 0 3.2 3.2l1.6 1.6c-.5.2-1.1.3-1.7.3zm0-12c4.7 0 8.7 3 10.5 7-.7 1.6-1.8 3-3.1 4.1l-2.6-2.6A5 5 0 0 0 10.5 7.2L8.7 5.4C9.8 5.1 10.9 5 12 5z"/></svg>',
    };
    const PLACES = [
        { v: "bar",    t: "Na sidebar",   tip: "Arraste pra reordenar",       act: "Mostrar na sidebar" },
        { v: "more",   t: "No menu Mais", tip: "Abrem pelo “Mais”",           act: "Mover pro menu Mais" },
        { v: "hidden", t: "Ocultos",      tip: "Não aparecem em lugar nenhum", act: "Ocultar" },
    ];
    function buildSidebarWidget() {
        const reg = navReg(), cfg = navCfg();
        const wrap = el("div", { class: "tw-sbm", "data-label": "itens da sidebar menu mais ocultar mover esconder reordenar arrastar" });
        const status = el("div", { class: "tw-sbm-tip", role: "status", tabindex: "-1" });
        // aplica na hora: o snapshot vira a config editada e a sidebar é refeita
        const stage = () => { save(); APPLIED = JSON.parse(JSON.stringify(cfg)); applySidebar(); render(); };
        // tira `key` do lugar e põe antes/depois de `target` (ou no fim da lista `place`)
        const move = (key, place, target, after) => {
            if (key === MORE_KEY && place === "more") return;
            const from = cfg.findIndex((x) => x.key === key);
            if (from === -1) return;
            const [it] = cfg.splice(from, 1);
            it.place = place;
            let to = target ? cfg.findIndex((x) => x.key === target) : -1;
            if (to !== -1) to += after ? 1 : 0;
            else { to = cfg.length; for (let k = cfg.length - 1; k >= 0; k--) if (cfg[k].place === place) { to = k + 1; break; } }
            cfg.splice(to, 0, it);
            settings.navReordered = true;
            stage();
        };
        let dragKey = null;
        const clearMarks = () => wrap.querySelectorAll(".drop-before,.drop-after,.over").forEach((n) => n.classList.remove("drop-before", "drop-after", "over"));

        function renderSlot(slot, choices) {
            const label = "Espaço para item personalizado " + slot.key.slice("slot:".length);
            const picker = el("select", { "aria-label": label },
                el("option", { value: "" }, "Selecione um item deste navegador"),
                ...choices.map(({ key }) => el("option", { value: key }, reg[key].label)));
            const bind = el("button", {
                class: "tw-backup-action", type: "button", disabled: "",
                onclick: () => {
                    if (!assignNavSlot(cfg, reg, slot.key, picker.value)) return;
                    settings.navReordered = true;
                    stage();
                    status.textContent = "Item vinculado à posição salva.";
                    status.focus();
                },
            }, "Vincular");
            picker.addEventListener("change", () => { bind.disabled = !picker.value; });
            return el("div", { class: "tw-sbm-row tw-sbm-slot" },
                el("span", {}, label),
                ...(choices.length ? [picker, bind] :
                    [el("small", {}, "Nenhum item personalizado disponível neste navegador.")]));
        }

        function render() {
            wrap.replaceChildren(status);
            const choices = cfg.filter((entry) => canAssignNavSlot(entry, reg));
            for (const p of PLACES) {
                const rows = cfg.filter((c) => c.place === p.v && (isNavSlot(c.key) || reg[c.key] && !isDropKey(c.key)));
                const list = el("div", { class: "tw-sbm-list", "data-place": p.v });
                list.addEventListener("dragover", (e) => { if (!dragKey) return; e.preventDefault(); list.classList.add("over"); });
                list.addEventListener("dragleave", (e) => { if (!list.contains(e.relatedTarget)) list.classList.remove("over"); });
                list.addEventListener("drop", (e) => { e.preventDefault(); const k = dragKey; dragKey = null; clearMarks(); if (k) move(k, p.v, null, true); });
                if (!rows.length) list.append(el("div", { class: "tw-sbm-empty" }, "Nada aqui — arraste um item"));
                for (const c of rows) {
                    if (isNavSlot(c.key)) {
                        list.append(renderSlot(c, choices));
                        continue;
                    }
                    const item = reg[c.key], isMore = c.key === MORE_KEY;
                    const row = el("div", { class: "tw-sbm-row", draggable: "true" },
                        el("span", { class: "tw-sbm-grip", title: "Arrastar", html: SBM_SVG.grip }),
                        el("span", { class: "tw-sbm-ic", html: item.icon || DOTS_SVG }),
                        el("span", { class: "tw-sbm-lbl" }, item.label, isMore ? el("small", {}, "menu do X") : null));
                    for (const q of PLACES) {
                        if (q.v === p.v || (isMore && q.v === "more")) continue;
                        row.append(el("button", { class: "tw-sbm-act", type: "button", title: q.act, "aria-label": q.act + ": " + item.label, html: SBM_SVG[q.v],
                            // stopPropagation: o render() troca os nós e o clique vazaria pro "clicou fora" (fechava)
                            onclick: (e) => { e.stopPropagation(); move(c.key, q.v, c.key, false); } }));
                    }
                    row.addEventListener("dragstart", (e) => { dragKey = c.key; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", c.key); row.classList.add("dragging"); });
                    row.addEventListener("dragend", () => { dragKey = null; row.classList.remove("dragging"); clearMarks(); });
                    row.addEventListener("dragover", (e) => {
                        if (!dragKey || dragKey === c.key) return;
                        e.preventDefault();
                        const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
                        row.classList.toggle("drop-after", after); row.classList.toggle("drop-before", !after);
                    });
                    row.addEventListener("dragleave", () => row.classList.remove("drop-before", "drop-after"));
                    row.addEventListener("drop", (e) => {
                        e.preventDefault(); e.stopPropagation();
                        const k = dragKey, r = row.getBoundingClientRect();
                        dragKey = null; clearMarks();
                        if (k && k !== c.key) move(k, p.v, c.key, e.clientY > r.top + r.height / 2);
                    });
                    list.append(row);
                }
                wrap.append(el("div", {},
                    el("div", { class: "tw-sbm-hd" }, el("b", {}, p.t), el("em", {}, String(rows.length)), el("span", {}, p.tip)),
                    list));
            }
            wrap.append(el("div", { class: "tw-sbm-tip" }, "Falta algum item? Abra o “Mais” do X uma vez e ele aparece aqui."));
        }
        render();
        sbRender = render;   // pra re-renderizar quando o painel reabrir (itens capturados depois)
        return wrap;
    }

    // ---- esportes: card de placares na sidebar e abas de liga na home ---- //
    const SPORT_TABS = ["NBA", "WNBA", "NFL", "MLB", "NHL", "MLS", "NCAAF", "NCAAB"];
    function markRightCards() {
        const side = document.querySelector(RIGHT_SEL);
        if (!side) return;
        for (const section of side.querySelectorAll("section")) {
            const heading = section.querySelector('h1, h2, h3, [role="heading"]');
            const text = (heading && heading.textContent || "").trim().toLowerCase();
            const key = /assine o premium|subscribe to premium/.test(text) ? "premium"
                : /assuntos do momento|what.s happening|trending/.test(text) ? "trending"
                : /quem seguir|who to follow/.test(text) ? "follow" : "";
            if (key && section.getAttribute("data-tw-right-card") !== key) section.setAttribute("data-tw-right-card", key);
            if (!key && section.hasAttribute("data-tw-right-card")) section.removeAttribute("data-tw-right-card");
        }
    }
    function markSports() {
        const side = settings.hideSports && document.querySelector(RIGHT_SEL);
        if (!side) return;
        const cards = new Set();
        for (const hit of side.querySelectorAll('a[href^="/i/"][href*="/game"], img[src*="/sports-product/"]')) {
            // sobe até o maior bloco que ainda é SÓ esse card (para antes de um irmão: busca, outro card)
            let n = hit;
            while (n.parentElement && n.parentElement !== side &&
                !n.parentElement.querySelector('form, input, aside, section, [aria-label="Assuntos do Momento"]')) n = n.parentElement;
            cards.add(n);
        }
        for (const node of side.querySelectorAll('[data-tw-sport="card"]')) {
            if (!cards.has(node)) node.removeAttribute("data-tw-sport");
        }
        for (const node of cards) {
            if (node.getAttribute("data-tw-sport") !== "card") node.setAttribute("data-tw-sport", "card");
        }
    }

    const SPORT_CHANNEL_ICON = new RegExp("/(?:" + SPORT_TABS.join("|") + ")-channel-icon(?:[.?#]|$)", "i");
    const FOR_YOU_TAB = /^(para você|for you)$/i;
    const FOLLOWING_TAB = /^(seguindo|following)$/i;
    const homeTabsObserver = new MutationObserver(syncHomeTabs);
    let observedSportsTablist = null;
    let sportsTabStop = null;
    let homeDefaultPending = isHome(), requestedFollowingTab = null;
    let homeDefaultsReady = document.readyState !== "loading";
    if (!homeDefaultsReady) {
        window.addEventListener("DOMContentLoaded", () => {
            homeDefaultsReady = true;
            syncHomeTabs();
        }, { once: true });
    }

    function homeTabLabel(tab) {
        // Ignore the hidden sizing copies inside the tab, including in an inert backdrop.
        return tab.getAttribute("aria-label") ||
            [...tab.querySelectorAll('span:not(:has(*))')]
                .filter((span) => !tab.contains(span.closest('[aria-hidden="true"]')))
                .map((span) => span.textContent.trim()).filter(Boolean).join(" ") || tab.textContent.trim();
    }

    function setSportsTabStop(tab) {
        if (sportsTabStop?.tab !== tab) {
            if (sportsTabStop) {
                const old = sportsTabStop.tab;
                if (old.getAttribute("tabindex") === "0" && old.getAttribute("aria-selected") !== "true") {
                    const value = sportsTabStop.previous;
                    if (value === null) old.removeAttribute("tabindex");
                    else old.setAttribute("tabindex", value);
                }
            }
            sportsTabStop = tab ? { tab, previous: tab.getAttribute("tabindex") } : null;
        }
        if (tab && tab.tabIndex !== 0) tab.tabIndex = 0;
    }

    function syncHomeTabs() {
        let homeList = null, tabs = [], forYou, following;
        // Home can remain mounted during navigation and underneath Settings.
        for (const list of document.querySelectorAll(PRIMARY_SEL + ' [role="tablist"]')) {
            const candidates = [...list.querySelectorAll('[role="tab"]')].map((tab) => ({ tab, label: homeTabLabel(tab) }));
            const first = candidates.find(({ label }) => FOR_YOU_TAB.test(label));
            const second = candidates.find(({ label }) => FOLLOWING_TAB.test(label));
            if (first && second) {
                homeList = list;
                tabs = candidates;
                forYou = first.tab;
                following = second.tab;
                break;
            }
        }
        if (observedSportsTablist !== homeList) {
            homeTabsObserver.disconnect();
            observedSportsTablist = homeList;
            if (homeList) homeTabsObserver.observe(homeList, {
                childList: true, subtree: true, characterData: true,
                attributeFilter: ["aria-selected", "tabindex", "aria-label", "src"],
            });
        }
        const visible = [];
        let hiddenTabStop = false;
        for (const { tab, label } of tabs) {
            const sport = settings.hideSportsTabs && (SPORT_TABS.includes(label.toUpperCase()) ||
                [...tab.querySelectorAll("img[src]")].some((image) => SPORT_CHANNEL_ICON.test(image.getAttribute("src"))));
            const box = tab.parentElement.matches('[role="presentation"]') ? tab.parentElement : tab;
            if (box.hasAttribute("data-tw-for-you") !== (tab === forYou)) {
                box.toggleAttribute("data-tw-for-you", tab === forYou);
            }
            const hidden = sport || (tab === forYou && settings.hideForYou);
            if (sport) {
                if (box.getAttribute("data-tw-sport") !== "tab") box.setAttribute("data-tw-sport", "tab");
            } else {
                if (box.getAttribute("data-tw-sport") === "tab") box.removeAttribute("data-tw-sport");
            }
            if (!hidden) visible.push(tab);
            else if (tab.getAttribute("aria-selected") === "true" || tab.tabIndex === 0) hiddenTabStop = true;
        }
        const hasNativeTabStop = visible.some((tab) => tab !== sportsTabStop?.tab && tab.tabIndex >= 0);
        const preferred = settings.hideForYou || settings.homeDefault === "following" ? following : forYou;
        // Keep the selected feed untouched, and leave a visible tab reachable by keyboard.
        setSportsTabStop(hiddenTabStop && !hasNativeTabStop ? preferred : null);
        if (!homeDefaultsReady || !homeDefaultPending || !isHome() || !homeList) return;
        const selected = homeList.querySelector('[role="tab"][aria-selected="true"]');
        if ((!settings.hideForYou && settings.homeDefault !== "following") || (selected && selected !== forYou)) {
            homeDefaultPending = false;
        } else if (selected === forYou && following !== requestedFollowingTab) {
            requestedFollowingTab = following;
            following.click();
        }
    }

    // Request the default once per Home entry or explicit change of the preference.
    function applyHomeTab() {
        homeDefaultPending = isHomePath(backgroundPath);
        requestedFollowingTab = null;
        syncHomeTabs();
    }


    // ===================================================================== //
    //  Share — direct copy + strip trackers                                  //
    // ===================================================================== //
    // X's "Copiar link" appends ?t=<token>&s=<n> (tracking); strip those (+utm) from any
    // x.com/twitter.com URL we copy. Direct copy grabs the post's own permalink (the
    // timestamp link) and copies it on the spot instead of opening the share dropdown.
    const TW_TRACK_PARAMS = ["t", "s", "ref_src", "ref_url", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
    function stripTrackers(text) {
        try {
            const u = new URL(text);
            if (/(^|\.)(x|twitter)\.com$/i.test(u.hostname)) {
                TW_TRACK_PARAMS.forEach((p) => u.searchParams.delete(p));
                return u.toString();
            }
        } catch (e) {}
        return text;
    }
    function statusUrl(href) {
        if (!href) return null;
        try {
            const url = new URL(href, location.origin);
            if (url.protocol !== "https:" || !/^(www\.)?(x|twitter)\.com$/i.test(url.hostname)) return null;
            const path = url.pathname.match(/^\/(?:[\w]+|i\/web)\/status\/\d+(?=\/|$)/);
            return path ? url.origin + path[0] + url.search : null;
        } catch {
            return null;
        }
    }
    function tweetUrl(article) {
        const entry = article.closest('[role="article"][data-href]');
        if (entry) return statusUrl(entry.getAttribute("data-href"));
        const focused = article.closest("[data-navigation-stop]");
        const path = statusUrl(location.pathname);
        if (path && focused && !focused.hasAttribute("data-href") && article.matches("article")) return path;
        const timestamp = article.querySelector("time")?.closest('a[href*="/status/"]');
        return statusUrl(timestamp?.getAttribute("href"));
    }

    let twToastEl, twToastTimer;
    function toast(msg) {
        if (!twToastEl) {
            twToastEl = el("div", { id: "tw-toast" });
            (document.body || document.documentElement).appendChild(twToastEl);
        }
        twToastEl.textContent = msg;
        twToastEl.classList.add("show");
        clearTimeout(twToastTimer);
        twToastTimer = setTimeout(() => twToastEl.classList.remove("show"), 1600);
    }

    // ===================================================================== //
    //  Salvos (Bookmarks) — Modo colunas, seleção e remoção em lote         //
    // ===================================================================== //
    const isBookmarks = () => location.pathname.startsWith("/i/bookmarks") || location.pathname.startsWith("/i/history");
    const isSavedHistory = () => isBookmarks() && !location.pathname.startsWith("/i/history/likes");

    const bmRemovedIds = new Set();
    const bmSelected = new Map();   // id -> card DOM element
    let bmSelectMode = false;
    let bmBusy = false;
    let bmStop = false;
    let bmToolbarEl = null;
    let bmSyncToolbarFn = null;

    function tweetId(article) {
        if (!article) return null;
        const t = article.querySelector("time");
        const a = t && t.closest('a[href*="/status/"]');
        const href = a && a.getAttribute("href");
        if (href) {
            const m = href.match(/\/status\/(\d+)/);
            if (m) return m[1];
        }
        const anyA = article.querySelector('a[href*="/status/"]');
        if (anyA) {
            const m = (anyA.getAttribute("href") || "").match(/\/status\/(\d+)/);
            if (m) return m[1];
        }
        return article.dataset.twBmKey || (article.dataset.twBmKey = "bm-" + Math.random().toString(36).slice(2));
    }

    function findBookmarkButton(card) {
        if (!card) return null;
        let b = card.querySelector('button[data-testid="removeBookmark"], button[data-testid="bookmark"]');
        if (b) return b;
        b = card.querySelector('[data-testid="removeBookmark"] button, [data-testid="bookmark"] button');
        if (b) return b;
        b = card.querySelector('button[aria-label*="Bookmark" i], button[aria-label*="salvo" i], button[aria-label*="Salvo" i]');
        if (b) return b;
        const any = card.querySelector('[data-testid="removeBookmark"], [data-testid="bookmark"]');
        if (any) return any.closest('button') || any;
        return null;
    }

    function setBmSelectMode(on) {
        if (on && !isSavedHistory()) return;
        bmSelectMode = !!on;
        if (!bmSelectMode) {
            for (const c of bmSelected.values()) {
                if (c && c.classList) c.classList.remove("tw-bm-sel");
            }
            bmSelected.clear();
        }
        document.documentElement.classList.toggle("tw-bm-selecting", bmSelectMode);
        if (bmSyncToolbarFn) bmSyncToolbarFn();
    }

    function toggleSelectBookmark(id, card) {
        if (!card.querySelector(".tw-bm-check")) {
            card.appendChild(el("div", { class: "tw-bm-check" }));
        }
        if (bmSelected.has(id)) {
            bmSelected.delete(id);
            if (card) card.classList.remove("tw-bm-sel");
        } else {
            bmSelected.set(id, card);
            if (card) {
                card.classList.add("tw-bm-sel");
                card.classList.remove("tw-bm-failed");
            }
        }
        if (bmSyncToolbarFn) bmSyncToolbarFn();
    }

    function selectAllVisibleBookmarks() {
        if (!isSavedHistory()) return;
        const primary = document.querySelector(PRIMARY_SEL);
        if (!primary) return;
        const cells = primary.querySelectorAll('[data-testid="cellInnerDiv"]');
        cells.forEach((card) => {
            if (card.classList.contains("tw-bm-gone")) return;
            const art = card.querySelector("article");
            if (!art) return;
            if (!card.querySelector(".tw-bm-check")) {
                card.appendChild(el("div", { class: "tw-bm-check" }));
            }
            const id = tweetId(art);
            if (id && !bmRemovedIds.has(id)) {
                bmSelected.set(id, card);
                card.classList.add("tw-bm-sel");
                card.classList.remove("tw-bm-failed");
            }
        });
        if (bmSyncToolbarFn) bmSyncToolbarFn();
    }

    async function removeSelectedBookmarks() {
        if (!isSavedHistory() || bmBusy) return;
        const entries = [...bmSelected.entries()];
        if (!entries.length) return;

        bmBusy = true;
        bmStop = false;
        if (bmSyncToolbarFn) bmSyncToolbarFn(0, entries.length);

        let done = 0;
        let fail = 0;

        for (const [id, initialCard] of entries) {
            if (bmStop) break;

            let card = initialCard;
            if (!card || !card.isConnected) {
                const art = document.querySelector(`[data-testid="primaryColumn"] article:has(a[href*="/status/${id}"])`);
                card = art ? art.closest('[data-testid="cellInnerDiv"]') : null;
            }

            if (card && card.isConnected) {
                try {
                    card.scrollIntoView({ block: "nearest" });
                } catch (_) {}
            }

            await new Promise((r) => setTimeout(r, 50));
            if (bmStop) break;

            if (!card || !card.isConnected) {
                const art = document.querySelector(`[data-testid="primaryColumn"] article:has(a[href*="/status/${id}"])`);
                card = art ? art.closest('[data-testid="cellInnerDiv"]') : null;
            }

            let ok = false;
            if (card) {
                const btn = findBookmarkButton(card);
                if (btn) {
                    try {
                        btn.click();
                        ok = true;
                    } catch (e) {
                        ok = false;
                    }
                }
            }

            if (ok) {
                bmRemovedIds.add(id);
                bmSelected.delete(id);
                if (card) {
                    card.classList.remove("tw-bm-sel", "tw-bm-failed");
                    card.classList.add("tw-bm-gone");
                }
                done++;
            } else {
                fail++;
                if (card) {
                    card.classList.remove("tw-bm-sel");
                    card.classList.add("tw-bm-failed");
                }
            }

            if (bmSyncToolbarFn) bmSyncToolbarFn(done + fail, entries.length);

            // Pausa de segurança de ~250ms entre itens para evitar rate limits
            await new Promise((r) => setTimeout(r, 250));
        }

        bmBusy = false;
        const stopped = bmStop && (done + fail) < entries.length;
        if (stopped) {
            toast("Parado: " + done + " de " + entries.length + " processados");
        } else if (fail) {
            toast(done + " removido" + (done > 1 ? "s" : "") + " · " + fail + " falha" + (fail > 1 ? "s" : ""));
        } else {
            toast(done + (done > 1 ? " itens removidos dos salvos" : " item removido dos salvos"));
        }

        setBmSelectMode(false);
    }

    function buildBmToolbar() {
        const bar = el("div", { class: "tw-bm-bar" });

        const count = el("span", { class: "tw-bm-count" });
        const fill = el("div", { class: "tw-bm-progfill" });
        const prog = el("div", { class: "tw-bm-prog" }, fill);
        const sp = el("span", { class: "tw-bm-sp" });

        const selBtn = el("button", { class: "tw-bm-btn tw-bm-btn-primary tw-bm-sel-btn", type: "button" }, "Selecionar");
        const allBtn = el("button", { class: "tw-bm-btn tw-bm-ghost tw-bm-all-btn", type: "button" }, "Todos");
        const cancelBtn = el("button", { class: "tw-bm-btn tw-bm-ghost tw-bm-cancel-btn", type: "button" }, "Cancelar");
        const removeBtn = el("button", { class: "tw-bm-btn tw-bm-danger tw-bm-remove-btn", type: "button" }, "Remover dos salvos");
        const stopBtn = el("button", { class: "tw-bm-btn tw-bm-ghost tw-bm-stop-btn", type: "button" }, "Parar");

        selBtn.addEventListener("click", () => setBmSelectMode(true));
        cancelBtn.addEventListener("click", () => setBmSelectMode(false));
        stopBtn.addEventListener("click", () => { bmStop = true; stopBtn.setAttribute("disabled", ""); });
        allBtn.addEventListener("click", () => selectAllVisibleBookmarks());
        removeBtn.addEventListener("click", () => removeSelectedBookmarks());

        bar.append(count, sp, prog, selBtn, allBtn, cancelBtn, removeBtn, stopBtn);

        bmSyncToolbarFn = (done, total) => {
            const saved = isSavedHistory();
            if (!saved && bmSelectMode) setBmSelectMode(false);

            selBtn.style.display = saved ? "" : "none";

            const activeOn = saved && (bmSelectMode || bmBusy);
            const activeBusy = saved && bmBusy;

            bar.classList.toggle("on", activeOn);
            bar.classList.toggle("busy", activeBusy);
            document.documentElement.classList.toggle("tw-bm-selecting", saved && bmSelectMode);

            if (activeBusy) {
                const t = total || 1;
                const pct = Math.min(100, Math.round((done / t) * 100));
                fill.style.width = pct + "%";
                count.textContent = "Removendo " + done + " de " + t + "…";
                if (!bmStop) stopBtn.removeAttribute("disabled");
                return;
            }

            fill.style.width = "0%";
            if (saved && bmSelectMode) {
                const n = bmSelected.size;
                count.textContent = n ? (n + " selecionado" + (n > 1 ? "s" : "")) : "Clique nos itens para selecionar";
                if (n > 0) removeBtn.removeAttribute("disabled");
                else removeBtn.setAttribute("disabled", "");
            } else {
                count.textContent = "";
            }
        };

        bmSyncToolbarFn();
        return bar;
    }

    function mountBmToolbar() {
        if (!isBookmarks()) {
            if (bmToolbarEl && bmToolbarEl.isConnected) bmToolbarEl.remove();
            return;
        }
        const primary = document.querySelector(PRIMARY_SEL);
        if (!primary) return;
        const section = primary.querySelector("section");
        if (!section || !section.parentElement) return;

        if (!bmToolbarEl) bmToolbarEl = buildBmToolbar();
        if (bmToolbarEl.parentElement !== section.parentElement || bmToolbarEl.nextElementSibling !== section) {
            section.parentElement.insertBefore(bmToolbarEl, section);
        }
        if (bmSyncToolbarFn) bmSyncToolbarFn();
    }

    function syncCardState(card, id) {
        if (!id) return;
        if (bmRemovedIds.has(id)) {
            card.classList.add("tw-bm-gone");
            card.classList.remove("tw-bm-sel", "tw-bm-failed");
            if (bmSelected.has(id)) bmSelected.delete(id);
        } else {
            card.classList.remove("tw-bm-gone");
            if (bmSelected.has(id)) {
                card.classList.add("tw-bm-sel");
                bmSelected.set(id, card);
            } else {
                card.classList.remove("tw-bm-sel");
            }
        }
    }

    function syncBookmarkCards() {
        if (!isBookmarks()) return;
        const primary = document.querySelector(PRIMARY_SEL);
        if (!primary) return;

        if (!isSavedHistory()) return;

        const cells = primary.querySelectorAll('[data-testid="cellInnerDiv"]');
        cells.forEach((card) => {
            const art = card.querySelector("article");
            if (!art) return;
            if (!card.querySelector(".tw-bm-check")) {
                card.appendChild(el("div", { class: "tw-bm-check" }));
            }
            const id = tweetId(art);
            if (id) syncCardState(card, id);
        });
    }

    function applyBookmarksClasses() {
        document.documentElement.classList.toggle("tw-bookmarks", isBookmarks());
        if (bmSyncToolbarFn) bmSyncToolbarFn();
    }

    function syncBookmarks() {
        if (!isBookmarks()) return;
        applyBookmarksClasses();
        mountBmToolbar();
        syncBookmarkCards();
    }

    function syncBookmarksPageChange() {
        applyBookmarksClasses();
        if (isBookmarks()) {
            mountBmToolbar();
            syncBookmarkCards();
        } else {
            if (bmSelectMode) setBmSelectMode(false);
            if (bmToolbarEl && bmToolbarEl.isConnected) bmToolbarEl.remove();
        }
    }

    // ===================================================================== //
    //  The control panel, opened from the native X settings navigation       //
    // ===================================================================== //
    const CLOSE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.3 5.71a1 1 0 0 0-1.41 0L12 10.59 7.11 5.7A1 1 0 0 0 5.7 7.11L10.59 12 5.7 16.89a1 1 0 1 0 1.41 1.41L12 13.41l4.89 4.89a1 1 0 0 0 1.41-1.41L13.41 12l4.89-4.89a1 1 0 0 0 0-1.4z"/></svg>';
    const BACKUP_FORMAT = "x-userscript-preferences";
    const BACKUP_VERSION = 2;
    const BACKUP_MAX_BYTES = 128 * 1024;
    const PORTABLE_ITEMS = ITEMS.filter(({ type }) => type !== "sidebar");
    const PORTABLE_NAV = new Map([
        [MORE_KEY, { label: "Mais" }],
        [PROFILE_KEY, { label: "Perfil", testid: "AppTabBar_Profile_Link" }],
        ["p:/i/lists", { label: "Listas", testid: "tw-account-lists" }],
        ["p:/i/communities", { label: "Comunidades", testid: "tw-account-communities" }],
        ["p:/i/ads", { label: "Anúncios", href: "https://ads.x.com/" }],
        ...Object.entries({
            "/home": "Página inicial", "/explore": "Explorar", "/notifications": "Notificações",
            "/messages": "Mensagens", "/i/chat": "Chat", "/i/calls": "Ligações",
            "/i/connect_people": "Seguir", "/i/grok": "Grok", "/i/history": "História",
            "/i/spaces": "Espaços", "/i/spaces/start": "Crie seu Espaço",
            "/i/jf/creators/studio": "Creator Studio", "/compose/articles": "Artigos",
            "/i/premium_sign_up": "Premium", "/i/verified-orgs-signup": "Organizações verificadas",
            "/i/monetization": "Monetização", "/i/premium-business": "Empresas", "/settings": "Configurações e privacidade",
            "/settings/display": "Aparência", "/jobs": "Vagas", "/download": "Baixar o aplicativo",
        }).map(([href, label]) => ["p:" + href, { href, label }]),
    ]);
    const LEGACY_PREFS = new Map([
        ["rightFont", { type: "toggle" }], ["siteScale", { type: "slider", min: 100, max: 160 }],
        ["capMedia", { type: "toggle" }], ["blurMedia", { type: "toggle" }],
        ["mediaHeight", { type: "slider", min: 40, max: 95 }], ["moreIsNative", { type: "toggle" }],
    ]);
    const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
    const isScreenKey = (key) => /^\d{1,5}x\d{1,5}$/.test(key);
    const backupError = () => new Error("O arquivo contém preferências inválidas ou campos desconhecidos.");
    const navSlotKey = (index) => "slot:" + index;
    const isNavSlot = (key) => /^slot:[1-9]\d*$/.test(key);

    function validPreference(item, value) {
        if (item.type === "toggle") return typeof value === "boolean";
        if (item.type === "select") return item.options.some((option) => option.value === value);
        return Number.isFinite(value) && value >= item.min && value <= item.max;
    }

    function portableNavId(key, item) {
        if (key === MORE_KEY || key === PROFILE_KEY) return key;
        const href = item?.href || (key.startsWith("p:") ? key.slice(2) : "");
        try {
            const url = new URL(href || "/_", "https://x.com");
            if (url.origin === "https://ads.x.com" && url.pathname === "/") return "p:/i/ads";
            if (url.protocol !== "https:" || !/^(www\.)?(x|twitter)\.com$/.test(url.hostname)) return null;
            if (isProfileNav({ ...item, href: url.pathname })) return PROFILE_KEY;
            const id = "p:" + (accountMenuPath(url.pathname) || canonicalNavPath(url.pathname));
            return PORTABLE_NAV.has(id) ? id : null;
        } catch { return null; }
    }

    function canAssignNavSlot(entry, registry) {
        const { key, slotAssigned } = entry;
        return !slotAssigned && !isNavSlot(key) && Object.hasOwn(registry, key) &&
            !isDropKey(key) && !portableNavId(key, registry[key]);
    }

    function assignNavSlot(config, registry, slotKey, localKey) {
        const slot = config.find(({ key }) => key === slotKey);
        const itemIndex = config.findIndex(({ key }) => key === localKey);
        if (!slot || !isNavSlot(slotKey) || itemIndex < 0 || !canAssignNavSlot(config[itemIndex], registry)) return false;
        slot.key = localKey;
        slot.slotAssigned = true;
        config.splice(itemIndex, 1);
        return true;
    }

    function exportPreferences(current) {
        const preferences = Object.fromEntries(PORTABLE_ITEMS.map((item) => [
            item.key, validPreference(item, current[item.key]) ? current[item.key] : item.def,
        ]));
        const screens = {};
        for (const [key, profile] of Object.entries(current.screens || {})) {
            if (!isScreenKey(key) || !isRecord(profile)) continue;
            const values = PORTABLE_ITEMS.filter((item) => item.perScreen && validPreference(item, profile[item.key]));
            if (values.length) screens[key] = Object.fromEntries(values.map(({ key }) => [key, profile[key]]));
        }
        const seen = new Set();
        let slots = 0;
        preferences.navConfig = [];
        for (const { key, place } of current.navConfig || []) {
            const id = portableNavId(key, current.navRegistry?.[key]);
            if (isDropKey(key) || (id && seen.has(id)) || !validNavPlace(id, place)) continue;
            preferences.navConfig.push({ key: id || navSlotKey(++slots), place });
            if (id) seen.add(id);
        }
        preferences.navReordered = current.navReordered === true;
        preferences.screens = screens;
        return { format: BACKUP_FORMAT, version: BACKUP_VERSION, preferences };
    }

    function validNavPlace(id, place) {
        return PLACES.some(({ v }) => v === place) && !(id === MORE_KEY && place === "more");
    }

    function decodePreferences(fileText) {
        let documentData;
        try { documentData = JSON.parse(fileText.replace(/^\uFEFF/, "")); }
        catch { throw new Error("O arquivo não contém JSON válido."); }
        if (!isRecord(documentData) || !Object.keys(documentData).length) throw backupError();
        const legacy = !Object.hasOwn(documentData, "format");
        if (!legacy && (documentData.format !== BACKUP_FORMAT || ![1, BACKUP_VERSION].includes(documentData.version) ||
            Object.keys(documentData).length !== 3 || !isRecord(documentData.preferences))) {
            throw new Error("O formato ou a versão do arquivo de preferências é incompatível.");
        }
        const source = legacy ? documentData : documentData.preferences;
        if (!Object.keys(source).length) throw backupError();
        const result = { ...DEFAULTS, screens: {}, navConfig: [], navReordered: false };
        for (const [key, value] of Object.entries(source)) {
            if (key === "screens" || key === "navConfig" || (legacy && key === "navRegistry")) continue;
            const item = PORTABLE_ITEMS.find((item) => item.key === key) ||
                (key === "navReordered" ? { type: "toggle" } : legacy && LEGACY_PREFS.get(key));
            if (!item || !validPreference(item, value)) throw backupError();
            if (!legacy || !LEGACY_PREFS.has(key)) result[key] = value;
        }
        if (legacy) result.rightScale = migrateRightScale(source);

        if (Object.hasOwn(source, "screens")) {
            if (!isRecord(source.screens)) throw backupError();
            for (const [key, profile] of Object.entries(source.screens)) {
                if (!isScreenKey(key) || !isRecord(profile)) throw backupError();
                const screen = {};
                for (const [preference, value] of Object.entries(profile)) {
                    const item = PORTABLE_ITEMS.find((item) => item.key === preference && item.perScreen);
                    if (!item || !validPreference(item, value)) throw backupError();
                    screen[preference] = value;
                }
                result.screens[key] = screen;
            }
        }

        const registry = Object.hasOwn(source, "navRegistry") ? source.navRegistry : {};
        if (!isRecord(registry)) throw backupError();
        for (const [key, item] of Object.entries(registry)) {
            if (["__proto__", "constructor", "prototype"].includes(key) || !isRecord(item) ||
                Object.entries(item).some(([field, value]) => !["href", "testid", "label", "icon"].includes(field) ||
                    typeof value !== "string") ||
                (item.href && !/^(?:\/(?!\/)|https?:\/\/)/i.test(item.href))) throw backupError();
        }
        if (Object.hasOwn(source, "navConfig")) {
            if (!Array.isArray(source.navConfig)) throw backupError();
            const seen = new Set();
            let slots = 0;
            for (const entry of source.navConfig) {
                if (!isRecord(entry) || Object.keys(entry).some((key) => key !== "key" && key !== "place" &&
                    !(legacy && key === "slotAssigned" && typeof entry[key] === "boolean")) || typeof entry.key !== "string" ||
                    !entry.key || !validNavPlace(entry.key, entry.place)) throw backupError();
                let id = entry.key;
                if (legacy) {
                    if (isDropKey(id)) continue;
                    id = portableNavId(id, Object.hasOwn(registry, id) ? registry[id] : null) || navSlotKey(++slots);
                    if (seen.has(id)) continue;
                } else if (!PORTABLE_NAV.has(id) && (documentData.version !== BACKUP_VERSION || id !== navSlotKey(++slots))) {
                    throw backupError();
                }
                if (seen.has(id)) throw backupError();
                result.navConfig.push({ key: id, place: entry.place });
                seen.add(id);
            }
        }
        return result;
    }

    function restoreNavigation(portable, current) {
        const registry = Object.fromEntries(Object.entries(current.navRegistry || {}).map(([key, item]) => [key, { ...item }]));
        const profile = Object.values(registry).find((item) => isProfileNav(item) && /^\/[\w]{1,15}\/?$/.test(item.href || ""));
        const profilePath = profile?.href.replace(/\/$/, "");
        const keys = new Map();
        const localOnly = [];
        for (const entry of current.navConfig || []) {
            if (isNavSlot(entry.key)) continue;
            const id = portableNavId(entry.key, registry[entry.key]);
            if (!id) localOnly.push({ key: entry.key, place: entry.place });
            else if (!keys.has(id)) keys.set(id, entry.key);
        }
        const config = portable.map(({ key: id, place }) => {
            if (isNavSlot(id)) return { key: id, place };
            const key = keys.get(id) || id;
            if (!registry[key]) {
                const item = { ...PORTABLE_NAV.get(id) };
                if (profilePath && (id === PROFILE_KEY || id === "p:/i/lists" || id === "p:/i/communities")) {
                    item.href = id === PROFILE_KEY ? profilePath : profilePath + id.slice("p:/i".length);
                }
                registry[key] = item;
            }
            return { key, place };
        });
        return { navConfig: [...config, ...localOnly], navRegistry: registry, moreIsNative: true };
    }

    async function readPreferencesFile(file) {
        if (!/\.json$/i.test(file.name) || !["", "application/json", "text/json", "text/plain", "application/octet-stream"].includes(file.type)) {
            throw new Error("Escolha um arquivo JSON de preferências.");
        }
        if (file.size === 0 || file.size > BACKUP_MAX_BYTES) {
            throw new Error("O arquivo deve ter entre 1 byte e 128 KB.");
        }
        let text;
        try { text = await file.text(); }
        catch { throw new Error("Não foi possível ler o arquivo."); }
        return decodePreferences(text);
    }

    function installImportedPreferences(next) {
        Object.assign(next, restoreNavigation(next.navConfig, settings));
        let saved;
        try {
            saved = localStorage.getItem(LS_KEY);
            persistSettings(next);
        } catch { throw new Error("Não foi possível salvar as preferências no navegador."); }
        const previous = { settings, APPLIED, curScreen };
        settings = next;
        APPLIED = null;
        curScreen = "";
        try {
            syncScreen();
            applySettings();
        } catch {
            ({ settings, APPLIED, curScreen } = previous);
            try {
                applySettings();
            } finally {
                if (saved === null) localStorage.removeItem(LS_KEY);
                else localStorage.setItem(LS_KEY, saved);
            }
            throw new Error("Não foi possível aplicar as preferências.");
        }
    }

    function buildPanel() {
        const existing = document.getElementById("tw-panel");
        if (existing) return existing;
        const panel = el("div", { id: "tw-panel" });
        const title = el("h2", { class: "tw-settings-title", tabindex: "-1" }, "Personalização");
        const back = el("button", {
            class: "tw-settings-back", type: "button", title: "Voltar", "aria-label": "Voltar",
            html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4m0 0 6-6m-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
            onclick: () => {
                if (active !== null) {
                    const previous = active;
                    active = null;
                    renderView();
                    entries[previous].focus();
                } else if (inlineSettingsState?.mobile) {
                    const entry = inlineSettingsState.entry;
                    closeSettingsPanelContext(panel);
                    entry?.focus();
                }
            },
        });
        const close = el("button", {
            class: "tw-x", type: "button", title: "Fechar", "aria-label": "Fechar",
            html: CLOSE_SVG, onclick: () => dismissSettingsDialog(panel),
        });
        panel.append(el("header", { class: "tw-head" }, back, title, close));

        const search = el("input", {
            type: "search", placeholder: "Buscar ajuste…", "aria-label": "Buscar ajuste", spellcheck: "false",
            onkeydown: (event) => { if (event.key !== "Escape") event.stopPropagation(); },
            onkeyup: (event) => { if (event.key !== "Escape") event.stopPropagation(); },
        });
        const searchBox = el("div", { class: "tw-search" },
            el("div", {},
                el("span", { html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 2a8.5 8.5 0 1 0 5.3 15.14l5 5 1.4-1.4-5-5A8.5 8.5 0 0 0 10.5 2zm0 2a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z"/></svg>' }),
                search));
        panel.append(searchBox);

        const content = el("div", { class: "tw-content" });
        const controls = new Map();
        const index = el("ul", { class: "tw-section-index", "aria-label": "Seções de ajustes" });
        const empty = el("p", { class: "tw-empty", role: "status" }, "Nenhum ajuste encontrado");
        const sections = [], entries = [];
        let active = null, sidebarEditor = null;

        function refreshDimming() {
            panel.querySelectorAll("[data-dep]").forEach((row) => {
                const disabled = !settings[row.getAttribute("data-dep")];
                row.classList.toggle("dim", disabled);
                row.querySelector("input").disabled = disabled;
            });
        }

        GROUPS.forEach((grp, i) => {
            const section = el("section", { class: "tw-sec" });
            const resultTitle = el("h3", { class: "tw-sec-title tw-result-title" }, grp.title);
            section.append(resultTitle);
            const groups = [];
            let subsection;
            for (const item of grp.items) {
                if (!subsection || item.heading) {
                    const container = el("div", { class: "tw-subsection" });
                    const heading = item.heading && el("h3", { class: "tw-sec-title" }, item.heading);
                    if (heading) container.append(heading);
                    subsection = { container, rows: [] };
                    groups.push(subsection);
                    section.append(container);
                }
                const label = item.label.toLowerCase();
                const descriptionId = "tw-description-" + item.key;
                const description = el("span", { id: descriptionId, class: "tw-option-description" }, item.description);
                const labelText = el("span", { class: "tw-rowlbl" },
                    el("span", { class: "tw-option-title" }, item.label), description);
                const accessibleLabel = { "aria-label": item.label, "aria-describedby": descriptionId };
                let row;
                if (item.type === "slider") {
                    const value = el("span", { class: "val" }, String(settings[item.key]));
                    const input = el("input", {
                        type: "range", min: item.min, max: item.max, step: item.step || 1, value: settings[item.key], ...accessibleLabel,
                        oninput: (event) => {
                            settings[item.key] = +event.target.value;
                            value.textContent = event.target.value;
                            if (item.perScreen) saveScreenPrefs(); else save();
                            applySettings();
                        },
                    });
                    if (item.key === "centerW") { widthValEl = value; widthInputEl = input; }
                    controls.set(item.key, (next) => { input.value = next; value.textContent = String(next); });
                    row = el("div", { class: "tw-slider", "data-dep": item.dep },
                        el("div", { class: "lab" }, labelText, value), input);
                } else if (item.type === "select") {
                    const select = el("select", {
                        ...accessibleLabel,
                        onchange: (event) => {
                            settings[item.key] = event.target.value;
                            save(); applySettings();
                            if (item.key === "homeDefault") applyHomeTab();
                        },
                    }, ...item.options.map((option) => el("option", {
                        value: option.value, ...(settings[item.key] === option.value ? { selected: "" } : {}),
                    }, option.label)));
                    controls.set(item.key, (next) => { select.value = next; });
                    row = el("div", { class: "tw-row" }, labelText, select);
                } else if (item.type === "sidebar") {
                    sidebarEditor = el("div");
                    row = el("div", {}, el("div", { class: "tw-row" }, labelText), sidebarEditor);
                } else {
                    const input = el("input", {
                        type: "checkbox", role: "switch", ...accessibleLabel,
                        ...(settings[item.key] ? { checked: "" } : {}),
                        onchange: (event) => {
                            settings[item.key] = event.target.checked;
                            save(); applySettings(); refreshDimming();
                            if (item.key === "hideForYou") applyHomeTab();
                            if (item.key === "ageBypass") toast(event.target.checked ? "Bypass ligado — recarregue p/ efeito total" : "Bypass desligado — recarregue");
                        },
                    });
                    controls.set(item.key, (next) => { input.checked = next; });
                    row = el("label", { class: "tw-row", "data-dep": item.dep },
                        labelText,
                        el("span", { class: "tw-sw" }, input, el("i", {})));
                }
                subsection.container.append(row);
                subsection.rows.push({ row, label, sidebar: item.type === "sidebar" });
            }
            sections.push({ section, resultTitle, groups });
            const entry = el("button", {
                class: "tw-section-link", type: "button",
                onclick: () => {
                    active = i;
                    renderView();
                    title.focus();
                },
            },
                el("span", { class: "tw-section-icon", html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + ICONS[i] + '"/></svg>' }),
                el("span", {}, grp.title),
                el("span", { class: "tw-section-chevron", html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2"/></svg>' }));
            entries.push(entry);
            index.append(el("li", {}, entry));
        });
        content.append(index, ...sections.map(({ section }) => section), empty);
        panel.append(content);

        function renderView() {
            const atIndex = active === null;
            const query = atIndex ? search.value.trim().toLowerCase() : "";
            title.textContent = atIndex ? "Personalização" : GROUPS[active].title;
            panel.toggleAttribute("data-tw-settings-index", atIndex);
            searchBox.hidden = !atIndex;
            index.hidden = !atIndex || !!query;
            let any = false;
            sections.forEach(({ section, resultTitle, groups }, i) => {
                const show = active === i || !!query;
                let hasMatches = false;
                for (const { container, rows } of groups) {
                    let groupMatches = false;
                    for (const { row, label, sidebar } of rows) {
                        row.hidden = !!query && !label.includes(query);
                        if (!row.hidden) groupMatches = true;
                        if (show && !row.hidden && sidebar && !sidebarEditor.firstElementChild) sidebarEditor.append(buildSidebarWidget());
                    }
                    container.hidden = !groupMatches;
                    hasMatches ||= groupMatches;
                }
                section.hidden = !show || !hasMatches;
                resultTitle.hidden = !query;
                any ||= !section.hidden;
            });
            empty.hidden = !query || any;
            content.scrollTop = 0;
        }
        search.addEventListener("input", renderView);

        const status = el("p", { class: "tw-backup-status", role: "status", "aria-atomic": "true" });
        const picker = el("input", { type: "file", accept: ".json,application/json", hidden: "" });
        const importButton = el("button", {
            class: "tw-backup-action", type: "button", onclick: () => picker.click(),
        }, "Importar preferências");
        picker.addEventListener("change", async () => {
            const file = picker.files[0];
            picker.value = "";
            if (!file || importButton.disabled) return;
            const returnFocus = document.activeElement === importButton;
            importButton.disabled = true;
            status.textContent = "Lendo preferências…";
            try {
                installImportedPreferences(await readPreferencesFile(file));
                applyHomeTab();
                for (const [key, update] of controls) update(settings[key]);
                if (sidebarEditor) {
                    sidebarEditor.replaceChildren();
                    sbRender = null;
                }
                renderView();
                refreshDimming();
                status.textContent = navCfg().some(({ key }) => isNavSlot(key))
                    ? "Preferências importadas e salvas. Vincule os espaços dos itens personalizados em Navegação principal."
                    : "Preferências importadas e salvas.";
            } catch (error) {
                status.textContent = error.message;
            } finally {
                importButton.disabled = false;
                if (returnFocus && panel.classList.contains("open") && document.activeElement === document.body) {
                    importButton.focus({ preventScroll: true });
                }
            }
        });
        const exportButton = el("button", {
            class: "tw-backup-action", type: "button", onclick: () => {
                let url;
                try {
                    const text = JSON.stringify(exportPreferences(settings), null, 2);
                    const blob = new Blob([text], { type: "application/json" });
                    if (blob.size > BACKUP_MAX_BYTES) throw backupError();
                    url = URL.createObjectURL(blob);
                    const link = el("a", { href: url, download: "x-preferencias.json", hidden: "" });
                    document.body.append(link);
                    try { link.click(); } finally { link.remove(); }
                    status.textContent = "Download das preferências solicitado.";
                } catch {
                    status.textContent = "Não foi possível exportar as preferências.";
                } finally {
                    if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
                }
            },
        }, "Exportar preferências");

        panel.append(el("div", { class: "tw-foot" },
            importButton, exportButton, picker,
            el("button", { class: "tw-reset", type: "button", onclick: () => {
                const reopen = inlineSettingsState?.panel === panel;
                if (reopen) closeSettingsPanelContext(panel);
                settings = { ...DEFAULTS }; save(); panel.remove(); applySettings();
                if (reopen) openSettingsPanelFromEntry();
            } }, "Restaurar padrões"),
            el("small", {}, "Salvo automaticamente"), status));

        document.body.append(panel);
        renderView();
        refreshDimming();
        return panel;
    }

    // ===================================================================== //
    //  Bootstrap                                                            //
    // ===================================================================== //
    // Feed work can be batched without delaying rail or tab changes.
    let contentWorkTimer = null;
    function scheduleContentWork() {
        if (contentWorkTimer !== null) return;
        contentWorkTimer = setTimeout(() => {
            contentWorkTimer = null;
            if (settings.ageBypass) installAgeBypass();
            hideDiscover();
            if (isBookmarks()) syncBookmarks();
        }, 200);
    }

    function syncRoute() {
        if (location.pathname === layoutPath) return;
        const wasHome = isHomePath(backgroundPath);
        const wasWorkspace = isWorkspaceRoute(backgroundPath);
        syncLayoutRoute();
        // A settings overlay keeps the same Home visit underneath it.
        if (isHomePath(backgroundPath) !== wasHome) applyHomeTab();
        else if (isHome()) syncHomeTabs();
        if (isWorkspaceRoute(backgroundPath) !== wasWorkspace) syncSidebarButtons();
        syncBookmarksPageChange();
        scheduleContentWork();
    }

    function changedBranch(records, selector, includeDescendants = true) {
        return records.some(({ target, addedNodes, removedNodes }) => {
            const element = target.nodeType === 1 ? target : target.parentElement;
            if (includeDescendants && element?.closest(selector)) return true;
            for (const nodes of [addedNodes, removedNodes]) {
                for (const node of nodes) {
                    if (node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector))) return true;
                }
            }
            return false;
        });
    }

    const tablistSelector = PRIMARY_SEL + ' [role="tablist"]';
    const accountTriggerBranches = ACCOUNT_TRIGGER_SEL + ", " + APP_RAIL + ' [aria-haspopup="menu"]:has(img)';
    const layoutParts = [APP_MAIN, LEGACY_COLUMN, APP_FRAME].join(", ");
    const themeObserver = new MutationObserver(syncTheme);
    function observeTheme() {
        const options = { attributeFilter: ["class", "style"] };
        themeObserver.disconnect();
        themeObserver.observe(document.documentElement, options);
        if (document.body) themeObserver.observe(document.body, options);
        syncTheme();
    }
    window.navigation?.addEventListener("currententrychange", syncRoute);
    window.addEventListener("popstate", syncRoute);
    window.addEventListener("pageshow", syncRoute);
    // Reconcile only the affected surfaces in the same mutation batch, before paint.
    new MutationObserver((records) => {
        syncRoute();
        if (changedBranch(records, "body", false)) observeTheme();
        const layoutChanged = changedBranch(records, layoutParts, false);
        const navChanged = changedBranch(records, NAV_SEL);
        const composeChanged = changedBranch(records, COMPOSE_BUTTON);
        const accountChanged = changedBranch(records, accountTriggerBranches);
        const rightChanged = changedBranch(records, RIGHT_SEL);
        const menuChanged = changedBranch(records, ACCOUNT_MENU_SEL);
        if (layoutChanged && isSettingsRoute(layoutPath)) syncLayoutRoute();
        if (navChanged || (menuChanged && nativeMoreOpen())) {
            applySidebar();
            fillMoreMenu();
        }
        if (composeChanged) syncComposeButton();
        if (layoutChanged || navChanged || accountChanged || rightChanged) syncSidebarButtons();
        if (menuChanged || accountChanged) syncAccountSettingsShortcut();
        if (rightChanged) {
            markRightCards();
            markSports();
        }
        if (layoutChanged || (observedSportsTablist && !observedSportsTablist.isConnected) ||
            (!observedSportsTablist && changedBranch(records, tablistSelector))) syncHomeTabs();
        const surface = inlineSettingsState;
        if (surface && (!surface.dialog.isConnected || surface.section.parentElement !== surface.pane || location.pathname !== surface.path)) {
            closeSettingsPanelContext(surface.panel);
            if (surface.dialog.isConnected && location.pathname === surface.path) openSettingsPanelFromEntry(surface.panel);
        }
        if (isSettingsRoute(layoutPath) && changedBranch(records, NATIVE_SETTINGS_DIALOG)) {
            syncSettingsShortcut();
        }
        if (settings.ageBypass || layoutChanged || changedBranch(records, PRIMARY_SEL)) scheduleContentWork();
    }).observe(document.documentElement, {
        childList: true, subtree: true, characterData: true,
        attributeFilter: ["aria-expanded", "aria-label", "aria-controls", "aria-labelledby", "href", "src"],
    });

    function writeSharedLink(text) {
        const writeFromPage = () => navigator.clipboard.writeText(text);
        if (typeof GM_setClipboard === "function") {
            try {
                // The userscript manager can write even when the page clipboard lacks permission.
                return Promise.resolve(GM_setClipboard(text, "text")).catch(writeFromPage);
            } catch {
                return writeFromPage();
            }
        }
        return writeFromPage();
    }

    const nativeShareFallback = new WeakSet();
    function findShareButton(target) {
        if (typeof GM_setClipboard !== "function" && !navigator.clipboard?.writeText) return null;
        return target?.closest?.('button[data-engagement-action="share"], article [role="group"] button:is([aria-label^="Compartilhar"], [aria-label^="Share"])');
    }

    // X opens the menu on mousedown. Preserve focus and let click handle copying.
    window.addEventListener("mousedown", (e) => {
        if (!settings.directShare || e.button !== 0) return;
        const btn = findShareButton(e.target);
        const article = btn?.closest('article, [role="article"]');
        if (article && !nativeShareFallback.has(btn) && tweetUrl(article)) e.stopImmediatePropagation();
    }, true);

    window.addEventListener("click", (e) => {
        if (!settings.directShare || e.button !== 0) return;
        const btn = findShareButton(e.target);
        const article = btn?.closest('article, [role="article"]');
        if (!article || nativeShareFallback.has(btn)) return;
        const url = tweetUrl(article);
        if (!url) return;
        let copy;
        try {
            copy = writeSharedLink(settings.shareNoTrackers ? stripTrackers(url) : url);
        } catch (error) {
            copy = Promise.reject(error);
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        Promise.resolve(copy).then(() => toast("Link copiado"), () => {
            if (!btn.isConnected || btn.disabled) return;
            nativeShareFallback.add(btn);
            try {
                if (btn.matches('[data-engagement-action="share"][aria-haspopup="menu"]')) {
                    btn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, composed: true, buttons: 1 }));
                } else {
                    btn.click();
                }
            } finally {
                nativeShareFallback.delete(btn);
            }
        });
    }, true);

    // Bookmarks: seleção por clique no card (capture phase para impedir abertura do post/links)
    document.addEventListener("click", (e) => {
        if (!isSavedHistory() || !bmSelectMode || !e.target.closest) return;
        if (e.target.closest(".tw-bm-bar")) return;
        const card = e.target.closest('[data-testid="cellInnerDiv"]');
        if (!card) return;
        const article = card.querySelector("article");
        if (!article) return;
        if (card.classList.contains("tw-bm-gone")) return;

        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const id = tweetId(article);
        if (!id) return;
        toggleSelectBookmark(id, card);
    }, true);

    // Remove tracking: tira os trackers de QUALQUER link x.com copiado (cobre o "Copiar link" nativo).
    try {
        const cb = navigator.clipboard;
        if (cb && cb.writeText && !cb.__twPatch) {
            const orig = cb.writeText.bind(cb);
            cb.writeText = (t) => orig(settings.shareNoTrackers && typeof t === "string" ? stripTrackers(t) : t);
            cb.__twPatch = true;
        }
    } catch (e) {}

    // Fecha popovers manuais espúrios do X ao entrar em tela cheia
    const onFullscreenChange = () => {
        const fs = document.fullscreenElement || document.webkitFullscreenElement;
        if (!fs) return;
        fs.querySelectorAll?.('[popover="manual"]').forEach((p) => {
            try { if (p.matches?.(":popover-open")) p.hidePopover?.(); } catch (e) {}
        });
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("webkitfullscreenchange", onFullscreenChange);

    // Classes can be set as soon as <html> exists, before DOM is ready.
    observeTheme();
    applySettings();
    if (isSettingsRoute(location.pathname)) syncSettingsShortcut();
    scheduleContentWork();
});
