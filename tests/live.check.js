#!/usr/bin/env node
/* Dawn rule: deployed == in GitHub. Fetches every file under site/ from both live hostnames
 * and fails unless each one byte-matches this checkout.
 * Usage: node tests/live.check.js [origin ...]   (default: openai + openllm production) */
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const SITE = path.join(__dirname, "..", "site");
const args = process.argv.slice(2);
const ORIGINS = args.length ? args : ["https://openai.dawnstudio.app", "https://openllm.dawnstudio.app"];
const md5 = (b) => crypto.createHash("md5").update(b).digest("hex");
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);

(async () => {
  let failed = 0, checked = 0;
  for (const origin of ORIGINS) {
    for (const f of walk(SITE)) {
      let url = "/" + path.relative(SITE, f).split(path.sep).join("/");
      if (url.endsWith("/index.html")) url = url.slice(0, -"index.html".length);
      // Pages serves /x.html at /x; ask for the pretty path so a redirect is not a false mismatch
      else if (url.endsWith(".html")) url = url.slice(0, -".html".length);
      const res = await fetch(origin.replace(/\/$/, "") + url, { redirect: "follow", headers: { "cache-control": "no-cache" } });
      const got = md5(Buffer.from(await res.arrayBuffer())), want = md5(fs.readFileSync(f));
      checked++;
      if (res.status !== 200 || got !== want) {
        failed++;
        console.log(`FAIL ${origin}${url}  HTTP ${res.status}  live ${got} != repo ${want}`);
      }
    }
  }
  console.log(failed
    ? `${failed} of ${checked} live files differ from GitHub`
    : `live ok · ${checked} files match GitHub on ${ORIGINS.join(" + ")}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log("FAIL " + e.message); process.exit(1); });
