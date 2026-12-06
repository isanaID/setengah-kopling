// HUD rute (Task 10) di banner #instr: baris 1 nama jalan (atau instruksi ujian), baris 2 sisa jarak
// ke B / "Di luar rute" dengan panah / "Sampai di B". Elemen palsu menggantikan DOM.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRouteHud } from '../src/route-hud.js'

function fakeEl() {
  const classes = new Set()
  let writes = 0
  const el = {
    style: {},
    classList: {
      add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
    },
    get writes() { return writes },
  }
  let text = ''
  Object.defineProperty(el, 'textContent', { get: () => text, set: (v) => { text = String(v); writes++ } })
  return el
}

function setup() {
  const els = { main: fakeEl(), sub: fakeEl(), arrow: fakeEl(), text: fakeEl() }
  const toasts = []
  const hud = createRouteHud(els, { toast: (t, sev) => toasts.push([t, sev]) })
  return { els, toasts, hud }
}

// Rute lurus 1000 m ke selatan: A = (0, 0), B = (0, 1000).
const SESSION = { name: 'Dago', route: Float64Array.of(0, 0, 0, 1000) }
const DJUANDA = { name: 'Jalan Ir. H. Djuanda', kind: 'primary' }
const car = (x, z, h = 0) => ({ x, z, h })
const visible = (el) => !el.classList.contains('hidden')

test('scenario: the exam instruction exactly, and no second line', () => {
  const { els, hud } = setup()
  hud.render({ instruction: 'Di bundaran, ambil exit ke-2 (lurus) menuju Oakham.', car: car(0, 0), road: null })
  assert.equal(els.main.textContent, 'Di bundaran, ambil exit ke-2 (lurus) menuju Oakham.')
  assert.equal(visible(els.sub), false)
})

test('on route: the road name, then "Sisa … ke B" in grey with no arrow', () => {
  const { els, hud } = setup()
  hud.start(SESSION)
  hud.render({ instruction: null, car: car(2, 200), road: DJUANDA })
  assert.equal(els.main.textContent, 'Jalan Ir. H. Djuanda')
  assert.equal(visible(els.sub), true)
  assert.equal(els.text.textContent, 'Sisa 800 m ke B')
  assert.equal(els.sub.classList.contains('off'), false)
  assert.equal(visible(els.arrow), false)
})

test('a road without a name shows its class in Indonesian; before any road the map name', () => {
  const { els, hud } = setup()
  hud.start(SESSION)
  hud.render({ instruction: null, car: car(0, 0), road: null })
  assert.equal(els.main.textContent, 'Peta: Dago')
  hud.render({ instruction: null, car: car(0, 10), road: { name: null, kind: 'residential' } })
  assert.equal(els.main.textContent, 'Jalan permukiman')
})

test('on the verge or off road the last known road name stays', () => {
  const { els, hud } = setup()
  hud.start(SESSION)
  hud.render({ instruction: null, car: car(0, 100), road: DJUANDA })
  hud.render({ instruction: null, car: car(30, 100), road: undefined })   // offroad: roadQuery tanpa road
  assert.equal(els.main.textContent, 'Jalan Ir. H. Djuanda')
})

test('off route: yellow "Di luar rute · 20 m" with the arrow turned toward the route', () => {
  const { els, hud } = setup()
  hud.start(SESSION)
  // 20 m di timur rute, menghadap selatan searah rute: rute di kanan mobil → panah +90°.
  hud.render({ instruction: null, car: car(20, 400, 0), road: null })
  assert.equal(els.text.textContent, 'Di luar rute · 20 m')
  assert.equal(els.sub.classList.contains('off'), true)
  assert.equal(visible(els.arrow), true)
  assert.equal(els.arrow.style.transform, 'rotate(90deg)')
  hud.render({ instruction: null, car: car(1, 400, 0), road: null })
  assert.equal(visible(els.arrow), false, 'kembali ke rute: panah hilang')
  assert.equal(els.sub.classList.contains('off'), false)
})

test('at B: one "Sampai di B" toast, the second line says so, and route updates stop', () => {
  const { els, toasts, hud } = setup()
  hud.start(SESSION)
  hud.render({ instruction: null, car: car(0, 995), road: DJUANDA })
  assert.deepEqual(toasts, [['Sampai di B', undefined]])
  assert.equal(els.text.textContent, 'Sampai di B')
  hud.render({ instruction: null, car: car(200, 500), road: null })   // jauh dari rute sesudah finis
  assert.deepEqual(toasts.length, 1, 'toast sekali')
  assert.equal(els.text.textContent, 'Sampai di B')
  assert.equal(visible(els.arrow), false)
  assert.equal(els.sub.classList.contains('off'), false)
})

test('start() again (reset to A) begins a fresh guide; stop() leaves only the main line', () => {
  const { els, toasts, hud } = setup()
  hud.start(SESSION)
  hud.render({ instruction: null, car: car(0, 995), road: DJUANDA })
  hud.start(SESSION)
  hud.render({ instruction: null, car: car(0, 0), road: null })
  assert.equal(els.text.textContent, 'Sisa 1,0 km ke B')
  assert.equal(els.main.textContent, 'Peta: Dago', 'nama jalan lama tidak terbawa')
  hud.render({ instruction: null, car: car(0, 995), road: null })
  assert.equal(toasts.length, 2, 'finis lagi sesudah mulai ulang')
  hud.stop()
  hud.render({ instruction: 'Instruksi', car: car(0, 0), road: null })
  assert.equal(visible(els.sub), false)
  assert.equal(els.text.textContent, '', 'teks rute lama tidak tertinggal di banner skenario')
})

test('text is written only when it changes, not every frame', () => {
  const { els, hud } = setup()
  hud.start(SESSION)
  for (let k = 0; k < 10; k++) hud.render({ instruction: null, car: car(0, 200), road: DJUANDA })
  assert.equal(els.main.writes, 1)
  assert.equal(els.text.writes, 1)
})
