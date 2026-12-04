/**
 * MP3 and AAC-in-M4A input: identify the file, read the facts its headers state, decode it with
 * the browser's own decoder, and write one working PCM WAV.
 *
 * That working WAV then replaces the compressed file everywhere: it is what Original plays,
 * what is uploaded for restoration, and what Ghost is measured against, so all three line up.
 * The compressed bytes, the original encoding and (when resampled) the original rate are not kept.
 *
 * Probing and WAV writing are pure (unit-tested in Node). Decoding needs a browser.
 */

export class ConversionError extends Error {}

export type Sniffed = "wav" | "mp3" | "m4a" | "unknown";

export interface Probe {
  format: "MP3" | "AAC in M4A";
  codecDetail: string; // e.g. "MPEG-1 Layer III, 128 kbps" or "AAC LC"
  statedSampleRate: number | null; // what the file's headers say
  statedChannels: number | null;
  estimatedSeconds: number | null; // from headers; the decoded length is what counts
}

export interface Conversion {
  sourceName: string;
  sourceFormat: Probe["format"];
  sourceBytes: number;
  codecDetail: string;
  statedSampleRate: number | null;
  decodedChannels: number;
  workingSampleRate: number;
  resampled: boolean;
  workingEncoding: "16-bit PCM" | "32-bit float";
  decodedSeconds: number;
  workingBytes: number;
  decoder: string;
}

export interface ConversionLimits {
  maxInputBytes: number;
  maxSeconds: number;
  maxWorkingBytes: number;
  minRate: number;
  maxRate: number;
  maxChannels: number;
}

const ascii = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n));
const u16 = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const u32 = (b: Uint8Array, at: number) => ((b[at] << 24) >>> 0) + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]);

/** Identify by content, not by extension. */
export function sniff(b: Uint8Array): Sniffed {
  if (b.length >= 12 && ascii(b, 0) === "RIFF" && ascii(b, 8) === "WAVE") return "wav";
  if (b.length >= 12 && ascii(b, 4) === "ftyp") return "m4a";
  if (b.length >= 3 && ascii(b, 0, 3) === "ID3") return "mp3";
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && ((b[1] >> 1) & 3) === 1) return "mp3";
  return "unknown";
}

// ---------------------------------------------------------------- MP3
const MP3_RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
const MP3_KBPS_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MP3_KBPS_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

interface Mp3Frame { version: number; rate: number; kbps: number; mono: boolean; length: number }

function mp3Frame(b: Uint8Array, at: number): Mp3Frame | null {
  if (at + 4 > b.length || b[at] !== 0xff || (b[at + 1] & 0xe0) !== 0xe0) return null;
  const version = (b[at + 1] >> 3) & 3; // 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5
  const layer = (b[at + 1] >> 1) & 3; // 1 = Layer III
  const bri = b[at + 2] >> 4;
  const sri = (b[at + 2] >> 2) & 3;
  if (version === 1 || layer !== 1 || bri === 0 || bri === 15 || sri === 3) return null;
  const rate = MP3_RATES[version][sri];
  const kbps = (version === 3 ? MP3_KBPS_V1 : MP3_KBPS_V2)[bri];
  const pad = (b[at + 2] >> 1) & 1;
  const length = Math.floor(((version === 3 ? 144 : 72) * kbps * 1000) / rate) + pad;
  return { version, rate, kbps, mono: b[at + 3] >> 6 === 3, length };
}

export function probeMp3(b: Uint8Array): Probe {
  let at = 0;
  if (ascii(b, 0, 3) === "ID3" && b.length >= 10) {
    const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
    at = 10 + size + (b[5] & 0x10 ? 10 : 0);
  }
  // Find two consecutive, consistent Layer III frame headers, so stray 0xFF bytes are not mistaken for audio.
  const limit = Math.min(b.length, at + 64 * 1024);
  for (let i = at; i < limit; i++) {
    const f = mp3Frame(b, i);
    if (!f) continue;
    const g = mp3Frame(b, i + f.length);
    if (!g || g.version !== f.version || g.rate !== f.rate) continue;
    // Xing/Info header (in the first frame) gives an exact frame count for VBR files.
    const side = f.version === 3 ? (f.mono ? 17 : 32) : f.mono ? 9 : 17;
    const x = i + 4 + side;
    const perFrame = f.version === 3 ? 1152 : 576;
    let seconds: number;
    let detail = `${f.version === 3 ? "MPEG-1" : f.version === 2 ? "MPEG-2" : "MPEG-2.5"} Layer III`;
    if (x + 12 <= b.length && (ascii(b, x) === "Xing" || ascii(b, x) === "Info") && u32(b, x + 4) & 1) {
      seconds = (u32(b, x + 8) * perFrame) / f.rate;
      detail += ascii(b, x) === "Xing" ? ", variable bitrate" : `, ${f.kbps} kbps`;
    } else {
      seconds = ((b.length - i) * 8) / (f.kbps * 1000);
      detail += `, ${f.kbps} kbps`;
    }
    return { format: "MP3", codecDetail: detail, statedSampleRate: f.rate, statedChannels: f.mono ? 1 : 2, estimatedSeconds: seconds };
  }
  throw new ConversionError("No MP3 audio frames were found. The file may be damaged, or it is not an MP3.");
}

