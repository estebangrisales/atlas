// Carga de datos derivados y cálculo del estado de exploración para un conjunto de filtros.
// El estado se reconstruye siempre a partir de los eventos (nunca se guardan copias del mapa).
import { getHexagonAreaAvg } from 'h3-js'

// V2 solo lee Google Timeline; se conserva el bit de fuente para reutilizar el cálculo de V1
export const SRC_BIT = { google: 1 }
export const ALL_SOURCES = { google: true }
export const MODE_LABEL = {
  auto: 'Auto o moto', caminata: 'Caminata', transporte_publico: 'Transporte público', bicicleta: 'Bicicleta',
  moto: 'Moto', avion: 'Avión', desconocido: 'Desconocido', lugar: 'Visitas (lugares)', dudoso: 'Bici o transporte (dudoso)',
}
export const CONF_LABEL = {
  confirmed: 'Confirmed Track', od_only: 'Origin-Destination Only', estimated: 'Estimated Route', event: 'Location Event',
}
// Criterios del Fog of War (coinciden con pipeline/config.py)
export const RULES = { exploredMinDays: 1, highMinDays: 8 }
export const STATE = { UNKNOWN: 0, DISCOVERED: 1, EXPLORED: 2, HIGH: 3 }
export const STATE_LABEL = ['Unknown', 'Discovered', 'Explored', 'Highly Explored']

const DAY = 86400000
// Emisión media de un auto particular en ciudad (kg CO₂ por km). Supuesto documentado en el README.
export const CO2_KG_PER_KM = 0.17
export const dayToDate = (d) => new Date(d * DAY)
export const dateToDay = (s) => Math.floor(Date.parse(s + 'T00:00:00Z') / DAY)
// Las horas se guardaron como hora local de CDMX "ingenua": se leen en UTC para no desplazarlas.
export const fmtDate = (msOrDate) =>
  new Date(msOrDate).toLocaleDateString('es-MX', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' })
export const fmtTime = (ms) =>
  new Date(ms).toLocaleTimeString('es-MX', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' })

const GEO = './geo/'
const getGeo = (f) => fetch(GEO + f).then((r) => r.json())

// Procesa el Timeline del usuario en un Web Worker y devuelve el modelo (sin tocar la red con sus datos).
export function processTimeline(file, onProgress) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' })
    w.onmessage = ({ data }) => {
      if (data.type === 'progress') onProgress?.(data.stage, data.p)
      else { w.terminate(); data.type === 'done' ? resolve(data.model) : reject(Object.assign(new Error(data.code), data)) }
    }
    w.onerror = (e) => { w.terminate(); reject(Object.assign(new Error('interno'), { detail: e.message })) }
    w.postMessage({ file, geoUrl: new URL(GEO + 'index.json', location.href).href })
  })
}

// Del modelo a la estructura que usa la interfaz (índices, totales y polígonos para dibujar)
export async function prepare(M) {
  const [alcaldias, municipiosAll] = await Promise.all([getGeo('alcaldias.geojson'), getGeo('municipios.geojson')])
  const munArea = new Map(M.periphMun)
  const municipios = { type: 'FeatureCollection', features: municipiosAll.features
    .filter((f) => munArea.has(f.properties.mun_id))
    .map((f) => ({ ...f, properties: { ...f.properties, area_id: munArea.get(f.properties.mun_id) } })) }
  const { cells, events } = M
  const n = cells.h3.length
  const ev = { c: Int32Array.from(events.c), d: Int32Array.from(events.d), k: Uint8Array.from(events.k),
    s: Uint8Array.from(events.s), m: Uint8Array.from(events.m), modes: events.modes }
  const zona = Uint8Array.from(cells.zona), area = Int32Array.from(cells.area), colonia = Int32Array.from(cells.colonia)
  const totals = { cdmx: 0, periferia: 0 }
  const areaCells = new Map(), colCells = new Map()
  for (let i = 0; i < n; i++) {
    if (zona[i] === 0) totals.cdmx++
    else if (zona[i] === 1) totals.periferia++
    if (area[i] >= 0) areaCells.set(area[i], (areaCells.get(area[i]) || 0) + 1)
    if (colonia[i] >= 0) colCells.set(colonia[i], (colCells.get(colonia[i]) || 0) + 1)
  }
  let dmin = Infinity, dmax = -Infinity
  for (const d of ev.d) { if (d < dmin) dmin = d; if (d > dmax) dmax = d }
  return {
    h3: cells.h3, n, zona, area, colonia, ev, totals, areaCells, colCells, dmin, dmax,
    trips: M.trips, segments: M.segments, links: [], meta: M.meta, alcaldias, municipios, summary: M.summary,
    loadColonias: () => getGeo('colonias.geojson'),
    cellKm2: getHexagonAreaAvg(9, 'km2'),
  }
}

// Modos realmente presentes en los datos (solo se muestran esos filtros).
// Los vuelos quedan fuera: ATLAS mide cómo te mueves por la ciudad, no viajes en avión.
const EXCLUDED_MODES = new Set(['avion'])
// Sin filtro propio: siguen contando en la exploración cuando están todos los medios activos
export const HIDDEN_MODES = ['moto', 'desconocido', 'lugar']
export function presentModes(D) {
  const s = new Set(D.trips.map((t) => t.mode))
  return Object.keys(MODE_LABEL).filter((m) => !EXCLUDED_MODES.has(m) && (s.has(m) || m === 'lugar'))
}
export const visibleModes = (D) => presentModes(D).filter((m) => !HIDDEN_MODES.includes(m))

export function tripVisible(t, f) {
  if (t.s < f.from || t.s >= f.to) return false
  if (!f.sources[t.src]) return false
  if (!f.modes[t.mode]) return false
  return true
}

