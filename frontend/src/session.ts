/**
 * Pure rules for noise intervals, request ordering and result freshness.
 * No DOM or audio here, so the rules can be tested with `node --test`.
 */

export interface Settings {
  start: number; // noise interval start, seconds
  end: number; // noise interval end, seconds
  reduction: number; // 0-100 setting
}

export type ResultStatus = "none" | "current" | "outdated";

/** The server measures the interval to a few decimals; compare on that grid. */
const EPS = 5e-7;

export function sameSettings(a: Settings, b: Settings): boolean {
  return (
    Math.abs(a.start - b.start) < EPS && Math.abs(a.end - b.end) < EPS && a.reduction === b.reduction
  );
}

/**
 * A result is current only if it belongs to the loaded recording and was made with
 * exactly the captured profile and Reduction now proposed. Anything else is outdated.
 * `proposed` is null when no profile is captured.
 */
export function resultStatus(
  result: { recordingId: number; settings: Settings } | null,
  currentRecordingId: number | null,
  proposed: Settings | null,
): ResultStatus {
  if (!result) return "none";
  if (result.recordingId !== currentRecordingId) return "none";
  if (!proposed || !sameSettings(result.settings, proposed)) return "outdated";
  return "current";
}

/** A response may be applied only if nothing newer has been started since its request. */
export function acceptResponse(
  request: { recordingId: number; seq: number },
  latest: { recordingId: number | null; seq: number },
): boolean {
  return request.recordingId === latest.recordingId && request.seq === latest.seq;
}

/** Returns a message if the interval is unusable, otherwise null. Mirrors the server's checks. */
export function validateInterval(start: number, end: number, duration: number, minSeconds: number): string | null {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return "Enter a start time and an end time in seconds.";
  if (start < 0) return "Start cannot be before 0 s.";
  if (end > duration + 1e-9) return `End cannot be after the end of the recording (${duration.toFixed(2)} s).`;
  if (end <= start) return "End must be later than start.";
  if (end - start < minSeconds - 1e-9) {
    return `Choose at least ${minSeconds} s of noise (this is ${(end - start).toFixed(3)} s).`;
  }
  return null;
}

/** Text from a number field: empty or non-numeric becomes NaN. */
export function parseSeconds(text: string): number {
  const t = text.trim();
  if (t === "") return NaN;
  return Number(t);
}

export function overlaps(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  return a.start < b.end && b.start < a.end;
}
