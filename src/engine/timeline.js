// Motor de ATLAS V2: convierte el Timeline.json exportado desde el teléfono en el modelo que dibuja la app.
// Es un port directo de la parte de Google de atlas/pipeline/build.py (V1). Corre dentro de un Web Worker.
import { latLngToCell, cellToParent, uncompactCells, getResolution, gridDisk } from 'h3-js'

export const RULES = {
  H3_RES: 9,
  SAMPLE_M: 40,          // muestreo a lo largo de un trazo para asignar celdas
  MAX_GAP_M: 400,        // dos puntos consecutivos forman tramo confirmado solo si están cerca…
  MAX_GAP_MIN: 5,        // …en espacio y en tiempo
  PERIPH_MIN_DAYS: 3,    // días con actividad para que un municipio del Edomex entre a la periferia
  TZ: 'America/Mexico_City',
  MAX_GROUND_KMH: 250,   // un viaje que no es avión y va más rápido es un error de GPS: se descarta
}
// Subir este número cuando cambie cómo se procesa el Timeline: los datos guardados con otra versión se descartan
export const ENGINE_VERSION = 6
export const MODES = ['auto', 'caminata', 'transporte_publico', 'bicicleta', 'moto', 'uber', 'avion', 'desconocido', 'lugar', 'dudoso']
const MI = Object.fromEntries(MODES.map((m, i) => [m, i]))
const MODE_G = {
  'in passenger vehicle': 'auto', walking: 'caminata', 'in bus': 'transporte_publico', 'in subway': 'transporte_publico',
  'in tram': 'transporte_publico', 'in train': 'transporte_publico', cycling: 'bicicleta', motorcycling: 'auto',   // Google casi nunca distingue moto de auto: se cuentan juntos
  running: 'caminata', flying: 'avion', 'in ferry': 'transporte_publico', unknown: 'desconocido',
}
const DAY = 86400000

// Google suele etiquetar como «autobús» los viajes en Ecobici. Cada viaje de transporte público se compara con
// dos perfiles (media ± desviación estándar), calibrados contra un historial Ecobici real (203 viajes, tools/nb.mjs):
//   distancia a la estación Ecobici más lejana (log10 m), longitud (log10 km) y velocidad (km/h).
// Probabilidades iniciales 50/50. Solo con P(bici) ≥ 0.9 pasa a bicicleta; si no, se respeta a Google (transporte).
export const TRANSIT_MODEL = {
  bici: { st: [1.97, 0.29], km: [0.38, 0.22], v: [9.75, 3.11] },
  transporte: { st: [2.63, 0.80], km: [0.71, 0.43], v: [14.72, 9.45] },
  hi: 0.9, lo: 0.9,
}
const logLik = (x, [mu, sd]) => -0.5 * ((x - mu) / sd) ** 2 - Math.log(sd)
export function bikeProbability(stationM, km, kmh) {
  // sin estación a menos de ~2 km se toma 5 km
  const x = { st: Math.log10(Math.min(5000, Math.max(10, stationM))), km: Math.log10(km + 0.1), v: kmh }
  const L = (c) => Object.keys(x).reduce((a, k) => a + logLik(x[k], TRANSIT_MODEL[c][k]), 0)
  return 1 / (1 + Math.exp(L('transporte') - L('bici')))
}

export class TimelineError extends Error {}

function hav(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.sqrt(a))
}
const geo = (s) => { const [a, b] = s.replace('geo:', '').split(','); return [parseFloat(a), parseFloat(b)] }
const r5 = (x) => Math.round(x * 1e5) / 1e5

