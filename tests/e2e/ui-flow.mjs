// Milestone 3 audio flow: demo and upload, dial, stale replies, errors, Original/Restored on one playhead.
// Tracked copy of a development check. Run (with the dev servers, or BASE_URL pointing at a running service):
//   node tests/e2e/ui-flow.mjs
// Outputs go to tests/e2e/out/ (git-ignored). Fixtures: python tests/e2e/make_upload_fixtures.py
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";

const CHROME = process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const URL = process.env.BASE_URL ?? "http://127.0.0.1:5173/";
const ROOT = decodeURIComponent(new globalThis.URL("../..", import.meta.url).pathname).replace(/^\/(\w:)/, "$1").replace(/\/$/, "");
const OUT = `${ROOT}/tests/e2e/out/shots3`;
mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=9334", "--no-first-run",
  `--user-data-dir=${ROOT}/tests/e2e/out/chrome-profile3`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 60; i++) { try { targets = await (await fetch("http://127.0.0.1:9334/json")).json(); if (targets.length) break; } catch {} await sleep(250); }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const consoleErrors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  else if (d.method === "Runtime.exceptionThrown") consoleErrors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300));
  else if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") consoleErrors.push(JSON.stringify(d.params.args).slice(0, 300));
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return "EXC:" + JSON.stringify(r.result.exceptionDetails).slice(0, 200); return r.result?.result?.value; };
const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, "base64")); };
const view = (w, h, mobile) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
const key = async (k, code, vk) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk }); };
const waitFor = async (expr, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(100); } return false; };
const centre = (sel) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
const clickSel = async (sel) => { const p = await centre(sel); if (!p) return false; await mouse("mouseMoved", ...p); await mouse("mousePressed", ...p); await mouse("mouseReleased", ...p); return true; };
const clickText = async (tag, text) => { const p = await ev(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(tag)})].find(b=>b.textContent.trim().startsWith(${JSON.stringify(text)}));if(!e)return null;e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); if (!p) return false; await mouse("mouseMoved", ...p); await mouse("mousePressed", ...p); await mouse("mouseReleased", ...p); return true; };
const setText = (sel, v) => ev(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;set.call(el,${JSON.stringify(v)});el.dispatchEvent(new Event("input",{bubbles:true}));return el.value})()`);
const txt = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent?.trim() ?? ""`);
const timeNow = async () => { const s = await txt(".time-now"); const [m, r] = s.split(":"); return Number(m) * 60 + Number(r); };
const setFiles = async (files) => {
  const doc = await send("DOM.getDocument", { depth: 1 });
  const q = await send("DOM.querySelector", { nodeId: doc.result.root.nodeId, selector: "input[type=file]" });
  await send("DOM.setFileInputFiles", { nodeId: q.result.nodeId, files });
};
const dialPoint = async (value) => ev(`(()=>{const e=document.querySelector(".dial-face");e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();const a=(-135+${value}/100*270)*Math.PI/180;const R=r.width*0.35;return [r.x+r.width/2+R*Math.sin(a), r.y+r.height/2-R*Math.cos(a)]})()`);
const dialValues = () => ev(`document.querySelector("#reduction-range").value+"|"+document.querySelector("#reduction-number").value+"|"+document.querySelector(".ledger-num.proposed").textContent`);

const checks = [];
const check = (name, pass, detail = "") => { checks.push({ name, pass: !!pass, detail: String(detail) }); };

await send("Runtime.enable"); await send("Page.enable"); await send("DOM.enable");
await send("Emulation.setTouchEmulationEnabled", { enabled: true });
await send("Page.addScriptToEvaluateOnNewDocument", { source: `
  window.__gains=[]; window.__sources=[]; window.__fetchDelay=0; window.__restoreCalls=0;
  const CG=AudioContext.prototype.createGain; AudioContext.prototype.createGain=function(){const g=CG.call(this);window.__gains.push(g);return g};
  const CS=AudioContext.prototype.createBufferSource; AudioContext.prototype.createBufferSource=function(){const s=CS.call(this);window.__sources.push(s);s.__started=null;const st=s.start.bind(s);s.start=(w,o)=>{s.__started={when:w,offset:o};return st(w,o)};return s};
  const F=window.fetch; window.fetch=async (...a)=>{ if(String(a[0]).includes("/api/restore")){window.__restoreCalls++; if(window.__fetchDelay) await new Promise(r=>setTimeout(r,window.__fetchDelay));} const t0=performance.now(); const r=F(...a); if(String(a[0]).includes("/api/restore")){ r.then(x=>{(window.__restoreLog=window.__restoreLog||[]).push("restore "+x.status+" after "+Math.round(performance.now()-t0)+"ms")},e=>{(window.__restoreLog=window.__restoreLog||[]).push("restore ERR "+e.name+" after "+Math.round(performance.now()-t0)+"ms")}); } return r};
  const DD=AudioContext.prototype.decodeAudioData; AudioContext.prototype.decodeAudioData=function(...a){const t=performance.now(); const p=DD.apply(this,a); p.then(()=>{(window.__decodeLog=window.__decodeLog||[]).push("decode ok "+Math.round(performance.now()-t)+"ms ctx="+this.state)},e=>{(window.__decodeLog=window.__decodeLog||[]).push("decode ERR "+e)}); return p};
`});
await view(1440, 900, false);
await send("Page.navigate", { url: URL }); await sleep(1800);

