/* Coverage burn 2026-12-08: paths no other test executes.
 *  - the landing page's inline language script (site/index.html) run in a vm
 *  - runner paths engine.test.js does not reach: page chrome (html lang,
 *    aria-pressed, data-i18n), language persistence, the "next review" line,
 *    finished ladder on load, final rung, corrupt saved state, practice pass
 *  - string placeholders vs the params the runner supplies
 *  - static seams: JSON-LD, web manifest icons, sitemap → files
 * Run: node tests/coverage.test.js   (exit 1 on any failure; KNOWN-BUG does not fail) */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const SITE = path.join(__dirname, "..", "site");
const ORIGIN = "https://openai.dawnstudio.app";
const read = (p) => fs.readFileSync(path.join(SITE, p), "utf8");
const hook = require(path.join(SITE, "hook", "lesson-data.js"));

let failed = 0, known = 0;
function test(name, fn) {
  try { fn(); console.log("ok   " + name); }
  catch (e) { failed++; console.log("FAIL " + name + "\n     " + e.message); }
}
function knownBug(name, fn) {
  try { fn(); console.log("ok   " + name + "  (was KNOWN-BUG — fixed? move to test())"); }
  catch (e) { known++; console.log("KNOWN-BUG " + name + "\n     " + e.message); }
}

/* ---------- shared fake DOM ---------- */
function fakeStorage(init, broken) {
  const ls = new Map(Object.entries(init || {}));
  const api = broken
    ? { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("QuotaExceededError"); } }
    : { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)) };
  return { ls, api };
}
function fakePage(html) {
  const i18n = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => {
    const key = m[1];
    return { key, innerHTML: "ORIGINAL", getAttribute: (a) => (a === "data-i18n" ? key : null) };
  });
  const buttons = [...html.matchAll(/<button[^>]*data-lang="(\w+)"/g)].map((m) => {
    const attrs = { "data-lang": m[1], "aria-pressed": "?" };
    const b = {
      listeners: [],
      getAttribute: (a) => attrs[a],
      setAttribute: (a, v) => { attrs[a] = String(v); },
      hasAttribute: (a) => a in attrs,
      addEventListener: (t, fn) => { if (t === "click") b.listeners.push(fn); },
      classList: { contains: () => false },
    };
    b.closest = (sel) => (sel === "button" ? b : null);
    return b;
  });
  const documentElement = { lang: "" };
  let docClick = null;
  const document = {
    documentElement,
    querySelectorAll: (sel) => (sel === ".lang-switch button" ? buttons : sel === "[data-i18n]" ? i18n : []),
    getElementById: () => null,
    addEventListener: (t, fn) => { if (t === "click") docClick = fn; },
  };
  return {
    document, i18n, buttons, documentElement,
    pressed: () => Object.fromEntries(buttons.map((b) => [b.getAttribute("data-lang"), b.getAttribute("aria-pressed")])),
    text: (k) => i18n.find((e) => e.key === k).innerHTML,
    docClick: (target) => docClick({ target }),
  };
}

/* ---------- 1. landing page inline language script ---------- */
const LANDING = read("index.html");
const LANDING_JS = [...LANDING.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("var I18N"));
const I18N = Function("return " + LANDING.match(/var I18N = (\{[\s\S]*?\n\});/)[1])();
function bootLanding(opts = {}) {
  const page = fakePage(LANDING);
  const st = fakeStorage(opts.storage, opts.brokenStorage);
  vm.runInContext(LANDING_JS, vm.createContext({ document: page.document, localStorage: st.api }));
  page.ls = st.ls;
  page.click = (l) => { const b = page.buttons.find((x) => x.getAttribute("data-lang") === l); b.listeners.forEach((fn) => fn.call(b)); };
  return page;
}

