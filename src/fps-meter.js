// Frame-time meter for the F overlay and the owner's FPS measurements (spec §6 gate).
// Pure: no DOM, no three.js, so it runs in the Node tests.

const SLOW_FRAME_MS = 33;   // a frame longer than this is one the gate counts as a hitch

/**
 * Rolling frame statistics over the last `windowS` seconds of frame time, plus `over33Total`: every
 * slow frame since the meter was made or last marked (main.js marks it when a drive starts). The
 * count includes the first tile loads after Mulai, so the owner reads it twice: once 10 s after
 * Mulai, before driving, and again at the end of the A → B → A lap. The gate needs the difference
 * to be 0 (tests/smoke-peta-nyata.md, Bagian B).
 * @param {number} [windowS=5]
 * @returns {{ frame(dtMs: number): void, mark(): void,
 *   stats(): { avgFps: number, maxFrameMs: number, over33: number, over33Total: number } }}
 */
export function createFpsMeter(windowS = 5) {
  if (typeof windowS !== 'number' || !(windowS > 0)) throw new RangeError(`FPS window must be a positive number of seconds: ${windowS}`);
  const windowMs = windowS * 1000;
  const frames = [];
  let sumMs = 0;
  let over33Total = 0;

  /** Adds one frame. Zero, negative and non-finite times (first frame, clock quirks) are skipped. */
  function frame(dtMs) {
    if (!Number.isFinite(dtMs) || dtMs <= 0) return;
    frames.push(dtMs);
    sumMs += dtMs;
    if (dtMs > SLOW_FRAME_MS) over33Total++;
    // Keep the newest frames that fit the window; the last frame stays even when it alone is longer.
    while (sumMs > windowMs && frames.length > 1) sumMs -= frames.shift();
  }

  function stats() {
    if (frames.length === 0) return { avgFps: 0, maxFrameMs: 0, over33: 0, over33Total };
    return {
      avgFps: frames.length / (sumMs / 1000),
      maxFrameMs: Math.max(...frames),
      over33: frames.filter(ms => ms > SLOW_FRAME_MS).length,
      over33Total,
    };
  }

  /** Restarts the cumulative count; the window figures carry on. */
  function mark() { over33Total = 0; }

  return { frame, mark, stats };
}

/** The overlay line, e.g. "FPS 59 · terlama 40 ms · >33 ms: 1 · sejak mulai: 3" (the last part when given). */
export function formatFps({ avgFps, maxFrameMs, over33, over33Total }) {
  const line = `FPS ${Math.round(avgFps)} · terlama ${Math.round(maxFrameMs)} ms · >${SLOW_FRAME_MS} ms: ${over33}`;
  return Number.isFinite(over33Total) ? `${line} · sejak mulai: ${over33Total}` : line;
}
