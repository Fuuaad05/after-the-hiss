/**
 * Ghost: the removed sound, Original minus Restored, sample by sample.
 *
 * Both inputs must be the same length and channel count and come from the same decoder, so
 * sample n of one lines up with sample n of the other. Nothing is scaled: Ghost is played at
 * the same master gain as the other two versions.
 */

/** Largest |original - (restored + ghost)| allowed before playback gain. About -120 dBFS. */
export const RECONSTRUCTION_TOLERANCE = 1e-6;

export function computeResidual(original: Float32Array[], restored: Float32Array[]): Float32Array<ArrayBuffer>[] {
  if (original.length !== restored.length) throw new Error("Channel counts differ, so Ghost cannot be aligned.");
  return original.map((o, c) => {
    const r = restored[c];
    if (o.length !== r.length) throw new Error("Lengths differ, so Ghost cannot be aligned.");
    const g = new Float32Array(o.length);
    for (let i = 0; i < o.length; i++) g[i] = o[i] - r[i];
    return g;
  });
}

/** Largest |original - (restored + ghost)| over all samples, computed in double precision. */
export function reconstructionError(original: Float32Array[], restored: Float32Array[], ghost: Float32Array[]): number {
  let worst = 0;
  for (let c = 0; c < original.length; c++) {
    const o = original[c], r = restored[c], g = ghost[c];
    for (let i = 0; i < o.length; i++) {
      const e = Math.abs(o[i] - (r[i] + g[i]));
      if (e > worst) worst = e;
    }
  }
  return worst;
}

export function peak(channels: Float32Array[]): number {
  let m = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) m = Math.max(m, Math.abs(ch[i]));
  return m;
}
