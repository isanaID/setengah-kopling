// Frame-time meter for the F overlay and the owner's FPS measurements (spec §6 gate).
// Pure: no DOM, no three.js, so it runs in the Node tests.

const SLOW_FRAME_MS = 33;   // a frame longer than this is one the gate counts as a hitch

/**
 * Rolling frame statistics over the last `windowS` seconds of frame time.
 * @param {number} [windowS=5]
 * @returns {{ frame(dtMs: number): void, stats(): { avgFps: number, maxFrameMs: number, over33: number } }}
 */
export function createFpsMeter(windowS = 5) {
  if (typeof windowS !== 'number' || !(windowS > 0)) throw new RangeError(`FPS window must be a positive number of seconds: ${windowS}`);
  const windowMs = windowS * 1000;
  const frames = [];
  let sumMs = 0;

  /** Adds one frame. Zero, negative and non-finite times (first frame, clock quirks) are skipped. */
  function frame(dtMs) {
    if (!Number.isFinite(dtMs) || dtMs <= 0) return;
    frames.push(dtMs);
    sumMs += dtMs;
    // Keep the newest frames that fit the window; the last frame stays even when it alone is longer.
    while (sumMs > windowMs && frames.length > 1) sumMs -= frames.shift();
  }

  function stats() {
    if (frames.length === 0) return { avgFps: 0, maxFrameMs: 0, over33: 0 };
    return {
      avgFps: frames.length / (sumMs / 1000),
      maxFrameMs: Math.max(...frames),
      over33: frames.filter(ms => ms > SLOW_FRAME_MS).length,
    };
  }

  return { frame, stats };
}

/** The overlay line, e.g. "FPS 59 · terlama 40 ms · >33 ms: 1". */
export function formatFps({ avgFps, maxFrameMs, over33 }) {
  return `FPS ${Math.round(avgFps)} · terlama ${Math.round(maxFrameMs)} ms · >${SLOW_FRAME_MS} ms: ${over33}`;
}
