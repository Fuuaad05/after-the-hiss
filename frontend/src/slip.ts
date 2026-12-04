/**
 * Restoration slip: a record of what was actually done to one recording.
 * Every value comes from the files or the request; there are no scores or improvement figures.
 */

export interface AudioFacts {
  filename: string;
  sampleRate: number;
  channels: number;
  bitsPerSample: number | null;
  frames: number;
  durationSeconds: number;
}

export interface SlipConversion {
  from: string; // "MP3" or "AAC in M4A"
  codec: string; // as read from the file's headers
  sourceBytes: number;
  statedSampleRate: number | null;
  workingEncoding: string;
  resampled: boolean;
  decoder: string;
}

export interface Slip {
  slip: "After the Hiss restoration slip";
  version: 1;
  createdAt: string; // when the result was received, ISO 8601
  // For MP3/M4A uploads the audio facts describe the working WAV made in the browser; see `conversion`.
  source: AudioFacts & { kind: "demo" | "upload"; provenance: string; format: string; factsDescribe: string };
  conversion: (SlipConversion & { note: string }) | null;
  output: AudioFacts & { format: "WAV" };
  treatment: {
    processor: string; // as reported by the server
    reduction: number;
    reductionMeaning: string;
    noiseProfileSeconds: { start: number; end: number };
  };
  processing: string;
}

export const REDUCTION_MEANING =
  "A 0-100 setting mapped to noisereduce prop_decrease = reduction / 100. 0 is a bypass. Not a percentage of hiss removed.";

const CONVERSION_NOTE = "The compressed file and its encoding were not kept. Processing used the working WAV.";

export function buildSlip(args: {
  createdAt: Date;
  source: AudioFacts & { kind: "demo" | "upload"; provenance: string };
  conversion?: SlipConversion | null;
  output: AudioFacts;
  processor: string;
  reduction: number;
  noise: { start: number; end: number };
}): Slip {
  const conversion = args.conversion ?? null;
  return {
    slip: "After the Hiss restoration slip",
    version: 1,
    createdAt: args.createdAt.toISOString(),
    source: {
      ...args.source,
      format: conversion ? conversion.from : "WAV",
      factsDescribe: conversion ? "the working WAV converted from this file in the browser" : "the uploaded WAV file",
    },
    conversion: conversion ? { ...conversion, note: CONVERSION_NOTE } : null,
    output: { ...args.output, format: "WAV" },
    treatment: {
      processor: args.processor,
      reduction: args.reduction,
      reductionMeaning: REDUCTION_MEANING,
      noiseProfileSeconds: { start: args.noise.start, end: args.noise.end },
    },
    processing: "Uploaded to the After the Hiss server for processing; the server does not keep the recording.",
  };
}

const channelWord = (n: number) => (n === 1 ? "mono" : n === 2 ? "stereo" : `${n} channels`);

export function describeAudio(a: AudioFacts): string {
  const bits = a.bitsPerSample ? `${a.bitsPerSample}-bit ` : "";
  return `${bits}WAV, ${a.sampleRate} Hz, ${channelWord(a.channels)}, ${a.frames} frames (${a.durationSeconds.toFixed(3)} s)`;
}

export function slipText(s: Slip): string {
  const c = s.conversion;
  const formatLines = c
    ? [
        `Source format:  ${c.from} (${c.codec}), ${c.sourceBytes} bytes` +
          (c.statedSampleRate ? `, header states ${c.statedSampleRate} Hz` : ", header rate not confirmed"),
        `Converted by:   ${c.decoder}`,
        `Working WAV:    ${describeAudio(s.source)} (${c.workingEncoding})`,
        `Resampled:      ${c.resampled ? "yes" : "no"}`,
        `                (${c.note})`,
      ]
    : [`Source format:  ${describeAudio(s.source)}`];
  return [
    "AFTER THE HISS - RESTORATION SLIP",
    "",
    `Created:        ${s.createdAt}`,
    `Source file:    ${s.source.filename} (${s.source.kind === "demo" ? "demonstration recording" : "uploaded recording"})`,
    ...formatLines,
    `Provenance:     ${s.source.provenance}`,
    `Output file:    ${s.output.filename}`,
    `Output format:  ${describeAudio(s.output)}`,
    `Processor:      ${s.treatment.processor}`,
    `Reduction:      ${s.treatment.reduction}`,
    `                (${s.treatment.reductionMeaning})`,
    `Noise profile:  ${s.treatment.noiseProfileSeconds.start.toFixed(3)} s to ${s.treatment.noiseProfileSeconds.end.toFixed(3)} s`,
    `Processing:     ${s.processing}`,
    "",
  ].join("\n");
}

/** `demo-tape-restored.wav` becomes `demo-tape-restored-slip.json` / `.txt`. */
export function slipFilename(outputName: string, ext: "json" | "txt"): string {
  const stem = outputName.replace(/\.wav$/i, "") || "recording-restored";
  return `${stem}-slip.${ext}`;
}
