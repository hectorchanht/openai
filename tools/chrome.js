#!/usr/bin/env node
// Stamp the shared chrome (chrome/header.html + chrome/footer.html) into every page (design-lint T2, conv-409).
//   node tools/chrome.js          re-stamp every page in PAGES
//   node tools/chrome.js --check  exit 1 if any page's header/footer differs from the fragments
// Static hosting has no includes, so pages carry stamped copies; this script is the only way they change.
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PAGES = ["site/index.html", "site/hook/index.html"];
const PARTS = [
  { name: "header", re: /<header class="utility">[\s\S]*?<\/header>/ },
  { name: "footer", re: /<footer>[\s\S]*?<\/footer>/ },
];
const norm = (s) => s.replace(/>\s+</g, "><").replace(/\s+/g, " ").trim();
const frag = (n) => fs.readFileSync(path.join(ROOT, "chrome", n + ".html"), "utf8").trim();

const check = process.argv.includes("--check");
let drift = 0;
for (const rel of PAGES) {
  const file = path.join(ROOT, rel);
  let html = fs.readFileSync(file, "utf8");
  for (const p of PARTS) {
    const m = html.match(p.re), want = frag(p.name);
    if (!m) { drift++; console.log("MISSING " + p.name + " in " + rel); continue; }
    if ((html.match(new RegExp(p.re.source, "g")) || []).length > 1) { drift++; console.log("DUPLICATE " + p.name + " in " + rel); }
    if (norm(m[0]) === norm(want)) continue;
    if (check) { drift++; console.log("DRIFT " + p.name + " in " + rel); }
    else html = html.replace(p.re, () => want);
  }
  if (!check) { fs.writeFileSync(file, html); console.log("stamped " + rel); }
}
if (check) console.log(drift ? "chrome DRIFT — edit chrome/*.html, then run node tools/chrome.js" : "chrome OK");
process.exit(drift ? 1 : 0);