test("landing script found and the page has both language buttons", () => {
  assert.ok(LANDING_JS, "inline I18N script not found");
  assert.deepStrictEqual(fakePage(LANDING).buttons.map((b) => b.getAttribute("data-lang")), ["en", "zh"]);
});
test("landing: first visit renders EN, html lang en, EN pressed, every key filled", () => {
  const p = bootLanding();
  assert.strictEqual(p.documentElement.lang, "en");
  assert.deepStrictEqual(p.pressed(), { en: "true", zh: "false" });
  for (const e of p.i18n) assert.strictEqual(e.innerHTML, I18N.en[e.key], e.key);
});
test("landing: saved zh renders 繁中 with html lang zh-Hant", () => {
  const p = bootLanding({ storage: { "openai-openllm-lang": "zh" } });
  assert.strictEqual(p.documentElement.lang, "zh-Hant");
  assert.deepStrictEqual(p.pressed(), { en: "false", zh: "true" });
  for (const e of p.i18n) assert.strictEqual(e.innerHTML, I18N.zh[e.key], e.key);
});
test("landing: clicking 繁中 switches, persists, and EN switches back", () => {
  const p = bootLanding();
  p.click("zh");
  assert.strictEqual(p.ls.get("openai-openllm-lang"), "zh");
  assert.strictEqual(p.text("lessonCta"), I18N.zh.lessonCta);
  assert.strictEqual(p.documentElement.lang, "zh-Hant");
  p.click("en");
  assert.strictEqual(p.ls.get("openai-openllm-lang"), "en");
  assert.strictEqual(p.text("lessonCta"), I18N.en.lessonCta);
  assert.deepStrictEqual(p.pressed(), { en: "true", zh: "false" });
});
test("landing: unknown saved language falls back to EN; blocked storage does not crash", () => {
  assert.strictEqual(bootLanding({ storage: { "openai-openllm-lang": "fr" } }).documentElement.lang, "en");
  const p = bootLanding({ brokenStorage: true });
  assert.strictEqual(p.documentElement.lang, "en");
  p.click("zh"); // setItem throws inside try
  assert.strictEqual(p.documentElement.lang, "zh-Hant");
});

/* ---------- 2. lesson runner: paths engine.test.js leaves dark ---------- */
const HOOK_HTML = read("hook/index.html");
const KEY = "openai-review-hook";
function bootLesson(opts = {}) {
  const page = fakePage(HOOK_HTML);
  const el = () => ({ innerHTML: "", textContent: "", hidden: false, scrollIntoView() {} });
  const els = { exercise: el(), result: el(), review: el() };
  page.document.getElementById = (id) => els[id];
  const st = fakeStorage(opts.storage, false);
  const now = opts.now || "2026-12-08T10:00:00Z";
  class FakeDate extends Date { constructor(...a) { a.length ? super(...a) : super(now); } }
  const ctx = vm.createContext({ document: page.document, localStorage: st.api, Date: FakeDate, JSON, Object, String, isNaN });
  vm.runInContext(read("hook/lesson-data.js"), ctx);
  vm.runInContext(read("lesson.js"), ctx);
  ctx.runLesson(ctx.LESSON);
  const L = ctx.LESSON;
  const choice = (itemId, c) => ({
    closest: (sel) => (sel === "button" ? choice(itemId, c) : sel === ".item" ? { getAttribute: () => itemId } : null),
    hasAttribute: () => false, getAttribute: (a) => (a === "data-choice" ? c : null),
    classList: { contains: (x) => x === "choice" },
  });
  return Object.assign(page, {
    L, els, ls: st.ls,
    lang: (l) => page.docClick(page.buttons.find((b) => b.getAttribute("data-lang") === l)),
    passAll: () => L.items.forEach((it) => page.docClick(choice(it.id, it.answer))),
    saved: () => JSON.parse(st.ls.get(KEY) || "null"),
  });
}

