// Prueba de paridad V2 (motor JS) vs V1 (pipeline Python), solo con datos de Google.
// node tools/parity.mjs <Timeline.json> <carpeta de datos V1>
import { readFileSync } from 'fs'
import { buildModel } from '../src/engine/timeline.js'
const [tl, v1dir] = process.argv.slice(2)
const t0 = Date.now()
const raw = JSON.parse(readFileSync(tl, 'utf8'))
const G = JSON.parse(readFileSync(new URL('../public/geo/index.json', import.meta.url)))
const M = buildModel(raw, G, { since: Date.UTC(2019, 0, 1) })
console.log('V2 tiempo', (Date.now() - t0) / 1000, 's', M.summary)
const V = (f) => JSON.parse(readFileSync(v1dir + '/' + f, 'utf8'))
const vc = V('cells.json'), ve = V('events.json'), vt = V('trips.json')
const g = vt.trips.filter((t) => t.src === 'google')
const km = (ts) => Math.round(ts.reduce((a, t) => a + t.dist, 0) / 1000)
console.log('viajes google  V1', g.length, ' V2', M.trips.length)
console.log('km             V1', km(g), ' V2', km(M.trips))
console.log('confirmados    V1', g.filter((t) => t.seg.length).length, ' V2', M.trips.filter((t) => t.conf === 'confirmed').length)
console.log('tramos         V1', vt.segments.length, ' V2', M.segments.length)
// celdas exploradas (k=1) con bit de Google, en CDMX
const expl = (c, e, bit) => { const s = new Set(); for (let i = 0; i < e.c.length; i++) if (e.k[i] === 1 && (e.s[i] & bit)) s.add(c.h3[e.c[i]]); return s }
const a = expl(vc, ve, 1), b = expl(M.cells, M.events, 1)
const cd = (set, cells) => { const z = new Map(cells.h3.map((h, i) => [h, cells.zona[i]])); return [...set].filter((h) => z.get(h) === 0).length }
console.log('celdas exploradas (todas)  V1', a.size, ' V2', b.size, ' solo V1', [...a].filter((h) => !b.has(h)).length, ' solo V2', [...b].filter((h) => !a.has(h)).length)
const totV1 = vc.zona.filter((z) => z === 0).length, totV2 = M.cells.zona.filter((z) => z === 0).length
console.log('% CDMX explorada  V1', (100 * cd(a, vc) / totV1).toFixed(2), ' V2', (100 * cd(b, M.cells) / totV2).toFixed(2), ' (celdas CDMX', totV1, totV2, ')')
console.log('periferia V1', V('meta.json').areas.filter((x) => x.tipo === 'municipio').map((x) => x.nombre).join(', '))
console.log('periferia V2', M.meta.areas.filter((x) => x.tipo === 'municipio').map((x) => x.nombre).join(', '))
