// Rem tangan terkunci saat mobil diletakkan di A pada peta nyata (plan peta-nyata-2, Task 7).
// Murni: tanpa DOM, tanpa three.js.

/**
 * @returns {{ engage: () => void,
 *   update: (raw: boolean, kind: 'button'|'axis') => boolean,
 *   readonly latched: boolean }}
 *   update mengembalikan rem tangan efektif = latched || raw. 'button': kunci lepas pada tekan
 *   pertama sesudah engage; tombol yang sedang ditahan saat engage harus dilepas dulu.
 *   'axis': kunci lepas begitu raw false.
 */
export function createHandbrakeLatch() {
  let latched = false
  let armed = false   // 'button': raw sudah pernah false sesudah engage, jadi tekan berikutnya melepas
  return {
    engage() { latched = true; armed = false },
    update(raw, kind) {
      if (latched) {
        if (kind === 'axis') latched = raw
        else if (!raw) armed = true
        else if (armed) latched = false
      }
      return latched || raw
    },
    get latched() { return latched },
  }
}
