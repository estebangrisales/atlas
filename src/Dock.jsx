// Barra inferior de la Fase 2: reproducción histórica.
import { GRANULARITY, fmtDate } from './data'

const nf = (x, d = 0) => (x ?? 0).toLocaleString('es-MX', { maximumFractionDigits: d, minimumFractionDigits: d })
const pct = (x) => nf(x * 100, x < 0.1 ? 1 : 0) + ' %'
const I = {
  play: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9l7-4.5z" fill="currentColor" /></svg>,
  pause: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9M11 3.5v9" strokeWidth="2.2" /></svg>,
  back: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 4L6 8l4 4" /></svg>,
  fwd: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>,
  reset: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8a4.5 4.5 0 1 0 1.3-3.2M3.5 3v2.5H6" /></svg>,
  close: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>,
}


export function ReplayBar({ rp, setRp, bounds, steps, stats, dataEnd }) {
  const i = rp.index
  const cur = bounds[i]
  const stepStart = i > 0 ? bounds[i - 1] : rp.from
  return (
    <div className="dock" role="region" aria-label="Reproducción histórica">
      <div className="dock-row">
        <div className="seg" role="group" aria-label="Modo de reproducción">
          {[['exploracion', 'Exploración'], ['rutas', 'Recorridos']].map(([k, l]) => (
            <button key={k} aria-pressed={rp.mode === k} onClick={() => setRp({ ...rp, mode: k })}>{l}</button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Avanzar por">
          {Object.entries(GRANULARITY).map(([k, l]) => (
            <button key={k} aria-pressed={rp.gran === k} onClick={() => setRp({ ...rp, gran: k, index: 0, playing: false })}>{l}</button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Velocidad">
          {[1, 2, 4, 8, 12].map((v) => <button key={v} aria-pressed={rp.speed === v} onClick={() => setRp({ ...rp, speed: v })}>{v}×</button>)}
        </div>
        <button className="icon-btn" onClick={() => setRp(null)} aria-label="Salir de la reproducción">{I.close}</button>
      </div>
      <div className="dock-row">
        <button className="icon-btn" onClick={() => setRp({ ...rp, index: 0, playing: false })} aria-label="Reiniciar">{I.reset}</button>
        <button className="icon-btn" disabled={i <= 0} onClick={() => setRp({ ...rp, index: i - 1, playing: false })} aria-label="Paso anterior">{I.back}</button>
        <button className="icon-btn primary" onClick={() => setRp(rp.playing ? { ...rp, playing: false } : { ...rp, playing: true, index: i >= steps - 1 ? 0 : i, __play: true })}
          aria-label={rp.playing ? 'Pausar' : 'Reproducir'}>{rp.playing ? I.pause : I.play}</button>
        <button className="icon-btn" disabled={i >= steps - 1} onClick={() => setRp({ ...rp, index: i + 1, playing: false })} aria-label="Paso siguiente">{I.fwd}</button>
        <input className="scrub" type="range" min="0" max={steps - 1} value={i} aria-label="Progreso"
          onChange={(e) => setRp({ ...rp, index: +e.target.value, playing: false })} />
        <div className="now">
          <strong className="num">{fmtDate(cur - 1)}</strong>
          <span className="meta">{GRANULARITY[rp.gran].toLowerCase()} {i + 1} de {steps} · desde {fmtDate(stepStart)}</span>
          {dataEnd && i === steps - 1 && <span className="meta">Último registro: {fmtDate(dataEnd - 1)}</span>}
        </div>
      </div>
      <p className="meta dock-foot">
        Acumulado al {fmtDate(cur - 1)}: <span className="num big">{pct(stats.pct.cdmx)}</span> de la CDMX urbana explorada ·
        <span className="num"> {nf(stats.counted.length)}</span> viajes · en este paso se revelaron
        <span className="num"> {nf(stats.newThisStep)}</span> hexágonos (resaltados).
      </p>
    </div>
  )
}
