// Guarda el modelo ya procesado en IndexedDB (solo en este navegador) para no reprocesar al recargar.
const DB = 'atlas-v2', STORE = 'model', KEY = 'current'
const open = () => new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1)
  r.onupgradeneeded = () => r.result.createObjectStore(STORE)
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
})
const tx = async (mode, fn) => {
  const db = await open()
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode); const req = fn(t.objectStore(STORE))
    t.oncomplete = () => res(req?.result); t.onerror = () => rej(t.error)
  })
}
export const saveModel = (m) => tx('readwrite', (s) => s.put(m, KEY)).catch(() => {})
export const loadModel = () => tx('readonly', (s) => s.get(KEY)).catch(() => null)
export const clearModel = () => tx('readwrite', (s) => s.delete(KEY)).catch(() => {})
