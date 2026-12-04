// Milestone 5 Ghost, phrase replay, export and slip; then run validate_ghost_export_downloads.py.
// Tracked copy of a development check. Run (with the dev servers, or BASE_URL pointing at a running service):
//   node tests/e2e/ghost-export.mjs
// Outputs go to tests/e2e/out/ (git-ignored). Fixtures: python tests/e2e/make_upload_fixtures.py
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, readdirSync, rmSync, existsSync, statSync, copyFileSync, readFileSync } from "node:fs";

const CHROME = process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const URL = process.env.BASE_URL ?? "http://127.0.0.1:5173/";
const ROOT = decodeURIComponent(new globalThis.URL("../..", import.meta.url).pathname).replace(/^\/(\w:)/, "$1").replace(/\/$/, "");
const OUT = `${ROOT}/tests/e2e/out/shots5`;
const DL = `${ROOT}/tests/e2e/out/downloads`;
mkdirSync(OUT, { recursive: true });
if (existsSync(DL)) rmSync(DL, { recursive: true });
mkdirSync(DL, { recursive: true });

const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=9345", "--no-first-run",
  `--user-data-dir=${ROOT}/tests/e2e/out/chrome-profile-m5`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 60; i++) { try { targets = await (await fetch("http://127.0.0.1:9345/json")).json(); if (targets.length) break; } catch {} await sleep(250); }
const version = await (await fetch("http://127.0.0.1:9345/json/version")).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
const bws = new WebSocket(version.webSocketDebuggerUrl);
const opened = (s) => (s.readyState === 1 ? Promise.resolve() : new Promise((r) => s.addEventListener("open", r, { once: true })));
await Promise.all([opened(ws), opened(bws)]);
let id = 0; const pending = new Map(); const pageErrors = []; const downloads = []; const names = new Map();
const onMsg = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  else if (d.method === "Runtime.exceptionThrown") pageErrors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300));
  else if (d.method === "Browser.downloadWillBegin") names.set(d.params.guid, d.params.suggestedFilename);
};
ws.onmessage = onMsg; bws.onmessage = onMsg;
const sendOn = (sock) => (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); sock.send(JSON.stringify({ id: i, method, params })); });
const send = sendOn(ws); const bsend = sendOn(bws);
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return "EXC:" + JSON.stringify(r.result.exceptionDetails).slice(0, 300); return r.result?.result?.value; };
const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, "base64")); };
const view = (w, h, mobile) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
const waitFor = async (expr, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(100); } return false; };
const clickText = async (tag, text) => { const p = await ev(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(tag)})].find(b=>b.textContent.trim().startsWith(${JSON.stringify(text)}));if(!e)return null;e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); if (!p) return false; await mouse("mouseMoved", ...p); await mouse("mousePressed", ...p); await mouse("mouseReleased", ...p); return true; };
const clickSel = async (sel) => { const p = await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); if (!p) return false; await mouse("mouseMoved", ...p); await mouse("mousePressed", ...p); await mouse("mouseReleased", ...p); return true; };
const setText = (sel, v) => ev(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;set.call(el,${JSON.stringify(v)});el.dispatchEvent(new Event("input",{bubbles:true}));return el.value})()`);
const txt = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent?.trim() ?? ""`);
const btnDisabled = (t) => ev(`[...document.querySelectorAll("button")].find(b=>b.textContent.trim().startsWith(${JSON.stringify(t)})).disabled`);
const timeNow = async () => { const s = await txt(".time-now"); const [m, r] = s.split(":"); return Number(m) * 60 + Number(r); };
const setFiles = async (files) => { const doc = await send("DOM.getDocument", { depth: 1 }); const q = await send("DOM.querySelector", { nodeId: doc.result.root.nodeId, selector: "input[type=file]" }); await send("DOM.setFileInputFiles", { nodeId: q.result.nodeId, files }); };
// Each completed download is saved under its GUID; copy it to an ordered, readable name for the validator.
// Each completed download is saved under its GUID; copy it to an ordered, readable name for the validator.
let dlCount = 0;
const seen = new Set();
const waitDownload = async (name, ms = 10000) => {
  const want = ++dlCount;
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const fresh = readdirSync(DL).filter((f) => /^[0-9a-f-]{36}$/.test(f) && !seen.has(f) && statSync(`${DL}/${f}`).size >= 4 && readFileSync(`${DL}/${f}`).subarray(0, 4).toString("latin1") !== "Cr24");
    if (fresh.length) {
      const g = fresh[0];
      let size = -1;
      for (let i = 0; i < 20; i++) { const s = statSync(`${DL}/${g}`).size; if (s > 0 && s === size) break; size = s; await sleep(150); }
      seen.add(g);
      const n = `${String(want).padStart(2, "0")}-${name}`;
      copyFileSync(`${DL}/${g}`, `${DL}/${n}`);
      return statSync(`${DL}/${n}`).size;
    }
    await sleep(100);
  }
  return 0;
};
const gainsText = () => ev(`window.__gains.slice(-4).map(g=>g.gain.value.toFixed(3)).join(",")`);

