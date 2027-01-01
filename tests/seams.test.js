#!/usr/bin/env node
/* Failing-if-broken seam tests for the OpenAI / OpenLLM site. No deps.
 * Run: node tests/seams.test.js   (exit 1 on any failure) */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const SITE = path.join(__dirname, "..", "site");
const ORIGIN = "https://openai.dawnstudio.app";
const PAGES = { "/": "index.html", "/hook/": "hook/index.html" };
let failed = 0;
function test(name, fn) {
  try { fn(); console.log("ok   " + name); }
  catch (e) { failed++; console.log("FAIL " + name + "\n     " + e.message); }
}
const read = (p) => fs.readFileSync(path.join(SITE, p), "utf8");
const meta = (html, attr, key) => {
  const m = html.match(new RegExp("<meta " + attr + "=\"" + key.replace(/[:.]/g, "\\$&") + "\" content=\"([^\"]*)\"", "i"));
  return m && m[1];
};

const engine = require(path.join(SITE, "lesson.js"));
const hook = require(path.join(SITE, "hook", "lesson-data.js"));

/* --- seam: review ladder (one-engine spec: +1/+3/+7/+21) --- */
test("ladder is +1/+3/+7/+21 days", () => assert.deepStrictEqual(engine.LADDER_DAYS, [1, 3, 7, 21]));
test("nextReview walks the ladder and ends", () => {
  assert.strictEqual(engine.nextReview("2026-11-30", 0), "2026-12-01");
  assert.strictEqual(engine.nextReview("2026-11-30", 1), "2026-12-03");
  assert.strictEqual(engine.nextReview("2026-11-30", 3), "2026-12-21");
  assert.strictEqual(engine.nextReview("2026-11-30", 4), null);
  assert.strictEqual(engine.nextReview("garbage", 0), null);
});
test("afterPass: first pass schedules +1d; early practice does not climb; due pass climbs", () => {
  let st = engine.afterPass(null, "2026-11-30");
  assert.deepStrictEqual(st, { step: 0, passed: "2026-11-30", due: "2026-12-01" });
  assert.strictEqual(engine.afterPass(st, "2026-11-30"), st);
  st = engine.afterPass(st, "2026-12-01");
  assert.deepStrictEqual(st, { step: 1, passed: "2026-12-01", due: "2026-12-04" });
  st = engine.afterPass(engine.afterPass(st, "2026-12-04"), "2026-12-11");
  assert.strictEqual(st.step, 3);
  assert.strictEqual(st.due, "2027-01-01");
  st = engine.afterPass(st, "2027-01-01");
  assert.strictEqual(st.due, null, "ladder must finish after the +21d review");
  assert.strictEqual(engine.isDue(st, "2099-01-01"), false);
});
test("grade: all right passes, one wrong fails", () => {
  const all = Object.fromEntries(hook.items.map((i) => [i.id, i.answer]));
  assert.strictEqual(engine.grade(hook.items, all).passed, true);
  all[hook.items[0].id] = hook.items[0].answer === "hook" ? "ask" : "hook";
  const g = engine.grade(hook.items, all);
  assert.strictEqual(g.passed, false);
  assert.strictEqual(g.right, hook.items.length - 1);
});

