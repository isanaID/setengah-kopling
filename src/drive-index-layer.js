// Antrean indeks DriveGraph (peta nyata 3, Task 2): petak yang dimuat TileStreamer diindeks graf jalan
// mobil AI dalam potong kecil di antrean time-boxed sendiri, terpisah dari antrean gambar
// createTileLayer (src/tile-mesh.js), jadi lalu lintas AI tetap jalan tanpa layer render. Petak yang
// siap: job lama ditutup, indeks lamanya dibuang, job baru diantrekan. Petak yang dilepas: job-nya
// ditutup dan indeksnya dibuang. Jam disuntikkan untuk test (tests/drive-index-layer.test.js).
import { createTimeBoxedQueue } from './time-boxed-queue.js'

/** Waktu pengindeksan per frame (ms). Satu frame memakai paling banyak ini ditambah satu potong
 *  (INDEX_POINTS_PER_STEP titik, src/drive-graph.js). */
export const DRIVE_INDEX_BUDGET_MS = 1

/**
 * @param {{indexSteps: (key: string) => Iterator<void>, dropTile: (key: string) => void}} graph DriveGraph
 * @param {{now?: () => number}} [options] now dalam ms; bawaan performance.now()
 * @returns {{attach: (streamer: object) => void, detach: () => void, step: () => void,
 *   readonly pendingCount: number}}
 */
export function createDriveIndexLayer(graph, { now = () => performance.now() } = {}) {
  const queue = createTimeBoxedQueue({
    budgetMs: DRIVE_INDEX_BUDGET_MS,
    now,
    onDone: () => {},   // indexSteps menyimpan hasilnya sendiri di graf
    // Petak tetap tergambar dan bisa dikendarai, hanya tanpa mobil AI di atasnya.
    onError: (key, error) => console.error(`Petak ${key} tidak bisa diindeks untuk graf jalan`, error),
  })
  let unsubscribe = []

  function remove(key) {
    queue.cancel(key)
    graph.dropTile(key)
  }

  function detach() {
    for (const off of unsubscribe) off()
    unsubscribe = []
    queue.clear()
  }

  function enqueue(key) {
    remove(key)
    queue.add(key, graph.indexSteps(key))
  }

  /**
   * Mengikuti `streamer` (onReady(tile) → off, onDrop(key) → off); streamer sebelumnya dilepas.
   * Petak yang sudah ada di streamer.world ikut diantrekan, karena onReady tidak memutar ulang petak
   * yang siap sebelum attach (petak start sesi peta, src/tile-streamer.js:51-60).
   */
  function attach(streamer) {
    detach()
    unsubscribe = [
      streamer.onReady((tile) => enqueue(tile.key)),
      streamer.onDrop(remove),
    ]
    for (const key of streamer.world.loadedKeys) enqueue(key)
  }

  return {
    attach, detach,
    /** Memakai sekitar DRIVE_INDEX_BUDGET_MS untuk petak yang menunggu; panggil sekali per frame. */
    step: () => queue.step(),
    /** Petak yang menunggu atau setengah terindeks. */
    get pendingCount() { return queue.size },
  }
}