// ===== Idle state =====
check("no AudioContext nodes before any user action", (await ev("window.__gains.length")) === 0);
check("Apply, Capture, Restored, Ghost, Download disabled at idle", await ev(`(()=>{const d=s=>document.querySelector(s).disabled; const b=t=>[...document.querySelectorAll("button")].find(x=>x.textContent.trim().startsWith(t)).disabled; return b("Apply settings")&&b("Capture noise profile")&&b("Download restored WAV")&&d("input[value=restored]")&&d("input[value=ghost]")})()`));

// ===== DEMO FLOW =====
await clickText("button", "Load a demo tape");
check("demo loads", await waitFor(`document.querySelector(".strip-name")?.textContent==="demo-tape.wav"`));
check("demo prefilled suggested interval, not yet captured", (await ev(`document.querySelectorAll(".noise-row input")[0].value+"|"+document.querySelectorAll(".noise-row input")[1].value`)) === "0.100|1.400");
check("Apply disabled until a profile is captured", await ev(`[...document.querySelectorAll("button")].find(x=>x.textContent.trim().startsWith("Apply settings")).disabled`));
check("signal path says the valid prefilled selection is not yet captured", (await txt(".path li:nth-child(2) .path-state")) === "Selected, not captured", await txt(".path li:nth-child(2) .path-state"));
await clickText("button", "Capture noise profile");
check("capture shows captured state", (await txt("#noise-msg")).startsWith("Profile captured: 0.100 to 1.400"), await txt("#noise-msg"));
check("Apply enabled after capture", await ev(`![...document.querySelectorAll("button")].find(x=>x.textContent.trim().startsWith("Apply settings")).disabled`));

// Dial: mouse drag, then touch, then keyboard. All edit one value.
let p = await dialPoint(90); await mouse("mouseMoved", ...p); await mouse("mousePressed", ...p); const p2 = await dialPoint(88); await mouse("mouseMoved", ...p2); await mouse("mouseReleased", ...p2);
let dv = (await dialValues()).split("|"); check("dial turns by mouse, slider/number/readout agree", dv[0] === dv[1] && dv[1] === dv[2] && Math.abs(Number(dv[0]) - 88) <= 2, dv.join("|"));
p = await dialPoint(30);
await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p[0], y: p[1] }] });
const p3 = await dialPoint(32); await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: p3[0], y: p3[1] }] });
await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
dv = (await dialValues()).split("|"); check("dial turns by touch", dv[0] === dv[1] && Math.abs(Number(dv[0]) - 32) <= 2, dv.join("|"));
await ev(`document.querySelector("#reduction-range").focus()`); const before = Number((await dialValues()).split("|")[0]);
await key("ArrowRight", "ArrowRight", 39); await key("ArrowRight", "ArrowRight", 39);
dv = (await dialValues()).split("|"); check("keyboard arrows move the same value", Number(dv[0]) === before + 2 && dv[1] === dv[0], `${before} -> ${dv.join("|")}`);
await setText("#reduction-number", "90");
dv = (await dialValues()).split("|"); check("numeric entry moves slider and dial", dv.join("|") === "90|90|90", dv.join("|"));
check("pointer angle follows value", Math.abs(Number(await ev(`(()=>{const m=document.querySelector(".dial-pointer").parentElement.getAttribute("transform");return m.match(/rotate\\(([-\\d.]+)/)[1]})()`)) - 108) < 0.5);
check("turning the dial alone sent no request", (await ev("window.__restoreCalls")) === 0);
check("a preset is just a value", await (async () => { await clickText("button", "Gentle 30"); const v = (await dialValues()).split("|")[0]; await setText("#reduction-number", "90"); return v === "30"; })());

