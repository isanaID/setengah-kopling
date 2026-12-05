import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { validateLayout } from '../src/cockpit-pose.js'

// Runtime cockpit files (spec §7.2): six glb plus layout.json, budget 40 MB (spec §5, raised by Ruling 13).
const DIR = new URL('../assets/cockpit/', import.meta.url)
const GLB_FILES = ['cockpit.glb', 'wheel.glb', 'lever.glb', 'pedal-clutch.glb', 'pedal-brake.glb', 'pedal-gas.glb']
const BUDGET_BYTES = 40 * 1024 * 1024

const readLayout = () => JSON.parse(readFileSync(new URL('layout.json', DIR), 'utf8'))

test('layout.json passes validateLayout', () => {
  assert.doesNotThrow(() => validateLayout(readLayout()))
})

test('every part file named in layout.json exists in assets/cockpit/', () => {
  const { parts } = readLayout()
  for (const [key, part] of Object.entries(parts)) {
    assert.ok(statSync(new URL(part.file, DIR)).isFile(), `parts.${key}.file ${part.file} missing`)
  }
})

test('six glb plus layout.json stay within 40 MB', () => {
  const total = [...GLB_FILES, 'layout.json']
    .map(name => statSync(new URL(name, DIR)).size)
    .reduce((sum, size) => sum + size, 0)
  assert.ok(total <= BUDGET_BYTES, `cockpit files total ${total} bytes > ${BUDGET_BYTES}`)
})