const checks = []; const facts = {};
const check = (name, pass, detail = "") => { checks.push({ name, pass: !!pass, detail: String(detail) }); console.error("check:", pass ? "PASS" : "FAIL", name); };

console.error("connected"); await send("Runtime.enable"); await send("Page.enable"); await send("DOM.enable"); console.error("enabled");
await bsend("Browser.setDownloadBehavior", { behavior: "allowAndName", downloadPath: DL.replaceAll("/", "\\"), eventsEnabled: true });
await send("Page.addScriptToEvaluateOnNewDocument", { source: `
  window.__gains=[]; window.__sources=[]; window.__urls={created:0,revoked:0,live:new Set()}; window.__fetchDelay=0;
  const CG=AudioContext.prototype.createGain; AudioContext.prototype.createGain=function(){const g=CG.call(this);window.__gains.push(g);return g};
  const CS=AudioContext.prototype.createBufferSource; AudioContext.prototype.createBufferSource=function(){const s=CS.call(this);window.__sources.push(s);s.__started=null;const st=s.start.bind(s);s.start=(w,o,d)=>{s.__started={when:w,offset:o,duration:d};return st(w,o,d)};return s};
  const CU=URL.createObjectURL; URL.createObjectURL=(b)=>{const u=CU(b); window.__urls.created++; window.__urls.live.add(u); return u};
  const RU=URL.revokeObjectURL; URL.revokeObjectURL=(u)=>{ if(window.__urls.live.delete(u)) window.__urls.revoked++; return RU(u)};
  const F=window.fetch; window.fetch=async (...a)=>{ if(String(a[0]).includes("/api/restore") && window.__fetchDelay) await new Promise(r=>setTimeout(r,window.__fetchDelay)); return F(...a)};
  // In-page measurement of the three buffers that are actually playing (taken from the source nodes).
  window.__measure = () => { const s = window.__sources.slice(-3); if (s.length < 3 || s.some(x=>!x.buffer)) return null;
    const [o, r, g] = s.map(x=>x.buffer); if (o.length!==r.length||o.length!==g.length) return {mismatch:[o.length,r.length,g.length]};
    let err=0, peakG=0, sumLead=0, nLead=0, sumPhrase=0, nPhrase=0; const sr=o.sampleRate;
    for (let c=0;c<o.numberOfChannels;c++){ const a=o.getChannelData(c), b=r.getChannelData(c), d=g.getChannelData(c);
      for (let i=0;i<a.length;i++){ const e=Math.abs(a[i]-(b[i]+d[i])); if(e>err) err=e; const v=Math.abs(d[i]); if(v>peakG) peakG=v;
        const t=i/sr; if(t>=0.1&&t<1.4){sumLead+=d[i]*d[i];nLead++} if(t>=2.059&&t<6.892){sumPhrase+=d[i]*d[i];nPhrase++} } }
    return { frames:o.length, channels:o.numberOfChannels, sampleRate:sr, err, peakG, ghostRmsLeadIn: Math.sqrt(sumLead/Math.max(1,nLead)), ghostRmsPhrase: Math.sqrt(sumPhrase/Math.max(1,nPhrase)) }; };
`});
console.error("download behaviour set"); await view(1366, 768, false);
await send("Page.navigate", { url: URL }); await sleep(1800); console.error("navigated");

