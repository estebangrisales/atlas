// Mide el costo del motor y de cada paso de la reproducción con un Timeline real.
import { readFileSync } from 'fs'
import { performance as P } from 'perf_hooks'
import { buildModel } from '../src/engine/timeline.js'
import { compute, visibleModes, stepBounds, ALL_SOURCES, MODE_LABEL } from '../src/data.js'
import { medalTimeline } from '../src/medals.js'
const [tl] = process.argv.slice(2)
let t = P.now()
const raw = JSON.parse(readFileSync(tl, 'utf8')); const tParse = P.now() - t
const G = JSON.parse(readFileSync(new URL('../public/geo/index.json', import.meta.url)))
t = P.now(); const M = buildModel(raw, G); const tBuild = P.now() - t
// misma preparación que prepare() pero sin fetch de polígonos
const n = M.cells.h3.length, zona = Uint8Array.from(M.cells.zona), area = Int32Array.from(M.cells.area), colonia = Int32Array.from(M.cells.colonia)
const totals = { cdmx: 0, periferia: 0 }; for (const z of zona) { if (z === 0) totals.cdmx++; else if (z === 1) totals.periferia++ }
let dmin = Infinity, dmax = -Infinity; for (const d of M.events.d) { dmin = Math.min(dmin, d); dmax = Math.max(dmax, d) }
const D = { h3: M.cells.h3, n, zona, area, colonia, ev: M.events, totals, dmin, dmax, trips: M.trips, segments: M.segments, meta: M.meta, cellKm2: 0.105 }
const modes = Object.fromEntries(Object.keys(MODE_LABEL).map((m) => [m, true]))
const from = dmin * 864e5, to = (dmax + 1) * 864e5
const f = { from, to, sources: ALL_SOURCES, modes }
t = P.now(); for (let i = 0; i < 10; i++) compute(D, f); const tCompute = (P.now() - t) / 10
const steps = stepBounds(from, to, 'mes')
t = P.now(); for (const b of steps) compute(D, { ...f, to: b }); const tReplay = P.now() - t
t = P.now(); medalTimeline(D, from, to); const tMedals = P.now() - t
console.log({ celdas: n, eventos: M.events.c.length, viajes: M.trips.length, tramos: M.segments.length, pasosMes: steps.length })
console.log(`JSON.parse ${tParse.toFixed(0)} ms · motor ${tBuild.toFixed(0)} ms · compute ${tCompute.toFixed(1)} ms · reproducción completa (${steps.length} pasos) ${tReplay.toFixed(0)} ms · medallas ${tMedals.toFixed(0)} ms`)
