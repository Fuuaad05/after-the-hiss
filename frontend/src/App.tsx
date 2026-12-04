import { useCallback, useEffect, useRef, useState } from "react";
import { Transport, formatTime, type Mode } from "./audio";
import { Waveform, type Region } from "./Waveform";
import { Dial } from "./Dial";
import { ApiError, LIMITS, restoreRequest } from "./api";
import { acceptResponse, overlaps, parseSeconds, resultStatus, validateInterval, type Settings } from "./session";
import { parseWavHeader, type WavHeader } from "./wav";
import { RECONSTRUCTION_TOLERANCE, computeResidual, reconstructionError } from "./ghost";
import { buildSlip, slipFilename, slipText, type Slip } from "./slip";
import { ConversionError, conversionSummary, decodeToWorkingWav, probeM4a, probeMp3, sniff, type Conversion } from "./convert";

interface DemoMeta {
  title: string;
  filename: string;
  suggestedNoiseInterval: { start: number; end: number };
  markedPhrase: { start: number; end: number };
}

interface Recording {
  id: number;
  name: string;
  kind: "demo" | "upload";
  blob: Blob;
  header: WavHeader | null; // read from the file itself, not from the decoded buffer
  duration: number; // seconds, from the header when it could be read
  buffer: AudioBuffer; // decoded for audition only
  demo: DemoMeta | null;
  // Set for MP3/M4A: `blob` is then the working WAV made in this browser, not the uploaded file.
  conversion: Conversion | null;
}

interface ResultState {
  recordingId: number;
  settings: Settings; // exactly what was sent to the server
  buffer: AudioBuffer; // decoded for audition only
  sampleRate: number; // from the server's reply headers
  channels: number;
  frames: number;
  filename: string;
  output: WavHeader | null; // read from the returned WAV file itself
  wav: Blob; // the exact bytes the server returned; this is what Download saves
  ghost: AudioBuffer; // Original minus Restored, decoded samples, for audition only
  ghostCheck: number; // largest |Original - (Restored + Ghost)| when the result arrived
  processor: string; // as reported by the server
  createdAt: Date;
}

type LoadState = "idle" | "loading" | "ready";

// Provisional shortcuts. One listening check on the demo tape preferred 90 there; that is feedback on
// that recording only, not a recommended setting. Lower values stay available.
const PRESETS = [
  { name: "Gentle", value: 30 },
  { name: "Balanced", value: 60 },
  { name: "Strong", value: 90 },
];

const sec = (n: number) => n.toFixed(3);
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