// Hora local de CDMX «ingenua» en ms (como V1: se guarda la hora de pared y se lee en UTC).
// El desfase se calcula una vez por hora UTC y se reutiliza.
const tzCache = new Map()
const tzFmt = new Intl.DateTimeFormat('en-US', { timeZone: RULES.TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
function localMs(iso) {
  const utc = Date.parse(iso)
  const h = Math.floor(utc / 3600000)
  let off = tzCache.get(h)
  if (off === undefined) {
    const p = Object.fromEntries(tzFmt.formatToParts(new Date(h * 3600000)).map((x) => [x.type, x.value]))
    off = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - h * 3600000
    tzCache.set(h, off)
  }
  return utc + off
}

// ---------------------------------------------------------------- 1 · Lectura
export function parseTimeline(raw, { since = null } = {}) {
  let list = raw
  if (!Array.isArray(list)) {
    if (raw?.semanticSegments) list = raw.semanticSegments            // variante de exportación con envoltorio
    else if (raw?.locations || raw?.timelineObjects) throw new TimelineError('takeout')
    else throw new TimelineError('formato')
  }
  const acts = [], visits = [], pts = []
  let dropped = 0
  for (const x of list) {
    if (!x || !x.startTime) continue
    const s = localMs(x.startTime)
    if (since != null && s < since) continue
    const e = localMs(x.endTime || x.startTime)
    if (x.activity) {
      const a = x.activity
      if (!a.start || !a.end) continue
      const type = a.topCandidate?.type || 'unknown'
      const dist = parseFloat(a.distanceMeters || 0) || 0
      if (MODE_G[type] !== 'avion' && e > s && dist / 1000 / ((e - s) / 3600000) > RULES.MAX_GROUND_KMH) { dropped++; continue }
      acts.push({ s, e, mode: MODE_G[type] || 'desconocido', gtype: type, dist: parseFloat(a.distanceMeters || 0) || 0, o: geo(a.start), d: geo(a.end) })
    } else if (x.visit) {
      const v = x.visit.topCandidate
      if (!v?.placeLocation) continue
      const [lat, lon] = geo(v.placeLocation)
      visits.push({ s, e, lat, lon })
    } else if (x.timelinePath) {
      for (const p of x.timelinePath) {
        const [lat, lon] = geo(p.point)
        pts.push([s + 60000 * parseInt(p.durationMinutesOffsetFromStartTime || 0, 10), lat, lon])
      }
    }
  }
  if (!acts.length && !visits.length && !pts.length) throw new TimelineError('vacio')
  // sin duplicados y en orden temporal (igual que drop_duplicates + sort_values)
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
  const uniq = []
  for (const p of pts) { const q = uniq[uniq.length - 1]; if (!q || q[0] !== p[0] || q[1] !== p[1] || q[2] !== p[2]) uniq.push(p) }
  acts.sort((a, b) => a.s - b.s)
  return { acts, visits, pts: uniq, dropped }
}

// ---------------------------------------------------------------- 2 · Tramos confirmados
export function confirmedPieces(pts) {
  const pieces = []
  let cur = []
  for (const r of pts) {
    if (cur.length) {
      const p = cur[cur.length - 1]
      if (hav(p[1], p[2], r[1], r[2]) > RULES.MAX_GAP_M || (r[0] - p[0]) / 60000 > RULES.MAX_GAP_MIN) {
        if (cur.length >= 2) pieces.push(cur)
        cur = []
      }
    }
    cur.push(r)
  }
  if (cur.length >= 2) pieces.push(cur)
  // fuera tramos sin desplazamiento real (puntos repetidos en el mismo lugar)
  return pieces.filter((p) => p.some((q) => hav(p[0][1], p[0][2], q[1], q[2]) > 30))
}

// ---------------------------------------------------------------- 3 · Todo el modelo
// Índice de estaciones por celda H3 res 7 (~1.2 km) para medir distancias rápido
function stationIndex(list = []) {
  const idx = new Map()
  for (const [la, lo] of list) { const c = latLngToCell(la, lo, 7); (idx.get(c) || idx.set(c, []).get(c)).push([la, lo]) }
  return (la, lo) => {
    let best = Infinity
    for (const c of gridDisk(latLngToCell(la, lo, 7), 1)) for (const s of idx.get(c) || []) best = Math.min(best, hav(la, lo, s[0], s[1]))
    return best
  }
}

export function buildModel(raw, geoIndex, opts = {}) {
  const progress = opts.onProgress || (() => {})
  progress('leyendo', 0.05)
  const { acts, visits, pts, dropped } = parseTimeline(raw, opts)
  const nearStation = stationIndex(geoIndex.ecobici)
  for (const a of acts) {
    if (a.mode !== 'transporte_publico') continue
    const h = (a.e - a.s) / 3600000
    if (h <= 0) continue
    const p = bikeProbability(Math.max(nearStation(a.o[0], a.o[1]), nearStation(a.d[0], a.d[1])), a.dist / 1000, a.dist / 1000 / h)
    a.pBike = Math.round(p * 100) / 100
    a.mode = p >= TRANSIT_MODEL.hi ? 'bicicleta' : p < TRANSIT_MODEL.lo ? 'transporte_publico' : 'dudoso'
  }
  progress('trazando', 0.2)
  const pieces = confirmedPieces(pts)

  // Tramo → actividad que lo contiene (búsqueda binaria sobre los inicios ordenados)
  const owner = new Int32Array(pieces.length).fill(-1)
  for (let i = 0; i < pieces.length; i++) {
    const t0 = pieces[i][0][0], t1 = pieces[i][pieces[i].length - 1][0]
    let lo = 0, hi = acts.length
    while (lo < hi) { const m = (lo + hi) >> 1; if (acts[m].s <= t1) lo = m + 1; else hi = m }
    const j = lo - 1
    if (j >= 0 && acts[j].e >= t0) owner[i] = j
  }
  const segsOf = acts.map(() => [])
  owner.forEach((j, i) => { if (j >= 0) segsOf[j].push(i) })
  const trips = acts.map((a, j) => ({
    id: j, src: 'google', mode: a.mode, s: a.s, e: a.e, dist: Math.round(a.dist),
    o: [r5(a.o[1]), r5(a.o[0])], d: [r5(a.d[1]), r5(a.d[0])],
    conf: segsOf[j].length ? 'confirmed' : 'od_only', seg: segsOf[j], geom_from: null, dup_of: null, links: [], x: a.pBike != null ? { gtype: a.gtype, pBike: a.pBike } : { gtype: a.gtype },
  }))

  // Eventos de exploración: k=0 descubrimiento (punto), k=1 recorrido confirmado
  progress('celdas', 0.4)
  const ev = new Map()          // "celda|día|k|modo"
  const emit = (c, d, k, m) => { ev.set(c + '|' + d + '|' + k + '|' + m, 1) }
  const res = RULES.H3_RES
  pieces.forEach((p, i) => {
    const m = MI[owner[i] >= 0 ? trips[owner[i]].mode : 'desconocido'] ?? MI.desconocido
    for (let q = 1; q < p.length; q++) {
      const [t0, la0, lo0] = p[q - 1], [, la1, lo1] = p[q]
      const n = Math.max(1, Math.floor(hav(la0, lo0, la1, lo1) / RULES.SAMPLE_M))
      const d = Math.floor(t0 / DAY)
      let last = null
      for (let k = 0; k <= n; k++) {
        const f = k / n
        const c = latLngToCell(la0 + (la1 - la0) * f, lo0 + (lo1 - lo0) * f, res)
        if (c !== last) { emit(c, d, 1, m); last = c }
      }
    }
    if (i % 2000 === 0) progress('celdas', 0.4 + 0.35 * (i / pieces.length))
  })
  for (const t of trips) {
    const d = Math.floor(t.s / DAY), m = MI[t.mode] ?? MI.desconocido
    emit(latLngToCell(t.o[1], t.o[0], res), d, 0, m)
    emit(latLngToCell(t.d[1], t.d[0], res), d, 0, m)
  }
  for (const v of visits) emit(latLngToCell(v.lat, v.lon, res), Math.floor(v.s / DAY), 0, MI.lugar)

  // Territorio: colonias de CDMX (siempre) + municipios del Edomex con actividad suficiente
  progress('territorio', 0.8)
  const G = geoIndex
  const cellArea = new Map(), cellCol = new Map(), cellZone = new Map()
  const areas = G.alcaldias.map((a, i) => ({ id: i, nombre: a.nombre, tipo: 'alcaldia', zona: 'cdmx', clave: a.clave }))
  const colonias = G.colonias.map((c, i) => ({ id: i, nombre: c.nombre, alcaldia: c.alcaldia, clave: c.clave }))
  G.colonias.forEach((c, i) => {
    for (const h of uncompactCells(c.cells, res)) if (!cellArea.has(h)) { cellArea.set(h, c.alcaldia ?? -1); cellCol.set(h, i); cellZone.set(h, 0) }
  })
  const evDays = new Map()
  for (const key of ev.keys()) {
    const [c, d] = key.split('|')
    let s = evDays.get(c); if (!s) evDays.set(c, (s = new Set())); s.add(+d)
  }
  const munOf = new Map()         // celda compactada → municipio
  G.municipios.forEach((m, i) => { for (const h of m.cells) munOf.set(h, i) })
  const munDays = new Map()
  for (const [c, days] of evDays) {
    if (cellZone.has(c)) continue
    let mi
    for (let r = res; r >= 0 && mi === undefined; r--) mi = munOf.get(r === res ? c : cellToParent(c, r))
    if (mi === undefined) continue
    let s = munDays.get(mi); if (!s) munDays.set(mi, (s = new Set())); for (const d of days) s.add(d)
  }
  const periphMun = []
  G.municipios.forEach((m, i) => {
    const days = munDays.get(i)?.size || 0
    if (days < RULES.PERIPH_MIN_DAYS) return
    const aid = areas.length
    areas.push({ id: aid, nombre: m.nombre, tipo: 'municipio', zona: 'periferia', clave: m.clave, dias_actividad: days, mun: i })
    periphMun.push([i, aid])
    for (const h of uncompactCells(m.cells, res)) if (!cellArea.has(h)) { cellArea.set(h, aid); cellCol.set(h, -1); cellZone.set(h, 1) }
  })

  const h3 = [...cellArea.keys()]
  for (const c of evDays.keys()) if (!cellArea.has(c)) h3.push(c)
  const cidx = new Map(h3.map((c, i) => [c, i]))
  const cells = {
    res, h3,
    area: h3.map((c) => cellArea.get(c) ?? -1),
    colonia: h3.map((c) => cellCol.get(c) ?? -1),
    zona: h3.map((c) => cellZone.get(c) ?? 2),
  }
  const evs = [...ev.keys()].map((k) => { const [c, d, kk, m] = k.split('|'); return [cidx.get(c), +d, +kk, +m] }).sort((a, b) => a[1] - b[1])
  const events = {
    c: Int32Array.from(evs, (e) => e[0]), d: Int32Array.from(evs, (e) => e[1]), k: Uint8Array.from(evs, (e) => e[2]),
    s: new Uint8Array(evs.length).fill(1), m: Uint8Array.from(evs, (e) => e[3]), modes: MODES,
  }
  const segments = pieces.map((p) => p.map(([t, la, lo]) => [r5(lo), r5(la), Math.floor(t / 1000)]))
  progress('listo', 1)
  return {
    version: ENGINE_VERSION, cells, events, trips, segments, meta: { areas, colonias, places: [], stations: [] }, periphMun,
    summary: { descartados_por_velocidad: dropped, actividades: acts.length, visitas: visits.length, puntos: pts.length, tramos: pieces.length, eventos: evs.length },
  }
}

export { DAY, getResolution }
