import test from 'node:test'
import assert from 'node:assert/strict'
import { runTx, result } from '../src/map-store.js'

// A fake IndexedDB connection: enough of IDBDatabase / IDBTransaction / IDBRequest for runTx.
// Events are fired by hand, in the order a real browser fires them.
function fakeDb() {
  const log = []
  const tx = {
    error: null,
    aborted: false,
    objectStore(name) {
      return {
        put(value) {
          const req = { error: null, result: undefined }
          log.push(['put', name, value])
          tx.requests.push(req)
          return req
        },
      }
    },
    abort() { tx.aborted = true; log.push(['abort']) },
    requests: [],
  }
  return { log, tx, transaction: (names, mode) => { log.push(['transaction', names, mode]); return tx } }
}

const tick = () => new Promise((r) => setImmediate(r))

/** A request that fails: request onerror, then the bubbled tx onerror (tx.error still null), then onabort. */
function failRequest(tx, req, error) {
  req.error = error
  const event = { target: req, type: 'error' }
  req.onerror?.(event)
  tx.onerror?.(event)
  tx.error = error
  tx.onabort?.({ target: tx, type: 'abort' })
}

test('runTx resolves with the work value once the transaction completes', async () => {
  const db = fakeDb()
  const p = runTx(db, ['packs'], 'readwrite', (s) => { s.packs.put({ id: 'a' }); return 42 })
  await tick()
  db.tx.oncomplete()
  assert.equal(await p, 42)
})

test('a failed request rejects runTx with the real error, never null', async () => {
  const db = fakeDb()
  const boom = new Error('ConstraintError: key already exists')
  const p = runTx(db, ['packs'], 'readwrite', (s) => result(s.packs.put({ id: 'a' })))
  await tick()
  failRequest(db.tx, db.tx.requests[0], boom)
  const rejected = await p.then(() => 'resolved', (e) => e)
  assert.notEqual(rejected, null, 'rejection value must not be null')
  assert.equal(rejected, boom)
})

test('a request error without an error object still rejects with an Error', async () => {
  const db = fakeDb()
  const p = runTx(db, ['packs'], 'readwrite', (s) => result(s.packs.put({ id: 'a' })))
  await tick()
  failRequest(db.tx, db.tx.requests[0], null)
  const rejected = await p.then(() => 'resolved', (e) => e)
  assert.ok(rejected instanceof Error, `got ${rejected}`)
})

test('an abort without tx.error rejects with an Error, never null', async () => {
  const db = fakeDb()
  const p = runTx(db, ['packs'], 'readwrite', () => undefined)
  await tick()
  db.tx.onabort({ target: db.tx })
  const rejected = await p.then(() => 'resolved', (e) => e)
  assert.ok(rejected instanceof Error, `got ${rejected}`)
})

test('a synchronous throw inside work aborts the transaction and rethrows, so nothing queued commits', async () => {
  const db = fakeDb()
  const clone = new Error('DataCloneError')
  const p = runTx(db, ['packFiles', 'packs'], 'readwrite', (s) => {
    s.packFiles.put({ id: 'half' })
    throw clone
  })
  const rejected = await p.then(() => 'resolved', (e) => e)
  assert.equal(rejected, clone)
  assert.equal(db.tx.aborted, true, 'transaction must be aborted')
  assert.deepEqual(db.log.at(-1), ['abort'])
})

test('result rejects with the request error, or an Error when the request has none', async () => {
  const req = { error: null }
  const p = result(req)
  req.onerror({ target: req })
  const rejected = await p.then(() => 'resolved', (e) => e)
  assert.ok(rejected instanceof Error)
})