// Un viaje de Google vinculado a Ecobici/Uber se cuenta una sola vez cuando la otra fuente está activa.
export function isDuplicate(t, D, f) {
  if (t.dup_of == null) return false
  const o = D.trips[t.dup_of]
  return f.sources[o.src] && tripVisible(o, f)
}

export function compute(D, f) {
  const { n, ev } = D
  const disc = new Uint8Array(n)
  const passDays = new Uint16Array(n)
  const lastDay = new Int32Array(n).fill(-1)
  const firstDay = new Int32Array(n).fill(-1)
  const firstExpl = new Int32Array(n).fill(-1)     // primer día con recorrido confirmado (para resaltar lo recién revelado)
  const d0 = Math.floor(f.from / DAY), d1 = Math.floor((f.to - 1) / DAY)
  let mask = 0
  for (const k in SRC_BIT) if (f.sources[k]) mask |= SRC_BIT[k]
  const modeOk = ev.modes.map((m) => !!f.modes[m])
  for (let i = 0; i < ev.c.length; i++) {
    const d = ev.d[i]
    if (d < d0 || d > d1) continue
    if (!(ev.s[i] & mask) || !modeOk[ev.m[i]]) continue
    const c = ev.c[i]
    disc[c] = 1
    if (firstDay[c] < 0) firstDay[c] = d
    if (ev.k[i] === 1 && lastDay[c] !== d) { passDays[c]++; lastDay[c] = d; if (firstExpl[c] < 0) firstExpl[c] = d }
  }
  const state = new Uint8Array(n)
  const cnt = { cdmx: [0, 0, 0, 0], periferia: [0, 0, 0, 0], externo: [0, 0, 0, 0] }
  const areaExpl = new Map(), areaDisc = new Map(), colDisc = new Map(), colExpl = new Map()
  for (let c = 0; c < n; c++) {
    let s = 0
    if (passDays[c] >= RULES.highMinDays) s = 3
    else if (passDays[c] >= RULES.exploredMinDays) s = 2
    else if (disc[c]) s = 1
    state[c] = s
    const z = ['cdmx', 'periferia', 'externo'][D.zona[c]]
    cnt[z][s]++
    if (s && D.area[c] >= 0) {
      areaDisc.set(D.area[c], (areaDisc.get(D.area[c]) || 0) + 1)
      if (s >= 2) areaExpl.set(D.area[c], (areaExpl.get(D.area[c]) || 0) + 1)
    }
    if (s && D.colonia[c] >= 0) {
      colDisc.set(D.colonia[c], (colDisc.get(D.colonia[c]) || 0) + 1)
      if (s >= 2) colExpl.set(D.colonia[c], (colExpl.get(D.colonia[c]) || 0) + 1)
    }
  }

  // Viajes (deduplicados)
  const trips = D.trips.filter((t) => tripVisible(t, f))
  const counted = trips.filter((t) => !isDuplicate(t, D, f))
  const bySrc = {}, byMode = {}
  let km = 0, ms = 0
  // Bicicleta (lo que Google detectó como ciclismo): km y CO₂ que se habría emitido en auto
  const bike = { viajes: 0, km: 0, horas: 0, co2kg: 0 }
  for (const t of counted) {
    bySrc[t.src] = (bySrc[t.src] || 0) + 1
    byMode[t.mode] = (byMode[t.mode] || 0) + 1
    km += (t.dist || 0) / 1000
    ms += Math.max(0, t.e - t.s)
    if (t.mode === 'bicicleta') { bike.viajes++; bike.km += t.dist / 1000; bike.horas += (t.e - t.s) / 3600000 }
  }
  bike.co2kg = bike.km * CO2_KG_PER_KM
  const expl = (z) => cnt[z][2] + cnt[z][3]
  const disco = (z) => cnt[z][1] + cnt[z][2] + cnt[z][3]
  const T = D.totals
  return {
    state, passDays, firstDay, firstExpl, trips, counted, bySrc, byMode, km, hours: ms / 3600000, bike,
    cnt, areaExpl, areaDisc, colDisc, colExpl,
    pct: {
      cdmx: T.cdmx ? expl('cdmx') / T.cdmx : 0,
      periferia: T.periferia ? expl('periferia') / T.periferia : 0,
      total: (T.cdmx + T.periferia) ? (expl('cdmx') + expl('periferia')) / (T.cdmx + T.periferia) : 0,
      cdmxDisc: T.cdmx ? disco('cdmx') / T.cdmx : 0,
    },
    exploredKm2: (expl('cdmx') + expl('periferia')) * D.cellKm2,
    discoveredKm2: (disco('cdmx') + disco('periferia')) * D.cellKm2,
    externos: disco('externo'),
    alcaldiasExpl: [...areaExpl.keys()].filter((a) => D.meta.areas[a]?.tipo === 'alcaldia').length,
    coloniasDisc: colDisc.size,
  }
}

// ---- Reproducción histórica: fronteras de paso según la granularidad (sin copias del mapa: solo fechas)
export const GRANULARITY = { dia: 'Día', semana: 'Semana', mes: 'Mes', anio: 'Año' }
export function stepBounds(from, to, gran) {
  const out = []
  const d = new Date(from)
  while (d.getTime() < to) {
    if (gran === 'dia') d.setUTCDate(d.getUTCDate() + 1)
    else if (gran === 'semana') d.setUTCDate(d.getUTCDate() + 7)
    else if (gran === 'mes') { d.setUTCMonth(d.getUTCMonth() + 1, 1) }
    else d.setUTCFullYear(d.getUTCFullYear() + 1, 0, 1)
    out.push(Math.min(d.getTime(), to))
  }
  return out
}