export default function App() {
  const [transport] = useState(() => new Transport());

  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [loadError, setLoadError] = useState("");
  const [recording, setRecording] = useState<Recording | null>(null);

  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [volume, setVolume] = useState(0.8);

  const [reduction, setReduction] = useState(50);
  const [startText, setStartText] = useState("");
  const [endText, setEndText] = useState("");
  const [captured, setCaptured] = useState<Region | null>(null);

  const [result, setResult] = useState<ResultState | null>(null);
  const [processing, setProcessing] = useState(false);
  const [applyError, setApplyError] = useState("");
  const [monitor, setMonitor] = useState<Mode>("original");

  const [announce, setAnnounce] = useState("");
  const [lineageOpen, setLineageOpen] = useState(false);

  // Ordering guards for async work. `loadSeq` numbers recordings, `requestSeq` numbers restore requests.
  const loadSeq = useRef(0);
  const loadedId = useRef<number | null>(null);
  const requestSeq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // ---------- derived state ----------
  const duration = recording?.duration ?? 0;
  const loaded = recording !== null && loadState !== "loading";
  const startNum = parseSeconds(startText);
  const endNum = parseSeconds(endText);
  const bothEntered = startText.trim() !== "" && endText.trim() !== "";
  const intervalError = recording && bothEntered ? validateInterval(startNum, endNum, duration, LIMITS.minNoiseSeconds) : null;
  const selectionValid = recording !== null && bothEntered && intervalError === null;
  const selection: Region | null =
    Number.isFinite(startNum) && Number.isFinite(endNum) && endNum > startNum ? { start: startNum, end: endNum } : null;

  const proposed: Settings | null = captured ? { start: captured.start, end: captured.end, reduction } : null;
  const status = resultStatus(result, recording?.id ?? null, proposed);
  const restoredAvailable = result !== null && status !== "none";

  const phraseOverlap =
    recording?.demo && selection && overlaps(selection, recording.demo.markedPhrase) ? recording.demo.markedPhrase : null;

  // ---------- lifecycle ----------
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      setTime(transport.position());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, transport]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      void transport.dispose();
    };
  }, [transport]);

  const cancelRestore = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    requestSeq.current += 1; // any reply still on its way is now out of date
    setProcessing(false);
  }, []);

  // ---------- loading a recording (demo or upload share this path) ----------
  const openRecording = useCallback(
    // `id` is a ticket taken when the user acted (`++loadSeq.current`); only the newest ticket may commit.
    async (id: number, kind: "demo" | "upload", name: string, blob: Blob, demo: DemoMeta | null, conversion: Conversion | null = null) => {
      try {
        if (blob.size > LIMITS.maxBytes) {
          throw new Error(`This file is larger than the ${LIMITS.maxBytes / (1024 * 1024)} MiB limit.`);
        }
        const data = await blob.arrayBuffer();
        const header = parseWavHeader(data);
        if (header && header.durationSeconds > LIMITS.maxSeconds) {
          throw new Error(
            `Recordings can be at most ${LIMITS.maxSeconds} s. This one is ${header.durationSeconds.toFixed(1)} s.`,
          );
        }
        let buffer: AudioBuffer;
        try {
          buffer = await transport.decode(data.slice(0)); // decoding detaches its input, so give it a copy
        } catch {
          throw new Error(conversion ? "The converted WAV could not be decoded for listening." : "This WAV file could not be decoded. It may be damaged.");
        }
        if (id !== loadSeq.current) return; // a newer open replaced this one

        cancelRestore();
        transport.pause();
        transport.setOriginal(buffer);
        transport.setVolume(volume);
        transport.setOnEnded(() => {
          setPlaying(false);
          setTime(transport.duration);
          setAnnounce("Reached the end.");
        });
        loadedId.current = id;
        setRecording({
          id,
          name,
          kind,
          blob,
          header,
          duration: header?.durationSeconds ?? buffer.duration,
          buffer,
          demo,
          conversion,
        });
        setResult(null);
        setMonitor("original");
        setApplyError("");
        setCaptured(null);
        // The demo suggests its noise-only lead-in; an upload needs an explicit selection.
        setStartText(demo ? sec(demo.suggestedNoiseInterval.start) : "");
        setEndText(demo ? sec(demo.suggestedNoiseInterval.end) : "");
        setTime(0);
        setPlaying(false);
        setLoadState("ready");
        setAnnounce(
          kind === "demo"
            ? "Demo tape loaded. Capture the suggested noise profile, then press Play or Apply settings."
            : `${name} loaded${conversion ? ", converted to WAV" : ""}. Select a moment with noise and no speech.`,
        );
      } catch (e) {
        if (id !== loadSeq.current) return;
        setLoadState(loadedId.current === null ? "idle" : "ready"); // a failed open leaves the loaded recording alone
        const message = e instanceof Error ? e.message : "The recording could not be opened.";
        setLoadError(message);
        setAnnounce(message);
      }
    },
    [transport, volume, cancelRestore],
  );

  const beginOpen = (announcement: string): number => {
    const id = ++loadSeq.current;
    setLoadState("loading");
    setLoadError("");
    setAnnounce(announcement);
    return id;
  };

  const loadDemo = useCallback(async () => {
    const id = ++loadSeq.current;
    setLoadState("loading");
    setLoadError("");
    setAnnounce("Loading the demo tape.");
    try {
      const [metaRes, wavRes] = await Promise.all([fetch("/demo/demo-tape.json"), fetch("/demo/demo-tape.wav")]);
      if (!metaRes.ok || !wavRes.ok) throw new Error("The demo files could not be fetched from this server.");
      const meta = (await metaRes.json()) as DemoMeta;
      await openRecording(id, "demo", meta.filename, await wavRes.blob(), meta);
    } catch (e) {
      if (id !== loadSeq.current) return; // a newer open took over
      const message = e instanceof Error ? e.message : "The demo tape could not be loaded.";
      setLoadError(message);
      setLoadState(loadedId.current === null ? "idle" : "ready");
      setAnnounce(message);
    }
  }, [openRecording]);

  /** WAV goes straight in. MP3 and AAC-in-M4A are decoded in this browser to one working WAV first. */
  const openUpload = async (file: File) => {
    const id = beginOpen(`Opening ${file.name}.`);
    const fail = (message: string) => {
      if (id !== loadSeq.current) return; // a newer open took over; say nothing about this one
      setLoadState(loadedId.current === null ? "idle" : "ready"); // the loaded recording, if any, stays
      setLoadError(message);
      setAnnounce(message);
    };
    try {
      if (file.size > LIMITS.maxBytes) {
        return fail(`This file is larger than the ${LIMITS.maxBytes / (1024 * 1024)} MiB limit.`);
      }
      const kind = sniff(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
      if (kind === "wav") return void (await openRecording(id, "upload", file.name, file, null, null));
      if (kind === "unknown") {
        return fail("This file type isn't supported. Use a WAV, an MP3, or AAC audio in an .m4a file.");
      }
      setAnnounce(`Converting ${file.name} to WAV in this browser.`);
      const bytes = await file.arrayBuffer();
      const probe = kind === "mp3" ? probeMp3(new Uint8Array(bytes)) : probeM4a(new Uint8Array(bytes));
      if (probe.statedChannels !== null && probe.statedChannels > 2) {
        return fail(`Only 1 or 2 channels are supported. This file has ${probe.statedChannels}.`);
      }
      // Headers give an estimate; refuse clearly-too-long files before spending memory on decoding them.
      if (probe.estimatedSeconds !== null && probe.estimatedSeconds > LIMITS.maxSeconds + 2) {
        return fail(`Recordings can be at most ${LIMITS.maxSeconds} s. This one is about ${probe.estimatedSeconds.toFixed(0)} s.`);
      }
      if (id !== loadSeq.current) return;
      const { wav, conversion } = await decodeToWorkingWav(bytes, file.name, probe, {
        maxInputBytes: LIMITS.maxBytes,
        maxSeconds: LIMITS.maxSeconds,
        maxWorkingBytes: LIMITS.maxBytes,
        minRate: 8000,
        maxRate: 48000,
        maxChannels: 2,
      });
      if (id !== loadSeq.current) return; // the working WAV is simply dropped
      await openRecording(id, "upload", file.name, wav, null, conversion);
    } catch (e) {
      fail(e instanceof ConversionError ? e.message : "This file could not be converted to WAV.");
    }
  };

  const onFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow picking the same file again later
    if (file) void openUpload(file);
  };

  // ---------- noise profile ----------
  const changeStart = (t: string) => {
    setStartText(t);
    setCaptured(null);
  };
  const changeEnd = (t: string) => {
    setEndText(t);
    setCaptured(null);
  };
  const dragSelect = (s: number, e: number) => {
    setStartText(sec(s));
    setEndText(sec(Math.min(e, duration)));
    setCaptured(null);
  };
  const capture = () => {
    if (!selectionValid) return;
    setCaptured({ start: startNum, end: endNum });
    setAnnounce(`Noise profile captured from ${sec(startNum)} to ${sec(endNum)} seconds.`);
  };

  // ---------- apply settings ----------
  const apply = async () => {
    if (!recording || !captured || processing) return;
    const rec = recording;
    const settings: Settings = { start: captured.start, end: captured.end, reduction };
    const seq = ++requestSeq.current;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const stillWanted = () => acceptResponse({ recordingId: rec.id, seq }, { recordingId: loadedId.current, seq: requestSeq.current });

    setProcessing(true);
    setApplyError("");
    setAnnounce("Applying settings on the server. The original stays playable.");
    try {
      const reply = await restoreRequest(rec.blob, rec.name, settings, ac.signal);
      if (!stillWanted()) return;
      const bytes = await reply.wav.arrayBuffer();
      const output = parseWavHeader(bytes); // read before decoding, which detaches the buffer
      const buffer = await transport.decode(bytes);
      if (!stillWanted()) return;
      if (buffer.length !== rec.buffer.length || buffer.numberOfChannels !== rec.buffer.numberOfChannels) {
        throw new ApiError("misaligned", "The processed audio does not line up with the original, so it was not loaded for listening.");
      }
      // Ghost: aligned Original minus Restored, from the same decoder, before any playback gain.
      const channelsOf = (b: AudioBuffer) => Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c));
      const o = channelsOf(rec.buffer);
      const r = channelsOf(buffer);
      const g = computeResidual(o, r);
      const ghostCheck = reconstructionError(o, r, g);
      if (ghostCheck > RECONSTRUCTION_TOLERANCE) {
        throw new ApiError("ghost_check", "Ghost did not add back up to the original, so the result was not loaded for listening.");
      }
      const ghost = transport.context.createBuffer(g.length, buffer.length, buffer.sampleRate);
      g.forEach((ch, c) => ghost.copyToChannel(ch, c));
      transport.setRestored(buffer, ghost);
      setResult({
        recordingId: rec.id,
        settings,
        buffer,
        sampleRate: reply.sampleRate,
        channels: reply.channels,
        frames: reply.frames,
        filename: reply.filename,
        output,
        wav: reply.wav,
        ghost,
        ghostCheck,
        processor: reply.processor,
        createdAt: new Date(),
      });
      setProcessing(false);
      setAnnounce(`Settings applied. Restored and Ghost are ready to hear. Reduction ${settings.reduction}.`);
    } catch (e) {
      if (!stillWanted()) return; // replaced or superseded: say nothing about an answer nobody wants
      if (e instanceof DOMException && e.name === "AbortError") return;
      const message = e instanceof Error ? e.message : "The settings could not be applied.";
      setApplyError(message);
      setProcessing(false);
      setAnnounce(`Could not apply settings. ${message}`);
    }
  };

  // ---------- monitor and transport ----------
  const chooseMonitor = (m: Mode) => {
    if (m !== "original" && !restoredAvailable) return;
    transport.setMode(m);
    setMonitor(m);
  };

  /** The demo's marked speech passage, in whichever monitor mode is selected. */
  const replayPhrase = async () => {
    const p = recording?.demo?.markedPhrase;
    if (!p) return;
    await transport.playPassage(p.start, p.end);
    setPlaying(transport.playing);
    setTime(transport.position());
    setAnnounce(`Replaying the marked phrase, ${sec(p.start)} to ${sec(p.end)} seconds, in ${monitor === "original" ? "Original" : monitor === "restored" ? "Restored" : "Ghost"}.`);
  };

  // ---------- export ----------
  // Object URLs live only until the browser has started the download; all are revoked on unmount.
  const liveUrls = useRef(new Set<string>());
  useEffect(() => {
    const urls = liveUrls.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);
  const saveBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    liveUrls.current.add(url);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
      liveUrls.current.delete(url);
    }, 1000);
  };

  const togglePlay = async () => {
    if (!loaded) return;
    if (playing) {
      transport.pause();
      setTime(transport.position());
      setPlaying(false);
    } else {
      await transport.play();
      setPlaying(transport.playing);
    }
  };

  const seek = (s: number) => {
    transport.seek(Math.min(s, duration));
    setTime(transport.position());
  };

  const changeVolume = (v: number) => {
    setVolume(v);
    transport.setVolume(v);
  };

  // ---------- wording derived from state ----------
  const header = recording?.header ?? null;
  const channelsText = header ? (header.channels === 1 ? "Mono" : header.channels === 2 ? "Stereo" : `${header.channels} ch`) : "-";
  const rateText = header ? `${(header.sampleRate / 1000).toFixed(header.sampleRate % 1000 === 0 ? 0 : 1)} kHz` : "-";

  const noiseMessage = !recording
    ? "Load a recording first."
    : intervalError
      ? intervalError
      : captured
        ? `Profile captured: ${sec(captured.start)} to ${sec(captured.end)} s.`
        : selectionValid
          ? "Selected. Capture it to use it."
          : "No noise selected yet.";

  // Why the last result no longer matches what is proposed.
  const outdatedReason =
    status !== "outdated" || !result
      ? ""
      : !captured
        ? "noise profile not captured"
        : result.settings.start !== captured.start || result.settings.end !== captured.end
          ? "noise profile changed"
          : "Reduction changed";

  const appliedReduction = result && status !== "none" ? result.settings.reduction : null;

  const applyHint = !recording
    ? "Load a recording first."
    : !captured
      ? "Capture a noise profile first."
      : processing
        ? "Processing on the server. Original stays playable."
        : status === "current"
          ? "Already applied. Change the dial or profile to try another setting."
          : status === "outdated"
            ? `Will replace the last result (Reduction ${appliedReduction}) with Reduction ${reduction}.`
            : `Will process with Reduction ${reduction}.`;
  const canApply = recording !== null && captured !== null && !processing && status !== "current" && loadState !== "loading";

  const reductionState = processing
    ? `Processing ${reduction}`
    : status === "none"
      ? `Proposed ${reduction}`
      : status === "current"
        ? `Applied ${appliedReduction}`
        : `Proposed ${reduction}, applied ${appliedReduction}`;

  const path = [
    { name: "Input", state: recording ? (recording.kind === "demo" ? "Demo tape" : "Your WAV") : "Empty" },
    {
      name: "Noise profile",
      state: captured ? `${sec(captured.start)}–${sec(captured.end)} s` : selectionValid ? "Selected, not captured" : "Not captured",
    },
    { name: "Reduction", state: reductionState },
    {
      name: "Monitor",
      state:
        monitor === "original"
          ? "Original"
          : `${monitor === "restored" ? "Restored" : "Ghost"}${status === "outdated" ? " (out of date)" : ""}`,
    },
    {
      name: "Export",
      state: processing ? "Blocked: processing" : status === "outdated" ? "Blocked: out of date" : status === "current" ? "Ready" : "No result yet",
    },
  ];

  // What the listener is hearing right now, named by the settings that made it.
  const madeWith = result ? `Reduction ${result.settings.reduction}, noise ${sec(result.settings.start)}–${sec(result.settings.end)} s` : "";
  const monitorNote =
    status === "none"
      ? "Restored and Ghost unlock after Apply settings."
      : monitor === "original"
        ? status === "current"
          ? `Result ready: ${madeWith}.`
          : `Last result is out of date (${outdatedReason}).`
        : `Hearing ${monitor === "restored" ? "Restored" : "Ghost"} made with ${madeWith}${status === "outdated" ? `, out of date (${outdatedReason})` : ""}.`;

  // What the restored file actually is, from its own header, compared with the original's header.
  const out = result?.output ?? null;
  const original = recording?.header ?? null;
  const describe = (h: WavHeader) =>
    `${h.bitsPerSample}-bit WAV, ${(h.sampleRate / 1000).toFixed(h.sampleRate % 1000 === 0 ? 0 : 1)} kHz, ${
      h.channels === 1 ? "mono" : h.channels === 2 ? "stereo" : `${h.channels} channels`
    }, ${formatTime(h.durationSeconds)}`;
  const sameShape =
    out !== null &&
    original !== null &&
    result !== null &&
    out.sampleRate === original.sampleRate &&
    out.channels === original.channels &&
    out.bitsPerSample === original.bitsPerSample &&
    result.frames === original.frames &&
    out.frames === original.frames;

  // Export only the current result, only when not processing, and only when it matches the original's shape.
  const canExport = status === "current" && !processing && sameShape;
  const exportNote = processing
    ? "Blocked while processing."
    : status === "outdated"
      ? "Blocked: this result does not match the current settings. Apply settings again."
      : status === "none"
        ? "Available after Apply settings."
        : !sameShape
          ? "Blocked: the result does not match the original's format or length."
          : "Saves the exact file the server returned.";

  const slip: Slip | null =
    result && out && original && recording && status !== "none"
      ? buildSlip({
          createdAt: result.createdAt,
          source: {
            filename: recording.name,
            kind: recording.kind,
            provenance:
              recording.kind === "demo"
                ? "Speech: LibriSpeech dev-clean 1272-128104-0000, CC BY 4.0. Hiss: synthetic, added by script (seed 1994). Not a real tape."
                : recording.conversion
                  ? `Uploaded by the user as ${recording.conversion.sourceFormat}.`
                  : "Uploaded by the user.",
            sampleRate: original.sampleRate,
            channels: original.channels,
            bitsPerSample: original.bitsPerSample,
            frames: original.frames,
            durationSeconds: original.durationSeconds,
          },
          output: {
            filename: result.filename,
            sampleRate: out.sampleRate,
            channels: out.channels,
            bitsPerSample: out.bitsPerSample,
            frames: out.frames,
            durationSeconds: out.durationSeconds,
          },
          conversion: recording.conversion
            ? {
                from: recording.conversion.sourceFormat,
                codec: recording.conversion.codecDetail,
                sourceBytes: recording.conversion.sourceBytes,
                statedSampleRate: recording.conversion.statedSampleRate,
                workingEncoding: recording.conversion.workingEncoding,
                resampled: recording.conversion.resampled,
                decoder: recording.conversion.decoder,
              }
            : null,
          processor: result.processor,
          reduction: result.settings.reduction,
          noise: { start: result.settings.start, end: result.settings.end },
        })
      : null;

  const downloadWav = () => {
    if (!canExport || !result) return;
    saveBlob(result.wav, result.filename);
    setAnnounce(`Downloading ${result.filename}.`);
  };
  const downloadSlip = (kind: "json" | "txt") => {
    if (!canExport || !slip || !result) return;
    const body = kind === "json" ? JSON.stringify(slip, null, 2) + "\n" : slipText(slip);
    saveBlob(new Blob([body], { type: kind === "json" ? "application/json" : "text/plain;charset=utf-8" }), slipFilename(result.filename, kind));
  };

  return (
    <div className="page">
      <div className="rack" data-state={loadState}>
        <span className="screw tl" aria-hidden="true" />
        <span className="screw tr" aria-hidden="true" />
        <span className="screw bl" aria-hidden="true" />
        <span className="screw br" aria-hidden="true" />

        <header className="masthead">
          <div>
            <h1 className="wordmark">AFTER THE HISS</h1>
            <p className="descriptor">Browser dehisser</p>
          </div>
          <div className="masthead-side">
            <p className="tagline">Some voices deserve another listen.</p>
            <button
              type="button"
              className="link"
              aria-expanded={lineageOpen}
              aria-controls="lineage"
              onClick={() => setLineageOpen((o) => !o)}
            >
              Reimagining the dedicated rackmount dehisser
            </button>
          </div>
        </header>

        {lineageOpen && (
          <aside id="lineage" className="lineage">
            <p>
              Dedicated rackmount dehissers existed in the 1990s. For example, CEDAR&apos;s Series 2 range (1994 to 2000)
              included the DH-1 and DH-2 Dehisser. After the Hiss is an independent reinterpretation with its own
              design and open-source spectral gating. It does not emulate CEDAR&apos;s algorithm, match its
              performance, or have any connection to the company.
            </p>
          </aside>
        )}

        <ol className="path" aria-label="Signal path">
          {path.map((p, i) => (
            <li key={p.name}>
              <span className="path-name">{p.name}</span>
              <span className="path-state">{p.state}</span>
              {i < path.length - 1 && (
                <span className="path-arrow" aria-hidden="true">
                  →
                </span>
              )}
            </li>
          ))}
        </ol>

        <div className="grid">
          <section className="panel input" aria-labelledby="h-input">
            <div className="input-actions">
              <h2 id="h-input" className="panel-title">
                Input
              </h2>
              <button type="button" className="btn primary" onClick={() => void loadDemo()} disabled={loadState === "loading"}>
                {loadState === "loading" ? "Loading…" : recording?.kind === "demo" ? "Reload demo tape" : "Load a demo tape"}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => fileInput.current?.click()}
                disabled={loadState === "loading"}
                aria-describedby="open-note"
              >
                Open a WAV file
              </button>
              <input
                ref={fileInput}
                type="file"
                accept=".wav,.mp3,.m4a,audio/wav,audio/x-wav,audio/wave,audio/mpeg,audio/mp4,audio/x-m4a"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={onFilePicked}
              />
            </div>
            <p id="open-note" className="note">
              <strong className="privacy">Uploaded to our server for processing, not kept.</strong> WAV, MP3, or AAC
              in .m4a. 1–2 channels, up to {LIMITS.maxSeconds} s and {LIMITS.maxBytes / (1024 * 1024)} MiB.
            </p>
            <details className="help">
              <summary>About MP3 and M4A</summary>
              <ul>
                <li>
                  MP3 and M4A files are decoded by this browser and converted to a WAV first. That WAV is what you
                  hear as Original, what is uploaded, and what Restored and Ghost are compared with.
                </li>
                <li>
                  The original compressed file and its encoding are not kept. Restored and the download are always
                  WAV. Compression damage is not repaired.
                </li>
                <li>
                  Files are kept at their own sample rate when it is 8–48 kHz. Higher rates are resampled to 48 kHz,
                  and the recording label says so.
                </li>
                <li>Only AAC audio in .m4a is supported (not ALAC, video or raw .aac). Tested in Chrome on Windows.</li>
              </ul>
            </details>
            {loadError && (
              <p className="error" role="alert">
                {loadError}
              </p>
            )}
          </section>

          <section className="strip-wrap" aria-label="Recording">
            <div className="strip">
              <div className="strip-top">
                <span className="strip-kicker">Loaded recording</span>
                {recording && (
                  <span className="strip-tag">
                    {recording.kind === "demo"
                      ? "Demonstration recording"
                      : recording.conversion
                        ? `Your ${recording.conversion.sourceFormat === "MP3" ? "MP3" : "M4A"}, converted to WAV`
                        : "Your recording"}
                  </span>
                )}
              </div>
              <p className="strip-name">{recording ? recording.name : "No tape loaded"}</p>
              <dl className="strip-facts">
                <div>
                  <dt>Duration</dt>
                  <dd>{recording ? formatTime(recording.duration) : "--:--.--"}</dd>
                </div>
                <div>
                  <dt>Channels</dt>
                  <dd>{recording ? channelsText : "-"}</dd>
                </div>
                <div>
                  <dt>{recording?.conversion ? "Working rate" : "Sample rate"}</dt>
                  <dd>{recording ? rateText : "-"}</dd>
                </div>
              </dl>
              <p className="strip-prov">
                {!recording
                  ? "Choose a demo tape. Its hiss is synthetic and added; it is not a historical tape."
                  : recording.kind === "demo"
                    ? "LibriSpeech 1272-128104-0000, CC BY 4.0. Synthetic hiss added by script. Not a real tape."
                    : recording.conversion
                      ? `${conversionSummary(recording.conversion)} The ${recording.conversion.sourceFormat === "MP3" ? "MP3" : "M4A"} itself is not kept; Restored and the download are WAV.`
                      : "Your file. The facts above come from its WAV header."}
              </p>
            </div>
          </section>

          <section className="panel scope" aria-labelledby="h-wave">
            <h2 id="h-wave" className="panel-title">
              Waveform
            </h2>
            <Waveform
              buffer={recording?.buffer ?? null}
              restored={result?.buffer ?? null}
              ghost={result?.ghost ?? null}
              show={monitor}
              phrase={recording?.demo?.markedPhrase ?? null}
              time={time}
              duration={duration}
              selection={selection}
              selectionValid={selectionValid}
              profileCaptured={captured !== null}
              onSeek={seek}
              onSelect={dragSelect}
            />
          </section>

          <section className="panel monitor" aria-labelledby="h-mon">
            <div className="mon-head">
              <h2 id="h-mon" className="panel-title">
                Monitor
              </h2>
              <p className={`note${status === "outdated" ? " warn" : ""}`}>{monitorNote}</p>
            </div>
            <div className="selector" role="radiogroup" aria-label="Monitor">
              <label className={`sel ${monitor === "original" ? "on" : ""}`}>
                <input
                  type="radio"
                  name="monitor"
                  value="original"
                  checked={monitor === "original"}
                  onChange={() => chooseMonitor("original")}
                />
                <span>Original</span>
              </label>
              <label className={`sel ${monitor === "restored" ? "on" : restoredAvailable ? "" : "off"}`}>
                <input
                  type="radio"
                  name="monitor"
                  value="restored"
                  checked={monitor === "restored"}
                  disabled={!restoredAvailable}
                  onChange={() => chooseMonitor("restored")}
                />
                <span>Restored{status === "outdated" ? " (out of date)" : ""}</span>
              </label>
              <label className={`sel ghost ${monitor === "ghost" ? "on" : restoredAvailable ? "" : "off"}`}>
                <input
                  type="radio"
                  name="monitor"
                  value="ghost"
                  checked={monitor === "ghost"}
                  disabled={!restoredAvailable}
                  onChange={() => chooseMonitor("ghost")}
                  aria-label={`Ghost — removed sound${status === "outdated" ? " (out of date)" : ""}`}
                />
                <span className="sel-stack" aria-hidden="true">
                  <span>Ghost{status === "outdated" ? " (out of date)" : ""}</span>
                  <span className="sel-sub">removed sound</span>
                </span>
              </label>
            </div>
            {monitor === "ghost" && (
              <p className="note ghost-help">
                <strong>Ghost — removed sound.</strong> Listen to what was removed. Hearing words? Try less reduction.
              </p>
            )}
            <div className="transport">
              <button
                type="button"
                className="btn primary play"
                onClick={() => void togglePlay()}
                disabled={!loaded}
                aria-label={playing ? "Pause" : "Play"}
              >
                {playing ? "Pause" : "Play"}
              </button>
              <div className="time" aria-hidden="true">
                <span className="time-now">{formatTime(time)}</span>
                <span className="time-total">/ {formatTime(duration)}</span>
              </div>
              <label className="seek">
                <span className="sr-only">Seek position</span>
                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  step={0.01}
                  value={Math.min(time, duration || 1)}
                  disabled={!loaded}
                  onChange={(e) => seek(Number(e.target.value))}
                  aria-valuetext={`${formatTime(time)} of ${formatTime(duration)}`}
                />
              </label>
              <label className="vol">
                <span>Volume</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={volume}
                  onChange={(e) => changeVolume(Number(e.target.value))}
                  aria-valuetext={`${Math.round(volume * 100)} percent`}
                />
              </label>
            </div>
            {(recording?.demo || restoredAvailable) && (
              <div className="compare-row">
                {recording?.demo && (
                  <button type="button" className="btn small-inline" onClick={() => void replayPhrase()} disabled={!loaded}>
                    Replay marked phrase
                    <span className="btn-sub">
                      {" "}
                      {sec(recording.demo.markedPhrase.start)}–{sec(recording.demo.markedPhrase.end)} s
                    </span>
                  </button>
                )}
                <details className="help inline">
                  <summary>About Ghost</summary>
                  <ul>
                    <li>Ghost is Original minus Restored, sample by sample: the sound the treatment took out.</li>
                    <li>
                      Listening to the removed signal is an established restoration check. Audacity&apos;s Noise
                      Reduction, for example, has a Residue option for the same purpose.
                    </li>
                    <li>Ghost may contain speech. Hearing words in it suggests the setting is too strong for this recording.</li>
                    <li>All three versions share one playhead and one volume, so a switch lands at the same moment.</li>
                    {result && status !== "none" && (
                      <li>
                        Checked when this result arrived: Original equals Restored plus Ghost to within{" "}
                        {result.ghostCheck === 0 ? "0" : result.ghostCheck.toExponential(1)} (limit {RECONSTRUCTION_TOLERANCE}).
                      </li>
                    )}
                  </ul>
                </details>
              </div>
            )}
          </section>

          <section className="panel noise" aria-labelledby="h-noise">
            <h2 id="h-noise" className="panel-title">
              Noise profile
            </h2>
            <p className="note first">
              Choose a moment with noise and no speech. Speech in the profile can damage the result.
            </p>
            <div className="noise-row">
              <label>
                <span>Start (s)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={startText}
                  onChange={(e) => changeStart(e.target.value)}
                  disabled={!recording}
                  aria-invalid={intervalError !== null}
                  aria-describedby="noise-msg"
                />
              </label>
              <label>
                <span>End (s)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={endText}
                  onChange={(e) => changeEnd(e.target.value)}
                  disabled={!recording}
                  aria-invalid={intervalError !== null}
                  aria-describedby="noise-msg"
                />
              </label>
              <button type="button" className="btn" onClick={capture} disabled={!selectionValid}>
                Capture noise profile
              </button>
            </div>
            <p id="noise-msg" className={`field-msg${intervalError ? " bad" : captured ? " ok" : ""}`} role="status">
              {noiseMessage}
            </p>
            {phraseOverlap && (
              <p className="note warn">
                This overlaps the demo&apos;s marked speech ({sec(phraseOverlap.start)} to {sec(phraseOverlap.end)} s).
              </p>
            )}
            <details className="help">
              <summary>How to select noise</summary>
              <ul>
                <li>Drag across the waveform, or type a start and end time in seconds.</li>
                <li>A plain click on the waveform moves the playhead without changing the selection.</li>
                <li>Choose at least {LIMITS.minNoiseSeconds} s. Any edit clears the captured profile until you capture again.</li>
                <li>The demo tape starts with about 1.5 s of hiss and no speech, which is suggested for you.</li>
              </ul>
            </details>
          </section>

          <section className="panel reduction" aria-labelledby="h-red">
            <h2 id="h-red" className="panel-title">
              Reduction
            </h2>
            <Dial value={reduction} onChange={setReduction} applied={appliedReduction} appliedState={status} />
            <div className="presets" role="group" aria-label="Provisional presets">
              {PRESETS.map((p) => (
                <button
                  type="button"
                  className="btn small"
                  key={p.name}
                  aria-pressed={reduction === p.value}
                  onClick={() => setReduction(p.value)}
                >
                  {p.name} {p.value}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn primary wide"
              onClick={() => void apply()}
              disabled={!canApply}
              aria-describedby="apply-hint"
              aria-busy={processing}
            >
              {processing ? "Applying…" : "Apply settings"}
            </button>
            <p id="apply-hint" className="note" role="status">
              {applyHint}
            </p>
            {applyError && (
              <p className="error" role="alert">
                {applyError}
              </p>
            )}
            <details className="help">
              <summary>About Reduction</summary>
              <ul>
                <li>Turning the dial, the slider or a preset only proposes a setting. Apply settings processes the recording on the server.</li>
                <li>0 returns the recording unchanged. Higher values remove more hiss but can also thin or damage speech.</li>
                <li>Gentle 30, Balanced 60 and Strong 90 are provisional shortcuts, not recommendations. Any value from 0 to 100 works.</li>
                <li>On the demo tape, one listener preferred 90 to 60. That applies to that recording only.</li>
              </ul>
            </details>
          </section>

          <section className="panel exporter" aria-labelledby="h-exp">
            <h2 id="h-exp" className="panel-title">
              Export
            </h2>
            {result && status !== "none" && (
              <div className={`result-card slip${status === "outdated" ? " warn" : ""}`} aria-label="Restoration slip">
                <p className="slip-title">Restoration slip</p>
                <p className="result-status">
                  <strong>Last result: {status === "outdated" ? "out of date" : "current"}</strong>
                  {status === "outdated" && <span> ({outdatedReason}). Not exportable.</span>}
                </p>
                <dl className="result-facts">
                  <div>
                    <dt>File</dt>
                    <dd className="mono">{result.filename}</dd>
                  </div>
                  {recording?.conversion && (
                    <div>
                      <dt>Source</dt>
                      <dd>
                        <span className="mono">{recording.conversion.sourceName}</span> ({recording.conversion.sourceFormat},{" "}
                        {recording.conversion.codecDetail}), converted to a {recording.conversion.workingEncoding} WAV
                        {recording.conversion.resampled ? ", resampled" : ", not resampled"}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>Made with</dt>
                    <dd>
                      Reduction {result.settings.reduction}, noise {sec(result.settings.start)}–{sec(result.settings.end)} s
                    </dd>
                  </div>
                  <div>
                    <dt>Output</dt>
                    <dd>{out ? describe(out) : `${result.sampleRate} Hz, ${result.channels} ch`}</dd>
                  </div>
                  <div>
                    <dt>Processor</dt>
                    <dd>{result.processor}</dd>
                  </div>
                  <div>
                    <dt>Check</dt>
                    <dd>
                      {sameShape
                        ? `Same format and length as the original (${thousands(result.frames)} frames).`
                        : "Differs from the original's format or length."}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
            <button
              type="button"
              className={`btn wide${canExport ? " primary" : ""}`}
              disabled={!canExport}
              onClick={downloadWav}
              aria-describedby="export-note"
            >
              Download restored WAV
            </button>
            <p id="export-note" className={`note${status === "outdated" ? " warn" : ""}`}>
              {exportNote}
            </p>
            <div className="slip-actions" role="group" aria-label="Download the restoration slip">
              <button type="button" className="btn small" disabled={!canExport || !slip} onClick={() => downloadSlip("json")}>
                Slip as JSON
              </button>
              <button type="button" className="btn small" disabled={!canExport || !slip} onClick={() => downloadSlip("txt")}>
                Slip as text
              </button>
            </div>
          </section>
        </div>
      </div>

      <div className="sr-only" role="status" aria-live="polite">
        {announce}
      </div>
    </div>
  );
}
