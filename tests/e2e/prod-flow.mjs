// Release check for a running After the Hiss service (production build). Drives real Chrome over DevTools.
//
//   set BASE_URL=http://127.0.0.1:8095/          (the service to test; a public URL works too)
//   set SERVER_STOP_CMD=...  SERVER_START_CMD=... (optional: real backend-outage check, local only)
//   node tests/e2e/prod-flow.mjs
//
// Needs: Chrome (CHROME_PATH), and the fixtures from `python tests/e2e/make_upload_fixtures.py`.
// Prints a JSON summary; exit code 1 if any check fails. Outputs go to tests/e2e/out/ (git-ignored).
import { spawn, execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { parseWavHeader } from "../../frontend/src/wav.ts";

const ROOT = decodeURIComponent(new globalThis.URL("../..", import.meta.url).pathname).replace(/^\/(\w:)/, "$1").replace(/\/$/, "");
const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:8095/").replace(/\/?$/, "/");
const CHROME = process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = Number(process.env.CDP_PORT ?? 9350);
const OUT = `${ROOT}/tests/e2e/out/prod`;
const DL = `${OUT}/downloads`;
const FIX = `${ROOT}/tests/e2e/out/fixtures`;
const FX = `${ROOT}/frontend/test-fixtures`;
const PROFILE = `${tmpdir().replaceAll("\\", "/")}/after-the-hiss-e2e-${process.pid}`; // a fresh Chrome profile per run
if (existsSync(OUT)) rmSync(OUT, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
mkdirSync(DL, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, "--no-first-run", "--no-default-browser-check",
  `--user-data-dir=${PROFILE}`, "about:blank"], { stdio: "ignore" });
// chrome.kill() leaves Chrome's child processes (and the profile lock) behind on Windows; end the whole tree.
const stopChrome = () => { try { if (process.platform === "win32") execSync(`taskkill /pid ${chrome.pid} /T /F`, { stdio: "ignore" }); else chrome.kill(); } catch { /* already gone */ } };
let targets;
for (let i = 0; i < 240 && !targets?.length; i++) { try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch { await sleep(250); } }
const version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
const bws = new WebSocket(version.webSocketDebuggerUrl);
const opened = (s) => (s.readyState === 1 ? Promise.resolve() : new Promise((r) => s.addEventListener("open", r, { once: true })));
await Promise.all([opened(ws), opened(bws)]);
let id = 0; const pending = new Map(); const pageErrors = [];
const onMsg = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  else if (d.method === "Runtime.exceptionThrown") pageErrors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300));
};
ws.onmessage = onMsg; bws.onmessage = onMsg;
const sendOn = (sock) => (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); sock.send(JSON.stringify({ id: i, method, params })); });
const send = sendOn(ws); const bsend = sendOn(bws);
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); return r.result?.exceptionDetails ? "EXC:" + JSON.stringify(r.result.exceptionDetails).slice(0, 300) : r.result?.result?.value; };
const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
const waitFor = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(100); } return false; };
const clickAt = async (p) => { if (!p) return false; await mouse("mouseMoved", ...p); await mouse("mousePressed", ...p); await mouse("mouseReleased", ...p); return true; };
const where = (js) => ev(`(()=>{const e=${js};if(!e)return null;e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
const clickText = async (tag, text) => clickAt(await where(`[...document.querySelectorAll(${JSON.stringify(tag)})].find(b=>b.textContent.trim().startsWith(${JSON.stringify(text)}))`));
const clickSel = async (sel) => clickAt(await where(`document.querySelector(${JSON.stringify(sel)})`));
const setText = (sel, v) => ev(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,${JSON.stringify(v)});el.dispatchEvent(new Event("input",{bubbles:true}));return el.value})()`);
const txt = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent?.trim() ?? ""`);
const disabled = (t) => ev(`[...document.querySelectorAll("button")].find(b=>b.textContent.trim().startsWith(${JSON.stringify(t)}))?.disabled`);
const setFiles = async (files) => { const doc = await send("DOM.getDocument", { depth: 1 }); const q = await send("DOM.querySelector", { nodeId: doc.result.root.nodeId, selector: "input[type=file]" }); await send("DOM.setFileInputFiles", { nodeId: q.result.nodeId, files }); };
const gains = async () => (await ev(`window.__gains.slice(-4).map(g=>g.gain.value.toFixed(3)).join(",")`)).split(",").map(Number);

// Downloads land under GUID names; Chrome's component updater may also drop .crx files ("Cr24") here.
const seen = new Set(); let dlCount = 0;
const waitDownload = async (name, ms = 15000) => {
  const n = ++dlCount; const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const fresh = readdirSync(DL).filter((f) => /^[0-9a-f-]{36}$/.test(f) && !seen.has(f) && statSync(`${DL}/${f}`).size >= 4 && readFileSync(`${DL}/${f}`).subarray(0, 4).toString("latin1") !== "Cr24");
    if (fresh.length) {
      let size = -1; for (let i = 0; i < 20; i++) { const s = statSync(`${DL}/${fresh[0]}`).size; if (s > 0 && s === size) break; size = s; await sleep(150); }
      seen.add(fresh[0]); const path = `${DL}/${String(n).padStart(2, "0")}-${name}`; copyFileSync(`${DL}/${fresh[0]}`, path); return path;
    }
    await sleep(100);
  }
  return null;
};
const restoreDirect = async (bytes, name, start, end, reduction) => {
  const f = new FormData(); f.append("file", new Blob([bytes]), name); f.append("noise_start", start); f.append("noise_end", end); f.append("reduction", String(reduction));
  const r = await fetch(`${BASE}api/restore`, { method: "POST", body: f });
  return Buffer.from(await r.arrayBuffer());
};
const pcmFinite = (buf) => { const h = parseWavHeader(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)); return h; };

const checks = []; const facts = { base: BASE };
const check = (name, pass, detail = "") => { checks.push({ name, pass: !!pass, detail: String(detail) }); console.error(pass ? "PASS" : "FAIL", name, pass ? "" : `:: ${detail}`); };

await send("Runtime.enable"); await send("Page.enable"); await send("DOM.enable");
await bsend("Browser.setDownloadBehavior", { behavior: "allowAndName", downloadPath: DL.replaceAll("/", "\\"), eventsEnabled: true });
await send("Page.addScriptToEvaluateOnNewDocument", { source: `
  window.__gains=[]; window.__sources=[]; window.__urls={created:0,live:new Set()};
  const CG=AudioContext.prototype.createGain; AudioContext.prototype.createGain=function(){const g=CG.call(this);window.__gains.push(g);return g};
  const CS=AudioContext.prototype.createBufferSource; AudioContext.prototype.createBufferSource=function(){const s=CS.call(this);window.__sources.push(s);const st=s.start.bind(s);s.start=(w,o,d)=>{s.__started={when:w,offset:o};return st(w,o,d)};return s};
  const CU=URL.createObjectURL; URL.createObjectURL=(b)=>{const u=CU(b);window.__urls.created++;window.__urls.live.add(u);return u};
  const RU=URL.revokeObjectURL; URL.revokeObjectURL=(u)=>{window.__urls.live.delete(u);return RU(u)};
  const F=window.fetch; window.fetch=(...a)=>{ if(String(a[0]).includes("/api/restore")&&a[1]?.body instanceof FormData) window.__lastUpload=a[1].body.get("file"); return F(...a)};
  window.__measure=()=>{const s=window.__sources.slice(-3).map(x=>x.buffer); if(s.length<3||s.some(b=>!b)) return null; const [o,r,g]=s; if(o.length!==r.length||o.length!==g.length) return {mismatch:true};
    let err=0,peakG=0; for(let c=0;c<o.numberOfChannels;c++){const a=o.getChannelData(c),b=r.getChannelData(c),d=g.getChannelData(c); for(let i=0;i<a.length;i++){err=Math.max(err,Math.abs(a[i]-(b[i]+d[i])));peakG=Math.max(peakG,Math.abs(d[i]))}} return {err,peakG,frames:o.length}};
