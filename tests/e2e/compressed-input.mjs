// MP3 and AAC-in-M4A input; then run validate_compressed_downloads.py (needs PyAV).
// Tracked copy of a development check. Run (with the dev servers, or BASE_URL pointing at a running service):
//   node tests/e2e/compressed-input.mjs
// Outputs go to tests/e2e/out/ (git-ignored). Fixtures: python tests/e2e/make_upload_fixtures.py
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, readdirSync, rmSync, existsSync, statSync, copyFileSync, readFileSync } from "node:fs";

const CHROME = process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const URL = process.env.BASE_URL ?? "http://127.0.0.1:5173/";
const ROOT = decodeURIComponent(new globalThis.URL("../..", import.meta.url).pathname).replace(/^\/(\w:)/, "$1").replace(/\/$/, "");
const OUT = `${ROOT}/tests/e2e/out/shotsx`;
const DL = `${ROOT}/tests/e2e/out/downloads-x`;
mkdirSync(OUT, { recursive: true });
if (existsSync(DL)) rmSync(DL, { recursive: true });
mkdirSync(DL, { recursive: true });

const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=9346", "--no-first-run",
  `--user-data-dir=${ROOT}/tests/e2e/out/chrome-profile-mx`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 240; i++) { try { targets = await (await fetch("http://127.0.0.1:9346/json")).json(); if (targets.length) break; } catch {} await sleep(250); }
const version = await (await fetch("http://127.0.0.1:9346/json/version")).json();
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
    // Headless Chrome's component updater also drops GUID-named .crx files ("Cr24") here; ignore anything that is not ours.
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
  const F=window.fetch; window.fetch=async (...a)=>{ if(String(a[0]).includes("/api/restore") && a[1]?.body instanceof FormData) window.__lastUpload=a[1].body.get("file"); if(String(a[0]).includes("/api/restore") && window.__fetchDelay) await new Promise(r=>setTimeout(r,window.__fetchDelay)); return F(...a)};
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

// ===== MP3 / AAC-M4A extension checks =====
const FX = `${ROOT}/frontend/test-fixtures`;
const saveUpload = async (name) => {
  const b64 = await ev(`(async()=>{const b=new Uint8Array(await window.__lastUpload.arrayBuffer()); let s=""; for (let i=0;i<b.length;i+=32768) s+=String.fromCharCode(...b.subarray(i,i+32768)); return btoa(s)})()`);
  writeFileSync(`${DL}/working-${name}`, Buffer.from(b64, "base64"));
  return Buffer.from(b64, "base64").length;
};
const openFixture = async (file, waitName = file) => {
  await setFiles([`${FX}/${file}`]);
  return waitFor(`document.querySelector(".strip-name")?.textContent===${JSON.stringify(waitName)} && !document.querySelector(".rack[data-state=loading]")`, 15000);
};
const restoreAt = async (start, end, reduction) => {
  await setText(".noise-row label:nth-child(1) input", start); await setText(".noise-row label:nth-child(2) input", end);
  await clickText("button", "Capture noise profile"); await setText("#reduction-number", String(reduction));
  await clickText("button", "Apply settings");
  return waitFor(`document.querySelector(".result-status")?.textContent.includes("current") && document.querySelector(".slip")?.textContent.includes("Reduction ${reduction},")`, 30000);
};

await view(1366, 768, false);
await send("Page.navigate", { url: URL }); await sleep(1800);
console.error("navigated");