// ===== Demo at Reduction 90 =====
check("Ghost disabled before any result", await ev(`document.querySelector("input[value=ghost]").disabled`));
check("Download and slip buttons disabled before any result", (await btnDisabled("Download restored WAV")) && (await btnDisabled("Slip as JSON")) && (await btnDisabled("Slip as text")));
await clickText("button", "Load a demo tape");
await waitFor(`document.querySelector(".strip-name")?.textContent==="demo-tape.wav"`);
check("Replay marked phrase offered for the demo", !(await btnDisabled("Replay marked phrase")) && (await txt(".btn-sub")) === "2.059–6.892 s", await txt(".btn-sub"));
await clickText("button", "Capture noise profile"); await setText("#reduction-number", "90");
await clickText("button", "Apply settings");
check("result arrives", await waitFor(`document.querySelector(".result-status")?.textContent.includes("current")`, 20000));
check("Ghost enabled, labelled removed sound", !(await ev(`document.querySelector("input[value=ghost]").disabled`)) && (await ev(`document.querySelector("input[value=ghost]").getAttribute("aria-label")`)) === "Ghost — removed sound" && (await txt(".sel.ghost .sel-sub")) === "removed sound");
check("slip shows file, settings, output and processor", await ev(`(()=>{const t=document.querySelector(".slip").textContent; return t.includes("demo-tape-restored.wav")&&t.includes("Reduction 90, noise 0.100–1.400 s")&&t.includes("16-bit WAV, 16 kHz, mono, 00:07.86")&&t.includes("noisereduce 3.0.3 stationary spectral gating")})()`), await txt(".slip"));
check("Download enabled for the current result", !(await btnDisabled("Download restored WAV")) && !(await btnDisabled("Slip as JSON")));

await clickText("button", "Play"); await sleep(600);
const nSrc = await ev("window.__sources.length");
const st = await ev(`window.__sources.slice(-3).map(s=>s.__started)`);
check("Original, Restored and Ghost started at one time and offset", st.length === 3 && st.every((s) => s && s.when === st[0].when && s.offset === st[0].offset), JSON.stringify(st));
const m90 = await ev("__measure()"); facts.reduction90 = m90;
check(`Original = Restored + Ghost within 1e-6 on the playing buffers at Reduction 90 (max ${m90?.err})`, m90 && m90.err <= 1e-6, JSON.stringify(m90));
check("Ghost is not empty at Reduction 90", m90 && m90.peakG > 0.001, JSON.stringify(m90));
const t1 = await timeNow();
await clickSel("label.sel.ghost"); await sleep(150);
const t2 = await timeNow();
check("switching to Ghost keeps playing at the same playhead, no new sources", (await ev("window.__sources.length")) === nSrc && t2 >= t1 && t2 - t1 < 1.2, `t1=${t1} t2=${t2}`);
const gv = (await gainsText()).split(",").map(Number); // [master, original, restored, ghost]
check("only Ghost is audible after the 25 ms fade; master volume unchanged", gv[3] > 0.99 && gv[1] < 0.01 && gv[2] < 0.01 && Math.abs(gv[0] - 0.8) < 0.02, gv.join(","));
check("Ghost help text shown", (await txt(".ghost-help")) === "Ghost — removed sound. Listen to what was removed. Hearing words? Try less reduction.", await txt(".ghost-help"));
check("monitor note names the auditioned settings", (await txt(".mon-head .note")) === "Hearing Ghost made with Reduction 90, noise 0.100–1.400 s.", await txt(".mon-head .note"));
check("signal path shows Ghost", (await txt(".path li:nth-child(4) .path-state")) === "Ghost");
await shot("ghost-1366");
await clickSel("label.sel:nth-child(2)"); await sleep(150);
const gv2 = (await gainsText()).split(",").map(Number);
check("Ghost to Restored swaps gains, no restart", gv2[2] > 0.99 && gv2[3] < 0.01 && (await ev("window.__sources.length")) === nSrc, gv2.join(","));
await clickText("button", "Pause"); await sleep(150);