/* --- seam: lesson data --- */
test("lesson items: unique ids, valid answers, both languages, both answers used", () => {
  const ids = new Set();
  for (const it of hook.items) {
    assert.ok(!ids.has(it.id), "duplicate id " + it.id); ids.add(it.id);
    assert.ok(hook.choices.includes(it.answer), it.id + " answer not a choice");
    for (const l of ["en", "zh"]) assert.ok(it[l] && it[l].q && it[l].why, it.id + " missing " + l);
  }
  for (const c of hook.choices) assert.ok(hook.items.some((i) => i.answer === c), "no item answers " + c);
});
test("lesson strings: EN and 繁中 have identical keys, none empty", () => {
  const en = Object.keys(hook.strings.en).sort(), zh = Object.keys(hook.strings.zh).sort();
  assert.deepStrictEqual(zh, en);
  for (const l of ["en", "zh"]) for (const k of en) assert.ok(hook.strings[l][k].trim(), l + "." + k + " empty");
  for (const c of hook.choices) assert.ok(hook.strings.en["choice_" + c], "missing choice_" + c);
});
test("every data-i18n on the lesson page has a string", () => {
  const keys = [...read("hook/index.html").matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length > 10);
  for (const k of keys) assert.ok(hook.strings.en[k] && hook.strings.zh[k], "missing " + k);
});
test("lesson first screen: asking vs hook carry visual anchors (T19 conv-473)", () => {
  // Text alone must not tell the two states apart: each state row in the hero has an authored SVG icon
  // and its own pill. Removing either (or moving the strip out of the hero) breaks the 320px first screen.
  const html = read("hook/index.html");
  const hero = html.slice(html.indexOf('<div class="hero">'), html.indexOf("</div>", html.indexOf('class="contrast"')));
  for (const s of ["ask", "hook"]) {
    const row = (hero.match(new RegExp('<li class="state ' + s + '">[\\s\\S]*?</li>')) || [])[0];
    assert.ok(row, "hero lacks the " + s + " state row");
    assert.ok(/<svg class="ico"[^>]*aria-hidden="true"/.test(row), s + " row has no icon");
    assert.ok(/class="pill"[^>]*data-i18n="\w+"/.test(row), s + " row has no pill");
  }
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.ok(/\.state\.ask \.pill\{[^}]*dashed/.test(css), "ask pill must differ by border style, not hue alone");
  assert.ok(/\.state\.hook \.pill\{[^}]*background:var\(--accent\)/.test(css), "hook pill must be filled accent");
});
test("landing page: every data-i18n key exists in both languages", () => {
  const html = read("index.html");
  const src = html.match(/var I18N = (\{[\s\S]*?\n\});/);
  assert.ok(src, "I18N block not found");
  const I18N = Function("return " + src[1])();
  assert.deepStrictEqual(Object.keys(I18N.zh).sort(), Object.keys(I18N.en).sort());
  for (const m of html.matchAll(/data-i18n="([^"]+)"/g)) assert.ok(I18N.en[m[1]] && I18N.zh[m[1]], "missing " + m[1]);
});