const cases = [
  { file: "demo-tape.mp3", fmt: "MP3", rate: "16 kHz", ch: "Mono", resampled: false, seconds: 7.855, noise: ["0.100", "1.400"], codec: "MPEG-2 Layer III" },
  { file: "stereo-44k.mp3", fmt: "MP3", rate: "44.1 kHz", ch: "Stereo", resampled: false, seconds: 6, noise: ["0.200", "1.200"], codec: "MPEG-1 Layer III" },
  { file: "demo-tape.m4a", fmt: "M4A", rate: "16 kHz", ch: "Mono", resampled: false, seconds: 7.855, noise: ["0.100", "1.400"], codec: "AAC LC" },
  { file: "stereo-48k.m4a", fmt: "M4A", rate: "48 kHz", ch: "Stereo", resampled: false, seconds: 6, noise: ["0.200", "1.200"], codec: "AAC LC" },
  { file: "mono-96k.m4a", fmt: "M4A", rate: "48 kHz", ch: "Mono", resampled: true, seconds: 4, noise: ["0.200", "1.200"], codec: "AAC LC" },
];
for (const c of cases) {
  const opened = await openFixture(c.file);
  check(`${c.file}: opens and shows its own filename`, opened, await txt(".input .error"));
  if (!opened) continue;
  const strip = await txt(".strip");
  const prov = await txt(".strip-prov");
  check(`${c.file}: label says it was converted from ${c.fmt}`, (await txt(".strip-tag")) === `Your ${c.fmt}, converted to WAV`, await txt(".strip-tag"));
  check(`${c.file}: working rate ${c.rate}, ${c.ch}`, strip.includes("Working rate") && strip.includes(c.rate) && strip.includes(c.ch), strip);
  check(`${c.file}: disclosure names codec and ${c.resampled ? "the resampling" : "no resampling"}`,
    prov.includes(c.codec) && (c.resampled ? prov.includes("resampled from 96 kHz to 48 kHz") : prov.includes("no resampling")) && prov.includes("itself is not kept") && prov.includes("download are WAV"), prov);
  const dur = await ev(`(()=>{const [m,s]=document.querySelector(".strip-facts dd").textContent.split(":");return Number(m)*60+Number(s)})()`);
  check(`${c.file}: decoded duration ${dur} s is within 0.1 s of the ${c.seconds} s source`, Math.abs(dur - c.seconds) <= 0.1, dur);
  const ok = await restoreAt(c.noise[0], c.noise[1], 60);
  check(`${c.file}: Reduction 60 result arrives`, ok, (await txt(".reduction .error")) + " | " + (await txt(".slip")));
  if (!ok) continue;
  const card = await txt(".slip");
  check(`${c.file}: slip shows source file and format beside the WAV output`, card.includes(c.file) && card.includes(c.fmt === "MP3" ? "MP3" : "AAC in M4A") && card.includes("converted to a") && card.includes(c.resampled ? ", resampled" : "not resampled"), card);
  await clickText("button", "Play"); await waitFor(`window.__gains[0]?.context.state==="running" && window.__sources.slice(-3).filter(s=>s.__started).length===3 && document.querySelector(".play").textContent==="Pause"`, 5000); await sleep(200);
  const m = await ev("__measure()");
  check(`${c.file}: Original = Restored + Ghost within 1e-6 on the playing buffers (max ${m?.err})`, m && !m.mismatch && m.err <= 1e-6, JSON.stringify(m));
  const nSrc = await ev("window.__sources.length");
  const t1 = await timeNow(); const w1 = Date.now();
  await clickSel("label.sel.ghost"); await sleep(150);
  const gv = (await gainsText()).split(",").map(Number);
  await clickSel("label.sel:nth-child(2)"); await sleep(150);
  const rv = (await gainsText()).split(",").map(Number);
  const t2 = await timeNow(); const wall = (Date.now() - w1) / 1000;
  // No restart: no new sources, and the playhead advanced by the wall-clock time that passed (not reset, not stalled).
  check(`${c.file}: Ghost and Restored switch on one playhead, no restart (playhead +${(t2 - t1).toFixed(2)} s over ${wall.toFixed(2)} s)`, gv[3] > 0.99 && gv[1] < 0.01 && rv[2] > 0.99 && rv[3] < 0.01 && (await ev("window.__sources.length")) === nSrc && Math.abs((t2 - t1) - wall) < 0.25, `${gv} ${rv} t ${t1}->${t2} wall ${wall}`);
  await clickText("button", "Pause");
  facts[c.file] = { measure: m, workingBytes: await saveUpload(`${c.file}.wav`) };
  await clickText("button", "Download restored WAV");
  const stem = c.file.replace(/\.\w+$/, "");
  facts[c.file].download = await waitDownload(`${stem}-restored.wav`);
  check(`${c.file}: restored WAV downloaded`, facts[c.file].download > 0, facts[c.file].download);
  await clickText("button", "Slip as JSON");
  facts[c.file].slip = await waitDownload(`${stem}-restored-slip.json`);
  check(`${c.file}: slip JSON downloaded`, facts[c.file].slip > 0);
}

