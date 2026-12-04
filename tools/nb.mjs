// Clasificador por desviaciones estándar (Bayes ingenuo gaussiano) evaluado dejando uno fuera.
import { rows } from './features.mjs'
const X = (f) => ({ lst: Math.log10(Math.max(10, f.st)), lkm: Math.log10(f.km + 0.1), v: f.v })
const keys = ['lst', 'lkm', 'v']
const fit = (rs) => { const m = {}; for (const y of [0, 1]) { const a = rs.filter((r) => r.y === y).map((r) => X(r.f)); m[y] = { p: a.length / rs.length }; for (const k of keys) { const mu = a.reduce((s, x) => s + x[k], 0) / a.length; m[y][k] = [mu, Math.max(1e-3, Math.sqrt(a.reduce((s, x) => s + (x[k] - mu) ** 2, 0) / a.length))] } } return m }
const ll = (x, [mu, sd]) => -0.5 * ((x - mu) / sd) ** 2 - Math.log(sd)
const post = (m, f, prior = null) => { const x = X(f); const l = [0, 1].map((y) => Math.log(prior ? prior[y] : m[y].p) + keys.reduce((s, k) => s + ll(x[k], m[y][k]), 0)); return 1 / (1 + Math.exp(l[0] - l[1])) }
for (const k of keys) { const m = fit(rows); console.log(k, 'bici', m[1][k].map((x) => x.toFixed(2)).join('±'), ' transp', m[0][k].map((x) => x.toFixed(2)).join('±'), ' d=', (Math.abs(m[1][k][0] - m[0][k][0]) / Math.sqrt((m[1][k][1] ** 2 + m[0][k][1] ** 2) / 2)).toFixed(2)) }
for (const prior of [null, [0.5, 0.5]]) {
  const P = rows.map((r, i) => post(fit(rows.filter((_, j) => j !== i)), r.f, prior))
  console.log('\nprior', prior ? '50/50' : 'empírico (78% bici)')
  for (const [hi, lo] of [[0.5, 0.5], [0.8, 0.2], [0.9, 0.1]]) {
    const c = { 'bici→bici': 0, 'bici→tp': 0, 'bici→dudoso': 0, 'tp→tp': 0, 'tp→bici': 0, 'tp→dudoso': 0 }
    rows.forEach((r, i) => { const o = P[i] >= hi ? 'bici' : P[i] < lo ? 'tp' : 'dudoso'; c[(r.y ? 'bici' : 'tp') + '→' + o]++ })
    console.log(` bici si P≥${hi}, transporte si P<${lo}:`, JSON.stringify(c))
  }
}
console.log('\nmodelo final', JSON.stringify(fit(rows)))
