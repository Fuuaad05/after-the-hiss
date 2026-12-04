// Milestone 4 layout, contrast, keyboard focus, reduced motion and favicon (dev + production URLs).
// Tracked copy of a development check. Run (with the dev servers, or BASE_URL pointing at a running service):
//   node tests/e2e/ui-layout-a11y.mjs
// Outputs go to tests/e2e/out/ (git-ignored). Fixtures: python tests/e2e/make_upload_fixtures.py
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";

const CHROME = process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const DEV = process.env.BASE_URL ?? "http://127.0.0.1:5173/";
const PROD = process.env.PROD_URL ?? process.env.BASE_URL ?? "http://127.0.0.1:8000/";
const ROOT = decodeURIComponent(new globalThis.URL("../..", import.meta.url).pathname).replace(/^\/(\w:)/, "$1").replace(/\/$/, "");
const OUT = `${ROOT}/tests/e2e/out/shots4`;
mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=9340", "--no-first-run",
  `--user-data-dir=${ROOT}/tests/e2e/out/chrome-profile-m4`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 60; i++) { try { targets = await (await fetch("http://127.0.0.1:9340/json")).json(); if (targets.length) break; } catch {} await sleep(250); }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const pageErrors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  else if (d.method === "Runtime.exceptionThrown") pageErrors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300));
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return "EXC:" + JSON.stringify(r.result.exceptionDetails).slice(0, 300); return r.result?.result?.value; };
const shot = async (name, full = false) => {
  let clip;
  if (full) { const m = await send("Page.getLayoutMetrics"); clip = { x: 0, y: 0, width: m.result.cssContentSize.width, height: m.result.cssContentSize.height, scale: 1 }; }
  const r = await send("Page.captureScreenshot", { format: "png", ...(clip ? { clip, captureBeyondViewport: true } : {}) });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, "base64"));
};
const view = (w, h, mobile) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
const key = async (k, code, vk, shift = false) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: shift ? 8 : 0 }); };
const waitFor = async (expr, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(100); } return false; };
const clickText = async (tag, text) => { const p = await ev(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(tag)})].find(b=>b.textContent.trim().startsWith(${JSON.stringify(text)}));if(!e)return null;e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); if (!p) return false; await mouse("mouseMoved", ...p); await mouse("mousePressed", ...p); await mouse("mouseReleased", ...p); return true; };
const setText = (sel, v) => ev(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;set.call(el,${JSON.stringify(v)});el.dispatchEvent(new Event("input",{bubbles:true}));return el.value})()`);
const txt = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent?.trim() ?? ""`);

const checks = [];
const check = (name, pass, detail = "") => checks.push({ name, pass: !!pass, detail: String(detail) });
const notes = {};

// ---------- in-page helpers ----------
const HELPERS = `
window.__lum = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(",").map(Number);
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return { L: 0.2126 * lin(p[0]) + 0.7152 * lin(p[1]) + 0.0722 * lin(p[2]), a: p.length > 3 ? p[3] : 1, rgb: p.slice(0, 3) }; };
window.__bg = (el) => { // nearest opaque background, compositing translucent layers over it
  const stack = []; for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; const l = __lum(c); if (l && l.a > 0) { stack.push(l); if (l.a >= 1) break; } }
  let rgb = [17, 19, 16]; for (let i = stack.length - 1; i >= 0; i--) { const s = stack[i]; rgb = rgb.map((v, k) => s.rgb[k] * s.a + v * (1 - s.a)); }
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return { L: 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]), rgb: rgb.map(Math.round) }; };
window.__ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
window.__label = (e) => (e.id ? "#" + e.id : e.tagName.toLowerCase() + (e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\\s+/).join(".") : "")) + " '" + (e.textContent || e.value || "").trim().slice(0, 40) + "'";
window.__contrast = () => {
  const rows = [];
  const visible = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !e.closest(".sr-only") && !e.closest("details:not([open]) > :not(summary)"); };
  const els = [...document.querySelectorAll("body *")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && visible(e));
  for (const inp of document.querySelectorAll("input[type=text],input[type=number]")) if (visible(inp) && inp.value) els.push(inp);
  for (const e of els) {
    const s = getComputedStyle(e); const fg = __lum(s.color); if (!fg) continue; const bg = __bg(e);
    const size = parseFloat(s.fontSize); const bold = parseInt(s.fontWeight) >= 700; const large = size >= 24 || (size >= 18.66 && bold);
    const disabled = !!e.closest("button:disabled, .sel.off") || (e.matches("input") && e.disabled) || !!e.closest("label")?.querySelector("input:disabled") && e.closest(".sel");
    const ratio = __ratio(fg.L, bg.L); rows.push({ el: __label(e), ratio: +ratio.toFixed(2), need: large ? 3 : 4.5, size, disabled: !!disabled, fg: s.color, bg: "rgb(" + bg.rgb.join(",") + ")" });
  }
  return rows;
};
window.__nonText = () => { // borders that identify enabled controls, against what surrounds them (WCAG 1.4.11, 3:1)
  const out = [];
  for (const e of document.querySelectorAll("button:not(:disabled):not(.link), input[type=text]:not(:disabled), input[type=number]:not(:disabled), .selector")) {
    const r = e.getBoundingClientRect(); if (!r.width) continue; const s = getComputedStyle(e); const b = __lum(s.borderTopColor); const around = __bg(e.parentElement); const fill = __bg(e);
    const vsAround = __ratio(b.L, around.L); const fillVsAround = __ratio(fill.L, around.L);
    out.push({ el: __label(e), border: +vsAround.toFixed(2), fill: +fillVsAround.toFixed(2), ok: vsAround >= 3 || fillVsAround >= 3 });
  }
  return out;
};
true;`;