// Apply for real
const shotBefore = await ev("window.__restoreCalls");
await clickText("button", "Apply settings");
check("processing state shown", await waitFor(`document.querySelector("#apply-hint")?.textContent.includes("Processing")`, 3000) || (await ev(`!!document.querySelector(".result-card")`)));
check("result arrives and is Current", await waitFor(`document.querySelector(".result-status")?.textContent.startsWith("Last result: current")`, 20000), await txt(".result-card"));
check("exactly one restore request was sent", (await ev("window.__restoreCalls")) === shotBefore + 1);
check("result line reports the server's metadata", (await txt(".result-card")).includes("16-bit WAV, 16 kHz, mono, 00:07.86") && (await txt(".result-card")).includes("Same format and length as the original (125,680 frames)"), await txt(".result-card"));
check("after a current result: Restored, Ghost and Download are available (milestone 5)", await ev(`!document.querySelector("input[value=restored]").disabled && !document.querySelector("input[value=ghost]").disabled && ![...document.querySelectorAll("button")].find(x=>x.textContent.trim().startsWith("Download restored WAV")).disabled`));
check("signal path shows applied", (await txt(".path li:nth-child(3) .path-state")) === "Applied 90", await txt(".path li:nth-child(3) .path-state"));
await shot("demo-restored-1440");

// Playback and switching on one playhead
await clickText("button", "Play"); await sleep(700);
const nSrc = await ev("window.__sources.length"); const t1 = await timeNow();
check("both versions are running from one start time", await ev(`(()=>{const s=window.__sources.slice(-2);return s.length===2 && s[0].__started && s[1].__started && s[0].__started.when===s[1].__started.when && s[0].__started.offset===s[1].__started.offset})()`), JSON.stringify(await ev(`window.__sources.slice(-2).map(s=>s.__started)`)));
check("Original audible, Restored silent at start", await ev(`window.__gains[1].gain.value>0.99 && window.__gains[2].gain.value<0.01`), await ev(`window.__gains.map(g=>g.gain.value.toFixed(3)).join(",")`));
await clickText("label", "Restored"); await sleep(150);
const t2 = await timeNow();
check("switching to Restored keeps playing, same playhead", t2 >= t1 && t2 - t1 < 1.2 && (await ev("window.__sources.length")) === nSrc, `t1=${t1} t2=${t2} sources ${nSrc}->${await ev("window.__sources.length")}`);
check("gains swapped after the 25 ms fade", await ev(`window.__gains[2].gain.value>0.99 && window.__gains[1].gain.value<0.01`), await ev(`window.__gains.map(g=>g.gain.value.toFixed(3)).join(",")`));
check("master volume untouched by switching", Math.abs((await ev(`window.__gains[0].gain.value`)) - 0.8) < 0.02, await ev(`window.__gains[0].gain.value`));
await clickText("label", "Original"); await sleep(150);
check("switching back swaps gains again", await ev(`window.__gains[1].gain.value>0.99 && window.__gains[2].gain.value<0.01`));
await clickText("label", "Restored"); await sleep(100);
await shot("demo-restored-monitor-1440");
await clickText("button", "Pause"); await sleep(200);

// Outdated handling
await setText("#reduction-number", "60"); await sleep(150);
check("changing Reduction marks the result out of date", (await txt(".result-status")).startsWith("Last result: out of date"), await txt(".result-card"));
check("signal path and selector say outdated", (await txt(".path li:nth-child(3) .path-state")).includes("Proposed 60, applied 90") && (await txt(".sel.on span")).includes("out of date"), `${await txt(".path li:nth-child(3) .path-state")} | ${await txt(".sel.on span")}`);
check("export blocked wording shown, Download disabled", (await txt("#export-note")).startsWith("Blocked") && await ev(`[...document.querySelectorAll("button")].find(x=>x.textContent.trim().startsWith("Download restored WAV")).disabled`), await txt("#export-note"));
check("Apply re-enabled for the new setting", await ev(`![...document.querySelectorAll("button")].find(x=>x.textContent.trim().startsWith("Apply settings")).disabled`));
await setText("#reduction-number", "90"); await sleep(150);
check("returning to the applied setting makes it current again", (await txt(".result-status")).startsWith("Last result: current"));
await setText("#reduction-number", "60"); await sleep(100);
await shot("demo-outdated-1440");
// editing the noise interval after capture also invalidates
await setText(".noise-row input", "0.2"); await sleep(100);
check("editing the interval clears the captured profile and Apply", (await txt("#noise-msg")).includes("Selected. Capture it") && await ev(`[...document.querySelectorAll("button")].find(x=>x.textContent.trim().startsWith("Apply settings")).disabled`), await txt("#noise-msg"));
await setText(".noise-row input", "0.9"); await setText(".noise-row input:nth-of-type(1)", "0.9");
await setText(".noise-row label:nth-child(1) input", "1.35"); await sleep(100);
check("an invalid interval is explained and cannot be captured", (await txt("#noise-msg")).includes("at least 0.25") && await ev(`[...document.querySelectorAll("button")].find(x=>x.textContent.trim().startsWith("Capture noise profile")).disabled`), await txt("#noise-msg"));
await setText(".noise-row label:nth-child(1) input", "1.0"); await sleep(100);
check("overlap with the marked speech warns (end 1.4 s is before speech, so no warning)", !(await ev(`document.body.textContent.includes("overlaps the demo")`)));
await setText(".noise-row label:nth-child(2) input", "2.5"); await sleep(100);
check("overlap with marked speech is flagged", await ev(`document.body.textContent.includes("overlaps the demo")`));
await setText(".noise-row label:nth-child(1) input", "0.100"); await setText(".noise-row label:nth-child(2) input", "1.400");

