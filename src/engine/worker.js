// Web Worker: lee y procesa el Timeline fuera del hilo principal (la página no se congela).
import { buildModel, TimelineError } from './timeline'

self.onmessage = async ({ data: { file, geoUrl } }) => {
  const post = (stage, p) => self.postMessage({ type: 'progress', stage, p })
  try {
    post('leyendo', 0.01)
    const [text, geo] = await Promise.all([file.text(), fetch(geoUrl).then((r) => r.json())])
    let raw
    try { raw = JSON.parse(text) } catch { throw new TimelineError('json') }
    const M = buildModel(raw, geo, { onProgress: post })
    const e = M.events
    self.postMessage({ type: 'done', model: M }, [e.c.buffer, e.d.buffer, e.k.buffer, e.s.buffer, e.m.buffer])
  } catch (err) {
    self.postMessage({ type: 'error', code: err instanceof TimelineError ? err.message : 'interno', detail: String(err?.message || err) })
  }
}
