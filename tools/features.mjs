// Variables de cada viaje que Google etiquetó como transporte público, con la verdad de la V1 (Ecobici).
import { readFileSync } from 'fs'
import { buildModel } from '../src/engine/timeline.js'
const [tl, v1dir] = process.argv.slice(2)
const G = JSON.parse(readFileSync(new URL('../public/geo/index.json', import.meta.url)))
const M = buildModel(JSON.parse(readFileSync(tl, 'utf8')), G, { since: Date.UTC(2019, 0, 1) })
const V = JSON.parse(readFileSync(v1dir + '/trips.json', 'utf8')).trips
const hav = (a, b, c, d) => { const r = Math.PI / 180; const x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742000 * Math.asin(Math.sqrt(x)) }
const st = G.ecobici
const near = ([lo, la]) => Math.min(...st.map((s) => hav(la, lo, s[0], s[1])))
const eco = V.filter((t) => t.src === 'ecobici'); const e0 = Math.min(...eco.map((t) => t.s)), e1 = Math.max(...eco.map((t) => t.s))
export const rows = []
M.trips.forEach((t, i) => {
  if (t.s < e0 || t.s > e1 || !['transporte_publico', 'dudoso'].includes(t.mode)) return
  const v = V[i]; const y = v.dup_of == null ? 0 : V[v.dup_of].src === 'ecobici' ? 1 : -1
  if (y < 0) return
  const km = t.dist / 1000, h = (t.e - t.s) / 3600000
  const f = { st: Math.max(near(t.o), near(t.d)), km, v: km / h, min: h * 60, line: km / Math.max(0.05, hav(t.o[1], t.o[0], t.d[1], t.d[0]) / 1000) }
  // del trazo GPS: variación de velocidad y fracción de tiempo detenido (paradas de camión / semáforos)
  const sp = []
  for (const s of t.seg) { const p = M.segments[s]; for (let k = 1; k < p.length; k++) { const dt = p[k][2] - p[k - 1][2]; if (dt > 0) sp.push(hav(p[k - 1][1], p[k - 1][0], p[k][1], p[k][0]) / dt * 3.6) } }
  if (sp.length >= 3) { const m = sp.reduce((a, b) => a + b) / sp.length; f.vmax = Math.max(...sp); f.cv = Math.sqrt(sp.reduce((a, b) => a + (b - m) ** 2, 0) / sp.length) / Math.max(m, 0.1); f.stop = sp.filter((x) => x < 3).length / sp.length }
  f.hour = new Date(t.s).getUTCHours()
  rows.push({ y, f, gt: t.x.gtype })
})
if (process.argv[1].endsWith('features.mjs')) {
  const keys = ['st', 'km', 'v', 'min', 'line', 'vmax', 'cv', 'stop', 'hour']
  console.log('n bici', rows.filter((r) => r.y).length, 'n transporte', rows.filter((r) => !r.y).length, ' con trazo', rows.filter((r) => r.f.cv != null).length)
  for (const k of keys) {
    const st = (y) => { const a = rows.filter((r) => r.y === y && r.f[k] != null).map((r) => r.f[k]); const m = a.reduce((x, z) => x + z, 0) / a.length; return [m, Math.sqrt(a.reduce((x, z) => x + (z - m) ** 2, 0) / a.length), a.length] }
    const [mb, sb, nb] = st(1), [mt, sT, nt] = st(0)
    console.log(k.padEnd(5), `bici ${mb.toFixed(2)}±${sb.toFixed(2)} (n${nb})`.padEnd(26), `transp ${mt.toFixed(2)}±${sT.toFixed(2)} (n${nt})`.padEnd(28), 'separación d =', (Math.abs(mb - mt) / Math.sqrt((sb ** 2 + sT ** 2) / 2)).toFixed(2))
  }
}
