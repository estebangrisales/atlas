// Fase 3 · Mobility DNA: solo estadísticas agregadas (sin mapas de calor ni zonas habituales, por privacidad).
// Todas las cifras usan los viajes deduplicados del periodo y filtros actuales.
import { useState } from 'react'
import { MODE_LABEL } from './data'

const nf = (x, d = 0) => (x ?? 0).toLocaleString('es-MX', { maximumFractionDigits: d, minimumFractionDigits: d })
const DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const OWN = new Set(['bicicleta', 'caminata'])
const PASSENGER = new Set(['auto', 'transporte_publico', 'moto', 'avion'])
// Evolución mensual por medio: Uber y moto cuentan como viaje en coche (un color por medio, validado CVD)
const STACK = ['auto', 'transporte_publico', 'caminata', 'bicicleta']
const STACK_GROUP = { moto: 'auto', uber: 'auto' }
const STACK_LABEL = { auto: 'Auto, moto y Uber', transporte_publico: 'Transporte público', caminata: 'Caminata', bicicleta: 'Bicicleta' }
const DAY_NAME = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

export function computeDNA(trips, from, to) {
  const hour = new Array(24).fill(0)
  const dow = new Array(7).fill(0)
  const dowBike = new Array(7).fill(0)
  const month = new Map()
  const split = { propia: { n: 0, km: 0 }, pasajero: { n: 0, km: 0 }, otro: { n: 0, km: 0 } }
  for (const t of trips) {
    const d = new Date(t.s)            // hora local de CDMX guardada como UTC "ingenua"
    hour[d.getUTCHours()]++
    dow[(d.getUTCDay() + 6) % 7]++
    const key = d.toISOString().slice(0, 7)
    const gm = STACK_GROUP[t.mode] || t.mode
    if (STACK.includes(gm)) { const m = month.get(key) || { auto: 0, transporte_publico: 0, caminata: 0, bicicleta: 0 }; m[gm]++; month.set(key, m) }
    if (t.mode === 'bicicleta') dowBike[(d.getUTCDay() + 6) % 7]++
    const km = (t.dist || 0) / 1000
    const g = OWN.has(t.mode) ? 'propia' : PASSENGER.has(t.mode) ? 'pasajero' : 'otro'
    split[g].n++; split[g].km += km
  }
  // días entre semana y de fin de semana dentro del periodo, para promedios justos
  let wd = 0, we = 0
  for (let t = from; t < to; t += 86400000) ((new Date(t).getUTCDay() + 6) % 7) >= 5 ? we++ : wd++
  const tripsWd = dow.slice(0, 5).reduce((a, b) => a + b, 0), tripsWe = dow[5] + dow[6]
  return { hour, dow, dowBike, month: [...month.entries()].sort(), split, wd, we, tripsWd, tripsWe }
}

function Bars({ values, labels, fmtTip, highlight, small, color }) {
  const max = Math.max(1, ...values)
  return (
    <div className={'vbars' + (small ? ' small' : '')} role="img" aria-label={values.map((v, i) => `${labels[i]}: ${v}`).join(', ')}>
      {values.map((v, i) => (
        <div key={i} className={'vbar' + (highlight?.(i) ? ' hl' : '')} data-tip={fmtTip(v, i)}>
          <span style={{ height: Math.max(v ? 3 : 0, (100 * v) / max) + '%', ...(highlight?.(i) && color ? { background: color } : null) }} />
        </div>
      ))}
    </div>
  )
}

function ModeMonthly({ rows, colors }) {
  // Barras apiladas al 100 %: cada mes muestra la proporción de viajes por medio (no el total); tooltip con % y viajes
  const tot = (m) => STACK.reduce((a, k) => a + m[k], 0)
  return (
    <div className="vbars stacked full">
      {rows.map(([k, m]) => {
        const [y, mo] = k.split('-')
        return (
          <div key={k} className="vbar col" data-tip={`${MONTHS[+mo - 1]} ${y}: ${nf(tot(m))} viajes`}>
            {STACK.map((s) => m[s] > 0 &&
              <span key={s} style={{ flex: `${m[s]} 0 0`, background: colors[s] }}
                data-tip={`${MONTHS[+mo - 1]} ${y} · ${STACK_LABEL[s]}: ${Math.round((100 * m[s]) / tot(m))} % (${nf(m[s])} de ${nf(tot(m))} viajes)`} />)}
          </div>
        )
      })}
    </div>
  )
}

function Split({ a, b, la, lb, unit, d = 0 }) {
  const tot = a + b || 1
  return (
    <div className="split">
      <div className="split-bar" role="img" aria-label={`${la} ${nf(a, d)} ${unit}, ${lb} ${nf(b, d)} ${unit}`}>
        <span className="own" style={{ width: (100 * a) / tot + '%' }} />
        <span className="pas" style={{ width: (100 * b) / tot + '%' }} />
      </div>
      <div className="split-legend">
        <span><i className="own" />{la} <b className="num">{Math.round((100 * a) / tot)} %</b> <span className="unit">({nf(a, d)} {unit})</span></span>
        <span><i className="pas" />{lb} <b className="num">{Math.round((100 * b) / tot)} %</b> <span className="unit">({nf(b, d)} {unit})</span></span>
      </div>
    </div>
  )
}