`});
await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });

// ---- service basics
for (const [path, type] of [["health", "application/json"], ["api/limits", "application/json"], ["favicon.svg", "image/svg+xml"], ["demo/demo-tape.wav", "audio/wav"]]) {
  const r = await fetch(BASE + path);
  check(`GET /${path} is ${type}`, r.ok && (r.headers.get("content-type") ?? "").startsWith(type), `${r.status} ${r.headers.get("content-type")}`);
}
await send("Page.navigate", { url: BASE }); await sleep(2500);
check("page renders the faceplate from the production build (no Vite client)", (await txt(".wordmark")) === "AFTER THE HISS" && !(await ev(`[...document.scripts].some(s=>s.src.includes("@vite"))`)));
check("bundled fonts load", await ev(`(async()=>{await document.fonts.ready;return [...document.fonts].filter(f=>f.status==="loaded").map(f=>f.family).join("|")})()`).then((f) => /Big Shoulders/.test(f) && /IBM Plex Sans/.test(f) && /IBM Plex Mono/.test(f)));
check("no audio context before a user action (no autoplay)", (await ev("window.__gains.length")) === 0);

// ---- demo: process, Ghost, download
await clickText("button", "Load a demo tape");
check("demo tape loads", await waitFor(`document.querySelector(".strip-name")?.textContent==="demo-tape.wav"`));
await clickText("button", "Capture noise profile"); await setText("#reduction-number", "90");
let t0 = Date.now(); await clickText("button", "Apply settings");
check("demo restores at Reduction 90", await waitFor(`document.querySelector(".result-status")?.textContent.includes("current")`, 60000), await txt(".reduction .error"));
facts.demoApplyMs = Date.now() - t0;
await clickText("button", "Play"); await waitFor(`window.__gains[0]?.context.state==="running" && window.__sources.slice(-3).filter(s=>s.__started).length===3 && document.querySelector(".play").textContent==="Pause"`, 5000); await sleep(200);
const m = await ev("__measure()"); facts.demoIdentity = m;
check(`Original = Restored + Ghost within 1e-6 (max ${m?.err})`, m && !m.mismatch && m.err <= 1e-6, JSON.stringify(m));
await clickSel("label.sel.ghost");
// Separate "the click did not land" (harness) from "Ghost was selected but the audio did not follow" (app defect).
const selected = await waitFor(`document.querySelector("input[value=ghost]").checked`, 3000);
await sleep(200);
const g = await gains();
facts.ghostSwitch = { selected, gains: g.join(",") };
check("Ghost is audible alone after switching, master volume unchanged", selected && g[3] > 0.99 && g[1] < 0.01 && g[2] < 0.01 && Math.abs(g[0] - 0.8) < 0.02,
  selected ? `selected but gains ${g.join(",")} (app defect)` : `click did not select Ghost (harness); gains ${g.join(",")}`);
check("Ghost help shown", (await txt(".ghost-help")).includes("Hearing words? Try less reduction."));
await clickText("button", "Pause");
await clickText("button", "Download restored WAV");
const demoFile = await waitDownload("demo-tape-restored.wav");
const demoBytes = demoFile ? readFileSync(demoFile) : Buffer.alloc(0);
const dh = demoBytes.length ? pcmFinite(demoBytes) : null;
check("downloaded demo WAV: 16 kHz, mono, 125,680 frames, 16-bit", dh && dh.sampleRate === 16000 && dh.channels === 1 && dh.frames === 125680 && dh.bitsPerSample === 16, JSON.stringify(dh));
const demoSrc = Buffer.from(await (await fetch(`${BASE}demo/demo-tape.wav`)).arrayBuffer());
check("downloaded demo WAV is byte-identical to the service's own result for the same input and settings", demoBytes.length > 0 && demoBytes.equals(await restoreDirect(demoSrc, "demo-tape.wav", "0.1", "1.4", 90)));
await clickText("button", "Slip as text");
const slipFile = await waitDownload("demo-tape-restored-slip.txt");
check("restoration slip downloads with the applied settings", slipFile && readFileSync(slipFile, "utf8").includes("Reduction:      90") && readFileSync(slipFile, "utf8").includes("0.100 s to 1.400 s"));
await sleep(1300);
check("download object URLs released", (await ev("window.__urls.live.size")) === 0, await ev("window.__urls.created"));

// ---- WAV upload
await setFiles([`${FIX}/upload-test.wav`]);
check("WAV upload opens", await waitFor(`document.querySelector(".strip-name")?.textContent==="upload-test.wav"`));
await setText(".noise-row label:nth-child(1) input", "0.2"); await setText(".noise-row label:nth-child(2) input", "1.2");
await clickText("button", "Capture noise profile"); await setText("#reduction-number", "60");
t0 = Date.now(); await clickText("button", "Apply settings");
check("WAV upload restores", await waitFor(`document.querySelector(".result-status")?.textContent.includes("current")`, 60000), await txt(".reduction .error"));
facts.wavApplyMs = Date.now() - t0;
await clickText("button", "Download restored WAV");
const upFile = await waitDownload("upload-test-restored.wav");
const upBytes = upFile ? readFileSync(upFile) : Buffer.alloc(0);
const uh = upBytes.length ? pcmFinite(upBytes) : null;
check("downloaded upload WAV keeps 44.1 kHz stereo and 264,600 frames", uh && uh.sampleRate === 44100 && uh.channels === 2 && uh.frames === 264600, JSON.stringify(uh));
check("downloaded upload WAV equals the service's result for the original file", upBytes.length > 0 && upBytes.equals(await restoreDirect(readFileSync(`${FIX}/upload-test.wav`), "upload-test.wav", "0.2", "1.2", 60)));

// ---- MP3 upload (converted in the browser)
await setFiles([`${FX}/stereo-44k.mp3`]);
check("MP3 upload converts", await waitFor(`document.querySelector(".strip-tag")?.textContent==="Your MP3, converted to WAV"`, 20000), await txt(".input .error"));
await setText(".noise-row label:nth-child(1) input", "0.2"); await setText(".noise-row label:nth-child(2) input", "1.2");
await clickText("button", "Capture noise profile"); await setText("#reduction-number", "60"); await clickText("button", "Apply settings");
check("MP3 restores", await waitFor(`document.querySelector(".result-status")?.textContent.includes("current")`, 60000), await txt(".reduction .error"));
const working = Buffer.from(await ev(`(async()=>{const b=new Uint8Array(await window.__lastUpload.arrayBuffer());let s="";for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));return btoa(s)})()`), "base64");
await clickText("button", "Download restored WAV");
const mp3File = await waitDownload("stereo-44k-restored.wav");
const mp3Bytes = mp3File ? readFileSync(mp3File) : Buffer.alloc(0);
const mh = mp3Bytes.length ? pcmFinite(mp3Bytes) : null; const wh = pcmFinite(working);
check("MP3 result WAV matches the working WAV's rate, channels and frames", mh && wh && mh.sampleRate === wh.sampleRate && mh.channels === wh.channels && mh.frames === wh.frames && wh.sampleRate === 44100, `${JSON.stringify(mh)} vs ${JSON.stringify(wh)}`);
check("MP3 result equals the service's result for the uploaded working WAV", mp3Bytes.length > 0 && mp3Bytes.equals(await restoreDirect(working, "stereo-44k.mp3", "0.2", "1.2", 60)));

// ---- an oversized file is refused in the page, and the loaded recording stays
const uploadsBefore = await ev("window.__lastUpload?.size ?? 0");
await setFiles([`${FIX}/oversized.wav`]);
check("a 26 MiB file is refused before upload, previous recording kept",
  await waitFor(`document.querySelector(".input .error")?.textContent.includes("larger than the 25 MiB limit")`, 10000) && (await txt(".strip-name")) === "stereo-44k.mp3" && (await ev("window.__lastUpload?.size ?? 0")) === uploadsBefore,
  await txt(".input .error"));

// ---- real backend outage (only when this script may stop and start the service)
if (process.env.SERVER_STOP_CMD && process.env.SERVER_START_CMD) {
  const run = (cmd) => { try { execSync(cmd, { stdio: "ignore", timeout: 60000 }); } catch { /* some wrappers exit non-zero on warnings; the health probe below decides */ } };
  await setText("#reduction-number", "55");
  run(process.env.SERVER_STOP_CMD);
  let down = false; for (let i = 0; i < 40 && !down; i++) { try { await fetch(BASE + "health", { signal: AbortSignal.timeout(1500) }); await sleep(500); } catch { down = true; } }
  check("the service really stopped for the outage check", down);
  await clickText("button", "Apply settings");
  check("with the service down, Apply shows a readable error and no result changes", await waitFor(`!!document.querySelector(".reduction .error")`, 20000) && (await txt(".result-status")).includes("out of date"), await txt(".reduction .error"));
  facts.outageMessage = await txt(".reduction .error");
  run(process.env.SERVER_START_CMD);
  let up = false; for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(BASE + "health")).ok; } catch { await sleep(500); } }
  await clickText("button", "Apply settings");
  check("after the service returns, Apply works again", up && await waitFor(`document.querySelector(".result-status")?.textContent.includes("current") && document.querySelector(".slip")?.textContent.includes("Reduction 55,")`, 60000));
} else {
  check("backend-outage check (skipped: SERVER_STOP_CMD/SERVER_START_CMD not set)", true);
}

// ---- reload and origin
const foreign = await ev(`performance.getEntriesByType("resource").map(e=>new URL(e.name).origin).filter(o=>o!==location.origin && !o.startsWith("blob:") && o!=="null")`);
check("no requests to any other origin", Array.isArray(foreign) && foreign.length === 0, JSON.stringify(foreign));
await send("Page.reload", { ignoreCache: true }); await sleep(2500);
check("reload starts clean: nothing loaded, nothing playing", (await txt(".strip-name")) === "No tape loaded" && (await disabled("Download restored WAV")) === true && (await ev("window.__gains.length")) === 0);
check("no uncaught page errors", pageErrors.length === 0, pageErrors.join(" ; "));

writeFileSync(`${OUT}/facts.json`, JSON.stringify(facts, null, 1));
const failed = checks.filter((c) => !c.pass);
console.log(JSON.stringify({ base: BASE, passed: checks.length - failed.length, failed: failed.length, failures: failed, facts }, null, 1));
ws.close(); bws.close(); stopChrome();
try { rmSync(PROFILE, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* left in the temp folder */ }
process.exit(failed.length ? 1 : 0);