const audit = async (state) => {
  await ev(HELPERS);
  const rows = await ev("__contrast()");
  const fails = rows.filter((r) => !r.disabled && r.ratio < r.need);
  const minEnabled = rows.filter((r) => !r.disabled).reduce((m, r) => Math.min(m, r.ratio), 99);
  const disabledMin = rows.filter((r) => r.disabled).reduce((m, r) => Math.min(m, r.ratio), 99);
  const nt = await ev("__nonText()");
  const ntFails = nt.filter((x) => !x.ok);
  notes[`contrast_${state}`] = { textElements: rows.length, minEnabledRatio: +minEnabled.toFixed(2), minDisabledRatio: disabledMin === 99 ? null : +disabledMin.toFixed(2), failures: fails, nonTextFailures: ntFails };
  check(`text contrast passes AA in state '${state}' (${rows.length} elements, min ${minEnabled.toFixed(2)}:1)`, fails.length === 0, JSON.stringify(fails.slice(0, 6)));
  check(`control boundaries reach 3:1 in state '${state}'`, ntFails.length === 0, JSON.stringify(ntFails.slice(0, 6)));
  return rows;
};

const layout = async (name, w, h, mobile) => {
  await view(w, h, mobile); await sleep(450); await ev("window.scrollTo(0,0)"); await sleep(150);
  const m = await ev(`(()=>{
    const q=(s)=>{const e=document.querySelector(s); if(!e) return null; const r=e.getBoundingClientRect(); return {top:Math.round(r.top), bottom:Math.round(r.bottom), left:Math.round(r.left), right:Math.round(r.right)}};
    const apply=[...document.querySelectorAll("button")].find(b=>b.textContent.trim().startsWith("Apply")||b.textContent.trim().startsWith("Applying"));
    const ar=apply.getBoundingClientRect();
    // overlap between sibling blocks of the grid
    const blocks=[...document.querySelectorAll(".grid > *")].map(e=>({n:e.className.split(" ").pop(), r:e.getBoundingClientRect()}));
    const overlaps=[]; for(let i=0;i<blocks.length;i++) for(let j=i+1;j<blocks.length;j++){const a=blocks[i].r,b=blocks[j].r; if(a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1) overlaps.push(blocks[i].n+"/"+blocks[j].n)}
    // anything sticking out of its panel
    const spill=[]; for(const p of document.querySelectorAll(".grid > *")){const pr=p.getBoundingClientRect(); for(const c of p.querySelectorAll("*")){const r=c.getBoundingClientRect(); if(r.width&&(r.right>pr.right+1||r.left<pr.left-1)) {spill.push(p.className.split(" ").pop()+": "+__label(c)); break;}}}
    const fixedOrSticky=[...document.querySelectorAll("body *")].filter(e=>["fixed","sticky"].includes(getComputedStyle(e).position)).length;
    return {vh:innerHeight, scrollW:document.documentElement.scrollWidth, clientW:document.documentElement.clientWidth,
      header:q(".path")?.bottom, waveform:q(".waveform"), selector:q(".selector"), play:q(".play"), seek:q(".seek input"), dial:q(".dial-face"), ledger:q(".dial-ledger"), slider:q("#reduction-range"),
      apply:{top:Math.round(ar.top), bottom:Math.round(ar.bottom)}, overlaps, spill, fixedOrSticky,
      minFont: Math.min(...[...document.querySelectorAll("body *")].filter(e=>[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&e.getBoundingClientRect().width&&!e.closest(".sr-only")).map(e=>parseFloat(getComputedStyle(e).fontSize)))}
  })()`);
  if (typeof m === "string") { check(`layout ${name} measured`, false, m); return; }
  notes[`layout_${name}`] = m;
  check(`no horizontal overflow at ${name}`, m.scrollW <= m.clientW, `${m.scrollW} vs ${m.clientW}`);
  check(`no overlapping blocks at ${name}`, m.overlaps.length === 0, m.overlaps.join(", "));
  check(`nothing spills out of its panel at ${name}`, m.spill.length === 0, m.spill.join(" | "));
  check(`no fixed or sticky overlays at ${name}`, m.fixedOrSticky === 0, m.fixedOrSticky);
  check(`smallest text at ${name} is at least 11px`, m.minFont >= 11, m.minFont);
  await shot(`${name}-top`);
  await shot(`${name}-full`, true);
  return m;
};