export default function MobilityDNA({ R, f, T }) {
  const [table, setTable] = useState(false)
  const x = computeDNA(R.counted, f.from, f.to)
  const peakHour = x.hour.indexOf(Math.max(...x.hour))
  const peakDay = x.dow.indexOf(Math.max(...x.dow))
  const bikeTrips = x.dowBike.reduce((a, b) => a + b, 0)
  const peakBike = x.dowBike.indexOf(Math.max(...x.dowBike))
  const accent = 'var(--accent)'
  if (!R.counted.length) return <section><p className="empty">Sin viajes con estos filtros.</p></section>
  return (
    <div className="dna">
      <section>
        <h2>Entre semana y fin de semana</h2>
        <div className="kpis">
          <div><span className="num">{nf(x.tripsWd / Math.max(1, x.wd), 1)}</span><span className="kpi-l">viajes por día entre semana</span></div>
          <div><span className="num">{nf(x.tripsWe / Math.max(1, x.we), 1)}</span><span className="kpi-l">viajes por día en fin de semana</span></div>
        </div>
        <h3 className="sub">Viajes por día de la semana</h3>
        <p className="lead"><span className="num hl-text">{DAY_NAME[peakDay]}</span>es el día que más te mueves.</p>
        <Bars values={x.dow} labels={DAYS} fmtTip={(v, i) => `${DAYS[i]}: ${nf(v)} viajes`} highlight={(i) => i === peakDay} color={accent} small />
        <div className="axis">{DAYS.map((d, i) => <span key={d} className={i === peakDay ? 'hl' : undefined}>{d}</span>)}</div>
        {bikeTrips > 0 && <>
          <h3 className="sub">En bicicleta</h3>
          <p className="lead small-lead">Tu día de bici es el <b style={{ color: T.mode.bicicleta }}>{DAY_NAME[peakBike]}</b> ({nf(x.dowBike[peakBike])} de {nf(bikeTrips)} viajes en bici).</p>
          <Bars values={x.dowBike} labels={DAYS} fmtTip={(v, i) => `${DAYS[i]}: ${nf(v)} viajes en bici`} highlight={(i) => i === peakBike} color={T.mode.bicicleta} small />
          <div className="axis">{DAYS.map((d, i) => <span key={d} className={i === peakBike ? 'hl' : undefined} style={i === peakBike ? { color: T.mode.bicicleta } : undefined}>{d}</span>)}</div>
        </>}
      </section>

      <section>
        <h2>¿A qué hora te mueves?</h2>
        <p className="lead"><span className="num hl-text">{peakHour}:00–{peakHour + 1}:00</span>es tu hora más activa.</p>
        <Bars values={x.hour} labels={x.hour.map((_, h) => `${h}:00`)} fmtTip={(v, h) => `${h}:00–${h + 1}:00: ${nf(v)} viajes`} highlight={(h) => h === peakHour} color={accent} small />
        <div className="axis hours"><span>0 h</span><span>6 h</span><span>12 h</span><span>18 h</span><span>23 h</span></div>
      </section>

      <section>
        <h2>Evolución mensual</h2>
        <div className="legend-row">{STACK.map((k) => <span key={k}><i style={{ background: T.mode[k] }} />{STACK_LABEL[k]}</span>)}</div>
        <ModeMonthly rows={x.month} colors={T.mode} />
        <div className="axis months">{x.month.map(([k]) => <span key={k}>{MONTHS[+k.slice(5) - 1].slice(0, 1).toUpperCase()}</span>)}</div>
        <button className="link" onClick={() => setTable(!table)}>{table ? 'Ocultar tabla' : 'Ver como tabla'}</button>
        {table && <table className="dtable"><thead><tr><th>Mes</th>{STACK.map((k) => <th key={k}><i style={{ background: T.mode[k] }} />{STACK_LABEL[k]}</th>)}</tr></thead>
          <tbody>{x.month.map(([k, m]) => <tr key={k}><td>{MONTHS[+k.slice(5) - 1]} {k.slice(0, 4)}</td>
            {STACK.map((s) => <td key={s} className="num">{nf(m[s])}</td>)}</tr>)}</tbody></table>}
      </section>

      <section>
        <h2>Movilidad propia y como pasajero</h2>
        <p className="meta">Propia: bicicleta y caminata. Pasajero: auto, transporte público y moto.
          {x.split.otro.n > 0 && ` ${nf(x.split.otro.n)} viajes de medio desconocido no se incluyen.`}</p>
        <h3 className="sub">Por número de viajes</h3>
        <Split a={x.split.propia.n} b={x.split.pasajero.n} la="Propia" lb="Pasajero" unit="viajes" />
        <h3 className="sub">Por distancia</h3>
        <Split a={x.split.propia.km} b={x.split.pasajero.km} la="Propia" lb="Pasajero" unit="km" />
      </section>

    </div>
  )
}

export { MODE_LABEL }
