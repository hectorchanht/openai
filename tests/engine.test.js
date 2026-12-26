/* Coverage burn 2026-12-07: edge cases of the pure engine + the browser
 * runner (site/lesson.js runLesson) driven through a minimal fake DOM in a
 * node vm — no Chrome, no deps.
 * Run: node tests/engine.test.js   (exit 1 on any failure)
 *
 * knownBug(...) records behaviour that is believed wrong but is NOT fixed
 * here (tests only). It prints KNOWN-BUG and does not fail the run; when the
 * product code is fixed, the check starts passing and prints "fixed?". */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const SITE = path.join(__dirname, "..", "site");
const engine = require(path.join(SITE, "lesson.js"));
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

/* ---------------- pure engine edges ---------------- */
test("nextReview crosses month, year and leap day", () => {
  assert.strictEqual(engine.nextReview("2026-12-31", 0), "2027-01-01");
  assert.strictEqual(engine.nextReview("2028-02-28", 0), "2028-02-29");
  assert.strictEqual(engine.nextReview("2027-02-28", 0), "2027-03-01");
  assert.strictEqual(engine.nextReview("2026-12-20", 3), "2027-01-10");
});
test("nextReview ignores the time part of a full ISO timestamp", () => {
  assert.strictEqual(engine.nextReview("2026-11-30T23:59:59.999Z", 0), "2026-12-01");
});
test("nextReview rejects negative / past-end steps", () => {
  assert.strictEqual(engine.nextReview("2026-11-30", -1), null);
  assert.strictEqual(engine.nextReview("2026-11-30", engine.LADDER_DAYS.length), null);
});
test("isDue: no state / no due → false; due day itself → true; day before → false", () => {
  assert.strictEqual(engine.isDue(null, "2026-12-01"), false);
  assert.strictEqual(engine.isDue({ step: 0 }, "2026-12-01"), false);
  assert.strictEqual(engine.isDue({ due: "2026-12-01" }, "2026-12-01"), true);
  assert.strictEqual(engine.isDue({ due: "2026-12-01" }, "2026-11-30"), false);
  assert.strictEqual(engine.isDue({ due: "2026-12-01" }, "2026-12-01T00:00:00Z"), true);
});
test("afterPass: an overdue review climbs exactly one step, scheduled from today", () => {
  const st = engine.afterPass({ step: 0, passed: "2026-11-30", due: "2026-12-01" }, "2026-12-20");
  assert.deepStrictEqual(st, { step: 1, passed: "2026-12-20", due: "2026-12-23" });
});
test("afterPass does not mutate the state it is given", () => {
  const st = Object.freeze({ step: 1, passed: "2026-12-01", due: "2026-12-04" });
  const next = engine.afterPass(st, "2026-12-04"); // frozen: would throw in strict mode if mutated
  assert.notStrictEqual(next, st);
  assert.strictEqual(st.step, 1);
});
test("grade: unanswered items count as wrong; stray answers ignored", () => {
  const g = engine.grade(hook.items, { [hook.items[0].id]: hook.items[0].answer, bogus: "hook" });
  assert.deepStrictEqual(g, { right: 1, total: hook.items.length, passed: false });
});
knownBug("grade: a lesson with zero items must not count as passed", () => {
  assert.strictEqual(engine.grade([], {}).passed, false, "grade([], {}) reports passed:true (vacuous pass)");
});
knownBug("afterPass: practising a finished ladder keeps it finished", () => {
  const done = { step: 3, passed: "2027-01-01", due: null };
  const st = engine.afterPass(done, "2027-02-01");
  assert.deepStrictEqual(st, done, "finished ladder restarted at step " + st.step + ", due " + st.due);
});

