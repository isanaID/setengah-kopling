// HUD rute di banner #instr (Task 10). Baris 1: instruksi ujian di skenario, atau nama jalan di peta
// nyata (nama terakhir yang diketahui bertahan saat di bahu atau di luar jalan). Baris 2, hanya di
// peta: "Sisa 3,2 km ke B", "Di luar rute · 140 m" (kuning, dengan panah ke rute), atau "Sampai di B"
// sesudah finis; saat finis muncul satu toast dan panduan berhenti. Elemen DOM diberikan dari luar
// dan hanya ditulis kalau isinya berubah, jadi modul ini dimuat di Node (tests/route-hud.test.js).
import { createRouteGuide, routeStatusText, roadLabel, arrowScreenDeg } from './route-guide.js'

const setText = (el, text) => { if (el.textContent !== text) el.textContent = text }
const show = (el, on) => el.classList.toggle('hidden', !on)

/**
 * @param {{main: HTMLElement, sub: HTMLElement, arrow: Element, text: HTMLElement}} els baris 1,
 *   baris 2, panah SVG, dan teks baris 2
 * @param {{toast: (text: string, sev?: string) => void}} deps
 * @returns {{start: (session: {name: string, route: Float64Array}) => void, stop: () => void,
 *   render: (frame: {instruction: string|null, car: {x: number, z: number, h: number},
 *     road?: object|null}) => void}}
 *   start: panduan baru dari titik A (mulai peta atau reset); render: sekali per frame, road =
 *   roadQuery(car).road (kosong di luar jalan).
 */
export function createRouteHud(els, { toast }) {
  let guide = null
  let mapName = ''
  let lastRoad = ''
  let status = null

  function renderRoute(car, road) {
    if (road) lastRoad = roadLabel(road)
    setText(els.main, lastRoad || `Peta: ${mapName}`)
    if (!status?.finished) {
      status = guide.update(car.x, car.z)
      if (status.arrived) toast('Sampai di B')
    }
    const off = !status.onRoute && !status.finished
    setText(els.text, routeStatusText(status))
    els.sub.classList.toggle('off', off)
    show(els.arrow, off)
    if (off) els.arrow.style.transform = `rotate(${Math.round(arrowScreenDeg(status.arrowH, car.h) * 10) / 10}deg)`
    show(els.sub, true)
  }

  return {
    start(session) {
      guide = createRouteGuide(session.route)
      mapName = session.name
      lastRoad = ''
      status = null
    },
    stop() {
      guide = null
      status = null
    },
    render({ instruction, car, road }) {
      if (instruction != null || !guide) {
        setText(els.main, instruction ?? '')
        show(els.sub, false)
        setText(els.text, '')
        return
      }
      renderRoute(car, road)
    },
  }
}
