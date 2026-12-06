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

/** Menutup job `key`, yang sedang dibuat atau yang menunggu; return() menjalankan finally-nya. */
function cancelJob(state, key) {
  let job = null
  if (state.active?.key === key) {
    job = state.active.job
    state.active = null
  } else if (state.waiting.has(key)) {
    job = state.waiting.get(key)
    state.waiting.delete(key)
  }
  job?.return?.()
}

/** Job tertua yang menunggu, dikeluarkan dari antrean: { key, job }, atau null. */
function takeNext(waiting) {
  const first = waiting.entries().next()
  if (first.done) return null
  const [key, job] = first.value
  waiting.delete(key)
  return { key, job }
}

/** Satu potong job aktif. @returns {boolean} true kalau step harus berhenti (job selesai atau gagal) */
function runUnit(state, { onDone, onError }) {
  const { key, job } = state.active
  let result
  try {
    result = job.next()
  } catch (error) {
    state.active = null   // generator yang melempar sudah tertutup, finally-nya sudah jalan
    onError(key, error)
    return true
  }
  if (!result.done) return false
  state.active = null
  onDone(key, result.value)
  return true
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
  const { budgetMs, now } = options
  // waiting: kunci → job yang belum mulai, urut masuk; active: { key, job } yang sedang dibuat
  const state = { waiting: new Map(), active: null }
  const cancel = (key) => cancelJob(state, key)
  return {
    add(key, job) {
      if (!isIterator(job)) throw new TypeError(`createTimeBoxedQueue.add(${key}): job harus iterator`)
      cancel(key)
      state.waiting.set(key, job)
    },
    cancel,
    clear() {
      for (const key of [...(state.active ? [state.active.key] : []), ...state.waiting.keys()]) cancel(key)
    },
    step() {
      const start = now()
      for (;;) {
        state.active ??= takeNext(state.waiting)
        if (!state.active || runUnit(state, options) || now() - start >= budgetMs) return
      }
    },
    get size() { return state.waiting.size + (state.active ? 1 : 0) },
  }
}
