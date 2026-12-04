import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import MapView from './MapView'
import { medalTimeline, MEDALS } from './medals'
const MEDAL_UNIT = Object.fromEntries(Object.entries(MEDALS).map(([k, v]) => [k, v.unit]))
// Reproducción, comparación y Mobility DNA se cargan solo cuando se abren
const ReplayBar = lazy(() => import('./Dock').then((m) => ({ default: m.ReplayBar })))
const MobilityDNA = lazy(() => import('./DNA'))
const Achievements = lazy(() => import('./Achievements').then((m) => ({ default: m.Achievements })))
const PeriodSummary = lazy(() => import('./Achievements').then((m) => ({ default: m.PeriodSummary })))
import { THEMES, initialTheme } from './theme'
import {
  processTimeline, prepare, compute, tripVisible, visibleModes, HIDDEN_MODES, stepBounds, fmtDate, dayToDate, MODE_LABEL, STATE_LABEL, RULES, ALL_SOURCES,
} from './data'
import { saveModel, loadModel, clearModel } from './engine/store'
import Landing from './Landing'
import { ENGINE_VERSION } from './engine/timeline'

const iso = (d) => d.toISOString().slice(0, 10)
const toMs = (s) => Date.parse(s + 'T00:00:00Z')
const nf = (x, d = 0) => (x ?? 0).toLocaleString('es-MX', { maximumFractionDigits: d, minimumFractionDigits: d })
const pct = (x) => nf(x * 100, x < 0.1 ? 1 : 0) + ' %'

// Periodos relativos al último día con datos del usuario
function presets(firstDate, lastDate) {
  const y = +lastDate.slice(0, 4)
  const yearAgo = new Date(Date.parse(lastDate) - 364 * 86400000).toISOString().slice(0, 10)
  return [
    ['Último año', yearAgo < firstDate ? firstDate : yearAgo, lastDate],
    [String(y), `${y}-01-01` < firstDate ? firstDate : `${y}-01-01`, lastDate],
    [String(y - 1), `${y - 1}-01-01`, `${y - 1}-12-31`],
    ['Todo el historial', firstDate, lastDate],
  ].filter(([, a, b]) => a <= b && b >= firstDate)
}

const Icon = {
  close: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>,
  sun: <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3" /><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" /></svg>,
  moon: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 9.6A5.5 5.5 0 0 1 6.4 3a5.5 5.5 0 1 0 6.6 6.6z" /></svg>,
  filters: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11M4.5 8h7M6.5 12h3" /></svg>,
  panel: <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M10 3v10" /></svg>,
}

// Aviso de logros durante la reproducción: uno por grupo; varios casi simultáneos se resumen
function MedalToast({ notes }) {
  return (
    <div className="medal-toast" role="status" aria-live="polite">
      {notes.map(({ key, items }) => {
        const top = items.reduce((x, y) => (y.level > x.level ? y : x))
        return (
          <div key={key} className="medal-item new">
            <MedalHex level={top.level} />
            {items.length === 1
              ? <div><strong>{top.name} · {top.levelName}</strong><span>{fmtDate(top.at)} · {top.value.toLocaleString('es-MX')} {MEDAL_UNIT[top.id]}</span></div>
              : <div><strong>{items.length} logros desbloqueados</strong><span>{items.map((m) => `${m.name} ${m.levelName}`).join(' · ')}</span></div>}
          </div>
        )
      })}
    </div>
  )
}
function MedalHex({ level }) {
  return <svg className={'badge lv' + level} viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z" /><text x="12" y="15.5" textAnchor="middle">{level}</text></svg>
}

// Sección plegable: el contenido solo se oculta, así que los filtros conservan su estado
function Fold({ title, extra, children }) {
  const [open, setOpen] = useState(true)
  return (
    <section className="fold">
      <div className="sec-head">
        <h2><button type="button" className="fold-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" /></svg>{title}</button></h2>
        {open && extra}
      </div>
      <div className="fold-body" hidden={!open}>{children}</div>
    </section>
  )
}