/* --- seam: SEO + link media card on every page --- */
for (const [route, file] of Object.entries(PAGES)) {
  test("media card + canonical: " + route, () => {
    const html = read(file);
    assert.ok(/<title>[^<]{10,}<\/title>/.test(html), "title");
    assert.ok(meta(html, "name", "description"), "description");
    assert.ok(html.includes('<link rel="canonical" href="' + ORIGIN + route + '">'), "canonical");
    assert.strictEqual(meta(html, "property", "og:url"), ORIGIN + route);
    for (const k of ["og:title", "og:description", "og:image", "og:image:alt"]) assert.ok(meta(html, "property", k), k);
    assert.strictEqual(meta(html, "property", "og:image:width"), "1200");
    assert.strictEqual(meta(html, "property", "og:image:height"), "630");
    assert.strictEqual(meta(html, "name", "twitter:card"), "summary_large_image");
    assert.ok(meta(html, "name", "twitter:description"), "twitter:description");
  });
  test("local assets resolve: " + route, () => {
    const html = read(file);
    for (const m of html.matchAll(/(?:src|href)="(\/[^"#]*)"/g)) {
      const p = m[1].endsWith("/") ? m[1] + "index.html" : m[1];
      assert.ok(fs.existsSync(path.join(SITE, p)), "missing " + m[1]);
    }
  });
  test("in sitemap: " + route, () => assert.ok(read("sitemap.xml").includes("<loc>" + ORIGIN + route + "</loc>")));
}
test("og.png is a 1200×630 PNG", () => {
  const b = fs.readFileSync(path.join(SITE, "og.png"));
  assert.strictEqual(b.toString("ascii", 1, 4), "PNG");
  assert.strictEqual(b.readUInt32BE(16), 1200);
  assert.strictEqual(b.readUInt32BE(20), 630);
});
test("robots.txt points at the sitemap", () => assert.ok(read("robots.txt").includes("Sitemap: " + ORIGIN + "/sitemap.xml")));
test("landing links to lesson № 1", () => assert.ok(read("index.html").includes('href="/hook/"')));
test("no third-party scripts (zero trackers)", () => {
  for (const f of Object.values(PAGES)) assert.ok(!/<script[^>]+src="https?:/i.test(read(f)), f);
});

/* --- seam: Dawn Offline --- the site opens without a network; deploy.yml holds the list to the files with the shared tool */
test("sw.js saves every page, script and style, and every page registers it", () => {
  const sw = read("sw.js"), list = JSON.parse(sw.match(/DAWN_OFFLINE = (\[[\s\S]*?\]);/)[1]);
  assert.ok(sw.includes("importScripts('https://dawnstudio.app/lib/dawn-offline/v1/dawn-offline-sw.js')"));
  const files = fs.readdirSync(SITE, { recursive: true }).map((f) => "/" + String(f).split(path.sep).join("/")).filter((f) => /\.(html|js|css)$/.test(f) && f !== "/sw.js");
  for (const f of files) assert.ok(list.includes(f.replace(/index\.html$/, "")), f + " is not saved: node dawn-publish.mjs offline site");
  for (const f of Object.values(PAGES)) assert.ok(read(f).includes('<script src="/dawn-offline.js" defer></script>'), f);
  assert.ok(read("dawn-offline.js").includes("serviceWorker.register('/sw.js'"));
});

/* --- seam: app icons (design-lint T3 conv-411) — black surround, centred art, own maskable files --- */
test("manifest: regular + maskable icons, each file on disk, maskable not the same file", () => {
  const m = JSON.parse(read("site.webmanifest"));
  const mask = m.icons.filter((i) => /maskable/.test(i.purpose || "")), any = m.icons.filter((i) => /any/.test(i.purpose || "any"));
  assert.ok(mask.some((i) => i.sizes === "512x512"), "no 512 maskable icon");
  assert.ok(any.some((i) => i.sizes === "512x512"), "no 512 regular icon");
  for (const i of m.icons) assert.ok(fs.existsSync(path.join(SITE, i.src)), i.src + " missing");
  for (const i of mask) assert.ok(!any.some((a) => a.src === i.src), i.src + " doubles as regular icon");
});
test("icons match tools/icons.js output (centred, safe zone) — rerun it after changing the master", () => {
  const r = require("child_process").spawnSync(process.execPath, [path.join(__dirname, "..", "tools", "icons.js"), "--check"], { encoding: "utf8" });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
});

/* --- seam: one shared chrome (design-lint T2 conv-409) — pages carry the stamped chrome/ fragments --- */
test("every page's header/footer is the stamped chrome/ fragment (tools/chrome.js --check)", () => {
  const r = require("child_process").spawnSync(process.execPath, [path.join(__dirname, "..", "tools", "chrome.js"), "--check"], { encoding: "utf8" });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
});
test("every page links the shared chrome.css and fills the hall label", () => {
  assert.ok(fs.existsSync(path.join(SITE, "chrome.css")), "site/chrome.css missing");
  for (const f of Object.values(PAGES)) assert.ok(read(f).includes('<link rel="stylesheet" href="/chrome.css">'), f + " does not link /chrome.css");
  assert.ok(hook.strings.en.hall && hook.strings.zh.hall, "lesson page has no hall label");
  assert.ok(/hall:"[^"]+"/.test(read("index.html")), "landing has no hall label");
});
test("hook hero has no eyebrow/kicker above the h1 (impeccable ban)", () => {
  const hero = read("hook/index.html").match(/<div class="hero">([\s\S]*?)<h1/);
  assert.ok(hero && !/kicker|eyebrow/.test(hero[1]), "label above the hero h1");
});

/* --- seam: explanation behind disclosure, not beside controls (design-lint T7 conv-427) --- */
test("every page wraps its content in <main> (header controls are not beside the prose)", () => {
  for (const f of Object.values(PAGES)) assert.strictEqual((read(f).match(/<main>/g) || []).length, 1, f + " needs exactly one <main>");
});
test("exercise intro stays short; the hook/asking definition sits in a closed <details>", () => {
  // design-lint T7 counts text of weight >= 80 (CJK chars weigh 2) beside a control as explanatory prose
  const weight = (s) => [...s].reduce((n, ch) => n + (/[\u3000-\u9fff\uf900-\ufaff]/.test(ch) ? 2 : 1), 0);
  for (const l of ["en", "zh"]) assert.ok(weight(hook.strings[l].exSub) < 80, l + " exSub too long for the surface: " + hook.strings[l].exSub);
  assert.ok(/<details class="hint"><summary data-i18n="exHintT">[^<]+<\/summary><p data-i18n="exHint">/.test(read("hook/index.html")), "hint details missing");
});

console.log(failed ? "\n" + failed + " FAILED" : "\nall seams ok");
process.exit(failed ? 1 : 0);
