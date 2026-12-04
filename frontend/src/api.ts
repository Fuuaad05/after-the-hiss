import type { Settings } from "./session.ts";

/** Mirrors backend/app/limits.py. The server enforces the real limits. */
export const LIMITS = {
  maxBytes: 25 * 1024 * 1024,
  maxSeconds: 90,
  minNoiseSeconds: 0.25,
};

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 0) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export interface RestoreResponse {
  wav: Blob;
  sampleRate: number;
  channels: number;
  frames: number;
  filename: string;
  processor: string; // what the server ran, from X-Processor
}

function headerInt(res: Response, name: string): number {
  const n = Number(res.headers.get(name));
  if (!Number.isInteger(n) || n < 1) throw new ApiError("bad_response", `The server's reply is missing ${name}.`, res.status);
  return n;
}

/** Sends the original bytes of the recording plus the proposed settings to the server. */
export async function restoreRequest(
  recording: Blob,
  filename: string,
  settings: Settings,
  signal: AbortSignal,
): Promise<RestoreResponse> {
  const form = new FormData();
  form.append("file", recording, filename);
  form.append("noise_start", String(settings.start));
  form.append("noise_end", String(settings.end));
  form.append("reduction", String(settings.reduction));

  let res: Response;
  try {
    res = await fetch("/api/restore", { method: "POST", body: form, signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError("network", "The server could not be reached. Check that it is running, then try again.");
  }

  if (!res.ok) {
    let code = "error";
    let message = `The server returned an error (${res.status}).`;
    try {
      const body = (await res.json()) as { code?: string; message?: string };
      if (typeof body.message === "string") message = body.message;
      if (typeof body.code === "string") code = body.code;
    } catch {
      /* not JSON; keep the generic message */
    }
    throw new ApiError(code, message, res.status);
  }

  const wav = await res.blob();
  const match = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "");
  return {
    wav,
    sampleRate: headerInt(res, "X-Sample-Rate"),
    channels: headerInt(res, "X-Channels"),
    frames: headerInt(res, "X-Frames"),
    filename: match ? match[1] : "restored.wav",
    processor: res.headers.get("X-Processor") ?? "not stated by the server",
  };
}
