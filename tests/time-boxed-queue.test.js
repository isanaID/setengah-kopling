// Antrean kerja yang dibagi ke beberapa frame (Task 9 fix round 2): tiap job adalah iterator yang
// mengerjakan satu potong kecil per next(). Jam disuntikkan, jadi test ini tidak butuh three.js
// maupun performance.now(): job palsu memajukan jam sebanyak biaya tiap potongnya.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createTimeBoxedQueue } from '../src/time-boxed-queue.js'

/** Jam palsu, antrean dengan budget `budgetMs`, dan catatan hasil serta galat. */
function setup(budgetMs) {
  const clock = { t: 0 }
  const done = []
  const errors = []
  const queue = createTimeBoxedQueue({
    budgetMs,
    now: () => clock.t,
    onDone: (key, result) => done.push([key, result]),
    onError: (key, error) => errors.push([key, error.message]),
  })
  return { clock, done, errors, queue, log: [] }
}

/**
 * Job palsu: potong ke-k memajukan jam costs[k] ms dan mencatat `<nama><k>`. Kalau ditutup sebelum
 * selesai (dibatalkan atau galat), finally mencatat `<nama> dibebaskan`. failAt: potong yang melempar.
 */
function fakeJob({ clock, log }, name, costs, failAt = -1) {
  return (function* steps() {
    let finished = false
    try {
      for (let k = 0; k < costs.length; k++) {
        clock.t += costs[k]
        if (k === failAt) throw new Error(`${name} rusak`)
        log.push(`${name}${k}`)
        if (k < costs.length - 1) yield
      }
      finished = true
      return `${name}-hasil`
    } finally {
      if (!finished) log.push(`${name} dibebaskan`)
    }
  })()
}

test('work stops once the frame budget is used up and resumes where it left off on the next step', () => {
  const s = setup(5)
  s.queue.add('a', fakeJob(s, 'a', [2, 2, 2, 2, 2]))
  s.queue.step()
  assert.deepEqual(s.log, ['a0', 'a1', 'a2'], 'berhenti sesudah potong yang melewati budget')
  assert.equal(s.clock.t, 6, 'satu frame memakai paling banyak budget + satu potong')
  assert.deepEqual(s.done, [])
  assert.equal(s.queue.size, 1, 'job setengah jadi masih dihitung')
  s.queue.step()
  assert.deepEqual(s.log, ['a0', 'a1', 'a2', 'a3', 'a4'], 'tidak ada potong yang diulang atau dilewati')
  assert.deepEqual(s.done, [['a', 'a-hasil']])
  assert.equal(s.queue.size, 0)
})

test('a unit longer than the budget still runs, one per step, so a job always finishes', () => {
  const s = setup(5)
  s.queue.add('a', fakeJob(s, 'a', [8, 8, 8]))
  s.queue.step()
  assert.deepEqual(s.log, ['a0'])
  s.queue.step()
  assert.deepEqual(s.log, ['a0', 'a1'])
  s.queue.step()
  assert.deepEqual(s.done, [['a', 'a-hasil']])
})

test('jobs run one at a time in the order they were added, and a finished job ends the step', () => {
  const s = setup(100)
  s.queue.add('a', fakeJob(s, 'a', [1, 1]))
  s.queue.add('b', fakeJob(s, 'b', [1]))
  assert.equal(s.queue.size, 2)
  s.queue.step()
  assert.deepEqual(s.log, ['a0', 'a1'], 'b belum mulai walau budget masih sisa')
  assert.deepEqual(s.done, [['a', 'a-hasil']])
  assert.equal(s.queue.size, 1)
  s.queue.step()
  assert.deepEqual(s.done, [['a', 'a-hasil'], ['b', 'b-hasil']])
  assert.equal(s.queue.size, 0)
  s.queue.step()
  assert.equal(s.clock.t, 3, 'antrean kosong tidak bekerja')
})

test('cancelling the job being built closes it and frees its partial work; the next job starts next step', () => {
  const s = setup(5)
  s.queue.add('a', fakeJob(s, 'a', [2, 2, 2, 2, 2]))
  s.queue.add('b', fakeJob(s, 'b', [1]))
  s.queue.step()
  s.queue.cancel('a')
  assert.deepEqual(s.log, ['a0', 'a1', 'a2', 'a dibebaskan'])
  assert.equal(s.queue.size, 1)
  s.queue.step()
  assert.deepEqual(s.log.slice(4), ['b0'], 'a tidak dilanjutkan')
  assert.deepEqual(s.done, [['b', 'b-hasil']], 'job yang dibatalkan tidak pernah selesai')
})

test('cancelling a waiting job drops it without running any of it', () => {
  const s = setup(5)
  s.queue.add('a', fakeJob(s, 'a', [1]))
  s.queue.add('b', fakeJob(s, 'b', [1]))
  s.queue.cancel('b')
  s.queue.cancel('tidak-ada')   // kunci yang tidak dikenal diabaikan
  assert.equal(s.queue.size, 1)
  s.queue.step()
  s.queue.step()
  assert.deepEqual(s.log, ['a0'])
  assert.deepEqual(s.done, [['a', 'a-hasil']])
})

test('adding a key again closes its old job first, and only the new job finishes', () => {
  const s = setup(3)
  s.queue.add('a', fakeJob(s, 'a', [2, 2, 2, 2]))
  s.queue.step()
  assert.deepEqual(s.log, ['a0', 'a1'])
  s.queue.add('a', fakeJob(s, 'baru', [1]))
  assert.deepEqual(s.log, ['a0', 'a1', 'a dibebaskan'])
  assert.equal(s.queue.size, 1)
  s.queue.step()
  assert.deepEqual(s.done, [['a', 'baru-hasil']])
})

test('clear closes the job being built and drops the waiting ones', () => {
  const s = setup(3)
  s.queue.add('a', fakeJob(s, 'a', [2, 2, 2]))
  s.queue.add('b', fakeJob(s, 'b', [1]))
  s.queue.step()
  s.queue.clear()
  assert.deepEqual(s.log, ['a0', 'a1', 'a dibebaskan'])
  assert.equal(s.queue.size, 0)
  s.queue.step()
  assert.deepEqual(s.done, [])
})

test('a job that throws is reported with its key, its partial work is freed, and the queue moves on', () => {
  const s = setup(100)
  s.queue.add('a', fakeJob(s, 'a', [1, 1, 1], 1))
  s.queue.add('b', fakeJob(s, 'b', [1]))
  s.queue.step()
  assert.deepEqual(s.errors, [['a', 'a rusak']])
  assert.deepEqual(s.log, ['a0', 'a dibebaskan'])
  assert.equal(s.queue.size, 1)
  s.queue.step()
  assert.deepEqual(s.done, [['b', 'b-hasil']])
})

test('refuses a budget that is not a positive number, or a missing clock or callback', () => {
  const ok = { budgetMs: 4, now: () => 0, onDone: () => {}, onError: () => {} }
  assert.doesNotThrow(() => createTimeBoxedQueue(ok))
  for (const budgetMs of [0, -1, Number.NaN, Infinity, '4']) {
    assert.throws(() => createTimeBoxedQueue({ ...ok, budgetMs }), TypeError, `budget ${budgetMs}`)
  }
  for (const name of ['now', 'onDone', 'onError']) {
    assert.throws(() => createTimeBoxedQueue({ ...ok, [name]: undefined }), TypeError, name)
  }
  assert.throws(() => createTimeBoxedQueue(ok).add('a', {}), TypeError, 'job harus iterator')
})