// ===== STALE RESPONSES =====
await clickText("button", "Capture noise profile");
await ev("window.__fetchDelay=2500");
let calls = await ev("window.__restoreCalls");
await clickText("button", "Apply settings"); await sleep(300);
check("while processing the original stays playable", await ev(`![...document.querySelectorAll("button")].find(x=>x.textContent.trim()==="Play").disabled`));
await setText("#reduction-number", "75");  // changed while the request is in flight
check("request in flight", (await ev("window.__restoreCalls")) === calls + 1);
await waitFor(`document.querySelector(".result-card")?.textContent.includes("Reduction 60")`, 15000);
check("a reply for settings that changed meanwhile is accepted but labelled out of date", (await txt(".result-status")).startsWith("Last result: out of date") && (await txt(".result-card")).includes("Reduction 60"), await txt(".result-card"));
await setText("#reduction-number", "90");
await clickText("button", "Apply settings"); await sleep(400);  // slow request in flight for Reduction 90
await clickText("button", "Reload demo tape");                  // replace the recording while it is in flight
await waitFor(`document.querySelector(".strip-name")?.textContent==="demo-tape.wav" && !document.querySelector(".result-card")`, 8000);
await sleep(3500);                                              // let the delayed reply (and abort) play out
check("a late reply never lands on the newly loaded recording", !(await ev(`!!document.querySelector(".result-card")`)) && await ev(`document.querySelector("input[value=restored]").disabled`));
check("no stuck processing state after replacement", !(await ev(`document.querySelector("#apply-hint").textContent.includes("Processing")`)));
await ev("window.__fetchDelay=0");

// ===== SERVER ERROR SHOWN =====
await setFiles([`${ROOT}/tests/e2e/out/fixtures/three-channel.wav`]);
check("3-channel WAV opens", await waitFor(`document.querySelector(".strip-name")?.textContent==="three-channel.wav"`, 8000));
await ev(`window.dispatchEvent(new Event("resize"))`);
await setText(".noise-row label:nth-child(1) input", "0.1"); await setText(".noise-row label:nth-child(2) input", "0.9");
await clickText("button", "Capture noise profile"); await clickText("button", "Apply settings");
check("server refusal is shown as readable text", await waitFor(`!!document.querySelector(".reduction .error")`, 8000) && (await txt(".reduction .error")).includes("channels"), await txt(".reduction .error"));
check("no result after a refused request", !(await ev(`!!document.querySelector(".result-card")`)));
await setFiles([`${ROOT}/tests/e2e/out/fixtures/not-audio.wav`]);
check("a non-audio file is refused with a message, previous recording kept", await waitFor(`document.querySelector(".input .error")?.textContent.includes("file type isn't supported")`, 8000) && (await txt(".strip-name")) === "three-channel.wav", await txt(".input .error"));

