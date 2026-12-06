// Salinan inti peta di vendor/peta-inti/ (dibuat scripts/sync-peta-inti.sh): tiap berkas
// menyebut asalnya di baris pertama, dan tidak ada import nama polos, karena simulator tidak
// punya build step maupun node_modules.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const DIR = fileURLToPath(new URL('../vendor/peta-inti/', import.meta.url))
const FILES = readdirSync(DIR).filter((f) => f.endsWith('.js')).sort()
const read = (f) => readFileSync(DIR + f, 'utf8')
/** Sumber import statis (from '…' / from "…") dan dinamis (import('…') / import("…")). */
const SOURCE_RE = /(?:\bfrom\s*|\bimport\s*\(\s*)(['"])([^'"]+)\1/g
const sourcesOf = (text) => [...text.matchAll(SOURCE_RE)].map((m) => m[2])

test('vendor/peta-inti holds the eleven core modules', () => {
  assert.deepEqual(FILES, ['arm-path.js', 'index.js', 'junction-shape.js', 'junctions.js', 'pack.js', 'polygon-union.js', 'roads.js', 'sources.js', 'terrain.js', 'tile.js', 'tiles.js'])
})

test('every vendored file starts with the kemudipeta source header', () => {
  for (const f of FILES) {
    const first = read(f).split('\n', 1)[0]
    assert.match(first, /^\/\/ salinan dari kemudipeta [0-9a-f]{7,}$/, f)
  }
})

test('all vendored files carry the same kemudipeta sha', () => {
  const shas = new Set(FILES.map((f) => read(f).split('\n', 1)[0]))
  assert.equal(shas.size, 1, [...shas].join(' | '))
})

test('vendored imports are relative only', () => {
  for (const f of FILES) {
    const sources = sourcesOf(read(f))
    for (const s of sources) assert.match(s, /^\.\.?\//, `${f}: ${s}`)
  }
})

test('source matcher sees quotes of both kinds and dynamic import', () => {
  const sample = [`import a from 'x'`, `import b from "y"`, `const c = import('z')`, `export * from './ok.js'`].join('\n')
  assert.deepEqual(sourcesOf(sample), ['x', 'y', 'z', './ok.js'])
})

test('vendor/fflate.module.js is self-contained and exports unzipSync and zipSync', async () => {
  const text = readFileSync(fileURLToPath(new URL('../vendor/fflate.module.js', import.meta.url)), 'utf8')
  assert.deepEqual(sourcesOf(text), [])
  const m = await import('../vendor/fflate.module.js')
  assert.equal(typeof m.unzipSync, 'function')
  assert.equal(typeof m.zipSync, 'function')
})