function Check({ on, label, swatch, count, onClick, onDoubleClick, title, disabled }) {
  return (
    <button type="button" className="check" aria-pressed={!!on} onClick={onClick} onDoubleClick={onDoubleClick} title={title} disabled={disabled}>
      <span className="box" style={swatch ? { '--sw': swatch } : undefined} />
      <span className="lbl">{label}</span>
      {count != null && <span className="num">{nf(count)}</span>}
    </button>
  )
}

function Row({ label, value, unit, hint }) {
  return (
    <div className="row" title={hint}>
      <dt>{label}{hint && <small>{hint}</small>}</dt>
      <dd><span className="num">{value}</span>{unit && <span className="unit"> {unit}</span>}</dd>
    </div>
  )
}

function Bars({ data, colors, labels, unit }) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1])
  const max = Math.max(1, ...entries.map((e) => e[1]))
  if (!entries.length) return <p className="empty">Sin registros con estos filtros.</p>
  return (
    <div className="bars" role="list">
      {entries.map(([k, v]) => (
        <div key={k} className="bar" role="listitem">
          <span>{labels[k] || k}</span>
          <span className="track"><span style={{ width: (100 * v) / max + '%', background: colors?.[k] }} /></span>
          <span className="num">{nf(v)}<span className="unit"> {unit}</span></span>
        </div>
      ))}
    </div>
  )
}

function CellPanel({ D, R, cell, onClose }) {
  const a = D.area[cell] >= 0 ? D.meta.areas[D.area[cell]] : null
  const c = D.colonia[cell] >= 0 ? D.meta.colonias[D.colonia[cell]] : null
  const st = R.state[cell]
  const areaPct = a ? (R.areaExpl.get(a.id) || 0) / D.areaCells.get(a.id) : 0
  const colPct = c ? (R.colExpl.get(c.id) || 0) / D.colCells.get(c.id) : 0
  return (
    <section className="ctx" aria-label="Detalle de la zona">
      <button className="icon-btn x" onClick={onClose} aria-label="Cerrar detalle">{Icon.close}</button>
      <h3>{c ? c.nombre : a ? a.nombre : 'Fuera de CDMX y periferia'}</h3>
      <p className="meta">{c && a ? `${a.nombre} · ` : ''}{['Ciudad de México', 'Periferia (Edomex)', 'Descubrimiento externo'][D.zona[cell]]}</p>
      {c && <div className="meter-row"><span>Colonia explorada</span><span className="meter"><span style={{ width: colPct * 100 + '%' }} /></span><span className="num">{pct(colPct)}</span></div>}
      {a && <div className="meter-row"><span>{a.tipo === 'alcaldia' ? 'Alcaldía' : 'Municipio'} explorado</span><span className="meter"><span style={{ width: areaPct * 100 + '%' }} /></span><span className="num">{pct(areaPct)}</span></div>}
      <dl>
        <Row label="Esta zona" value={STATE_LABEL[st]} hint="Hexágono de ~0.1 km²" />
        <Row label="Días con recorrido" value={nf(R.passDays[cell])} unit="días" />
        {R.firstDay[cell] >= 0 && <Row label="Primer registro" value={fmtDate(dayToDate(R.firstDay[cell]))} />}
      </dl>
    </section>
  )
}

export default function App() {
  const [D, setD] = useState(null)
  const [state, setState] = useState({ phase: 'checking' })   // checking · idle · processing · error
  const open = async (M) => setD(await prepare(M))
  useEffect(() => {
    loadModel().then((M) => {
      if (M?.version === ENGINE_VERSION) return open(M)
      if (M) { clearModel(); return setState({ phase: 'idle', outdated: true }) }   // procesado con una versión anterior
      setState({ phase: 'idle' })
    }).catch(() => setState({ phase: 'idle' }))
  }, [])
  const onFile = async (file) => {
    setState({ phase: 'processing', stage: 'leyendo', p: 0 })
    try {
      const M = await processTimeline(file, (stage, p) => setState({ phase: 'processing', stage, p }))
      await saveModel(M)
      await open(M)
    } catch (e) {
      setState({ phase: 'error', code: e.code || e.message, detail: e.detail })
    }
  }
  const reset = async () => { await clearModel(); setD(null); setState({ phase: 'idle' }) }
  if (D) return <Atlas D={D} onReset={reset} />
  if (state.phase === 'checking') return <div className="loading"><p className="wordmark">ATLAS</p></div>
  return <Landing state={state} onFile={onFile} />
}