// ---------------------------------------------------------------- M4A
interface Box { type: string; start: number; body: number; end: number }

function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = u32(b, at);
    const type = ascii(b, at + 4);
    let body = at + 8;
    if (size === 1) {
      if (at + 16 > to) break;
      size = u32(b, at + 8) * 2 ** 32 + u32(b, at + 12);
      body = at + 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < body - at || at + size > to) break; // cut off: stop rather than read past the data
    out.push({ type, start: at, body, end: at + size });
    at += size;
  }
  return out;
}

const child = (b: Uint8Array, box: Box, type: string, skip = 0) => boxes(b, box.body + skip, box.end).find((x) => x.type === type);

/** Read one MPEG-4 descriptor's tag and length starting at `at`. */
function descriptor(b: Uint8Array, at: number): { tag: number; body: number; end: number } {
  const tag = b[at];
  let len = 0;
  let i = at + 1;
  for (let k = 0; k < 4; k++, i++) {
    len = (len << 7) | (b[i] & 0x7f);
    if (!(b[i] & 0x80)) { i++; break; }
  }
  return { tag, body: i, end: i + len };
}

const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
const AAC_OBJECT: Record<number, string> = { 1: "AAC Main", 2: "AAC LC", 3: "AAC SSR", 4: "AAC LTP", 5: "HE-AAC", 29: "HE-AAC v2" };

