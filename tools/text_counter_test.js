// Static + behaviour checks for the live "N / 500" Keyword counter.
// Reads index.html, or the HTML file given as the first argument (mutation run).
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const file = process.argv[2] || path.join(__dirname, "..", "index.html");
const html = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const go = fs.readFileSync(path.join(__dirname, "..", "main.go"), "utf8").replace(/\r\n/g, "\n");

let ran = 0, failed = 0;
function check(label, ok) {
  ran++;
  if (!ok) failed++;
  console.log((ok ? "PASS  " : "FAIL  ") + label);
}
const count = (re) => (html.match(re) || []).length;

// T1 markup
check("T1 input has maxlength=\"500\"", /<input type="text" id="queryInput" maxlength="500"/.test(html));
check("T1 one counter div right after the input", count(/id="queryInput"[^>]*\/>\n\s*<div class="text-counter" id="queryCounter" aria-live="polite"><\/div>/g) === 1);
check("T1 no other maxlength in the page", count(/maxlength=/g) === 1);

// T2 CSS
const css = html.slice(html.indexOf("<style"), html.indexOf("</style>")).replace(/\s+/g, " ");
check("T2 grey base colour", /\.text-counter\.text-counter \{[^}]*color: #a6a6a6/.test(css));
check("T2 amber warn colour", /\.text-counter\.is-warn \{ color: #fbbf24; \}/.test(css));
check("T2 red over colour", /\.text-counter\.is-over \{ color: #ff8080; \}/.test(css));
check("T2 no inline style on the counter", !/id="queryCounter"[^>]*style=/.test(html));

// T3 limits agree with the server
const goMax = /const maxQueryRunes = (\d+)/.exec(go);
const jsMax = /const TEXT_MAX = (\d+), TEXT_WARN = (\d+);/.exec(html);
check("T3 Go maxQueryRunes is 500", !!goMax && goMax[1] === "500");
check("T3 TEXT_MAX is 500 and TEXT_WARN is 450", !!jsMax && jsMax[1] === "500" && jsMax[2] === "450");
check("T3 JS TEXT_MAX equals Go maxQueryRunes", !!jsMax && !!goMax && jsMax[1] === goMax[1]);
check("T3 Go error text says 500 like the page", /query is too long \(max %d characters\)/.test(go));

// T4 behaviour of updateTextCounter in a tiny fake DOM
const m = /const TEXT_MAX = [^]*?function updateTextCounter\(\) \{[^]*?\n    \}\n/.exec(html);
check("T4 updateTextCounter found", !!m);
if (m) {
  const cls = new Set();
  const input = { value: "" };
  const counter = { textContent: "", classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } };
  const sandbox = { document: { getElementById: (id) => (id === "queryInput" ? input : id === "queryCounter" ? counter : null) } };
  vm.createContext(sandbox);
  vm.runInContext(m[0] + "\nthis.update = updateTextCounter;", sandbox);
  const probe = (v) => { input.value = v; sandbox.update(); return counter; };
  let c = probe("");
  check("T4 empty -> '0 / 500', grey", c.textContent === "0 / 500" && !cls.has("is-warn") && !cls.has("is-over"));
  c = probe("a".repeat(449));
  check("T4 449 -> grey", c.textContent === "449 / 500" && !cls.has("is-warn"));
  c = probe("a".repeat(450));
  check("T4 450 -> amber", c.textContent === "450 / 500" && cls.has("is-warn") && !cls.has("is-over"));
  c = probe("a".repeat(500));
  check("T4 500 -> amber, not red", cls.has("is-warn") && !cls.has("is-over"));
  c = probe("a".repeat(501));
  check("T4 501 -> red", c.textContent === "501 / 500" && cls.has("is-over"));
  c = probe("a".repeat(100));
  check("T4 back to 100 clears amber and red", !cls.has("is-warn") && !cls.has("is-over"));
  c = probe("😀".repeat(300));
  check("T4 emoji counted as characters (300, not 600)", c.textContent === "300 / 500");
}

// T5 wiring: the block sits after toggleAbs and before the delegated block, so
// the older tests that slice index.html never run it in their fake DOM.
check("T5 input listener for queryInput", /document\.addEventListener\('input', e => \{\n\s*if \(e\.target && e\.target\.id === 'queryInput'\) updateTextCounter\(\);/.test(html));
check("T5 click refresh (chips set the box from code)", /document\.addEventListener\('click', \(\) => \{ setTimeout\(updateTextCounter, 0\); \}\);/.test(html));
check("T5 initial refresh", /\n    updateTextCounter\(\);\n\n    \/\/ ── Delegated data-action listeners/.test(html));
const iT = html.indexOf("function toggleAbs(btn)"), iC = html.indexOf("function updateTextCounter()"), iD = html.indexOf("// ── Delegated data-action listeners");
check("T5 block placed between toggleAbs and the delegated listeners", iT > 0 && iC > iT && iD > iC);
check("T5 prefill is untouched (no counter call inside it)", !/function prefill\([^)]*\) \{[^}]*updateTextCounter/.test(html));

console.log("\n" + (ran - failed) + "/" + ran + " passed");
process.exit(failed ? 1 : 0);
