/** Facts read from a WAV file's own header. Never taken from the browser's decoded buffer. */
export interface WavHeader {
  formatTag: number;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  frames: number;
  durationSeconds: number;
}

function tag(v: DataView, at: number): string {
  return String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
}

/** Returns null if this does not look like a RIFF/WAVE file with a readable fmt chunk. */
export function parseWavHeader(data: ArrayBuffer): WavHeader | null {
  if (data.byteLength < 44) return null;
  const v = new DataView(data);
  if (tag(v, 0) !== "RIFF" || tag(v, 8) !== "WAVE") return null;
  let fmt: { formatTag: number; channels: number; sampleRate: number; bitsPerSample: number } | null = null;
  let dataBytes = -1;
  let at = 12;
  while (at + 8 <= data.byteLength) {
    const id = tag(v, at);
    const size = v.getUint32(at + 4, true);
    const body = at + 8;
    if (id === "fmt " && size >= 16 && body + 16 <= data.byteLength) {
      fmt = {
        formatTag: v.getUint16(body, true),
        channels: v.getUint16(body + 2, true),
        sampleRate: v.getUint32(body + 4, true),
        bitsPerSample: v.getUint16(body + 14, true),
      };
    } else if (id === "data") {
      dataBytes = Math.min(size, data.byteLength - body); // a cut-off file has fewer bytes than it declares
      break;
    }
    at = body + size + (size % 2);
  }
  if (!fmt || dataBytes < 0 || fmt.channels < 1 || fmt.sampleRate < 1 || fmt.bitsPerSample < 8) return null;
  const frames = Math.floor(dataBytes / (fmt.channels * (fmt.bitsPerSample / 8)));
  return { ...fmt, frames, durationSeconds: frames / fmt.sampleRate };
}
