// Pantalla de inicio: el usuario arrastra su Timeline.json; se procesa en este navegador.
import { useRef, useState } from 'react'

const STAGE = { leyendo: 'Leyendo el archivo', trazando: 'Reconstruyendo recorridos', celdas: 'Descubriendo tu ciudad', territorio: 'Ubicando colonias y alcaldías', listo: 'Listo' }
const ERRORS = {
  takeout: 'Este archivo es de Google Takeout (formato anterior). ATLAS usa la cronología que se exporta desde el teléfono; abajo están los pasos.',
  formato: 'No reconocemos este archivo como una cronología de Google Maps. Revisa que sea el Timeline.json exportado desde el teléfono.',
  vacio: 'El archivo no tiene viajes, visitas ni recorridos.',
  json: 'El archivo no es un JSON válido. ¿Está completo?',
  interno: 'Algo falló al procesar el archivo.',
}

export default function Landing({ state, onFile }) {
  const input = useRef(null)
  const [over, setOver] = useState(false)
  const busy = state.phase === 'processing'
  const pick = (f) => f && !busy && onFile(f)
  return (
    <main className="landing">
      <div className="landing-inner">
        <h1 className="wordmark">ATLAS</h1>
        <p className="landing-lead">¿Cuánto de la Ciudad de México conoces de verdad? Carga tu cronología de Google Maps y descúbrelo hexágono por hexágono.</p>

        <div className={'drop' + (over ? ' over' : '') + (busy ? ' busy' : '')}
          onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]) }}>
          {busy ? <>
            <p className="drop-title">{STAGE[state.stage] || 'Procesando'}…</p>
            <div className="meter big"><span style={{ width: Math.round((state.p || 0) * 100) + '%' }} /></div>
          </> : <>
            <p className="drop-title"><span className="only-desktop">Arrastra aquí tu </span><span className="only-phone">Elige tu </span><code>Timeline.json</code></p>
            <button className="pill primary" onClick={() => input.current?.click()}>Elegir archivo</button>
            <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => pick(e.target.files?.[0])} />
          </>}
        </div>
        {state.outdated && <p className="landing-error" role="status">ATLAS mejoró cómo clasifica tus viajes. Vuelve a cargar tu archivo para ver los cambios.</p>}
        {state.phase === 'error' && <p className="landing-error" role="alert">{ERRORS[state.code] || ERRORS.interno}{state.code === 'interno' && state.detail && <small> ({state.detail})</small>}</p>}

        <p className="privacy"><strong>Tu archivo no sale de tu dispositivo.</strong> Todo se procesa en este navegador; no hay servidor ni cuentas. Puedes borrar tus datos cuando quieras.</p>

        <details className="howto" open>
          <summary>Cómo exportar tu cronología desde el teléfono</summary>
          <div className="howto-cols">
            <div><h3>iPhone</h3><ol>
              <li>Abre <b>Google Maps</b> y toca tu <b>foto de perfil</b>.</li>
              <li>Entra a <b>Tu cronología</b> <i>(Your Timeline)</i>.</li>
              <li>Toca <b>⋯</b> y luego <b>Configuración de ubicación y privacidad</b> <i>(Location &amp; privacy settings)</i>.</li>
              <li>Toca <b>Exportar datos de Cronología</b> <i>(Export Timeline data)</i> y guárdalo en <b>Archivos</b> <i>(Files)</i>.</li>
              <li>Elígelo aquí desde Archivos, o pásalo a tu computadora (AirDrop o iCloud Drive) y arrástralo.</li></ol></div>
            <div><h3>Android</h3><ol>
              <li>Abre <b>Ajustes</b> <i>(Settings)</i> → <b>Ubicación</b> <i>(Location)</i>.</li>
              <li>Entra a <b>Servicios de ubicación</b> <i>(Location services)</i> → <b>Cronología</b> <i>(Timeline)</i>.</li>
              <li>Toca <b>Exportar datos de Cronología</b> <i>(Export Timeline data)</i> y guarda el archivo.</li>
              <li>Elígelo aquí desde el teléfono, o pásalo a tu computadora y arrástralo.</li></ol></div>
          </div>
          <div className="note" role="note">
            <p><strong>Importante:</strong> Google solo guarda tus recorridos si tienes activada la cronología. Si no la tenías activada, no hay historial que exportar; activa la cronología con estos pasos para empezar a capturar tus rutas y vuelve en unas semanas.</p>
            <div className="howto-cols">
              <div><h3>iPhone</h3><ol>
                <li>En <b>Google Maps</b>, toca tu <b>foto de perfil</b> → <b>Tu cronología</b> <i>(Your Timeline)</i>.</li>
                <li>Toca <b>Activar cronología</b> <i>(Turn on Timeline)</i> y permite la ubicación <b>Siempre</b> <i>(Always)</i> en los ajustes del iPhone.</li></ol></div>
              <div><h3>Android</h3><ol>
                <li>En <b>Ajustes</b> <i>(Settings)</i> → <b>Ubicación</b> <i>(Location)</i> → <b>Servicios de ubicación</b> <i>(Location services)</i> → <b>Cronología</b> <i>(Timeline)</i>.</li>
                <li>Activa <b>Cronología</b> <i>(Timeline)</i> para tu cuenta de Google.</li></ol></div>
            </div>
          </div>
        </details>
      </div>
    </main>
  )
}