await send("Runtime.enable"); await send("Page.enable"); await send("DOM.enable");
await send("Emulation.setTouchEmulationEnabled", { enabled: true });

// ===== Favicon in development =====
await view(1366, 768, false);
await send("Page.navigate", { url: DEV }); await sleep(1800);
const fav = async () => ev(`(async()=>{const l=document.querySelector('link[rel="icon"]'); if(!l) return "no link"; const r=await fetch(l.href); const t=r.headers.get("content-type"); const img=new Image(); img.src=l.href; await img.decode(); return r.status+" "+t+" "+img.naturalWidth+"x"+img.naturalHeight+" "+l.getAttribute("href")})()`);
const devFav = await fav();
check("favicon link resolves and decodes in development", /^200 image\/svg\+xml 64x64 \/favicon\.svg$/.test(devFav), devFav);

// ===== Idle =====
await audit("idle");
check("history disclosure starts collapsed", (await ev(`document.querySelector(".link").getAttribute("aria-expanded")`)) === "false" && !(await ev(`!!document.querySelector("#lineage")`)));
check("help disclosures start collapsed", await ev(`[...document.querySelectorAll("details.help")].every(d=>!d.open)`));
check("upload privacy line visible at idle", await ev(`(()=>{const e=document.querySelector(".privacy"); const r=e.getBoundingClientRect(); return r.width>0 && r.bottom<=innerHeight && e.textContent.includes("not kept")})()`));
check("essential copy present", await ev(`["AFTER THE HISS","Browser dehisser","Some voices deserve another listen.","Load a demo tape","Open a WAV file","Choose a moment with noise and no speech.","Capture noise profile","Reduction","Apply settings","Original","Restored","Ghost","Download restored WAV"].every(s=>document.body.innerText.includes(s)||document.body.textContent.includes(s))`));
check("no 'Server reply' wording anywhere", !(await ev(`document.body.textContent.includes("Server reply")`)));
await shot("1366x768-idle");

// ===== Loaded, captured, result current =====
await clickText("button", "Load a demo tape");
await waitFor(`document.querySelector(".strip-name")?.textContent==="demo-tape.wav"`);
await clickText("button", "Capture noise profile");
await setText("#reduction-number", "90");
check("before any result the ledger says Proposed 90 / none yet", (await ev(`document.querySelector(".dial-ledger").textContent`)).replace(/\s+/g, " ").includes("Proposed90Last applied–none yet") || (await ev(`(()=>{const c=document.querySelectorAll(".ledger-cell");return c[0].textContent.includes("90")&&c[1].textContent.includes("none yet")})()`)), await txt(".dial-ledger"));
await clickText("button", "Apply settings");
check("result arrives", await waitFor(`document.querySelector(".result-status")?.textContent.includes("current")`, 20000), await txt(".result-card"));
check("ledger shows proposed 90 and last applied 90 in use", await ev(`(()=>{const c=document.querySelectorAll(".ledger-cell");return c[0].textContent.includes("90")&&c[1].textContent.includes("90")&&c[1].textContent.includes("in use")})()`), await txt(".dial-ledger"));
check("result describes the output file, from its own header", (await txt(".result-card")).includes("16-bit WAV, 16 kHz, mono, 00:07.86"), await txt(".result-card"));
check("result confirms same format and length as the original", (await txt(".result-card")).includes("Same format and length as the original (125,680 frames)"), await txt(".result-card"));
await audit("result-current");

