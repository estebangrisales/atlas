// Línea de tiempo de logros: en qué día y en qué zona se alcanzó cada nivel.
// La zona es un hexágono H3 de resolución 7 (~5 km²): ubica el logro en el área sin señalar un punto exacto.
import { cellToParent, cellToLatLng, latLngToCell } from 'h3-js'
import { isDuplicate, presentModes, RULES, SRC_BIT, ALL_SOURCES, CO2_KG_PER_KM } from './data.js'

export const LEVELS = ['Bronce', 'Plata', 'Oro', 'Platino']
// Umbrales compartidos con la pestaña Logros
export const MEDALS = {
  ciudad: { name: 'Cartógrafo', th: [1, 5, 10, 20], unit: '% de la CDMX' },
  alcaldias: { name: 'Chilango completo', th: [4, 8, 12, 16], unit: 'alcaldías' },
  colonias: { name: 'Coleccionista de colonias', th: [50, 150, 300, 600], unit: 'colonias' },
  km: { name: 'Kilometraje', th: [500, 2000, 5000, 10000], unit: 'km' },
  bici: { name: 'Pedal urbano', th: [50, 250, 500, 1000], unit: 'viajes en bici' },
  co2: { name: 'Aire limpio', th: [10, 50, 100, 250], unit: 'kg de CO₂' },
  racha: { name: 'Constancia', th: [7, 30, 60, 100], unit: 'días seguidos' },
}

const DAY = 86400000
const AREA_RES = 7
const areaOfCell = (h) => cellToParent(h, AREA_RES)
const areaOfPoint = (p) => (p ? latLngToCell(p[1], p[0], AREA_RES) : null)   // p = [lng, lat]

// Recorre el periodo en orden y registra cada nivel cuando se cruza su umbral.
export function medalTimeline(D, from, to) {
  const out = []
  const modes = Object.fromEntries(presentModes(D).map((m) => [m, true]))
  const f = { from, to, sources: ALL_SOURCES, modes }
  const level = Object.fromEntries(Object.keys(MEDALS).map((k) => [k, 0]))
  const check = (id, value, at, area) => {
    const th = MEDALS[id].th
    while (level[id] < th.length && value >= th[level[id]]) {
      out.push({ id, level: level[id] + 1, value: th[level[id]], at, area })
      level[id]++
    }
  }

  // 1 · Celdas: CDMX explorada, alcaldías y colonias (eventos ordenados por día)
  const { ev } = D
  let mask = 0
  for (const k in SRC_BIT) mask |= SRC_BIT[k]
  const modeOk = ev.modes.map((m) => !!modes[m])
  const d0 = Math.floor(from / DAY), d1 = Math.floor((to - 1) / DAY)
  const idx = []
  for (let i = 0; i < ev.c.length; i++) if (ev.d[i] >= d0 && ev.d[i] <= d1 && (ev.s[i] & mask) && modeOk[ev.m[i]]) idx.push(i)
  idx.sort((a, b) => ev.d[a] - ev.d[b])
  const explDays = new Uint16Array(D.n), lastDay = new Int32Array(D.n).fill(-1)
  const seenCol = new Set(), explAreas = new Set()
  let cdmxExpl = 0
  for (const i of idx) {
    const c = ev.c[i], d = ev.d[i], at = d * DAY
    const col = D.colonia[c]
    if (col >= 0 && !seenCol.has(col)) { seenCol.add(col); check('colonias', seenCol.size, at, areaOfCell(D.h3[c])) }
    if (ev.k[i] === 1 && lastDay[c] !== d) {
      lastDay[c] = d
      if (++explDays[c] === RULES.exploredMinDays) {
        if (D.zona[c] === 0) { cdmxExpl++; check('ciudad', (100 * cdmxExpl) / D.totals.cdmx, at, areaOfCell(D.h3[c])) }
        const a = D.area[c]
        if (a >= 0 && D.meta.areas[a]?.tipo === 'alcaldia' && !explAreas.has(a)) {
          explAreas.add(a); check('alcaldias', explAreas.size, at, areaOfCell(D.h3[c]))
        }
      }
    }
  }

  // 2 · Viajes deduplicados: kilómetros, Ecobici, CO₂ y racha de días
  const trips = D.trips.filter((t) => t.s >= from && t.s < to && modes[t.mode] && !isDuplicate(t, D, f)).sort((a, b) => a.s - b.s)
  let km = 0, bici = 0, co2 = 0, streak = 0, prevDay = null
  for (const t of trips) {
    const area = areaOfPoint(t.d || t.o)
    km += (t.dist || 0) / 1000; check('km', km, t.s, area)
    if (t.mode === 'bicicleta') { bici++; co2 += ((t.dist || 0) / 1000) * CO2_KG_PER_KM; check('bici', bici, t.s, area); check('co2', co2, t.s, area) }
    const day = Math.floor(t.s / DAY)
    if (day !== prevDay) { streak = prevDay != null && day === prevDay + 1 ? streak + 1 : 1; prevDay = day; check('racha', streak, t.s, area) }
  }

  out.sort((a, b) => a.at - b.at)
  for (const m of out) {
    const [lat, lng] = m.area ? cellToLatLng(m.area) : [null, null]
    m.lngLat = m.area ? [lng, lat] : null
    m.name = MEDALS[m.id].name
    m.levelName = LEVELS[m.level - 1]
  }
  return out
}