export function probeM4a(b: Uint8Array): Probe {
  const top = boxes(b, 0, b.length);
  if (top[0]?.type !== "ftyp") throw new ConversionError("This is not a readable M4A file.");
  const moov = top.find((x) => x.type === "moov");
  if (!moov) throw new ConversionError("This M4A file is incomplete or damaged (its track information is missing).");
  const tracks = boxes(b, moov.body, moov.end).filter((x) => x.type === "trak");
  let audio: { rate: number | null; channels: number | null; seconds: number | null; detail: string } | null = null;
  for (const trak of tracks) {
    const mdia = child(b, trak, "mdia");
    const hdlr = mdia && child(b, mdia, "hdlr");
    const handler = hdlr ? ascii(b, hdlr.body + 8) : "";
    if (handler === "vide") throw new ConversionError("This file contains video. Only audio M4A files are supported.");
    if (handler !== "soun" || audio || !mdia) continue;
    const mdhd = child(b, mdia, "mdhd");
    let seconds: number | null = null;
    if (mdhd) {
      const v1 = b[mdhd.body] === 1;
      const scale = u32(b, mdhd.body + (v1 ? 20 : 12));
      const dur = v1 ? u32(b, mdhd.body + 24) * 2 ** 32 + u32(b, mdhd.body + 28) : u32(b, mdhd.body + 16);
      if (scale > 0) seconds = dur / scale;
    }
    const stbl = (() => { const minf = child(b, mdia, "minf"); return minf && child(b, minf, "stbl"); })();
    const stsd = stbl && child(b, stbl, "stsd");
    const entry = stsd && boxes(b, stsd.body + 8, stsd.end)[0];
    if (!entry) throw new ConversionError("This M4A file is damaged (its audio description is missing).");
    const codec = entry.type;
    const names: Record<string, string> = { alac: "ALAC (Apple Lossless)", Opus: "Opus", fLaC: "FLAC", "ac-3": "Dolby AC-3", "ec-3": "Dolby E-AC-3", ".mp3": "MP3" };
    if (codec !== "mp4a") {
      throw new ConversionError(`This M4A contains ${names[codec] ?? `"${codec}"`} audio. Only AAC audio in M4A is supported.`);
    }
    // QuickTime sound description versions 1 and 2 add fields before the child boxes.
    const sdVersion = u16(b, entry.body + 8);
    let channels = u16(b, entry.body + 16);
    let rate = u32(b, entry.body + 24) >>> 16;
    if (sdVersion === 2) {
      rate = Math.round(new DataView(b.buffer, b.byteOffset + entry.body + 32, 8).getFloat64(0));
      channels = u32(b, entry.body + 40);
    }
    const childSkip = 28 + (sdVersion === 1 ? 16 : sdVersion === 2 ? 36 : 0);
    let detail = "AAC";
    const esds = child(b, entry, "esds", childSkip);
    if (esds) {
      const es = descriptor(b, esds.body + 4); // ES_Descriptor
      if (es.tag === 0x03) {
        const flags = b[es.body + 2];
        let at = es.body + 3 + (flags & 0x80 ? 2 : 0);
        if (flags & 0x40) at += 1 + b[at];
        if (flags & 0x20) at += 2;
        const dc = descriptor(b, at); // DecoderConfigDescriptor
        const oti = b[dc.body];
        if (dc.tag === 0x04 && ![0x40, 0x66, 0x67, 0x68].includes(oti)) {
          throw new ConversionError(oti === 0x6b || oti === 0x69 ? "This M4A contains MP3 audio. Only AAC audio in M4A is supported." : "This M4A does not contain AAC audio. Only AAC audio in M4A is supported.");
        }
        const dsi = descriptor(b, dc.body + 13);
        if (dsi.tag === 0x05) {
          // AudioSpecificConfig: 5-bit object type, 4-bit rate index (or 24-bit rate), 4-bit channel configuration.
          // This is the authoritative rate; the sample entry's 16-bit field cannot hold rates above 65535.
          const bits = (u32(b, dsi.body) * 2 ** 8 + b[dsi.body + 4]) / 1; // first 40 bits
          const read = (from: number, n: number) => Math.floor(bits / 2 ** (40 - from - n)) % 2 ** n;
          let pos = 0;
          let aot = read(pos, 5); pos += 5;
          if (aot === 31) { aot = 32 + read(pos, 6); pos += 6; }
          const fi = read(pos, 4); pos += 4;
          let ascRate = AAC_RATES[fi] ?? 0;
          if (fi === 15) { ascRate = read(pos, 24); pos += 24; }
          const chanCfg = read(pos, 4);
          detail = AAC_OBJECT[aot] ?? "AAC";
          if (ascRate) rate = ascRate;
          if (chanCfg >= 1 && chanCfg <= 7) channels = [0, 1, 2, 3, 4, 5, 6, 8][chanCfg];
        }
      }
    }
    audio = { rate: rate || null, channels: channels || null, seconds, detail };
  }
  if (!audio) throw new ConversionError("This M4A file has no audio track.");
  // HE-AAC signals its core rate; the decoder outputs twice that, so the stated rate is not the output rate.
  const he = audio.detail.startsWith("HE-AAC");
  return {
    format: "AAC in M4A",
    codecDetail: audio.detail,
    statedSampleRate: he || !audio.rate ? null : audio.rate,
    statedChannels: audio.channels,
    estimatedSeconds: audio.seconds,
  };
}

// ---------------------------------------------------------------- working rate and WAV writing
/** Decode at the file's own rate when it is within limits, so no resampling happens; otherwise clamp. */
export function chooseWorkingRate(stated: number | null, min: number, max: number): { rate: number; resampled: boolean | null } {
  if (stated === null) return { rate: max, resampled: null }; // unknown: disclosed as such
  const rate = Math.min(max, Math.max(min, stated));
  return { rate, resampled: rate !== stated };
}

export function peakOf(channels: Float32Array[]): number {
  let m = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) { const v = Math.abs(ch[i]); if (v > m) m = v; }
  return m;
}

/** 16-bit PCM keeps files small; if the decoder overshoots full scale, 32-bit float keeps those peaks instead of clipping. */
export function workingEncodingFor(peak: number): Conversion["workingEncoding"] {
  return peak > 1 ? "32-bit float" : "16-bit PCM";
}

export function wavBytes(frames: number, channels: number, encoding: Conversion["workingEncoding"]): number {
  const bps = encoding === "16-bit PCM" ? 2 : 4;
  return 44 + (encoding === "32-bit float" ? 12 : 0) + frames * channels * bps;
}