// ===== Replay of the marked passage, same passage in every mode =====
const replays = [];
for (const mode of ["original", "restored", "ghost"]) {
  await clickSel(mode === "original" ? "label.sel:nth-child(1)" : mode === "restored" ? "label.sel:nth-child(2)" : "label.sel.ghost"); await sleep(80);
  await clickText("button", "Replay marked phrase"); await sleep(400);
  const s3 = await ev(`window.__sources.slice(-3).map(s=>s.__started)`);
  const audible = (await gainsText()).split(",").map(Number);
  replays.push({ mode, starts: s3, audible });
  await sleep(5000); // the passage is 4.83 s long
  replays[replays.length - 1].after = { time: await timeNow(), button: await txt(".play") };
}
facts.replays = replays;
check("replay plays 2.059 s to 6.892 s in all three modes", replays.every((r) => r.starts.every((s) => Math.abs(s.offset - 2.059) < 1e-9 && Math.abs(s.duration - 4.833) < 1e-6)), JSON.stringify(replays.map((r) => r.starts)));
check("replay uses the selected mode", replays[0].audible[1] > 0.99 && replays[1].audible[2] > 0.99 && replays[2].audible[3] > 0.99, JSON.stringify(replays.map((r) => r.audible)));
check("replay stops at the end of the passage", replays.every((r) => Math.abs(r.after.time - 6.89) < 0.03 && r.after.button === "Play"), JSON.stringify(replays.map((r) => r.after)));

// ===== Export the real file =====
await clickSel("label.sel:nth-child(1)");
const urlsBefore = await ev("({created: window.__urls.created, revoked: window.__urls.revoked})");
await clickText("button", "Download restored WAV");
facts.wavBytes = await waitDownload("demo-tape-restored.wav");
check("restored WAV downloaded through the browser", facts.wavBytes > 0, facts.wavBytes);
await clickText("button", "Slip as JSON"); facts.slipJson = await waitDownload("demo-tape-restored-slip.json");
await clickText("button", "Slip as text"); facts.slipTxt = await waitDownload("demo-tape-restored-slip.txt");
check("slip downloaded as JSON and as text", facts.slipJson > 0 && facts.slipTxt > 0, `${facts.slipJson} ${facts.slipTxt}`);
await sleep(1500);
const urls = await ev("({created: window.__urls.created, revoked: window.__urls.revoked, live: window.__urls.live.size})");
check("every download object URL was revoked afterwards", urls.created - urlsBefore.created === 3 && urls.live === 0, JSON.stringify(urls));
await clickText("button", "Download restored WAV");
const second = await waitDownload("demo-tape-restored.wav");
check("downloading twice works", second > 0, second);

// ===== Export blocked when out of date and while processing =====
await setText("#reduction-number", "60"); await sleep(120);
check("out of date: Download and slips blocked, reason given", (await btnDisabled("Download restored WAV")) && (await btnDisabled("Slip as JSON")) && (await txt("#export-note")).startsWith("Blocked") && (await txt(".result-status")).includes("Not exportable"), await txt(".result-status"));
await clickSel("label.sel.ghost"); await sleep(100);
check("Ghost of an outdated result is labelled with its own settings and the reason", (await txt(".mon-head .note")) === "Hearing Ghost made with Reduction 90, noise 0.100–1.400 s, out of date (Reduction changed)." && (await txt(".sel.ghost")).includes("out of date"), await txt(".mon-head .note"));
await shot("ghost-outdated-1366");
await ev("window.__fetchDelay=2500");
await clickText("button", "Apply settings"); await sleep(300);
await setText("#reduction-number", "90"); await sleep(120); // back to the applied setting while a request is in flight
check("while processing, Download stays blocked even if settings match the last result", (await btnDisabled("Download restored WAV")) && (await txt("#export-note")) === "Blocked while processing.", await txt("#export-note"));
await waitFor(`!document.querySelector("#apply-hint").textContent.includes("Processing")`, 10000);
await ev("window.__fetchDelay=0");
await setText("#reduction-number", "90"); await sleep(100);
if (!(await txt(".result-status")).includes("current")) { await clickText("button", "Apply settings"); await waitFor(`document.querySelector(".result-status")?.textContent.includes("current")`, 20000); }