// Reduction 0 on a converted MP3: the output must be the working WAV itself.
await openFixture("demo-tape.mp3");
check("demo-tape.mp3 at Reduction 0: result arrives", await restoreAt("0.100", "1.400", 0));
await clickText("button", "Play"); await waitFor(`window.__gains[0]?.context.state==="running" && window.__sources.slice(-3).filter(s=>s.__started).length===3 && document.querySelector(".play").textContent==="Pause"`, 5000); await sleep(200);
const m0 = await ev("__measure()"); await clickText("button", "Pause");
check(`demo-tape.mp3 at Reduction 0: Ghost peak is ${m0?.peakG}`, m0 && m0.peakG === 0, JSON.stringify(m0));
await saveUpload("demo-tape-r0.wav");
await clickText("button", "Download restored WAV");
facts.r0 = await waitDownload("demo-tape-restored.wav");
check("demo-tape.mp3 at Reduction 0: downloaded", facts.r0 > 0);

// Stale protection across a conversion: change a setting, then open a converted file during a slow request.
await setText("#reduction-number", "45"); await sleep(100);
check("converted result goes out of date when the dial moves; export blocked", (await btnDisabled("Download restored WAV")) && (await txt(".result-status")).includes("out of date"));
await setText("#reduction-number", "60"); await ev("window.__fetchDelay=2500"); await clickText("button", "Apply settings"); await sleep(300);
await openFixture("stereo-48k.m4a");
await sleep(3500); await ev("window.__fetchDelay=0");
check("a late reply never lands on the newly converted recording", !(await ev(`!!document.querySelector(".slip")`)) && (await ev(`document.querySelector("input[value=ghost]").disabled`)));

// Clear errors; the loaded recording stays.
const errors = [
  ["alac.m4a", /ALAC \(Apple Lossless\) audio\. Only AAC audio in M4A is supported/],
  ["surround-5.1.m4a", /Only 1 or 2 channels are supported\. This file has 6/],
  ["too-long.mp3", /at most 90 s\. This one is about 100 s/],
  ["truncated.m4a", /incomplete or damaged/],
  ["not-audio.mp3", /file type isn't supported\. Use a WAV, an MP3, or AAC audio in an \.m4a file/],
];
for (const [file, re] of errors) {
  await setFiles([`${FX}/${file}`]);
  await waitFor(`!!document.querySelector(".input .error") && !document.querySelector(".rack[data-state=loading]")`, 10000);
  const msg = await txt(".input .error");
  check(`${file}: refused with "${msg}"`, re.test(msg) && (await txt(".strip-name")) === "stereo-48k.m4a", msg);
}
// The picker advertises what was tested, not "any audio".
check("file picker accepts .wav .mp3 .m4a only", (await ev(`document.querySelector("input[type=file]").accept`)) === ".wav,.mp3,.m4a,audio/wav,audio/x-wav,audio/wave,audio/mpeg,audio/mp4,audio/x-m4a");
check("privacy line lists WAV, MP3 and AAC in .m4a", (await txt("#open-note")).includes("WAV, MP3, or AAC in .m4a"));

// Existing WAV path is unchanged.
await setFiles([`${ROOT}/tests/e2e/out/fixtures/upload-test.wav`]);
await waitFor(`document.querySelector(".strip-name")?.textContent==="upload-test.wav"`, 10000);
check("a WAV still opens directly, labelled Your recording, with Sample rate (not Working rate)", (await txt(".strip-tag")) === "Your recording" && (await txt(".strip")).includes("Sample rate") && !(await txt(".strip")).includes("Working rate"));
check("WAV upload sends the original file bytes (no conversion)", await (async () => { const ok = await restoreAt("0.200", "1.200", 60); const size = await ev("window.__lastUpload.size"); return ok && size === 1058444 && (await ev("window.__lastUpload.name")) === "upload-test.wav"; })());

await view(390, 844, true); await sleep(300);
await ev(`document.querySelector(".strip").scrollIntoView()`); await shot("wav-390-strip");
check("no horizontal overflow at 390 px", await ev(`document.documentElement.scrollWidth<=document.documentElement.clientWidth`));
check("no uncaught page errors", pageErrors.length === 0, pageErrors.join(" ; "));
writeFileSync(`${ROOT}/tests/e2e/out/mx-facts.json`, JSON.stringify(facts, null, 1));
console.log(JSON.stringify({ passed: checks.filter((c) => c.pass).length, failed: checks.filter((c) => !c.pass).length, failures: checks.filter((c) => !c.pass), all: checks.map((c) => `${c.pass ? "PASS" : "FAIL"} ${c.name}`) }, null, 1));
ws.close(); bws.close(); chrome.kill(); process.exit(0);