test("runner: page chrome follows language (html lang, aria-pressed, data-i18n)", () => {
  const p = bootLesson();
  assert.strictEqual(p.documentElement.lang, "en");
  assert.deepStrictEqual(p.pressed(), { en: "true", zh: "false" });
  for (const e of p.i18n) assert.strictEqual(e.innerHTML, hook.strings.en[e.key], e.key);
  p.lang("zh");
  assert.strictEqual(p.documentElement.lang, "zh-Hant");
  assert.deepStrictEqual(p.pressed(), { en: "false", zh: "true" });
  for (const e of p.i18n) assert.strictEqual(e.innerHTML, hook.strings.zh[e.key], e.key);
});
test("runner: language choice is saved under the key the landing page reads", () => {
  const p = bootLesson();
  p.lang("zh");
  assert.strictEqual(p.ls.get("openai-openllm-lang"), "zh");
  assert.strictEqual(bootLanding({ storage: { "openai-openllm-lang": p.ls.get("openai-openllm-lang") } }).documentElement.lang, "zh-Hant");
});
test("runner: a review not yet due shows 'Review n of 4 due <date>', all placeholders filled", () => {
  const p = bootLesson({ storage: { [KEY]: JSON.stringify({ step: 1, passed: "2026-12-07", due: "2026-12-10" }) } });
  assert.strictEqual(p.els.review.hidden, false);
  assert.strictEqual(p.els.review.textContent, "Review 2 of 4 due 2026-12-10.");
  p.lang("zh");
  assert.ok(!/[{}]/.test(p.els.review.textContent), p.els.review.textContent);
  assert.ok(p.els.review.textContent.includes("2026-12-10"));
});
test("runner: a finished ladder on load shows no review line", () => {
  const p = bootLesson({ storage: { [KEY]: JSON.stringify({ step: 3, passed: "2026-12-01", due: null }) } });
  assert.strictEqual(p.els.review.hidden, true);
});
test("runner: passing the +21d review finishes the ladder and says so", () => {
  const p = bootLesson({ storage: { [KEY]: JSON.stringify({ step: 3, passed: "2026-11-17", due: "2026-12-08" }) } });
  p.passAll();
  assert.deepStrictEqual(p.saved(), { step: 4, passed: "2026-12-08", due: null });
  assert.ok(p.els.result.innerHTML.includes(hook.strings.en.ladderDone));
  assert.strictEqual(p.els.review.hidden, true);
});
test("runner: corrupt saved review state is treated as fresh, not a crash", () => {
  const p = bootLesson({ storage: { [KEY]: "{not json" } });
  assert.strictEqual(p.els.review.hidden, true);
  p.passAll();
  assert.deepStrictEqual(p.saved(), { step: 0, passed: "2026-12-08", due: "2026-12-09" });
});
test("runner: a practice pass before the review is due keeps the schedule", () => {
  const saved = { step: 1, passed: "2026-12-07", due: "2026-12-10" };
  const p = bootLesson({ storage: { [KEY]: JSON.stringify(saved) } });
  p.passAll();
  assert.deepStrictEqual(p.saved(), saved);
  assert.ok(p.els.result.innerHTML.includes("2026-12-10"));
});
knownBug("runner: a +1 day review is not due one hour later (UTC-dated ladder vs a HK learner)", () => {
  // 07:30 in Hong Kong on 8 Dec = 23:30 UTC on 7 Dec: the runner dates the pass 2026-12-07.
  const first = bootLesson({ now: "2026-12-07T23:30:00Z" });
  first.passAll();
  const saved = first.ls.get(KEY);
  // 08:30 HK, the same morning, one hour later.
  const again = bootLesson({ now: "2026-12-08T00:30:00Z", storage: { [KEY]: saved } });
  assert.notStrictEqual(again.els.review.textContent, hook.strings.en.reviewDue,
    "review saved " + saved + " is already due one hour after the pass");
});

/* ---------- 3. string placeholders vs runner params ---------- */
test("lesson strings use only the placeholders the runner fills", () => {
  const allowed = { score: ["right", "total"], scheduled: ["date"], reviewNext: ["date", "step", "total"] };
  for (const l of ["en", "zh"]) for (const [k, v] of Object.entries(hook.strings[l])) {
    const used = [...v.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    if (!allowed[k]) { assert.deepStrictEqual(used, [], l + "." + k + " has placeholders the runner never fills"); continue; }
    for (const u of used) assert.ok(allowed[k].includes(u), l + "." + k + " uses {" + u + "}");
    for (const a of allowed[k]) assert.ok(used.includes(a), l + "." + k + " drops {" + a + "}");
  }
});

/* ---------- 4. static seams ---------- */
test("hook page JSON-LD parses and points at the canonical URL", () => {
  const m = HOOK_HTML.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(m, "no JSON-LD");
  const ld = JSON.parse(m[1]);
  assert.strictEqual(ld.url, ORIGIN + "/hook/");
  assert.ok(ld.citation.length >= 2 && ld.citation.every((u) => u.startsWith("https://")));
});
test("every JSON-LD block on the landing page parses", () => {
  for (const m of LANDING.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]);
});
test("web manifest icons exist and match their declared size", () => {
  const man = JSON.parse(read("site.webmanifest"));
  assert.ok(man.icons.length);
  for (const ic of man.icons) {
    const b = fs.readFileSync(path.join(SITE, ic.src));
    assert.strictEqual(b.toString("ascii", 1, 4), "PNG", ic.src);
    assert.strictEqual(b.readUInt32BE(16) + "x" + b.readUInt32BE(20), ic.sizes, ic.src);
  }
  assert.ok(fs.existsSync(path.join(SITE, man.start_url === "/" ? "index.html" : man.start_url)));
});
test("every sitemap URL is on the canonical origin and maps to a file", () => {
  const locs = [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.length >= 2);
  for (const u of locs) {
    assert.ok(u.startsWith(ORIGIN + "/"), u);
    const p = u.slice(ORIGIN.length);
    assert.ok(fs.existsSync(path.join(SITE, p.endsWith("/") ? p + "index.html" : p)), "no file for " + u);
  }
});

console.log("\n" + (failed ? failed + " FAILED" : "all coverage tests ok") + (known ? " · " + known + " known bug(s)" : ""));
process.exit(failed ? 1 : 0);