function Atlas({ D, onReset }) {
  const modes = useMemo(() => visibleModes(D), [D])
  const [theme, setTheme] = useState(initialTheme)
  const firstDate = iso(dayToDate(D.dmin)), lastDate = iso(dayToDate(D.dmax))
  const PRESETS = useMemo(() => presets(firstDate, lastDate), [firstDate, lastDate])
  const [range, setRange] = useState(() => [PRESETS[0][1], PRESETS[0][2]])
  const sources = ALL_SOURCES
  const [modeOn, setModeOn] = useState(() => Object.fromEntries(modes.map((m) => [m, true])))
  const [onlyOne, setOnlyOne] = useState(false)
  const allModes = () => Object.fromEntries(modes.map((x) => [x, true]))
  const only = (m) => Object.fromEntries(modes.map((x) => [x, x === m]))
  const [layers, setLayers] = useState({ fog: true, routes: true, od: false, onlyRoutes: false })
  const [sel, setSel] = useState(null)
  const narrow = () => window.matchMedia('(max-width: 900px)').matches
  // En teléfono los paneles son hojas inferiores: solo una abierta a la vez y se cierran al reproducir
  const phone = () => window.matchMedia('(max-width: 700px)').matches
  const [showStats, setShowStats] = useState(() => !narrow())
  const [showFilters, setShowFilters] = useState(() => !narrow())
  const [tab, setTab] = useState('resumen')
  const [rp, setRpRaw] = useState(null)        // reproducción: { mode, gran, speed, index, playing }
  // Poka-yoke: al terminar, la reproducción queda «finished» y nada puede volver a arrancarla salvo una orden
  // explícita de play (botón o barra espaciadora, marcadas con __play). Cualquier otro intento queda en pausa.
  const setRpSafe = (u) => setRpRaw((prev) => {
    const next = typeof u === 'function' ? u(prev) : u
    if (!next) return next
    const { __play, ...clean } = next
    if (prev?.finished && clean.playing && !__play) return { ...clean, playing: false, finished: true, index: prev.index }
    if (__play) clean.finished = false
    return clean
  })
  const setRp = setRpSafe
  const T = THEMES[theme]
  useEffect(() => { localStorage.setItem('atlas-theme', theme) }, [theme])
  // Teclado: Esc cierra lo último abierto; espacio reproduce/pausa durante la reproducción
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea')) return
      if (e.key === 'Escape') { if (sel) setSel(null); else if (rp) setRp(null) }
      if (e.key === ' ' && rp) { e.preventDefault(); setRp((r) => r && (r.playing ? { ...r, playing: false } : { ...r, playing: true, index: r.finished ? 0 : r.index, __play: true })) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sel, rp])

  const available = useMemo(() => new Set(modes), [modes])
  const activeModes = useMemo(() => {
    const a = Object.fromEntries(modes.map((m) => [m, !!modeOn[m]]))
    const all = modes.every((m) => a[m])
    for (const m of HIDDEN_MODES) a[m] = all      // moto, desconocido y visitas solo cuentan con todos los medios
    return a
  }, [modes, modeOn])
  const effLayers = useMemo(() => ({ ...layers, fog: layers.fog && !layers.onlyRoutes }), [layers])
  const f = useMemo(() => ({ from: toMs(range[0]), to: toMs(range[1]) + 86400000, sources, modes: activeModes }),
    [range, sources, activeModes])
  // ---- Fase 2 · reproducción: el estado se reconstruye desde los eventos hasta la fecha del paso
  // La reproducción termina en el último día con datos reales: no hay pasos (ni logros) en fechas sin registros
  const lastData = useMemo(() => {
    let t = (D.dmax + 1) * 86400000
    for (const x of D.trips) if (x.s >= t) t = x.s + 1
    return t
  }, [D])
  const replayTo = Math.min(f.to, lastData)
  const bounds = useMemo(() => rp ? stepBounds(f.from, Math.max(replayTo, f.from + 1), rp.gran) : null, [rp?.gran, f.from, replayTo, !!rp])
  const steps = bounds?.length || 0
  const rpIndex = rp ? Math.min(rp.index, steps - 1) : 0
  const fView = useMemo(() => {
    if (rp && bounds) return { ...f, to: bounds[rpIndex] }
    return f
  }, [f, rp, bounds, rpIndex])
  const R0 = useMemo(() => compute(D, fView), [D, fView])
  // Viajes de todo el periodo (sin el corte de la reproducción): el mapa los recibe una vez y filtra por fecha
  // Objeto estable: si se recreara en cada render, el mapa volvería a cargar las rutas en cada paso
  const hideRoutes = rp?.mode === 'exploracion' && !effLayers.onlyRoutes
  const mapLayers = useMemo(() => (hideRoutes ? { ...effLayers, routes: false, od: false } : effLayers), [effLayers, hideRoutes])
  const routeTrips = useMemo(() => D.trips.filter((t) => tripVisible(t, f)), [D, f])
  // El siguiente paso solo se programa cuando el mapa ya dibujó el actual (drawn === rpIndex).
  // Si el mapa no avisa (pestaña oculta, error), se avanza igual tras 1.5 s para no trabar la reproducción.
  const [drawn, setDrawn] = useState(-1)
  // El ritmo se mide desde que empezó el paso: el tiempo de dibujo se encima con la espera, no se suma
  const stepStart = useRef({ i: -1, t: 0 })
  if (stepStart.current.i !== rpIndex) stepStart.current = { i: rpIndex, t: performance.now() }
  const onDrawn = (k) => setDrawn(k)
  useEffect(() => {
    if (!rp?.playing || rp.finished) return
    const ready = drawn === rpIndex
    const wait = ready ? Math.max(0, 700 / rp.speed - (performance.now() - stepStart.current.t)) : 1500
    const id = setTimeout(() => {
      if (rpIndex >= steps - 1) setRp((r) => r && { ...r, playing: false, finished: true })
      else setRp((r) => r && { ...r, index: rpIndex + 1 })
    }, wait)
    return () => clearTimeout(id)
  }, [rp, rpIndex, steps, drawn])
  const stepStartDay = rp && bounds ? Math.floor((rpIndex > 0 ? bounds[rpIndex - 1] : f.from) / 86400000) : null
  // Logros alcanzados durante el periodo reproducido: día y zona de cada nivel
  const medalsAll = useMemo(() => (rp ? medalTimeline(D, f.from, replayTo) : null), [!!rp, D, f.from, replayTo])
  const medals = useMemo(() => {
    if (!medalsAll || !bounds) return null
    const cur = bounds[rpIndex], start = rpIndex > 0 ? bounds[rpIndex - 1] : f.from
    return medalsAll.filter((m) => m.at < cur).map((m) => ({ ...m, isNew: m.at >= start }))
  }, [medalsAll, bounds, rpIndex, f.from])
  // Cada nivel nuevo genera un aviso que dura ~3 s; los que llegan casi juntos se agrupan en uno
  const [notes, setNotes] = useState([])
  const notified = useRef(new Set())
  const lastIdx = useRef(-1)
  useEffect(() => {
    if (!medals) { notified.current.clear(); lastIdx.current = -1; setNotes([]); return }
    if (rpIndex < lastIdx.current) { notified.current = new Set(medals.map((m) => m.id + m.level)); setNotes([]) }   // al retroceder no se repiten
    lastIdx.current = rpIndex
    const fresh = medals.filter((m) => !notified.current.has(m.id + m.level))
    if (!fresh.length) return
    for (const m of fresh) notified.current.add(m.id + m.level)
    const now = Date.now()
    setNotes((ns) => {
      const last = ns[ns.length - 1]
      if (last && now - last.t < 700) return [...ns.slice(0, -1), { ...last, items: [...last.items, ...fresh] }]
      return [...ns, { key: now, t: now, items: fresh }].slice(-3)
    })
  }, [medals, rpIndex])
  useEffect(() => {
    if (!notes.length) return
    const oldest = Math.min(...notes.map((n) => n.t))
    const id = setTimeout(() => setNotes((ns) => ns.filter((n) => Date.now() - n.t < 2950)), Math.max(0, 3000 - (Date.now() - oldest)))
    return () => clearTimeout(id)
  }, [notes])

  const replayHl = useMemo(() => {
    if (!rp) return null
    const h = new Uint8Array(D.n); let n = 0
    for (let c = 0; c < D.n; c++) if (R0.firstExpl[c] >= stepStartDay) { h[c] = 1; n++ }
    h.count = n
    return h
  }, [rp, R0, stepStartDay, D])
  const R = R0
  const cdmxExpl = R.cnt.cdmx[2] + R.cnt.cdmx[3]
  const nColonias = D.meta.colonias.length
  const ranking = D.meta.areas
    .map((a) => ({ ...a, p: (R.areaExpl.get(a.id) || 0) / D.areaCells.get(a.id), disc: R.areaDisc.get(a.id) || 0 }))
    .filter((a) => a.disc > 0).sort((a, b) => b.p - a.p)

  return (
    <div className="app">
      <MapView D={D} R={R} f={fView} routeTrips={routeTrips} viewTo={fView.to} layers={mapLayers}
        theme={theme} highlight={replayHl}
        recentFrom={rp?.mode === 'rutas' ? stepStartDay * 86400000 : null}
        medals={medals}
        stepKey={rp ? rpIndex : null} onDrawn={onDrawn}
        selectedCell={sel?.kind === 'cell' ? sel.id : null}
        onSelectCell={(id) => setSel(id == null ? null : { kind: 'cell', id })} />
      <button className="icon-btn filters-toggle" onClick={() => { setShowFilters(!showFilters); if (phone()) setShowStats(false) }}
        aria-label={showFilters ? 'Ocultar filtros' : 'Mostrar filtros'} aria-expanded={showFilters}>{Icon.filters}</button>

      {showFilters && <aside className="panel left" aria-label="Filtros y capas">
        <header className="brand">
          <div>
            <h1 className="wordmark">ATLAS</h1>
            <p className="meta">Tu Ciudad de México</p>
          </div>
          <button className="icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}>
            {theme === 'dark' ? Icon.sun : Icon.moon}
          </button>
        </header>
        <p className="meta data-src">Datos de tu Google Timeline · procesados solo en este navegador.{' '}
          <button className="link" onClick={() => { if (confirm('¿Borrar tus datos de este navegador y cargar otro archivo?')) onReset() }}>Cargar otro archivo</button></p>

        <section>
          <h2>Periodo</h2>
          <div className="chips">
            {PRESETS.map(([l, a, b]) => {
              const on = range[0] === (a || firstDate) && range[1] === (b || lastDate)
              return <button key={l} className="chip" aria-pressed={on} onClick={() => setRange([a || firstDate, b || lastDate])}>{l}</button>
            })}
          </div>
          <div className="dates">
            <label>Desde<input type="date" value={range[0]} min={firstDate} max={range[1]} onChange={(e) => e.target.value && setRange([e.target.value, range[1]])} /></label>
            <label>Hasta<input type="date" value={range[1]} min={range[0]} max={lastDate} onChange={(e) => e.target.value && setRange([range[0], e.target.value])} /></label>
          </div>
        </section>

        <Fold title="Medio de transporte" extra={
            <button type="button" className="switch" role="switch" aria-checked={onlyOne} onClick={() => {
              if (onlyOne) { setOnlyOne(false); setModeOn(allModes()) }
              else { setOnlyOne(true); const first = modes.find((m) => activeModes[m]) || modes.find((m) => available.has(m)); if (first) setModeOn(only(first)) }
            }}><span aria-hidden="true" />Solo uno</button>}>
          {modes.map((m) => {
            const ok = available.has(m)
            return <Check key={m} on={activeModes[m]} disabled={!ok} label={MODE_LABEL[m]} swatch={T.mode[m]}
              title={ok ? 'Doble clic: ver solo este medio (otro doble clic: todos)' : undefined}
              onClick={() => setModeOn(onlyOne ? only(m) : { ...modeOn, [m]: !modeOn[m] })}
              onDoubleClick={() => {
                // Doble clic: solo este medio; si ya era el único, vuelven todos
                const alone = modes.every((x) => (x === m) === !!activeModes[x])
                if (alone && !onlyOne) setModeOn(allModes()); else setModeOn(only(m))
              }} />
          })}
        </Fold>

        <Fold title="Capas del mapa">
          {[['fog', 'Niebla (zonas sin explorar)'], ['routes', 'Recorridos confirmados']]
            .map(([k, l]) => <Check key={k} on={k === 'fog' ? effLayers.fog : layers[k]} label={l} disabled={k === 'fog' && layers.onlyRoutes}
              title={k === 'fog' && layers.onlyRoutes ? 'Desactiva «Solo rutas» para ver la niebla' : undefined}
              onClick={() => setLayers({ ...layers, [k]: !layers[k] })} />)}
          <Check on={layers.onlyRoutes} label="Solo rutas (ocultar hexágonos)"
            onClick={() => setLayers({ ...layers, onlyRoutes: !layers.onlyRoutes, routes: layers.onlyRoutes ? layers.routes : true })} />
        </Fold>

        <section className="legend">
          <h2>Cómo leer el mapa</h2>
          <p>La ciudad está dividida en hexágonos de ~0.1 km².</p>
          <ul>
            <li><span className="sw s0" />Sin explorar: ningún registro.</li>
            <li><span className="sw s1" />Descubierta: estuviste ahí (visita, origen o destino).</li>
            <li><span className="sw s2" />Explorada: la recorriste al menos {RULES.exploredMinDays} día con GPS confirmado.</li>
            <li><span className="sw s3" />Muy explorada: {RULES.highMinDays} días o más.</li>
            <li><span className="ln solid" />Línea continua: recorrido real.</li>
          </ul>
        </section>
      </aside>}

      {!rp && <div className="dock-launch">
        <button className="pill primary" onClick={() => { if (phone()) { setShowFilters(false); setShowStats(false) } setRp({ mode: 'rutas', gran: 'dia', speed: 12, index: 0, playing: true }) }}>Reproducir la exploración</button>
      </div>}
      {notes.length > 0 && <MedalToast notes={notes} />}
      <Suspense fallback={null}>
      {rp && steps > 0 && <ReplayBar rp={{ ...rp, index: rpIndex, from: f.from }} dataEnd={replayTo < f.to ? replayTo : null} setRp={setRp} bounds={bounds} steps={steps}
        stats={{ ...R, newThisStep: replayHl?.count || 0 }} />}
      </Suspense>

      <button className="icon-btn stats-toggle" onClick={() => { setShowStats(!showStats); if (phone()) setShowFilters(false) }}
        aria-label={showStats ? 'Ocultar estadísticas' : 'Mostrar estadísticas'} aria-expanded={showStats}>{Icon.panel}</button>

      {showStats && <aside className="panel right" aria-label="Estadísticas del periodo">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'resumen'} onClick={() => setTab('resumen')}>Resumen</button>
          <button role="tab" aria-selected={tab === 'dna'} onClick={() => setTab('dna')}>Mobility DNA</button>
          <button role="tab" aria-selected={tab === 'logros'} onClick={() => setTab('logros')}>Logros</button>
        </div>
        {tab === 'dna' && <Suspense fallback={<section><p className="meta">Cargando…</p></section>}><MobilityDNA R={R} f={fView} T={T} /></Suspense>}
        {tab === 'logros' && <Suspense fallback={<section><p className="meta">Cargando…</p></section>}>
          <PeriodSummary R={R} f={fView} /><Achievements D={D} /></Suspense>}
        {tab === 'resumen' && <>
        <section>
          <h2>Exploración de la ciudad</h2>
          <p className="lead"><span className="num">{pct(R.pct.cdmx)}</span> de la CDMX urbana explorada</p>
          <div className="meter big" title="Oscuro: explorada · claro: solo descubierta">
            <span style={{ width: R.pct.cdmx * 100 + '%' }} /><i style={{ width: R.pct.cdmxDisc * 100 + '%' }} />
          </div>
          <dl>
            <Row label="Superficie explorada" value={nf(R.exploredKm2, 1)} unit="km²" hint={`${nf(cdmxExpl)} de ${nf(D.totals.cdmx)} hexágonos urbanos de la CDMX, más la periferia`} />
            <Row label="Periferia" value={pct(R.pct.periferia)} hint={`Municipios del Edomex con actividad: ${D.meta.areas.filter((a) => a.tipo === 'municipio').map((a) => a.nombre).join(', ')}`} />
            <Row label="CDMX + periferia" value={pct(R.pct.total)} />
            <Row label="Alcaldías con exploración" value={`${R.alcaldiasExpl} de 16`} />
            <Row label="Colonias visitadas" value={`${nf(R.coloniasDisc)} de ${nf(nColonias)}`} />
            <Row label="Zonas fuera de CDMX y periferia" value={nf(R.externos)} unit="hexágonos" hint="Viajes y visitas en otras ciudades; no cuentan en los porcentajes" />
          </dl>
        </section>

        <section>
          <h2>Movilidad en el periodo</h2>
          <dl>
            <Row label="Viajes" value={nf(R.counted.length)} />
            <Row label="Distancia registrada" value={nf(R.km)} unit="km" />
            <Row label="Tiempo en movimiento" value={nf(R.hours)} unit="h" />
          </dl>
          <h3 className="sub">Viajes por medio</h3>
          <Bars data={Object.fromEntries(Object.entries(R.byMode).filter(([m]) => !HIDDEN_MODES.includes(m)))} colors={T.mode} labels={MODE_LABEL} unit="viajes" />
        </section>

        {R.bike.viajes > 0 && <section>
          <h2>En bicicleta</h2>
          <dl>
            <Row label="Viajes" value={nf(R.bike.viajes)} />
            <Row label="Kilómetros" value={nf(R.bike.km, 1)} unit="km" />
            <Row label="Tiempo pedaleando" value={nf(R.bike.horas, 1)} unit="h" />
            <Row label="CO₂ evitado" value={nf(R.bike.co2kg, 1)} unit="kg" hint="Estimado: los mismos km en auto (0.17 kg de CO₂ por km)" />
          </dl>
        </section>}

        <section>
          <h2>Exploración por territorio</h2>
          <div className="ranking">
            {ranking.map((a) => (
              <div key={a.id} className="meter-row">
                <span>{a.nombre}{a.zona === 'periferia' && <small> · Edomex</small>}</span>
                <span className="meter"><span style={{ width: a.p * 100 + '%' }} /></span>
                <span className="num">{pct(a.p)}</span>
              </div>
            ))}
          </div>
        </section>
      </>}
      </aside>}

      {sel?.kind === 'cell' && <CellPanel D={D} R={R} cell={sel.id} onClose={() => setSel(null)} />}
    </div>
  )
}