// ===== Layouts with a result loaded =====
const L1366 = await layout("1366x768", 1366, 768, false);
if (L1366) {
  const vh = L1366.vh;
  check("1366x768: waveform fully visible without scrolling", L1366.waveform.bottom <= vh, JSON.stringify(L1366.waveform));
  check("1366x768: monitor selector visible", L1366.selector.bottom <= vh, JSON.stringify(L1366.selector));
  check("1366x768: play button and seek bar visible", L1366.play.bottom <= vh && L1366.seek.bottom <= vh, JSON.stringify([L1366.play, L1366.seek]));
  check("1366x768: Reduction dial face visible", L1366.dial.bottom <= vh, JSON.stringify(L1366.dial));
  check("1366x768: proposed/applied ledger and slider visible", L1366.ledger.bottom <= vh && L1366.slider.bottom <= vh, JSON.stringify([L1366.ledger, L1366.slider]));
  notes.apply1366 = L1366.apply;
}
const L1440 = await layout("1440x900", 1440, 900, false);
if (L1440) check("1440x900: Apply settings visible too", L1440.apply.bottom <= L1440.vh, JSON.stringify(L1440.apply));
await layout("1280x720", 1280, 720, false);
await layout("1024x768", 1024, 768, false);
await layout("768x1024", 768, 1024, false);
await layout("390x844", 390, 844, true);
await layout("320x640", 320, 640, true);

// ===== Outdated (Reduction changed), at 1366 =====
await view(1366, 768, false); await sleep(300);
await setText("#reduction-number", "60"); await sleep(150);
check("changing the dial marks the last result out of date with a reason", (await txt(".result-status")).includes("out of date") && (await txt(".result-status")).includes("Reduction changed"), await txt(".result-status"));
check("ledger separates proposed 60 from last applied 90 (out of date)", await ev(`(()=>{const c=document.querySelectorAll(".ledger-cell");return c[0].textContent.includes("60")&&c[1].textContent.includes("90")&&c[1].textContent.includes("out of date")})()`), await txt(".dial-ledger"));
check("apply hint states what Apply will replace", (await txt("#apply-hint")).includes("Reduction 90") && (await txt("#apply-hint")).includes("Reduction 60"), await txt("#apply-hint"));
check("export still blocked when out of date", await ev(`[...document.querySelectorAll("button")].find(b=>b.textContent.trim().startsWith("Download")).disabled`) && (await txt("#export-note")).startsWith("Blocked"), await txt("#export-note"));
check("monitor note gives the reason", (await txt(".mon-head .note")).includes("Reduction changed"), await txt(".mon-head .note"));
await audit("result-outdated");
await ev("window.scrollTo(0,0)"); await shot("1366x768-outdated");
// noise profile changed instead
await setText("#reduction-number", "90"); await setText(".noise-row label:nth-child(1) input", "0.2"); await sleep(100);
await clickText("button", "Capture noise profile"); await sleep(100);
check("changing the noise profile gives that reason instead", (await txt(".result-status")).includes("noise profile changed"), await txt(".result-status"));

// ===== Help disclosures and error =====
await ev(`document.querySelectorAll("details.help").forEach(d=>d.open=true); document.querySelector(".link").click(); true`); await sleep(200);
check("help disclosures open and show their text", await ev(`[...document.querySelectorAll("details.help")].every(d=>d.open && d.querySelector("ul").getBoundingClientRect().height>20)`));
check("history disclosure opens on request", await ev(`!!document.querySelector("#lineage")`));
await setText(".noise-row label:nth-child(2) input", "0.25"); await sleep(100);
check("invalid interval error visible", (await txt("#noise-msg")).length > 0 && (await ev(`document.querySelector(".noise-row input").getAttribute("aria-invalid")`)) === "true", await txt("#noise-msg"));
await audit("help-open-and-error");
await layout("1366x768-help-open", 1366, 768, false);
await layout("390x844-help-open", 390, 844, true);
await layout("320x640-help-open", 320, 640, true);
await view(1366, 768, false);
await ev(`document.querySelectorAll("details.help").forEach(d=>d.open=false); document.querySelector(".link").click(); true`);
await setText(".noise-row label:nth-child(1) input", "0.100"); await setText(".noise-row label:nth-child(2) input", "1.400");