// ===== Reduction 0: Ghost is silent =====
await setText("#reduction-number", "0"); await clickText("button", "Apply settings");
await waitFor(`document.querySelector(".result-status")?.textContent.includes("current") && document.querySelector(".slip").textContent.includes("Reduction 0,")`, 20000);
await clickText("button", "Play"); await sleep(400);
const m0 = await ev("__measure()"); facts.reduction0 = m0;
await clickText("button", "Pause");
check(`Reduction 0: Ghost peak is ${m0?.peakG} (silent)`, m0 && m0.peakG === 0, JSON.stringify(m0));
check("Reduction 0: slip names the bypass", (await txt(".slip")).includes("bypass (Reduction 0, samples unchanged)"), await txt(".slip"));
await clickText("button", "Download restored WAV");
facts.zeroFile = await waitDownload("demo-tape-restored.wav");
check("Reduction 0 result downloaded", facts.zeroFile > 0, facts.zeroFile);

// ===== Separate upload =====
await setFiles([`${ROOT}/tests/e2e/out/fixtures/upload-test.wav`]);
await waitFor(`document.querySelector(".strip-name")?.textContent==="upload-test.wav"`);
check("no replay control for an upload (it has no marked phrase)", !(await ev(`[...document.querySelectorAll("button")].some(b=>b.textContent.includes("Replay marked phrase"))`)));
check("Ghost and Download reset for the new recording", (await ev(`document.querySelector("input[value=ghost]").disabled`)) && (await btnDisabled("Download restored WAV")));
await setText(".noise-row label:nth-child(1) input", "0.2"); await setText(".noise-row label:nth-child(2) input", "1.2");
await clickText("button", "Capture noise profile"); await setText("#reduction-number", "60"); await clickText("button", "Apply settings");
check("upload result arrives", await waitFor(`document.querySelector(".result-status")?.textContent.includes("current")`, 30000), await txt(".slip"));
await clickText("button", "Play"); await sleep(400);
const mu = await ev("__measure()"); facts.upload60 = mu;
await clickText("button", "Pause");
check(`upload (stereo 44.1 kHz): Original = Restored + Ghost within 1e-6 (max ${mu?.err})`, mu && mu.err <= 1e-6 && mu.channels === 2, JSON.stringify(mu));
await clickText("button", "Download restored WAV");
facts.uploadBytes = await waitDownload("upload-test-restored.wav");
check("upload's restored WAV downloaded", facts.uploadBytes > 0, facts.uploadBytes);
await clickText("button", "Slip as JSON"); facts.uploadSlip = await waitDownload("upload-test-restored-slip.json");
check("upload's slip downloaded", facts.uploadSlip > 0);

for (const [w, h, m, n] of [[390, 844, true, "390"], [320, 640, true, "320"]]) {
  await view(w, h, m); await sleep(400);
  check(`no horizontal overflow at ${n}px with Ghost and slip`, await ev(`document.documentElement.scrollWidth<=document.documentElement.clientWidth`), await ev(`document.documentElement.scrollWidth`));
  await ev(`document.querySelector(".monitor").scrollIntoView()`); await sleep(100); await shot(`upload-${n}-monitor`);
  await ev(`document.querySelector(".exporter").scrollIntoView()`); await sleep(100); await shot(`upload-${n}-export`);
}
check("no uncaught page errors", pageErrors.length === 0, pageErrors.join(" ; "));
writeFileSync(`${ROOT}/tests/e2e/out/m5-facts.json`, JSON.stringify(facts, null, 1));
console.log(JSON.stringify({ passed: checks.filter((c) => c.pass).length, failed: checks.filter((c) => !c.pass).length, failures: checks.filter((c) => !c.pass), all: checks.map((c) => `${c.pass ? "PASS" : "FAIL"} ${c.name}`) }, null, 1));
ws.close(); bws.close(); chrome.kill(); process.exit(0);
