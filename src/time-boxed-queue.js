// Pekerjaan berat yang dibagi ke beberapa frame. Tiap job adalah iterator (biasanya generator)
// yang mengerjakan satu potong kecil per next() dan mengembalikan hasilnya di akhir. step(),
// dipanggil sekali per frame, menjalankan potong demi potong dari job tertua dan berhenti begitu
// waktunya mencapai budget, jadi satu frame memakai paling banyak budget + satu potong. Satu job
// selesai dulu sebelum job berikutnya mulai, dan job yang selesai mengakhiri step itu.
// Job yang dibatalkan di tengah jalan ditutup dengan return(): blok finally generator-nya
// membebaskan hasil setengah jadi. Murni: jam disuntikkan, tanpa DOM dan three.js
// (tests/time-boxed-queue.test.js).

const isIterator = (job) => typeof job?.next === 'function'

function checkOptions({ budgetMs, now, onDone, onError }) {
  if (typeof budgetMs !== 'number' || !Number.isFinite(budgetMs) || budgetMs <= 0) {
    throw new TypeError(`createTimeBoxedQueue: budgetMs harus angka positif, dapat ${budgetMs}`)
  }
  for (const [name, fn] of [['now', now], ['onDone', onDone], ['onError', onError]]) {
    if (typeof fn !== 'function') throw new TypeError(`createTimeBoxedQueue: ${name} harus fungsi`)
  }
}

/**
 * @param {{budgetMs: number, now: () => number,
 *   onDone: (key: string, result: unknown) => void,
 *   onError: (key: string, error: unknown) => void}} options now dalam ms (performance.now)
 * @returns {{add: (key: string, job: Iterator<unknown>) => void, cancel: (key: string) => void,
 *   clear: () => void, step: () => void, readonly size: number}}
 *   add: antrekan job, menutup job lama dengan kunci yang sama; size: job menunggu + yang sedang dibuat.
 */
export function createTimeBoxedQueue(options) {
  checkOptions(options)
  const { budgetMs, now, onDone, onError } = options
  const waiting = new Map()   // kunci → job yang belum mulai, urut masuk
  let active = null           // { key, job } yang sedang dibuat

  function cancel(key) {
    let job = null
    if (active?.key === key) {
      job = active.job
      active = null
    } else if (waiting.has(key)) {
      job = waiting.get(key)
      waiting.delete(key)
    }
    job?.return?.()
  }

  function add(key, job) {
    if (!isIterator(job)) throw new TypeError(`createTimeBoxedQueue.add(${key}): job harus iterator`)
    cancel(key)
    waiting.set(key, job)
  }

  function clear() {
    for (const key of [...(active ? [active.key] : []), ...waiting.keys()]) cancel(key)
  }

  function takeNext() {
    const first = waiting.entries().next()
    if (first.done) return null
    const [key, job] = first.value
    waiting.delete(key)
    return { key, job }
  }

  /** Satu potong job aktif. @returns {boolean} true kalau step harus berhenti (job selesai atau gagal) */
  function runUnit() {
    const { key, job } = active
    let result
    try {
      result = job.next()
    } catch (error) {
      active = null   // generator yang melempar sudah tertutup, finally-nya sudah jalan
      onError(key, error)
      return true
    }
    if (!result.done) return false
    active = null
    onDone(key, result.value)
    return true
  }

  function step() {
    const start = now()
    for (;;) {
      active ??= takeNext()
      if (!active || runUnit() || now() - start >= budgetMs) return
    }
  }

  return { add, cancel, clear, step, get size() { return waiting.size + (active ? 1 : 0) } }
}