// ===== Keyboard: tab order and visible focus =====
await send("Emulation.setTouchEmulationEnabled", { enabled: false });
await ev(HELPERS);
await ev("window.scrollTo(0,0); true");
// Start the walk at the first control in the page (the history link) so the order is complete.
const firstPos = await ev(`(()=>{const e=document.querySelector(".link");const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
await setText(".noise-row label:nth-child(1) input", "0.100"); await setText(".noise-row label:nth-child(2) input", "1.400");
await clickText("button", "Capture noise profile"); await setText("#reduction-number", "60"); await sleep(100); // Apply enabled, so it is focusable
await ev(`document.querySelector(".link").focus(); true`);
await key("Tab", "Tab", 9); await key("Tab", "Tab", 9, true); await sleep(40); // reach the first stop by keyboard so :focus-visible applies
const visited = [];
for (let i = 0; i < 40; i++) {
  if (i > 0) { await key("Tab", "Tab", 9); await sleep(40); }
  const f = await ev(`(()=>{const e=document.activeElement; if(!e||e===document.body) return null; const s=getComputedStyle(e); const sel=e.closest(".sel");
    const ringEl = sel || e; const rs = getComputedStyle(ringEl, sel ? null : null);
    const style = sel ? getComputedStyle(sel) : s;
    const ow = parseFloat(style.outlineWidth)||0; const visibleRing = style.outlineStyle!=="none" && ow>=2;
    const ringColor = __lum(style.outlineColor); const behind = sel ? __bg(sel) : __bg(e.parentElement);
    return {el:__label(e), ring: visibleRing, width: ow, ringContrast: ringColor? +__ratio(ringColor.L, behind.L).toFixed(2):null}})()`);
  if (!f) break;
  if (visited.length && visited[0].el === f.el) break;
  visited.push(f);
}
notes.tabOrder = visited.map((v) => `${v.el} ring=${v.ring} ${v.width}px ${v.ringContrast}:1`);
check(`every tab stop shows a focus ring of at least 2px (${visited.length} stops)`, visited.length > 10 && visited.every((v) => v.ring), JSON.stringify(visited.filter((v) => !v.ring)));
check("every focus ring has at least 3:1 against what is behind it", visited.every((v) => v.ringContrast >= 3), JSON.stringify(visited.filter((v) => !(v.ringContrast >= 3))));
const needStops = ["Reload demo tape", "Open a WAV file", "#reduction-range", "#reduction-number", "Gentle 30", "Apply settings", "Play", "How to select noise", "About Reduction", "Reimagining"];
const missing = needStops.filter((s) => !visited.some((v) => v.el.includes(s)));
check("keyboard reaches the main controls (load, open, dial slider and number, presets, apply, play, help, history)", missing.length === 0, "missing: " + missing.join(", "));
check("monitor selector reachable by keyboard (one stop for the radio group)", (await ev(`(async()=>{ const r=document.querySelector("input[name=monitor]:checked"); return !!r })()`)) && visited.some((v) => v.el.startsWith("input 'original'") || v.el.startsWith("input 'restored'")), notes.tabOrder.join(" ; "));

// ===== Reduced motion =====
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
check("reduced motion removes button transitions", (await ev(`getComputedStyle(document.querySelector(".btn")).transitionDuration`)) === "0s", await ev(`getComputedStyle(document.querySelector(".btn")).transitionDuration`));
await send("Emulation.setEmulatedMedia", { features: [] });
check("default motion is short (60 ms)", (await ev(`getComputedStyle(document.querySelector(".btn")).transitionDuration`)).startsWith("0.06s"));

// ===== Production build via vite preview =====
await send("Page.navigate", { url: PROD }); await sleep(1800);
const prodFav = await fav();
check("favicon link resolves and decodes in the production build", /^200 image\/svg\+xml 64x64 \/favicon\.svg$/.test(prodFav), prodFav);
check("production build renders the faceplate with bundled fonts", await ev(`document.querySelector(".wordmark")?.textContent==="AFTER THE HISS" && [...document.fonts].some(f=>f.family.includes("Big Shoulders")&&f.status==="loaded")`));
await clickText("button", "Load a demo tape");
check("production build loads the demo tape", await waitFor(`document.querySelector(".strip-name")?.textContent==="demo-tape.wav"`));
await clickText("button", "Capture noise profile"); await setText("#reduction-number", "90"); await clickText("button", "Apply settings");
check("production build processes through /api (preview proxy)", await waitFor(`document.querySelector(".result-status")?.textContent.includes("current")`, 20000), await txt(".result-card"));
check("no uncaught page errors", pageErrors.length === 0, pageErrors.join(" ; "));

console.log(JSON.stringify({ passed: checks.filter((c) => c.pass).length, failed: checks.filter((c) => !c.pass).length, failures: checks.filter((c) => !c.pass), all: checks.map((c) => `${c.pass ? "PASS" : "FAIL"} ${c.name}`), notes }, null, 1));
ws.close(); chrome.kill(); process.exit(0);
