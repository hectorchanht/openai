/* OpenAI / OpenLLM — lesson runner (classic script, no build step, no deps).
 *
 * One lesson = concept named + picture + world source + Dawn specimen +
 * a "recognise it" exercise, then spaced retrieval on the Dawn ladder
 * (+1d / +3d / +7d / +21d). The ladder constants mirror the OpenLanguage ×
 * OpenAcademy one-engine spec; when that shared core ships as code, this file
 * becomes a thin adapter over it (one function, one path).
 *
 * Pure functions are exported for node tests (tests/seams.test.js); the DOM
 * part only runs in a browser.
 */
(function (root) {
  "use strict";

  var LADDER_DAYS = [1, 3, 7, 21];
  var DAY_MS = 86400000;

  /* Pure: given the step just passed (0-based) and when, return the next due
   * date (ISO yyyy-mm-dd) or null when the ladder is finished. */
  function nextReview(passedISO, step) {
    if (step < 0 || step >= LADDER_DAYS.length) return null;
    var t = Date.parse(passedISO.slice(0, 10) + "T00:00:00Z");
    if (isNaN(t)) return null;
    return new Date(t + LADDER_DAYS[step] * DAY_MS).toISOString().slice(0, 10);
  }

  /* Pure: is a saved review state due on `todayISO`? */
  function isDue(state, todayISO) {
    if (!state || !state.due) return false;
    return todayISO.slice(0, 10) >= state.due;
  }

  /* Pure: score answers {id: choice} against the lesson's items. */
  function grade(items, answers) {
    var right = 0;
    for (var i = 0; i < items.length; i++) {
      if (answers[items[i].id] === items[i].answer) right++;
    }
    return { right: right, total: items.length, passed: right === items.length };
  }

  /* Pure: after a full pass, advance the review state. A pass while not due
   * (practice) does not climb the ladder. */
  function afterPass(state, todayISO) {
    var today = todayISO.slice(0, 10);
    if (!state || !state.due) return { step: 0, passed: today, due: nextReview(today, 0) };
    if (!isDue(state, today)) return state;
    var step = state.step + 1;
    return { step: step, passed: today, due: nextReview(today, step) };
  }

  var api = { LADDER_DAYS: LADDER_DAYS, nextReview: nextReview, isDue: isDue, grade: grade, afterPass: afterPass };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  root.OpenLesson = api;

  /* ---------------- browser runner ---------------- */
  var LANG_KEY = "openai-openllm-lang";

  function store(key, val) {
    try {
      if (val === undefined) return JSON.parse(localStorage.getItem(key) || "null");
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { return null; }
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  }

  function fill(tpl, params) {
    return tpl.replace(/\{(\w+)\}/g, function (_, k) { return params[k] != null ? params[k] : ""; });
  }

  root.runLesson = function (L) {
    var lang = "en";
    try { lang = localStorage.getItem(LANG_KEY) || "en"; } catch (e) {}
    if (lang !== "zh") lang = "en";
    var reviewKey = "openai-review-" + L.id;
    var answers = {};
    var exercise = document.getElementById("exercise");
    var result = document.getElementById("result");
    var review = document.getElementById("review");

    function s(k) { return L.strings[lang][k]; }
    function today() { return new Date().toISOString().slice(0, 10); }

    function renderReview() {
      var st = store(reviewKey);
      if (!st || !st.due) { review.hidden = true; return; }
      review.hidden = false;
      review.textContent = isDue(st, today())
        ? s("reviewDue")
        : fill(s("reviewNext"), { date: st.due, step: st.step + 1, total: LADDER_DAYS.length });
    }

    function renderExercise() {
      var html = "";
      for (var i = 0; i < L.items.length; i++) {
        var it = L.items[i];
        var chosen = answers[it.id];
        html += '<fieldset class="item" data-id="' + it.id + '">' +
          '<legend><span class="num">' + (i + 1) + '</span> ' + esc(it[lang].q) + "</legend>" +
          '<div class="choices">';
        for (var c = 0; c < L.choices.length; c++) {
          var ch = L.choices[c];
          html += '<button type="button" class="btn choice" data-choice="' + ch + '" aria-pressed="' + (chosen === ch) + '"' +
            (chosen ? " disabled" : "") + ">" + esc(s("choice_" + ch)) + "</button>";
        }
        html += "</div>";
        if (chosen) {
          var ok = chosen === it.answer;
          html += '<p class="why ' + (ok ? "ok" : "no") + '"><strong>' + esc(ok ? s("right") : s("wrong")) + "</strong> " + esc(it[lang].why) + "</p>";
        }
        html += "</fieldset>";
      }
      exercise.innerHTML = html;
    }

    function renderResult() {
      var g = grade(L.items, answers);
      if (Object.keys(answers).length < L.items.length) { result.hidden = true; return; }
      result.hidden = false;
      if (g.passed) {
        var st = afterPass(store(reviewKey), today());
        store(reviewKey, st);
        result.innerHTML = "<p><strong>" + esc(fill(s("score"), g)) + "</strong> " + esc(s("passed")) + "</p>" +
          (st.due ? "<p>" + esc(fill(s("scheduled"), { date: st.due })) + "</p>" : "<p>" + esc(s("ladderDone")) + "</p>");
      } else {
        result.innerHTML = "<p><strong>" + esc(fill(s("score"), g)) + "</strong> " + esc(s("retry")) + "</p>" +
          '<button type="button" class="btn retry">' + esc(s("retryBtn")) + "</button>";
      }
      renderReview();
    }

    function applyLang() {
      document.documentElement.lang = lang === "zh" ? "zh-Hant" : "en";
      var btns = document.querySelectorAll(".lang-switch button");
      for (var j = 0; j < btns.length; j++) btns[j].setAttribute("aria-pressed", btns[j].getAttribute("data-lang") === lang ? "true" : "false");
      var els = document.querySelectorAll("[data-i18n]");
      for (var i = 0; i < els.length; i++) {
        var v = L.strings[lang][els[i].getAttribute("data-i18n")];
        if (v) els[i].innerHTML = v;
      }
      renderExercise(); renderResult(); renderReview();
    }

    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-lang")) {
        lang = b.getAttribute("data-lang");
        try { localStorage.setItem(LANG_KEY, lang); } catch (err) {}
        applyLang();
      } else if (b.classList.contains("choice")) {
        var id = b.closest(".item").getAttribute("data-id");
        if (answers[id]) return;
        answers[id] = b.getAttribute("data-choice");
        renderExercise(); renderResult();
      } else if (b.classList.contains("retry")) {
        answers = {};
        renderExercise(); renderResult();
        exercise.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });

    applyLang();
  };
})(this);
