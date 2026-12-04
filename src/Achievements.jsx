// Fase 5 · Logros y resúmenes. Solo cifras agregadas: ningún logro revela lugares concretos.
import { useMemo } from 'react'
import { compute, presentModes, MODE_LABEL, ALL_SOURCES } from './data'
import { MEDALS, LEVELS } from './medals'

const nf = (x, d = 0) => (x ?? 0).toLocaleString('es-MX', { maximumFractionDigits: d, minimumFractionDigits: d })
const DAY = 86400000
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

// Racha más larga de días consecutivos con al menos un viaje
function streak(trips) {
  const days = [...new Set(trips.map((t) => Math.floor(t.s / DAY)))].sort((a, b) => a - b)
  let best = days.length ? 1 : 0, cur = best
  for (let i = 1; i < days.length; i++) { cur = days[i] === days[i - 1] + 1 ? cur + 1 : 1; best = Math.max(best, cur) }
  return { best, active: days.length }
}

// Cada logro: valor actual, umbrales de los cuatro niveles y la unidad
const ACHIEVEMENTS = [
  ['ciudad', 'Cartógrafo', 'CDMX urbana explorada', (R) => R.pct.cdmx * 100, MEDALS.ciudad.th, '%', 1],
  ['alcaldias', 'Chilango completo', 'Alcaldías con exploración', (R) => R.alcaldiasExpl, MEDALS.alcaldias.th, 'de 16'],
  ['colonias', 'Coleccionista de colonias', 'Colonias visitadas', (R) => R.coloniasDisc, MEDALS.colonias.th, 'colonias'],
  ['km', 'Kilometraje', 'Distancia en tierra (sin vuelos)', (R, S) => S.groundKm, MEDALS.km.th, 'km'],
  ['bici', 'Pedal urbano', 'Viajes en bicicleta', (R) => R.bike.viajes, MEDALS.bici.th, 'viajes'],
  ['co2', 'Aire limpio', 'CO₂ evitado en bici (estimado)', (R) => R.bike.co2kg, MEDALS.co2.th, 'kg'],
  ['racha', 'Constancia', 'Racha más larga de días con viajes', (R, S) => S.best, MEDALS.racha.th, 'días'],
]

function Badge({ level }) {
  // Hexágono (la unidad del mapa) con relleno según nivel; vacío si aún no se alcanza
  return (
    <svg className={'badge lv' + level} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z" />
      {level > 0 && <text x="12" y="15.5" textAnchor="middle">{level}</text>}
    </svg>
  )
}

export function Achievements({ D }) {
  // Los logros cuentan todo el historial y todas las fuentes, para que no cambien con los filtros
  const all = useMemo(() => {
    const f = { from: Date.UTC(2014, 0, 1), to: Date.UTC(2027, 0, 1), sources: ALL_SOURCES, modes: Object.fromEntries(presentModes(D).map((m) => [m, true])) }
    const R = compute(D, f)
    const groundKm = R.counted.reduce((a, t) => a + (t.mode === 'avion' ? 0 : (t.dist || 0) / 1000), 0)
    return { R, S: { ...streak(R.counted), groundKm } }
  }, [D])
  const list = ACHIEVEMENTS.map(([id, name, desc, get, th, unit, d = 0]) => {
    const v = get(all.R, all.S)
    const level = th.filter((t) => v >= t).length
    const next = th[level]
    const prev = level ? th[level - 1] : 0
    return { id, name, desc, v, level, next, unit, d, prog: next ? (v - prev) / (next - prev) : 1 }
  })
  const unlocked = list.reduce((a, x) => a + x.level, 0)
  return (
    <section>
      <h2>Logros</h2>
      <p className="meta">Cuentan todo tu historial, sin importar los filtros. {nf(unlocked)} de {list.length * 4} niveles alcanzados.</p>
      <ul className="achievements">
        {list.map((a) => (
          <li key={a.id} className={a.level ? '' : 'locked'}>
            <Badge level={a.level} />
            <div>
              <p className="a-name">{a.name} <span className="unit">{a.level ? LEVELS[a.level - 1] : 'Sin desbloquear'}</span></p>
              <p className="meta">{a.desc}: <span className="num">{nf(a.v, a.d)}</span> {a.unit}</p>
              {a.next != null && <p className="meta next">{LEVELS[a.level]} con {nf(a.next)} {a.unit}</p>}
              {a.next != null
                ? <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(a.prog * 100)}
                    aria-label={`Progreso hacia ${LEVELS[a.level]}`}>
                    <span style={{ width: Math.min(100, a.prog * 100) + '%' }} /></div>
                : <p className="meta strong">Nivel máximo</p>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function PeriodSummary({ R, f }) {
  const s = useMemo(() => {
    const st = streak(R.counted)
    const byMonth = new Map()
    for (const t of R.counted) { const k = new Date(t.s).toISOString().slice(0, 7); byMonth.set(k, (byMonth.get(k) || 0) + 1) }
    const top = [...byMonth.entries()].sort((a, b) => b[1] - a[1])[0]
    const mode = Object.entries(R.byMode).sort((a, b) => b[1] - a[1])[0]
    const days = Math.max(1, Math.round((f.to - f.from) / DAY))
    return { ...st, top, mode, days }
  }, [R, f])
  if (!R.counted.length) return <section><p className="empty">Sin viajes con estos filtros.</p></section>
  const [y, m] = s.top[0].split('-')
  return (
    <section className="summary">
      <h2>Resumen del periodo</h2>
      <p className="lead small">
        Hiciste <span className="num">{nf(R.counted.length)}</span> viajes y recorriste <span className="num">{nf(R.km)}</span> km
        en <span className="num">{nf(R.hours)}</span> horas de movimiento.
      </p>
      <dl>
        <div className="row"><dt>Días con al menos un viaje</dt><dd><span className="num">{nf(s.active)}</span><span className="unit"> de {nf(s.days)}</span></dd></div>
        <div className="row"><dt>Racha más larga</dt><dd><span className="num">{nf(s.best)}</span><span className="unit"> días seguidos</span></dd></div>
        <div className="row"><dt>Mes más activo</dt><dd>{MONTHS[+m - 1]} {y} <span className="unit">({nf(s.top[1])} viajes)</span></dd></div>
        {s.mode && <div className="row"><dt>Medio más usado</dt><dd>{(MODE_LABEL[s.mode[0]] || s.mode[0])} <span className="unit">({nf(s.mode[1])} viajes)</span></dd></div>}
        <div className="row"><dt>Distancia equivalente</dt><dd><span className="num">{nf(R.km / 40075, 2)}</span><span className="unit"> vueltas a la Tierra</span></dd></div>
        {R.bike.viajes > 0 && <div className="row"><dt>Energía en bici</dt><dd><span className="num">{nf((R.bike.km * 30) / 150)}</span><span className="unit"> tacos al pastor (≈ 30 kcal por km, 150 kcal c/u)</span></dd></div>}
      </dl>
    </section>
  )
}