/* ---------------- browser runner via fake DOM ---------------- */
const NOW = "2026-12-07T10:00:00Z";
function boot(opts = {}) {
  const ls = new Map(Object.entries(opts.storage || {}));
  const el = () => ({ innerHTML: "", textContent: "", hidden: false, scrollIntoView() {} });
  const els = { exercise: el(), result: el(), review: el() };
  let onClick = null;
  const now = opts.now || NOW;
  class FakeDate extends Date { constructor(...a) { a.length ? super(...a) : super(now); } }
  const localStorage = opts.brokenStorage
    ? { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("QuotaExceededError"); } }
    : { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)) };
  const document = {
    documentElement: { lang: "" },
    getElementById: (id) => els[id],
    querySelectorAll: () => [],
    addEventListener: (type, fn) => { if (type === "click") onClick = fn; },
  };
  const ctx = vm.createContext({ document, localStorage, Date: FakeDate, JSON, Object, String, isNaN });
  vm.runInContext(fs.readFileSync(path.join(SITE, "hook", "lesson-data.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(SITE, "lesson.js"), "utf8"), ctx);
  const L = opts.lesson || ctx.LESSON;
  assert.ok(L, "lesson-data.js did not expose LESSON on the global");
  assert.strictEqual(typeof ctx.runLesson, "function", "lesson.js did not expose runLesson in browser mode");
  ctx.runLesson(L);
  const button = (attrs, cls, itemId) => ({
    closest: (sel) => (sel === "button" ? button(attrs, cls, itemId) : sel === ".item" ? { getAttribute: () => itemId } : null),
    hasAttribute: (a) => a in attrs,
    getAttribute: (a) => attrs[a],
    classList: { contains: (c) => c === cls },
  });
  const ui = {
    L, els, ls,
    click: (b) => onClick({ target: b }),
    choose: (itemId, choice) => ui.click(button({ "data-choice": choice }, "choice", itemId)),
    answerAll: (wrongFirst) => L.items.forEach((it, i) =>
      ui.choose(it.id, i === 0 && wrongFirst ? L.choices.find((c) => c !== it.answer) : it.answer)),
    retry: () => ui.click(button({}, "retry")),
    lang: (l) => ui.click(button({ "data-lang": l }, "")),
    saved: () => JSON.parse(ls.get("openai-review-" + L.id) || "null"),
  };
  return ui;
}

test("runner: renders every item with every choice, nothing answered", () => {
  const ui = boot();
  const html = ui.els.exercise.innerHTML;
  assert.strictEqual((html.match(/<fieldset class="item"/g) || []).length, ui.L.items.length);
  assert.strictEqual((html.match(/class="btn choice"/g) || []).length, ui.L.items.length * ui.L.choices.length);
  assert.ok(!/ disabled/.test(html));
  assert.strictEqual(ui.els.result.hidden, true);
  assert.strictEqual(ui.els.review.hidden, true, "no saved state → no review line");
});
test("runner: an answered item locks; a second click cannot change the answer", () => {
  const ui = boot();
  const it = ui.L.items[0], wrong = ui.L.choices.find((c) => c !== it.answer);
  ui.choose(it.id, wrong);
  ui.choose(it.id, it.answer);
  assert.ok(/class="why no"/.test(ui.els.exercise.innerHTML), "first answer must stick");
  assert.ok(/ disabled/.test(ui.els.exercise.innerHTML));
});
test("runner: one miss → score + retry, nothing saved; retry clears answers", () => {
  const ui = boot();
  ui.answerAll(true);
  const n = ui.L.items.length;
  assert.ok(ui.els.result.innerHTML.includes((n - 1) + " / " + n), ui.els.result.innerHTML);
  assert.ok(ui.els.result.innerHTML.includes('class="btn retry"'));
  assert.strictEqual(ui.saved(), null);
  ui.retry();
  assert.strictEqual(ui.els.result.hidden, true);
  assert.ok(!/ disabled/.test(ui.els.exercise.innerHTML));
});
test("runner: full pass saves step 0 due tomorrow and says so", () => {
  const ui = boot();
  ui.answerAll(false);
  assert.deepStrictEqual(ui.saved(), { step: 0, passed: "2026-12-07", due: "2026-12-08" });
  assert.ok(ui.els.result.innerHTML.includes("2026-12-08"));
  assert.strictEqual(ui.els.review.hidden, false);
  assert.ok(ui.els.review.textContent.includes("2026-12-08"));
});
test("runner: due review on load shows the due line; passing it climbs one step", () => {
  const ui = boot({ storage: { "openai-review-hook": JSON.stringify({ step: 0, passed: "2026-12-06", due: "2026-12-07" }) } });
  assert.strictEqual(ui.els.review.textContent, hook.strings.en.reviewDue);
  ui.answerAll(false);
  assert.deepStrictEqual(ui.saved(), { step: 1, passed: "2026-12-07", due: "2026-12-10" });
});
test("runner: switching language after a pass does not climb the ladder again", () => {
  const ui = boot({ storage: { "openai-review-hook": JSON.stringify({ step: 0, passed: "2026-12-06", due: "2026-12-07" }) } });
  ui.answerAll(false);
  ui.lang("zh"); ui.lang("en");
  assert.strictEqual(ui.saved().step, 1);
});
knownBug("runner: switching language after finishing the ladder keeps it finished", () => {
  const ui = boot({ storage: { "openai-review-hook": JSON.stringify({ step: 3, passed: "2026-11-16", due: "2026-12-07" }) } });
  ui.answerAll(false);
  assert.strictEqual(ui.saved().due, null, "precondition: ladder finished");
  assert.ok(ui.els.result.innerHTML.includes(hook.strings.en.ladderDone));
  ui.lang("zh"); // renderResult re-runs afterPass on the finished state
  const st = ui.saved();
  assert.strictEqual(st.due, null, "a language switch restarted the ladder: step " + st.step + ", due " + st.due);
});
test("runner: saved language zh renders 繁中; unknown saved language falls back to en", () => {
  let ui = boot({ storage: { "openai-openllm-lang": "zh" } });
  assert.strictEqual(ui.els.exercise.innerHTML.includes(hook.items[0].zh.q), true);
  ui = boot({ storage: { "openai-openllm-lang": "fr" } });
  assert.strictEqual(ui.els.exercise.innerHTML.includes(hook.items[0].en.q), true);
});
test("runner: blocked localStorage (private mode) does not crash and still grades", () => {
  const ui = boot({ brokenStorage: true });
  ui.answerAll(false);
  assert.ok(ui.els.result.innerHTML.includes(ui.L.items.length + " / " + ui.L.items.length));
});
test("runner: lesson text is HTML-escaped in questions and explanations", () => {
  const bad = '<img src=x onerror="alert(1)">';
  const L = JSON.parse(JSON.stringify(hook));
  L.items = [{ id: "x1", answer: "hook", en: { q: bad, why: bad }, zh: { q: bad, why: bad } }];
  const ui = boot({ lesson: L });
  ui.choose("x1", "hook");
  assert.ok(!ui.els.exercise.innerHTML.includes("<img"), "raw <img> reached innerHTML");
  assert.ok(ui.els.exercise.innerHTML.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
});

console.log("\n" + (failed ? failed + " FAILED" : "all engine tests ok") + (known ? " · " + known + " known bug(s)" : ""));
process.exit(failed ? 1 : 0);
