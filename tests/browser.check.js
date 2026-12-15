#!/usr/bin/env node
/* Drives the lesson in real Chrome over CDP (no deps).
 * Usage: node tests/browser.check.js <baseURL>   e.g. http://127.0.0.1:8765 or https://openai.dawnstudio.app */
"use strict";
const { spawn } = require("child_process");
const os = require("os"), fs = require("fs"), path = require("path");
const BASE = (process.argv[2] || "http://127.0.0.1:8765").replace(/\/$/, "");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oa-chrome-"));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + dir, "--window-size=390,844", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let ws;
  for (let i = 0; i < 50 && !ws; i++) {
    try { const t = await (await fetch("http://127.0.0.1:" + port + "/json")).json(); ws = t.find((x) => x.type === "page").webSocketDebuggerUrl; } catch (e) { await sleep(200); }
  }
  const sock = new WebSocket(ws); let id = 0; const pend = {}; const errors = [];
  sock.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
  await new Promise((r) => (sock.onopen = r));
  const send = (method, params = {}) => new Promise((r) => { pend[++id] = r; sock.send(JSON.stringify({ id, method, params })); });
  const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result.result.value;
  await send("Runtime.enable");
  await send("Page.navigate", { url: BASE + "/hook/" }); await sleep(2500);
  const checks = [];
  const ok = (name, cond) => { checks.push([name, !!cond]); console.log((cond ? "ok   " : "FAIL ") + name); };
  ok("6 exercise items rendered", (await ev("document.querySelectorAll('#exercise .item').length")) === 6);
  // answer item 1 wrong on purpose, rest right
  await ev(`(() => { const L = window.LESSON; L.items.forEach((it, i) => {
      const pick = i === 0 ? (it.answer === 'hook' ? 'ask' : 'hook') : it.answer;
      document.querySelector('.item[data-id="' + it.id + '"] .choice[data-choice="' + pick + '"]').click(); }); })()`);
  ok("wrong answer shows explanation", (await ev("document.querySelectorAll('.why.no').length")) === 1);
  ok("result shows 5 / 6 and retry", /5 \/ 6/.test(await ev("document.getElementById('result').textContent")) && (await ev("!!document.querySelector('.retry')")));
  await ev("document.querySelector('.retry').click()");
  await ev(`window.LESSON.items.forEach(it => document.querySelector('.item[data-id="' + it.id + '"] .choice[data-choice="' + it.answer + '"]').click())`);
  ok("full pass schedules review", /Review due \d{4}-\d{2}-\d{2}/.test(await ev("document.getElementById('result').textContent")));
  ok("review saved on device", (await ev("JSON.parse(localStorage.getItem('openai-review-hook')).step")) === 0);
  await ev("document.querySelector('[data-lang=zh]').click()");
  ok("繁中 switch renders", (await ev("document.querySelector('h1').textContent")).includes("鈎子") && (await ev("document.documentElement.lang")) === "zh-Hant");
  await send("Page.reload"); await sleep(2000);
  ok("language + review persist after reload", (await ev("document.querySelector('h1').textContent")).includes("鈎子") && !(await ev("document.getElementById('review').hidden")));
  ok("no horizontal scroll at 390px", await ev("document.documentElement.scrollWidth <= window.innerWidth"));
  await ev("localStorage.clear()");
  await send("Page.navigate", { url: BASE + "/" }); await sleep(2000);
  ok("landing links to lesson", await ev("!!document.querySelector('a[href=\"/hook/\"]')"));
  // 320px (narrowest phone): shared chrome fits, nothing scrolls sideways. SHOTS=<dir> saves screenshots.
  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 640, deviceScaleFactor: 2, mobile: true });
  for (const route of ["/", "/hook/"]) {
    await send("Page.navigate", { url: BASE + route }); await sleep(2000);
    ok("320px " + route + ": no horizontal scroll", await ev("document.documentElement.scrollWidth <= 320"));
    ok("320px " + route + ": shared header — brand + lang switch inside the viewport", await ev(`(() => {
      const h = document.querySelector('header.utility'), s = h && h.querySelector('.lang-switch'), b = h && h.querySelector('.brand');
      return !!(s && b) && s.getBoundingClientRect().right <= 320 && b.getBoundingClientRect().left >= 0; })()`));
    ok("320px " + route + ": shared footer + chrome.css applied", await ev("getComputedStyle(document.querySelector('footer')).borderTopStyle === 'solid' && !!document.querySelector('footer .back-top')"));
    if (process.env.SHOTS) {
      const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      fs.writeFileSync(path.join(process.env.SHOTS, "w320" + route.replace(/\//g, "_") + "top.png"), Buffer.from(shot.result.data, "base64"));
      await ev("window.scrollTo(0, document.body.scrollHeight)"); await sleep(300);
      const end = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(process.env.SHOTS, "w320" + route.replace(/\//g, "_") + "end.png"), Buffer.from(end.result.data, "base64"));
    }
  }
  ok("no JS errors", errors.length === 0 || (console.log(errors), false));
  sock.close(); chrome.kill();
  const bad = checks.filter((c) => !c[1]).length;
  console.log(bad ? bad + " FAILED" : "browser ok");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
