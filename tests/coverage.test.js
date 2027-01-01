/* Coverage burn 2026-12-08: paths no other test executes.
 *  - the landing page's inline language script (site/index.html) run in a vm
 *  - runner paths engine.test.js does not reach: page chrome (html lang,
 *    aria-pressed, data-i18n), language persistence, the "next review" line,
 *    finished ladder on load, final rung, corrupt saved state, practice pass
 *  - string placeholders vs the params the runner supplies
 *  - static seams: JSON-LD, web manifest icons, sitemap → files
 * Added 2026-12-21: the deploy gate (tests/live.check.js) and both generators (tools/) go red when they should; 2026-12-29: seeded faults (7), smoke monitor (8, needs python3).
 * Run: node tests/coverage.test.js   (exit 1 on any failure; KNOWN-BUG does not fail) */
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const vm = require("vm");
const zlib = require("zlib");
const { spawnSync } = require("child_process");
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
  const el = () => ({ innerHTML: "", textContent: "", hidden: false, scrolled: 0, scrollIntoView() { this.scrolled++; } });
  const els = { exercise: el(), result: el(), review: el() };
  page.document.getElementById = (id) => els[id];
  const st = fakeStorage(opts.storage, false);
  if (opts.fullStorage) st.api.setItem = () => { throw new Error("QuotaExceededError"); };
  let now = opts.now || "2026-12-08T10:00:00Z";
  class FakeDate extends Date { constructor(...a) { a.length ? super(...a) : super(now); } }
  const ctx = vm.createContext({ document: page.document, localStorage: st.api, Date: FakeDate, JSON, Object, String, isNaN });
  vm.runInContext(read("hook/lesson-data.js"), ctx);
  vm.runInContext(read("lesson.js"), ctx);
  const L = opts.lesson || ctx.LESSON;
  ctx.runLesson(L);
  const choice = (itemId, c) => ({
    closest: (sel) => (sel === "button" ? choice(itemId, c) : sel === ".item" ? { getAttribute: () => itemId } : null),
    hasAttribute: () => false, getAttribute: (a) => (a === "data-choice" ? c : null),
    classList: { contains: (x) => x === "choice" },
  });
  return Object.assign(page, {
    L, els, ls: st.ls,
    lang: (l) => page.docClick(page.buttons.find((b) => b.getAttribute("data-lang") === l)),
    clock: (iso) => { now = iso; },
    choose: (itemId, c) => page.docClick(choice(itemId, c)),
    missOne: () => L.items.forEach((it, i) => page.docClick(choice(it.id, i ? it.answer : L.choices.find((c) => c !== it.answer)))),
    retry: () => { const b = { hasAttribute: () => false, classList: { contains: (x) => x === "retry" } }; b.closest = () => b; page.docClick(b); },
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

/* ---------- 5. deploy gate + generators: they must go red when something is wrong ----------
 * Each script runs as a child process inside a throwaway copy, never on the real site/. */
const ROOT = path.join(__dirname, "..");
const tmpDirs = [];
function sandbox(...dirs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oa-cov-"));
  tmpDirs.push(dir);
  for (const d of dirs) fs.cpSync(path.join(ROOT, d), path.join(dir, d), { recursive: true });
  return dir;
}
process.on("exit", () => tmpDirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
function run(dir, args, env) {
  const r = spawnSync(process.execPath, args, { cwd: dir, encoding: "utf8", timeout: 60000, env: Object.assign({}, process.env, env) });
  // name a timeout or spawn failure, so it cannot pass for a wrong result
  const died = r.error || r.signal ? "\n[child did not finish: " + (r.error ? r.error.message : "killed by " + r.signal) + "]" : "";
  return { status: r.status, out: r.stdout + r.stderr + died };
}

/* tests/live.check.js against a small site/ and a stubbed fetch (no network).
 * Unknown paths answer 200 + the home page, as Pages does when a site has no 404.html. */
const LIVE_FILES = {
  "index.html": "<h1>home</h1>", "hook/index.html": "<h1>hook</h1>", "about.html": "<h1>about</h1>",
  "app.js": "run()", "pic.png": Buffer.from([137, 80, 0, 255, 254, 10]),
};
const LIVE_URLS = { "index.html": "/", "hook/index.html": "/hook/", "about.html": "/about", "app.js": "/app.js", "pic.png": "/pic.png" };
function liveCheck(faults = {}, origins = ["https://a.test"]) {
  const dir = sandbox();
  fs.mkdirSync(path.join(dir, "tests"));
  fs.copyFileSync(path.join(ROOT, "tests", "live.check.js"), path.join(dir, "tests", "live.check.js"));
  const live = {};
  for (const [f, body] of Object.entries(LIVE_FILES)) {
    fs.mkdirSync(path.dirname(path.join(dir, "site", f)), { recursive: true });
    fs.writeFileSync(path.join(dir, "site", f), body);
    live[LIVE_URLS[f]] = Buffer.from(body).toString("base64");
  }
  fs.writeFileSync(path.join(dir, "stub.js"), "const live = " + JSON.stringify(live) + ", faults = " + JSON.stringify(faults) + ";\n" +
    "globalThis.fetch = async (url, opt) => {\n" +
    "  console.log('REQ ' + url);\n" +
    "  if (new Headers(opt && opt.headers).get('cache-control') !== 'no-cache') console.log('CACHEABLE ' + url);\n" +
    "  const f = faults[url] || {}, p = new URL(url).pathname;\n" +
    "  if (f.throws) throw new Error(f.throws);\n" +
    "  const body = f.body !== undefined ? Buffer.from(f.body) : Buffer.from(f.missing || !(p in live) ? live['/'] : live[p], 'base64');\n" +
    "  return new Response(body, { status: f.status || 200 });\n" +
    "};\n");
  const r = run(dir, ["--require", path.join(dir, "stub.js"), path.join(dir, "tests", "live.check.js"), ...origins]);
  r.asked = [...r.out.matchAll(/^REQ (.*)$/gm)].map((m) => m[1]).sort();
  return r;
}
test("live check: green only after asking for every file, at its Pages URL, on every origin", () => {
  const r = liveCheck({}, ["https://a.test/", "https://b.test"]);
  assert.strictEqual(r.status, 0, r.out);
  assert.deepStrictEqual(r.asked, ["https://a.test", "https://b.test"].flatMap((o) => Object.values(LIVE_URLS).map((u) => o + u)).sort());
  assert.ok(r.out.includes("live ok · 10 files match GitHub"), r.out);
  assert.ok(!r.out.includes("CACHEABLE"), "a cached copy could pass for the live file:\n" + r.out);
});
test("live check: with no arguments it checks both production hostnames", () => {
  const r = liveCheck({}, []);
  assert.strictEqual(r.status, 0, r.out);
  assert.deepStrictEqual([...new Set(r.asked.map((u) => new URL(u).origin))], ["https://openai.dawnstudio.app", "https://openllm.dawnstudio.app"]);
});
test("live check: red on stale content, a missing file served as the home page, a non-200, or a dead host", () => {
  const url = "https://b.test/app.js";
  const cases = {
    stale: { body: "old()" }, "missing → home page": { missing: true },
    "right bytes but HTTP 500": { status: 500 }, "network error": { throws: "ECONNREFUSED" },
  };
  for (const [name, fault] of Object.entries(cases)) {
    const r = liveCheck({ [url]: fault }, ["https://a.test", "https://b.test"]);
    assert.strictEqual(r.status, 1, name + " passed the gate:\n" + r.out);
    assert.ok(r.out.includes(fault.throws ? "FAIL ECONNREFUSED" : "FAIL " + url), name + ":\n" + r.out);
    assert.ok(!r.out.includes("live ok"), name);
  }
});

test("chrome tool: --check goes red on drift, a missing part and a duplicate, and writes nothing", () => {
  const page = "site/hook/index.html", clean = fs.readFileSync(path.join(ROOT, page), "utf8");
  const footer = clean.match(/<footer>[\s\S]*?<\/footer>/)[0];
  const cases = {
    "DRIFT footer": clean.replace(footer, () => footer.replace("</footer>", "<p>hand edit</p></footer>")),
    "MISSING footer": clean.replace(footer, ""),
    "DUPLICATE footer": clean.replace(footer, () => footer + footer),
  };
  const dir = sandbox("tools", "chrome", "site");
  assert.strictEqual(run(dir, ["tools/chrome.js", "--check"]).status, 0);
  for (const [want, html] of Object.entries(cases)) {
    fs.writeFileSync(path.join(dir, page), html);
    const r = run(dir, ["tools/chrome.js", "--check"]);
    assert.strictEqual(r.status, 1, want + ":\n" + r.out);
    assert.ok(r.out.includes(want + " in " + page), r.out);
    assert.strictEqual(fs.readFileSync(path.join(dir, page), "utf8"), html, "--check rewrote the page");
  }
});
test("chrome tool: a fragment edit reaches every page literally and touches nothing else", () => {
  const dir = sandbox("tools", "chrome", "site"), pages = ["site/index.html", "site/hook/index.html"];
  const get = (p) => fs.readFileSync(path.join(dir, p), "utf8");
  const before = pages.map(get);
  // $& and $1 are special in String.replace: the text must arrive as typed
  const frag = get("chrome/footer.html").trim().replace("</footer>", () => "<p>US$1 $& more</p></footer>");
  fs.writeFileSync(path.join(dir, "chrome/footer.html"), frag + "\n");
  assert.strictEqual(run(dir, ["tools/chrome.js", "--check"]).status, 1);
  const r = run(dir, ["tools/chrome.js"]);
  assert.strictEqual(r.status, 0, r.out);
  const rest = (html) => html.replace(/<footer>[\s\S]*?<\/footer>/, "");
  pages.forEach((p, i) => {
    assert.ok(get(p).includes(frag), p + " did not get the new footer");
    assert.strictEqual(rest(get(p)), rest(before[i]), p + " changed outside the footer");
  });
  assert.strictEqual(run(dir, ["tools/chrome.js", "--check"]).status, 0);
});

/* Reads what tools/icons.js writes (RGB, filter 0 on every row), independently of its own decoder. */
function pngPixels(file) {
  const b = fs.readFileSync(file), size = b.readUInt32BE(16), idat = [];
  for (let p = 8; p < b.length; p += 12 + b.readUInt32BE(p)) if (b.toString("ascii", p + 4, p + 8) === "IDAT") idat.push(b.subarray(p + 8, p + 8 + b.readUInt32BE(p)));
  const raw = zlib.inflateSync(Buffer.concat(idat)), row = size * 3 + 1;
  assert.strictEqual(raw.length, size * row, file + " is not 8-bit RGB");
  for (let y = 0; y < size; y++) assert.strictEqual(raw[y * row], 0, file + " uses a PNG row filter");
  return { b, size, raw, at: (x, y) => [0, 1, 2].map((k) => raw[y * row + 1 + x * 3 + k]) };
}
test("maskable icons: all artwork is inside the safe-zone circle (radius 40%)", () => {
  for (const f of ["icon-maskable-512.png", "icon-maskable-192.png"]) {
    const { size, at } = pngPixels(path.join(SITE, f)), bg = at(0, 0);
    let art = 0, far = 0;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (!at(x, y).some((v, k) => Math.abs(v - bg[k]) > 24)) continue;
      art++; far = Math.max(far, Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / size);
    }
    assert.ok(art > size * size * 0.02, f + " looks empty");
    assert.ok(far <= 0.4, f + " artwork reaches " + (far * 100).toFixed(1) + "% from the centre");
  }
});
test("icon tool: --check ignores recompression but goes red on wrong pixels, wrong size or a missing icon; a rerun repairs", () => {
  const dir = sandbox("tools", "site"), at = (f) => path.join(dir, "site", f);
  const check = () => run(dir, ["tools/icons.js", "--check"]);
  // same pixels, different compressed bytes (what another Node/zlib build produces); CRCs left 0, the tool does not read them
  const { b, raw } = pngPixels(at("icon-192.png"));
  const chunk = (type, data) => { const h = Buffer.alloc(8); h.writeUInt32BE(data.length); h.write(type, 4, "ascii"); const c = Buffer.concat([h, data, Buffer.alloc(4)]); return c; };
  const again = Buffer.concat([b.subarray(0, 33), chunk("IDAT", zlib.deflateSync(raw, { level: 0 })), chunk("IEND", Buffer.alloc(0))]);
  assert.ok(!again.equals(b));
  fs.writeFileSync(at("icon-192.png"), again);
  let r = check();
  assert.strictEqual(r.status, 0, "recompressed icon reported as drift:\n" + r.out);
  fs.copyFileSync(at("icon-512.png"), at("icon-maskable-512.png"));  // right size, wrong artwork scale
  fs.copyFileSync(at("icon-512.png"), at("icon-192.png"));           // wrong size
  fs.rmSync(at("apple-touch-icon.png"));                             // missing
  r = check();
  assert.strictEqual(r.status, 1, r.out);
  assert.deepStrictEqual([...r.out.matchAll(/^DRIFT site\/(.*)$/gm)].map((m) => m[1]).sort(), ["apple-touch-icon.png", "icon-192.png", "icon-maskable-512.png"]);
  assert.strictEqual(run(dir, ["tools/icons.js"]).status, 0);
  r = check();
  assert.strictEqual(r.status, 0, r.out);
});

/* ---------- 6. what a learner sees when the page wiring, the saved state or the copy is off ---------- */
test("hook page: its own script tags, in order, boot the lesson into elements that exist", () => {
  const ids = new Set([...HOOK_HTML.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const page = fakePage(HOOK_HTML), els = {};
  page.document.getElementById = (id) => (ids.has(id) ? (els[id] = els[id] || { innerHTML: "", textContent: "", hidden: false }) : null);
  const ctx = vm.createContext({ document: page.document, localStorage: fakeStorage().api });
  ctx.window = ctx;
  const tags = [...HOOK_HTML.matchAll(/<script(?![^>]*ld\+json)([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.ok(tags.length, "no scripts on the page");
  for (const [, attrs, inline] of tags) {
    const src = attrs.match(/src="([^"]+)"/);
    if (src && /^\/dawn-(lang|offline)\.js$/.test(src[1])) continue; // needs a real page; dawn-studio tests it
    vm.runInContext(src ? read(src[1].slice(1)) : inline, ctx);
  }
  assert.strictEqual((els.exercise.innerHTML.match(/<fieldset/g) || []).length, hook.items.length);
});
test("landing: the HTML served before JS (crawlers, no-JS readers) says what the EN strings say", () => {
  const flat = (t) => t.replace(/\s+/g, " ").trim();
  const seen = [...LANDING.matchAll(/<(\w+)[^>]*data-i18n="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g)];
  assert.strictEqual(seen.length, (LANDING.match(/data-i18n="/g) || []).length, "some data-i18n elements were not compared");
  // hall: the shared chrome fragment ships it empty and each page's strings fill it
  for (const [, , key, html] of seen) if (key !== "hall") assert.strictEqual(flat(html), flat(I18N.en[key]), key);
});
test("hook page: every text block has a no-JS fallback", () => {
  for (const [, , key, html] of HOOK_HTML.matchAll(/<(\w+)[^>]*data-i18n="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g))
    if (key !== "hall") assert.ok(html.trim(), key + " is empty until JS runs");
});
test("runner: answering marks only that item: choice pressed, its buttons disabled, the right verdict", () => {
  const p = bootLesson(), [a, b] = p.L.items, wrong = p.L.choices.find((c) => c !== b.answer);
  p.choose(a.id, a.answer); p.choose(b.id, wrong);
  const boxes = p.els.exercise.innerHTML.split("<fieldset").slice(1);
  const state = (h) => ({
    pressed: [...h.matchAll(/data-choice="(\w+)" aria-pressed="true"/g)].map((m) => m[1]),
    disabled: (h.match(/ disabled>/g) || []).length, verdict: (h.match(/class="why (\w+)"/) || [])[1],
  });
  assert.deepStrictEqual(state(boxes[0]), { pressed: [a.answer], disabled: p.L.choices.length, verdict: "ok" });
  assert.deepStrictEqual(state(boxes[1]), { pressed: [wrong], disabled: p.L.choices.length, verdict: "no" });
  for (const h of boxes.slice(2)) assert.deepStrictEqual(state(h), { pressed: [], disabled: 0, verdict: undefined });
});
test("runner: switching language mid-exercise keeps the answers given, translated", () => {
  const p = bootLesson(), it = p.L.items[0];
  p.choose(it.id, it.answer);
  p.lang("zh");
  assert.strictEqual((p.els.exercise.innerHTML.match(/class="why /g) || []).length, 1);
  assert.ok(p.els.exercise.innerHTML.includes(hook.strings.zh.right));
  assert.strictEqual(p.els.result.hidden, true);
});
test("runner: a click outside any button changes nothing", () => {
  const p = bootLesson(), before = p.els.exercise.innerHTML;
  p.docClick({}); // a target with no closest(), e.g. the document
  p.docClick({ closest: () => null });
  assert.strictEqual(p.els.exercise.innerHTML, before);
  assert.strictEqual(p.ls.size, 0);
});
knownBug("runner: when the review cannot be saved (storage full), it must not promise a review date", () => {
  const p = bootLesson({ fullStorage: true });
  p.passAll();
  assert.strictEqual(p.saved(), null, "precondition: nothing saved");
  assert.ok(!p.els.result.innerHTML.includes("2026-12-09"), "page says a review is scheduled for 2026-12-09, but nothing was saved");
});
knownBug("runner: saved state with a due date but no step still shows the result", () => {
  const p = bootLesson({ storage: { [KEY]: JSON.stringify({ due: "2026-12-08" }) } });
  p.passAll(); // throws RangeError on the last answer, before the result is written
  assert.ok(p.els.result.innerHTML.includes(hook.strings.en.passed));
});
test("platform-stores.json declares exactly the localStorage keys the site writes", () => {
  const declared = JSON.parse(fs.readFileSync(path.join(ROOT, "platform-stores.json"), "utf8")).stores
    .filter((x) => x.kind === "localStorage").map((x) => x.name);
  const landing = bootLanding(), lesson = bootLesson();
  landing.click("zh"); lesson.lang("zh"); lesson.passAll();
  const written = [...new Set([...landing.ls.keys(), ...lesson.ls.keys()])];
  const covers = (name, key) => (name.endsWith("*") ? key.startsWith(name.slice(0, -1)) : key === name);
  for (const k of written) assert.ok(declared.some((n) => covers(n, k)), k + " is written but not declared");
  for (const n of declared) assert.ok(written.some((k) => covers(n, k)), n + " is declared but never written");
});
test("CI: a branch push deploys as that branch, never as production; the daily run deploys nothing", () => {
  const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "deploy.yml"), "utf8");
  const steps = yml.split(/^ {6}- /m).slice(1);
  const deploys = steps.filter((x) => /wrangler\S* pages deploy/.test(x));
  assert.strictEqual(deploys.length, 1);
  assert.match(deploys[0], /--branch "\$GITHUB_REF_NAME"/);
  assert.match(deploys[0], /^ *if: github\.event_name != 'schedule' && /m);
  const live = steps.filter((x) => x.includes("node tests/live.check.js"));
  assert.strictEqual(live.length, 1);
  assert.match(live[0], /^ *if: github\.ref == 'refs\/heads\/main'$/m);
  assert.match(live[0], /^ *exit 1$/m);
});

test("CI runs every tests/*.test.js before it deploys", () => {
  const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "deploy.yml"), "utf8");
  const deploy = yml.search(/^\s*run: .*wrangler\S* pages deploy site/m);
  assert.ok(deploy > 0, "no deploy step");
  const gate = yml.slice(0, deploy).split("\n").map((l) => l.trim());
  for (const f of fs.readdirSync(__dirname).filter((n) => n.endsWith(".test.js"))) assert.ok(gate.includes("node tests/" + f), f + " is not in the deploy gate");
});

/* ---------- 7. gaps found by seeding faults into the product (2026-12-29): each test below fails on at least one
 * fault that every earlier test let through ---------- */
const ALL_HTML = fs.readdirSync(SITE, { recursive: true }).map(String).filter((f) => f.endsWith(".html"));
const PUBLIC = ALL_HTML.filter((f) => path.basename(f) !== "404.html"); // an error page is not in the sitemap or the search index
const LADDER = require(path.join(SITE, "lesson.js")).LADDER_DAYS;

test("runner: each lesson keeps its own review schedule", () => {
  const due = JSON.stringify({ step: 0, passed: "2026-12-07", due: "2026-12-08" });
  const p = bootLesson({ lesson: Object.assign({}, hook, { id: "loop" }), storage: { [KEY]: due } });
  assert.strictEqual(p.els.review.hidden, true, "another lesson's review shows on this page");
  p.passAll();
  assert.strictEqual(p.ls.get(KEY), due, "passing one lesson changed another lesson's schedule");
  assert.strictEqual(JSON.parse(p.ls.get("openai-review-loop")).step, 0);
});
test("runner: failing a due review keeps the schedule; Try again returns to the questions and a pass then climbs", () => {
  const saved = { step: 1, passed: "2026-12-05", due: "2026-12-08" };
  const p = bootLesson({ storage: { [KEY]: JSON.stringify(saved) } });
  p.missOne();
  assert.deepStrictEqual(p.saved(), saved);
  p.retry();
  assert.strictEqual(p.els.exercise.scrolled, 1, "the learner is left below the questions");
  p.passAll();
  assert.deepStrictEqual(p.saved(), { step: 2, passed: "2026-12-08", due: "2026-12-15" });
});
test("runner: choice labels and verdicts are escaped, ampersand included", () => {
  const L = JSON.parse(JSON.stringify(hook));
  L.strings.en.choice_hook = "<i>R&D</i>"; L.strings.en.right = "<i>Q&A</i>";
  const p = bootLesson({ lesson: L }), it = L.items.find((i) => i.answer === "hook");
  p.choose(it.id, "hook");
  const html = p.els.exercise.innerHTML;
  assert.ok(!html.includes("<i>"), "raw markup reached the page");
  assert.ok(html.includes("&lt;i&gt;R&amp;D&lt;/i&gt;") && html.includes("&lt;i&gt;Q&amp;A&lt;/i&gt;"), "text was changed, not escaped");
});
knownBug("runner: switching language the day after a pass must not climb the ladder without a review", () => {
  const p = bootLesson({ now: "2026-12-08T10:00:00Z" });
  p.passAll();
  const saved = p.saved();
  p.clock("2026-12-09T10:00:00Z"); // the tab stayed open overnight
  p.lang("zh");                    // renderResult re-runs afterPass, and the review is due by now
  assert.deepStrictEqual(p.saved(), saved, "no question was answered, yet the saved review is now " + JSON.stringify(p.saved()));
});

test("every page on disk is in the sitemap and carries the stamped chrome", () => {
  const pages = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "chrome.js"), "utf8").match(/const PAGES = (\[[^\]]*\]);/)[1]);
  assert.ok(PUBLIC.length >= 2, PUBLIC.join());
  for (const f of PUBLIC) {
    const url = ORIGIN + "/" + f.split(path.sep).join("/").replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "");
    assert.ok(read("sitemap.xml").includes("<loc>" + url + "</loc>"), url + " is not in sitemap.xml");
    assert.ok(pages.includes("site/" + f), f + " is not in PAGES of tools/chrome.js, so nothing checks its header and footer");
  }
});
test("search engines may index every page", () => {
  assert.ok(!/^\s*Disallow:\s*\/\s*$/im.test(read("robots.txt")), "robots.txt blocks the whole site");
  for (const f of PUBLIC) assert.ok(!/<meta[^>]*name="(robots|googlebot)"[^>]*noindex/i.test(read(f)), f + " is noindex");
});
test("social preview images are files this site serves", () => {
  for (const f of PUBLIC) for (const attr of ['property="og:image"', 'name="twitter:image"']) {
    const m = read(f).match(new RegExp("<meta " + attr + ' content="([^"]+)"'));
    assert.ok(m, f + " has no " + attr);
    assert.ok(m[1].startsWith(ORIGIN + "/") && fs.existsSync(path.join(SITE, m[1].slice(ORIGIN.length))), f + ": " + m[1] + " does not exist");
  }
});
test("zero trackers: pages, scripts and styles load and send nothing off-site", () => {
  const files = [...PUBLIC, ...fs.readdirSync(SITE, { recursive: true }).map(String).filter((f) => /\.(js|css)$/.test(f))];
  for (const f of files) {
    // our copies of dawn-lang.js and dawn-offline.js show their own <script> tag in the header comment; their code is checked like the rest
    const text = /dawn-(lang|offline)\.js$/.test(f) ? read(f).replace(/\/\*[\s\S]*?\*\//g, "") : read(f);
    // <a href> to another site is fine; anything the browser fetches by itself is not
    for (const [tag] of text.matchAll(/<(?:script|img|iframe|video|audio|source|embed|object|form)\b[^>]*>/gi))
      assert.ok(!/(?:src|srcset|data|action|poster)="\s*(?:https?:)?\/\//i.test(tag), f + ": " + tag);
    for (const [tag] of text.matchAll(/<link\b[^>]*>/gi))
      if (!/rel="canonical"/.test(tag)) assert.ok(!/href="(?:https?:)?\/\//i.test(tag), f + ": " + tag);
    const call = text.match(/@import|url\(\s*["']?(?:https?:)?\/\/|\bfetch\s*\(|sendBeacon|XMLHttpRequest|new\s+(?:Image|WebSocket|EventSource)\b/);
    assert.ok(!call, f + " can reach another server: " + (call && call[0]));
  }
});
test("every page: phone viewport with zoom allowed, unique ids, and id references that resolve", () => {
  for (const f of PUBLIC) {
    const html = read(f), vp = (html.match(/<meta name="viewport" content="([^"]*)"/) || [])[1] || "";
    assert.ok(vp.includes("width=device-width"), f + " has no phone viewport");
    assert.ok(!/user-scalable\s*=\s*(no|0)|maximum-scale/i.test(vp), f + " blocks zoom");
    assert.match(html, /<html lang="en">/, f);
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.deepStrictEqual(ids.filter((x, i) => ids.indexOf(x) !== i), [], f + " repeats an id");
    const refs = [...html.matchAll(/(?:href="#|aria-(?:labelledby|describedby|controls)="|\sfor=")([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/));
    for (const r of refs) assert.ok(ids.includes(r), f + " points at #" + r + ", which does not exist");
  }
});
test("hook page: result and review start hidden, stay hideable, are announced; no-JS readers are told", () => {
  for (const id of ["result", "review"]) {
    const tag = (HOOK_HTML.match(new RegExp("<\\w+[^>]*\\sid=\"" + id + "\"[^>]*>")) || [""])[0];
    assert.match(tag, /\shidden[\s>]/, id + " shows as an empty box until JS runs");
    assert.match(tag, /role="status"/, id + " is not announced to screen readers");
    // an author `display` beats the browser's [hidden]{display:none}
    for (const [, body] of HOOK_HTML.matchAll(new RegExp("\\." + id + "\\s*\\{([^}]*)\\}", "g")))
      assert.ok(!/(^|;)\s*display\s*:/.test(body), "." + id + " sets display, so hidden no longer hides it");
  }
  assert.match(HOOK_HTML, /<div id="exercise"><noscript>[\s\S]*?JavaScript[\s\S]*?<\/noscript>/);
});
test("every CSS variable a page uses is defined on that page", () => {
  for (const f of PUBLIC) {
    const css = read(f) + read("chrome.css"), defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    for (const [, v] of css.matchAll(/var\((--[\w-]+)\)/g)) assert.ok(defined.has(v), f + " uses undefined " + v);
  }
});
test("copy tells the truth: ladder days and number of questions match the engine and the lesson", () => {
  const want = LADDER.map((d) => "+" + d).join(" ");
  const texts = { landing: I18N, lesson: hook.strings };
  let ladders = 0;
  for (const [where, s] of Object.entries(texts)) for (const l of ["en", "zh"]) for (const [k, v] of Object.entries(s[l])) {
    const days = v.match(/\+\d+/g);
    if (days) { ladders++; assert.strictEqual(days.join(" "), want, where + " " + l + "." + k); }
  }
  assert.strictEqual(ladders, 4, "ladder copy moved: expected landing `lesson` and lesson `scheduled`, each in EN and 繁中");
  const n = hook.items.length, en = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][n], zh = " 一二三四五六七八九十"[n];
  assert.ok(hook.strings.en.exSub.toLowerCase().startsWith(en + " "), "EN intro does not say " + en);
  assert.ok(hook.strings.zh.exSub.startsWith(zh + "個"), "繁中 intro does not say " + zh);
  assert.ok(I18N.en.lesson.includes(en + "-question") && I18N.zh.lesson.includes(zh + "題"), "landing promises another number of questions");
  assert.ok(HOOK_HTML.match(/<meta name="description" content="([^"]*)"/)[1].includes(en + "-question"), "meta description");
});
test("strings: only balanced <strong> markup, and 繁中 is really Chinese", () => {
  const sameInBoth = new Set(["hookPill", "choice_hook", "back", "score"]); // "Hook", the product name and bare numbers
  for (const s of [I18N, hook.strings]) {
    for (const l of ["en", "zh"]) for (const [k, v] of Object.entries(s[l]))
      assert.ok(!/[<>]/.test(v.replace(/<strong>[^<>]*<\/strong>/g, "")), l + "." + k + " has stray or unclosed markup");
    for (const [k, v] of Object.entries(s.zh)) if (!sameInBoth.has(k)) assert.match(v, /[\u4e00-\u9fff]/, "zh." + k + " is not translated");
  }
  for (const it of hook.items) for (const k of ["q", "why"]) assert.match(it.zh[k], /[\u4e00-\u9fff]/, it.id + " zh." + k);
});
test("CI: no step of either workflow may fail quietly, and both check production every day", () => {
  for (const [f, cmd] of [["deploy.yml", "node tests/live.check.js"], ["smoke.yml", "python3 .smoke/check-site.py"]]) {
    const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", f), "utf8").replace(/^\s*#.*$/gm, "");
    assert.ok(!/continue-on-error|\|\|\s*(true|:)/.test(yml), f + " swallows a failure");
    assert.match(yml, /^ {2}schedule:\n {4}- cron: '\d+ \d+ \* \* \*'$/m, f + " has no daily run");
    assert.ok(yml.includes(cmd), f + " no longer runs " + cmd);
  }
});

/* ---------- 8. the health gates themselves, and faults the 2026-12-29 seeding let through ---------- */
/* .smoke/check-site.py is the daily monitor of the landing. Raw HTML renderer, so the result does not depend on Chrome. */
function smoke(args, edit) {
  const dir = sandbox(".smoke", "site");
  if (edit) edit(path.join(dir, "site"));
  const r = spawnSync("python3", [path.join(dir, ".smoke", "check-site.py"), "--json", ...args], {
    encoding: "utf8", timeout: 60000, env: Object.assign({}, process.env, { CHECK_SITE_CHROME: "none" }) });
  assert.ok(!r.error && !r.signal, "python3 did not finish: " + (r.error || r.signal));
  const checks = r.stdout ? JSON.parse(r.stdout).targets.flatMap((t) => t.checks) : [];
  return { status: r.status, red: checks.filter((c) => !c.pass).map((c) => c.check).sort(), ran: checks.length, out: r.stdout + r.stderr };
}
const editFile = (f, fn) => (site) => {
  const p = path.join(site, f), was = fs.readFileSync(p, "utf8"), now = fn(was);
  assert.notStrictEqual(now, was, "the fault did not apply to " + f);
  fs.writeFileSync(p, now);
};
test("smoke monitor: green on this site, red on exactly the check each fault breaks", () => {
  const clean = smoke(["--no-live"]);
  assert.strictEqual(clean.status, 0, clean.out);
  assert.strictEqual(clean.ran, 7, clean.out);
  const png = (name) => (site) => fs.copyFileSync(path.join(site, "icon-512.png"), path.join(site, name));
  for (const [want, edit] of [
    ["goal", editFile("index.html", (h) => h.replace(/end goal/gi, "aim"))],
    ["roadmap", editFile("index.html", (h) => h.replace(/roadmap/gi, "plan"))],
    ["lang", editFile("index.html", (h) => h.replace(/<button type="button" data-lang="zh"[^>]*>繁中<\/button>/, ""))],
    ["og", editFile("index.html", (h) => h.replace(/<meta property="og:image" [^>]*>/, ""))],
    ["og", png("og.png")], // right name, wrong size
    ["assets", (site) => fs.rmSync(path.join(site, "chrome.css"))],
    ["text", editFile("index.html", (h) => h.replace(/<main>[\s\S]*<\/main>/, "<main>End goal. Roadmap.</main>"))],
  ]) {
    const r = smoke(["--no-live"], edit);
    assert.strictEqual(r.status, 1, want + ": exit " + r.status + "\n" + r.out);
    assert.deepStrictEqual(r.red, [want], r.out);
  }
});
test("smoke monitor: a landing it cannot load, on disk or live, is red (exit 2), not skipped", () => {
  const gone = smoke(["--no-live"], (site) => fs.rmSync(path.join(site, "index.html")));
  assert.strictEqual(gone.status, 2, gone.out);
  assert.deepStrictEqual(gone.red, ["load"], gone.out);
  const down = smoke(["--live", "http://127.0.0.1:1/"]); // nothing listens on port 1
  assert.strictEqual(down.status, 2, down.out);
  assert.deepStrictEqual(down.red, ["load"], down.out);
});
test("live check follows redirects, so a moved page is compared by its final content", () => {
  // the stub in liveCheck() cannot redirect, so read the option the real script passes to fetch
  const src = fs.readFileSync(path.join(__dirname, "live.check.js"), "utf8");
  assert.match(src, /redirect:\s*"follow"/);
});
knownBug("unknown paths answer 404: Cloudflare Pages needs site/404.html, else it serves the home page with 200", () => {
  assert.ok(fs.existsSync(path.join(SITE, "404.html")), "no site/404.html (fix parked on origin/dawn-404)");
});
test("runner: Try again is a plain button; every question is a fieldset named by its legend", () => {
  const p = bootLesson();
  p.missOne();
  assert.match(p.els.result.innerHTML, /<button type="button" class="btn retry">/);
  const items = p.els.exercise.innerHTML.match(/<fieldset class="item"[^>]*><legend>/g) || [];
  assert.strictEqual(items.length, hook.items.length, "a question lost its accessible name");
});
test("runner: clicking the language already in use keeps answers, result and saved review", () => {
  const p = bootLesson();
  p.passAll();
  const before = [p.els.exercise.innerHTML, p.els.result.innerHTML, JSON.stringify(p.saved())];
  p.lang("en");
  assert.deepStrictEqual([p.els.exercise.innerHTML, p.els.result.innerHTML, JSON.stringify(p.saved())], before);
});
test("hook page: right and wrong verdicts have different colours", () => {
  const rule = (c) => (HOOK_HTML.match(new RegExp("\\.why\\." + c + " strong\\{color:([^;}]+)")) || [])[1];
  assert.ok(rule("ok") && rule("no"), "a verdict has no colour rule");
  assert.notStrictEqual(rule("ok"), rule("no"));
});
test("hook page: every source link is https and cited in the JSON-LD, which says the lesson is free", () => {
  const ld = JSON.parse(HOOK_HTML.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.strictEqual(ld.isAccessibleForFree, true);
  assert.deepStrictEqual(HOOK_HTML.match(/(?:href|src)="http:[^"]*"/g), null);
  assert.ok(ld.citation.length >= 2, "citations missing");
  for (const c of ld.citation) assert.ok(HOOK_HTML.includes('<a href="' + c + '"'), c + " is cited but not linked");
});

console.log("\n" + (failed ? failed + " FAILED" : "all coverage tests ok") + (known ? " · " + known + " known bug(s)" : ""));
process.exit(failed ? 1 : 0);
