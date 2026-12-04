// Evalúa la regla «dudoso» contra la V1 (el historial Ecobici real dice qué viajes eran bici).
import { readFileSync } from 'fs'
import { buildModel } from '../src/engine/timeline.js'
const [tl, v1dir] = process.argv.slice(2)
const M = buildModel(JSON.parse(readFileSync(tl, 'utf8')), JSON.parse(readFileSync(new URL('../public/geo/index.json', import.meta.url))), { since: Date.UTC(2019, 0, 1) })
const V = JSON.parse(readFileSync(v1dir + '/trips.json', 'utf8')).trips
const eco = V.filter((t) => t.src === 'ecobici'); const e0 = Math.min(...eco.map((t) => t.s)), e1 = Math.max(...eco.map((t) => t.s))
const c = {}
M.trips.forEach((t, i) => {
  const v = V[i]; if (v.s !== t.s) throw new Error('orden distinto en ' + i)
  if (t.s < e0 || t.s > e1 || t.x.pBike == null) return
  const truth = v.dup_of == null ? 'transporte real' : V[v.dup_of].src === 'ecobici' ? 'era Ecobici' : 'era ' + V[v.dup_of].src
  const k = `${truth.padEnd(16)} → ${t.mode}`; c[k] = (c[k] || 0) + 1
})
console.log(`Periodo con historial Ecobici (${new Date(e0).toISOString().slice(0, 10)} – ${new Date(e1).toISOString().slice(0, 10)})`)
for (const k of Object.keys(c).sort()) console.log(' ', k, c[k])