export function encodeWav(channels: Float32Array[], sampleRate: number, encoding: Conversion["workingEncoding"]): ArrayBuffer {
  const n = channels[0]?.length ?? 0;
  const ch = channels.length;
  const float = encoding === "32-bit float";
  const bps = float ? 4 : 2;
  const fact = float ? 12 : 0;
  const data = n * ch * bps;
  const buf = new ArrayBuffer(44 + fact + data);
  const v = new DataView(buf);
  const tag = (at: number, s: string) => { for (let i = 0; i < 4; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  tag(0, "RIFF"); v.setUint32(4, buf.byteLength - 8, true); tag(8, "WAVE");
  tag(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, float ? 3 : 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * ch * bps, true); v.setUint16(32, ch * bps, true); v.setUint16(34, bps * 8, true);
  let at = 36;
  if (float) { tag(at, "fact"); v.setUint32(at + 4, 4, true); v.setUint32(at + 8, n, true); at += 12; }
  tag(at, "data"); v.setUint32(at + 4, data, true); at += 8;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++, at += bps) {
      const s = channels[c][i];
      if (float) v.setFloat32(at, s, true);
      else v.setInt16(at, Math.max(-32768, Math.min(32767, Math.round(s < 0 ? s * 32768 : s * 32767))), true);
    }
  }
  return buf;
}

// ---------------------------------------------------------------- browser decoding
/**
 * Decode compressed bytes with the browser at the chosen working rate and write the working WAV.
 * `bytes` is consumed (decodeAudioData detaches it). Throws ConversionError with a readable message.
 */
export async function decodeToWorkingWav(
  bytes: ArrayBuffer,
  name: string,
  probe: Probe,
  limits: ConversionLimits,
): Promise<{ wav: Blob; conversion: Conversion }> {
  const sourceBytes = bytes.byteLength;
  const { rate, resampled } = chooseWorkingRate(probe.statedSampleRate, limits.minRate, limits.maxRate);
  let decoded: AudioBuffer;
  try {
    // An OfflineAudioContext at the working rate decodes straight to that rate.
    decoded = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes);
  } catch {
    throw new ConversionError(
      probe.format === "MP3"
        ? "This browser could not decode the MP3. The file may be damaged."
        : "This browser could not decode the AAC audio. The file may be damaged, or this browser lacks AAC support.",
    );
  }
  if (decoded.numberOfChannels > limits.maxChannels) {
    throw new ConversionError(`Only 1 or ${limits.maxChannels} channels are supported. This file decodes to ${decoded.numberOfChannels}.`);
  }
  if (decoded.duration > limits.maxSeconds) {
    throw new ConversionError(`Recordings can be at most ${limits.maxSeconds} s. This one decodes to ${decoded.duration.toFixed(1)} s.`);
  }
  if (decoded.length === 0) throw new ConversionError("The file decoded to no audio.");
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, c) => decoded.getChannelData(c));
  for (const ch of channels) for (let i = 0; i < ch.length; i++) if (!Number.isFinite(ch[i])) throw new ConversionError("Decoding produced invalid sample values.");
  const encoding = workingEncodingFor(peakOf(channels));
  const size = wavBytes(decoded.length, channels.length, encoding);
  if (size > limits.maxWorkingBytes) {
    throw new ConversionError(`The converted WAV would be ${(size / 2 ** 20).toFixed(1)} MiB, over the ${limits.maxWorkingBytes / 2 ** 20} MiB limit.`);
  }
  const wav = new Blob([encodeWav(channels, decoded.sampleRate, encoding)], { type: "audio/wav" });
  return {
    wav,
    conversion: {
      sourceName: name,
      sourceFormat: probe.format,
      sourceBytes,
      codecDetail: probe.codecDetail,
      statedSampleRate: probe.statedSampleRate,
      decodedChannels: decoded.numberOfChannels,
      workingSampleRate: decoded.sampleRate,
      resampled: resampled ?? decoded.sampleRate !== probe.statedSampleRate,
      workingEncoding: encoding,
      decodedSeconds: decoded.duration,
      workingBytes: wav.size,
      decoder: "this browser's built-in decoder (Web Audio decodeAudioData)",
    },
  };
}

/** One plain sentence about what happened to the file. */
export function conversionSummary(c: Conversion): string {
  const kHz = (r: number) => `${(r / 1000).toFixed(r % 1000 === 0 ? 0 : 1)} kHz`;
  const rate = c.statedSampleRate === null
    ? `decoded at ${kHz(c.workingSampleRate)} (the file's own rate could not be confirmed)`
    : c.resampled
      ? `resampled from ${kHz(c.statedSampleRate)} to ${kHz(c.workingSampleRate)}`
      : `at its own ${kHz(c.workingSampleRate)}, no resampling`;
  return `${c.sourceFormat} (${c.codecDetail}), decoded in this browser to a ${c.workingEncoding} WAV ${rate}.`;
}
