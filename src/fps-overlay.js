// FPS overlay in the top-right corner, toggled with F. DOM only; the figures come from fps-meter.js.
import { formatFps } from './fps-meter.js';

const REFRESH_MS = 250;   // text refresh while shown; the meter itself counts every frame

/**
 * @param {HTMLElement} el the hidden overlay box
 * @param {{ stats(): object }} meter
 */
export function createFpsOverlay(el, meter) {
  let shown = false, lastDraw = -Infinity;
  function toggle() {
    shown = !shown;
    el.classList.toggle('hidden', !shown);
    lastDraw = -Infinity;   // draw on the next frame instead of showing stale text
  }
  /** Call once per frame with the rAF timestamp. */
  function update(now) {
    if (!shown || now - lastDraw < REFRESH_MS) return;
    lastDraw = now;
    el.textContent = formatFps(meter.stats());
  }
  return { toggle, update, get shown() { return shown; } };
}