// ===== SEPARATE UPLOAD FLOW =====
await setFiles([`${ROOT}/tests/e2e/out/fixtures/upload-test.wav`]);
check("upload opens, header facts read from the file", await waitFor(`document.querySelector(".strip-name")?.textContent==="upload-test.wav"`, 8000) && (await ev(`document.querySelector(".strip-facts").textContent`)).includes("Stereo") && (await ev(`document.querySelector(".strip-facts").textContent`)).includes("44.1 kHz"), await ev(`document.querySelector(".strip-facts").textContent`));
check("upload is labelled as the user's recording, not the demo", (await txt(".strip-tag")) === "Your recording");
check("upload needs an explicit selection: fields empty, Capture and Apply disabled", await ev(`document.querySelectorAll(".noise-row input")[0].value===""&&[...document.querySelectorAll("button")].filter(x=>/^(Capture noise profile|Apply settings)/.test(x.textContent.trim())).every(b=>b.disabled)`));
// drag a noise region on the waveform, from 0.2 s to 1.2 s of 6 s
const cv = await ev(`(()=>{const e=document.querySelector(".waveform");e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()`);
const xAt = (t) => cv[0] + (t / 6) * cv[2]; const yMid = cv[1] + cv[3] / 3;
await mouse("mouseMoved", xAt(0.2), yMid); await mouse("mousePressed", xAt(0.2), yMid);
for (let s = 1; s <= 10; s++) await mouse("mouseMoved", xAt(0.2 + s * 0.1), yMid);
await mouse("mouseReleased", xAt(1.2), yMid);
const f = await ev(`[...document.querySelectorAll(".noise-row input")].map(i=>i.value).join("|")`);
const [fs, fe] = f.split("|").map(Number);
check("dragging the waveform fills start and end", Math.abs(fs - 0.2) < 0.06 && Math.abs(fe - 1.2) < 0.06, f);
const tBefore = await timeNow(); await mouse("mousePressed", xAt(3), yMid); await mouse("mouseReleased", xAt(3), yMid); await sleep(150);
check("a plain click on the waveform moves the playhead and leaves the selection alone", Math.abs((await timeNow()) - 3) < 0.15 && (await ev(`[...document.querySelectorAll(".noise-row input")].map(i=>i.value).join("|")`)) === f, `t=${await timeNow()} (was ${tBefore})`);
await clickText("button", "Capture noise profile");
check("upload capture state", (await txt("#noise-msg")).startsWith("Profile captured"), await txt("#noise-msg"));
await setText("#reduction-number", "60");
await clickText("button", "Apply settings");
check("upload result arrives from the real endpoint", await waitFor(`document.querySelector(".result-status")?.textContent.startsWith("Last result: current")`, 30000), "result=" + (await txt(".result-card")) + " | hint=" + (await txt("#apply-hint")) + " | error=" + (await txt(".reduction .error")) + " | noise=" + (await txt("#noise-msg")) + " | fields=" + (await ev(`[...document.querySelectorAll(".noise-row input")].map(i=>i.value).join("|")`)) + " | restoreLog=" + (await ev("JSON.stringify(window.__restoreLog)")) + " | decodeLog=" + (await ev("JSON.stringify(window.__decodeLog)")) + " | calls=" + (await ev("window.__restoreCalls")) + " | trace=" + (await ev("JSON.stringify(window.__applyTrace)")));
check("server reports the upload's own rate, channels and frames (not the browser's)", (await txt(".result-card")).includes("16-bit WAV, 44.1 kHz, stereo, 00:06.00") && (await txt(".result-card")).includes("Same format and length as the original (264,600 frames)"), await txt(".result-card"));
await clickText("label", "Restored"); await sleep(100);
check("Restored audible state selectable for the upload", await ev(`document.querySelector("input[value=restored]").checked`));
await clickText("button", "Play"); await sleep(600);
check("upload plays with both versions started together", await ev(`(()=>{const s=window.__sources.slice(-2);return s.length===2 && s[0].__started.when===s[1].__started.when && s[0].__started.offset===s[1].__started.offset})()`));
await clickText("button", "Pause");
await shot("upload-restored-1440");
for (const [w, h, m, n] of [[1024, 900, false, "1024"], [768, 1000, false, "768"], [390, 844, true, "390"], [320, 700, true, "320"]]) {
  await view(w, h, m); await sleep(500);
  check(`no horizontal overflow at ${n}px with a result loaded`, await ev(`document.documentElement.scrollWidth<=document.documentElement.clientWidth`), await ev(`document.documentElement.scrollWidth+" vs "+document.documentElement.clientWidth`));
  await ev("window.scrollTo(0,0)"); await sleep(100); await shot(`upload-${n}-top`);
  if (n === "390") { await centre(".noise"); await sleep(100); await shot("upload-390-noise"); await centre(".reduction"); await sleep(100); await shot("upload-390-reduction"); }
}
check("no uncaught page errors", consoleErrors.length === 0, consoleErrors.join(" ; "));

console.log(JSON.stringify({ passed: checks.filter((c) => c.pass).length, failed: checks.filter((c) => !c.pass).length, failures: checks.filter((c) => !c.pass), all: checks.map((c) => `${c.pass ? "PASS" : "FAIL"} ${c.name}${c.pass ? "" : " :: " + c.detail}`) }, null, 1));
ws.close(); chrome.kill(); process.exit(0);
