import { useEffect, useMemo, useRef } from 'react'
import { MEDALS } from './medals'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { cellToBoundary, latLngToCell } from 'h3-js'
import { isDuplicate, fmtDate } from './data'
import { THEMES } from './theme'

const EMPTY = { type: 'FeatureCollection', features: [] }

// Vista inclinada que gira lentamente (la del video). Se detiene al tocar el mapa.
class OrbitControl {
  onAdd(map) {
    this.map = map
    this.el = document.createElement('div')
    this.el.className = 'maplibregl-ctrl maplibregl-ctrl-group'
    this.btn = document.createElement('button')
    this.btn.type = 'button'
    this.btn.className = 'orbit-btn'
    this.btn.setAttribute('aria-pressed', 'false')
    this.btn.title = this.btn.ariaLabel = 'Vista inclinada girando'
    this.btn.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><ellipse cx="10" cy="11" rx="7.5" ry="3.2"/><path d="M10 3.5v7.5M14.8 6.2l2.2-.6-.5 2.2"/></svg>'
    this.btn.onclick = () => (this.on ? this.stop(true) : this.start())
    this.el.appendChild(this.btn)
    // Solo el botón apaga la rotación. Mientras arrastras o haces zoom se pausa y retoma al soltar.
    this.hold = (e) => { if (e.originalEvent) this.paused = true }
    this.release = () => { this.paused = false }
    for (const ev of ['mousedown', 'touchstart', 'dragstart']) map.on(ev, this.hold)
    for (const ev of ['mouseup', 'touchend', 'dragend']) map.on(ev, this.release)
    window.addEventListener('mouseup', this.release)
    return this.el
  }
  start() {
    const map = this.map
    this.on = true; this.btn.setAttribute('aria-pressed', 'true')
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    map.easeTo({ pitch: 55, duration: still ? 0 : 1400 })
    if (still) return
    let last = performance.now()
    const tick = (now) => {
      if (!this.on) return
      if (!this.paused && !map.isEasing() && !map.isZooming()) map.setBearing(map.getBearing() + (now - last) * 0.004)   // ≈ 4° por segundo
      last = now
      this.raf = requestAnimationFrame(tick)
    }
    this.raf = requestAnimationFrame(tick)
  }
  halt() { this.on = false; cancelAnimationFrame(this.raf); this.btn.setAttribute('aria-pressed', 'false') }
  stop(reset) { this.halt(); if (reset) this.map.easeTo({ pitch: 0, bearing: 0, duration: 900 }) }
  onRemove() { this.halt(); window.removeEventListener('mouseup', this.release); this.el.remove() }
}

// Re-tinta la cartografía base: calles secundarias casi invisibles, avenidas apenas marcadas, pocas etiquetas.
function restyle(map, T) {
  const paint = (id, prop, val) => { try { map.setPaintProperty(id, prop, val) } catch { /* sin esa propiedad */ } }
  for (const l of map.getStyle().layers) {
    const id = l.id
    if (l.type === 'background') paint(id, 'background-color', T.land)
    else if (/^water/.test(id) && l.type === 'fill') paint(id, 'fill-color', T.water)
    else if (/^waterway/.test(id)) paint(id, 'line-color', T.water)
    else if (/park|wood|grass|landcover/.test(id) && l.type === 'fill') {
      paint(id, 'fill-color', T.park); paint(id, 'fill-opacity', 1); paint(id, 'fill-pattern', undefined)
    } else if (/landuse/.test(id) && l.type === 'fill') paint(id, 'fill-color', T.land)
    else if (/building/.test(id) && l.type === 'fill') paint(id, 'fill-color', T.building)
    else if (l.type === 'line' && /highway|road|tunnel|bridge/.test(id)) {
      const major = /motorway|trunk|primary|major/.test(id)
      paint(id, 'line-color', /casing/.test(id) ? T.roadCasing : major ? T.roadMajor : T.roadMinor)
    } else if (l.type === 'symbol') {
      paint(id, 'text-color', T.label); paint(id, 'text-halo-color', T.labelHalo)
      paint(id, 'text-halo-width', 2); paint(id, 'text-halo-blur', 0.5)
      if (/place_suburb|place_neighbourhood|place_quarter|place_other|label_other/.test(id))
        map.setLayoutProperty(id, 'text-size', ['interpolate', ['linear'], ['zoom'], 11, 11, 14, 14, 16, 16])
      if (/highway[-_]name|highway-shield|road_shield|road_name|poi|housenumber|place_village|place_hamlet|aerodrome|airport|label_village|label_state|label_country/.test(id))
        map.setLayoutProperty(id, 'visibility', 'none')
    }
  }
}

function cellsFC(D) {
  const features = new Array(D.n)
  for (let i = 0; i < D.n; i++) {
    const ring = cellToBoundary(D.h3[i], true)
    ring.push(ring[0])
    features[i] = { type: 'Feature', id: i, properties: { z: D.zona[i] }, geometry: { type: 'Polygon', coordinates: [ring] } }
  }
  return { type: 'FeatureCollection', features }
}

const fogOpacity = (T, k) => ['case',
  ['==', ['get', 'z'], 2], ['match', ['coalesce', ['feature-state', 'st'], 0], 3, T.highOpacity, 0],   // fuera del territorio: sin niebla
  ['match', ['coalesce', ['feature-state', 'st'], 0], 0, T.fogUnknown * k, 1, T.fogDiscovered * k, 2, 0, T.highOpacity]]

function addOverlay(map, D, T, cellsData) {
  // La niebla va encima de calles y edificios, debajo de los nombres de lugares
  const before = map.getStyle().layers.find((l) => l.type === 'symbol' && /^(place|label)_|boundary/.test(l.id))?.id   // 'place_*' en dark, 'label_*' en positron
  for (const [id, data] of [['cells', cellsData], ['routes', EMPTY], ['od', EMPTY]])
    map.addSource(id, { type: 'geojson', data })
  const st = ['coalesce', ['feature-state', 'st'], 0]
  // Velo uniforme para «Solo rutas»: la niebla cubre toda la ciudad y solo resaltan las líneas
  map.addLayer({ id: 'veil', type: 'background', layout: { visibility: 'none' },
    paint: { 'background-color': T.fog, 'background-opacity': T.fogUnknown * 0.85 } }, before)
  map.addLayer({ id: 'fog', type: 'fill', source: 'cells', paint: {
    'fill-color': ['case', ['>=', st, 3], T.high, T.fog],
    // Más tenue al acercarse para dejar ver calles y nombres debajo de la niebla
    'fill-opacity': ['interpolate', ['linear'], ['zoom'], 11, fogOpacity(T, 1), 15, fogOpacity(T, 0.8)],
    'fill-opacity-transition': { duration: 300 },
  } }, before)
  // Borde suave: una línea difuminada hacia afuera de cada celda sin explorar funde la niebla con el mapa
  map.addLayer({ id: 'fog-edge', type: 'line', source: 'cells', paint: {
    'line-color': T.fog, 'line-width': 5, 'line-offset': 2.5, 'line-blur': 4,
    'line-opacity': ['case', ['all', ['!=', ['get', 'z'], 2], ['==', st, 0]], 0.35, 0] } }, before)
  map.addLayer({ id: 'new', type: 'fill', source: 'cells', paint: {
    'fill-color': T.accent,
    'fill-opacity': ['case', ['==', ['coalesce', ['feature-state', 'nw'], 0], 1], 0.5, 0],
    'fill-opacity-transition': { duration: 500 },
  } }, before)
  map.addLayer({ id: 'od', type: 'line', source: 'od', paint: {
    'line-color': ['get', 'color'], 'line-width': 1.2, 'line-opacity': 0.7, 'line-dasharray': [1, 3],
    'line-opacity-transition': { duration: 250 } } }, before)
  // Halo neón: solo las rutas del paso actual de la reproducción
  map.addLayer({ id: 'routes-glow', type: 'line', source: 'routes', filter: ['==', ['get', 's'], -1],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'neon'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 6, 15, 14],
      'line-blur': ['interpolate', ['linear'], ['zoom'], 10, 4, 15, 9], 'line-opacity': 0.8 } }, before)
  map.addLayer({ id: 'routes', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 15, 2.6], 'line-opacity': 0.75 } }, before)
  // Contorno del hexágono seleccionado (panel contextual de zona)
  map.addLayer({ id: 'cell-sel', type: 'line', source: 'cells', paint: {
    'line-color': T.boundary, 'line-width': 2.2,
    'line-opacity': ['case', ['==', ['coalesce', ['feature-state', 'sel'], 0], 1], 0.95, 0] } }, before)
}

export default function MapView({ D, R, f, routeTrips, viewTo, layers, theme, onSelectCell, highlight, recentFrom, selectedCell, medals, stepKey, onDrawn }) {
  const markers = useRef([])
  const ref = useRef(null)
  const mapRef = useRef(null)
  const ready = useRef(false)
  const styleUrl = useRef(null)
  const cellsData = useRef(null)
  const geomCacheRef = useRef({})
  const last = useRef({})          // último estado aplicado; se reaplica al cambiar de tema
  const cb = useRef({})
  cb.current = { onSelectCell }
  const T = THEMES[theme]

  const whenReady = (fn) => { if (ready.current) fn(); else mapRef.current?.once('atlas-ready', fn) }

  useEffect(() => {
    cellsData.current = cellsFC(D)
    const map = new maplibregl.Map({
      container: ref.current, center: [-99.16, 19.4], zoom: 10.6, attributionControl: false,
      maxBounds: [[-100.5, 18.6], [-97.8, 20.3]],
    })
    mapRef.current = map
    if (import.meta.env.DEV) window.__atlasMap = map
    // En teléfono el crédito del mapa va abajo a la izquierda y empieza plegado (solo el botón ⓘ)
    const phone = window.matchMedia('(max-width: 700px)').matches
    map.addControl(new maplibregl.AttributionControl({ compact: true }), phone ? 'bottom-left' : 'bottom-right')
    if (phone) map.once('load', () => ref.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'))
    map.addControl(new OrbitControl(), 'bottom-right')
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
    map.on('styleimagemissing', (e) => map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) }))
    map.on('click', (e) => {
      if (e.defaultPrevented) return
      const c = map.queryRenderedFeatures(e.point, { layers: ['fog'] })[0]
      cb.current.onSelectCell(c ? c.id : null)
    })
    return () => { ready.current = false; styleUrl.current = null; map.remove() }
  }, [D])

  // Tema: carga el estilo base y monta encima la capa ATLAS
  useEffect(() => {
    const map = mapRef.current
    document.documentElement.dataset.theme = theme
    if (styleUrl.current === T.style) return
    styleUrl.current = T.style
    ready.current = false
    const onStyle = () => {
      restyle(map, T)
      addOverlay(map, D, T, cellsData.current)
      last.current.cells = null
      last.current.hl = null
      last.current.sel = null
      ready.current = true
      map.fire('atlas-ready')
      if (!last.current.arrived) {          // llegada: la cámara se acerca mientras la niebla se asienta
        last.current.arrived = true
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        map.easeTo({ zoom: 11.6, duration: still ? 0 : 1800, easing: (t) => 1 - Math.pow(2, -10 * t) })
      }
    }
    map.once('style.load', onStyle)
    map.setStyle(T.style, { diff: false })   // sin diff: siempre dispara style.load y re-montamos la capa ATLAS
    return () => map.off('style.load', onStyle)
  }, [theme, D])

  // Reproducción sincronizada: avisa cuando el mapa ya dibujó el paso actual (fuentes procesadas y pintadas).
  // El reloj de la reproducción espera este aviso, así la barra nunca va por delante del mapa.
  useEffect(() => {
    if (stepKey == null || !onDrawn) return
    let off = () => {}
    whenReady(() => {
      const map = mapRef.current
      const check = () => { if (map.isSourceLoaded('routes') && map.isSourceLoaded('cells')) { off(); onDrawn(stepKey) } }
      off = () => map.off('render', check)
      map.on('render', check)
      map.triggerRepaint()
    })
    return () => off()
  }, [stepKey, R, layers, recentFrom, viewTo])

  // Estado de las celdas: solo se escriben las que cambian
  useEffect(() => whenReady(() => {
    const map = mapRef.current
    const prev = last.current.cells
    for (let i = 0; i < D.n; i++) {
      const st = R.state[i], days = R.passDays[i]
      if (!prev || prev.st[i] !== st || prev.days[i] !== days) map.setFeatureState({ source: 'cells', id: i }, { st, days })
    }
    last.current.cells = { st: R.state.slice(), days: R.passDays.slice() }
  }), [R, D, theme])

  // Rutas: se mandan al mapa una sola vez por periodo y filtros. Durante la reproducción solo cambian el filtro
  // de fecha y el resaltado (expresiones sobre la propiedad «s», el inicio del viaje): nada se vuelve a procesar.
  useEffect(() => whenReady(() => {
    const map = mapRef.current
    const routes = []
    const geomCache = geomCacheRef.current.D === D ? geomCacheRef.current : (geomCacheRef.current = { D, map: new Map() })
    for (const t of routeTrips) {
      if (isDuplicate(t, D, f) || t.conf !== 'confirmed' || !t.seg.length) continue
      routes.push({ type: 'Feature', properties: { s: t.s, color: T.mode[t.mode] || T.mode.desconocido, neon: T.modeNeon[t.mode] || T.modeNeon.desconocido },
        geometry: geomCache.map.get(t.id) || geomCache.map.set(t.id, { type: 'MultiLineString', coordinates: t.seg.map((i) => D.segments[i].map((p) => [p[0], p[1]])) }).get(t.id) })
    }
    map.getSource('routes').setData({ type: 'FeatureCollection', features: layers.routes ? routes : [] })
    map.getSource('od').setData({ type: 'FeatureCollection', features: [] })
    const vis = (id, on) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
    vis('fog', layers.fog); vis('fog-edge', layers.fog)
    // «Solo rutas»: también se ocultan los resaltados de hexágonos (reproducción y selección)
    vis('new', !layers.onlyRoutes); vis('cell-sel', !layers.onlyRoutes); vis('veil', !!layers.onlyRoutes)
  }), [routeTrips, layers, D, theme])

  useEffect(() => whenReady(() => {
    const map = mapRef.current
    const s = ['get', 's'], rf = recentFrom ?? 1e15, recent = ['>=', s, rf]
    map.setFilter('routes', ['<', s, viewTo])
    map.setFilter('routes-glow', ['all', ['<', s, viewTo], recent])
    map.setPaintProperty('routes', 'line-color', ['case', recent, ['get', 'neon'], ['get', 'color']])
    map.setPaintProperty('routes', 'line-width', ['interpolate', ['linear'], ['zoom'], 10, ['case', recent, 1.8, 1], 15, ['case', recent, 3.6, 2.6]])
    map.setPaintProperty('routes', 'line-opacity', ['case', recent, 0.95, recentFrom != null ? 0.18 : 0.75])
  }), [viewTo, recentFrom, theme])

  // Resaltado: celdas recién reveladas en el paso actual o territorio nuevo en la comparación
  useEffect(() => whenReady(() => {
    const map = mapRef.current
    const prev = last.current.hl
    for (let i = 0; i < D.n; i++) {
      const v = highlight ? highlight[i] : 0
      if ((prev ? prev[i] : 0) !== v) map.setFeatureState({ source: 'cells', id: i }, { nw: v })
    }
    last.current.hl = highlight ? highlight.slice() : null
  }), [highlight, D, theme])

  useEffect(() => whenReady(() => {
    const map = mapRef.current
    const prev = last.current.sel
    if (prev != null && prev !== selectedCell) map.setFeatureState({ source: 'cells', id: prev }, { sel: 0 })
    if (selectedCell != null) map.setFeatureState({ source: 'cells', id: selectedCell }, { sel: 1 })
    last.current.sel = selectedCell ?? null
  }), [selectedCell, D, theme])

  // Medallas de la reproducción: una por zona (H3 res 7). Si en pantalla quedan a menos de 34 px se agrupan en
  // un solo marcador, que se coloca en la ubicación real del logro de mayor nivel del grupo (no se inventan posiciones).
  const medalsRef = useRef(null)
  medalsRef.current = medals
  const popup = useRef(null)
  const cellIdx = useMemo(() => new Map(D.h3.map((h, i) => [h, i])), [D])
  // Detalle de un logro (o de un grupo): nombre, nivel, fecha, cifra alcanzada y zona donde ocurrió
  const openMedal = (lngLat, items) => {
    const map = mapRef.current
    const zone = (m) => {
      const i = cellIdx.get(latLngToCell(m.lngLat[1], m.lngLat[0], 9))
      if (i == null) return 'fuera de la CDMX y su periferia'
      // Solo la alcaldía o el municipio: nombrar la colonia sería demasiado preciso (privacidad)
      const name = D.area[i] >= 0 ? D.meta.areas[D.area[i]]?.nombre : null
      return name ? 'en ' + name : 'fuera de la CDMX y su periferia'
    }
    const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
    const rows = items.slice().sort((a, b) => a.at - b.at).map((m) => `<li><svg class="badge lv${m.level}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z"/><text x="12" y="15.5" text-anchor="middle">${m.level}</text></svg>
      <div><strong>${esc(m.name)} · ${esc(m.levelName)}</strong><span>${esc(m.value.toLocaleString('es-MX'))} ${esc(MEDALS[m.id]?.unit || '')}</span>
      <span>${esc(fmtDate(m.at))} · ${esc(zone(m))}</span></div></li>`).join('')
    popup.current?.remove()
    popup.current = new maplibregl.Popup({ className: 'medal-pop', offset: 22, maxWidth: '300px', focusAfterOpen: false })
      .setLngLat(lngLat).setHTML(`<ul>${rows}</ul><p>La zona es aproximada (~5 km²): no marca un punto exacto.</p>`).addTo(map)
  }
  useEffect(() => { if (!medals) { popup.current?.remove(); popup.current = null } }, [medals])
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const draw = () => {
      for (const mk of markers.current) mk.remove()
      markers.current = []
      const list = medalsRef.current
      if (!list?.length) return
      const byArea = new Map()
      for (const m of list) if (m.lngLat) { const g = byArea.get(m.area) || []; g.push(m); byArea.set(m.area, g) }
      const clusters = []
      for (const g of byArea.values()) {
        const top = g.reduce((a, b) => (b.level > a.level ? b : a))
        const pt = map.project(top.lngLat)
        const near = clusters.find((c) => Math.hypot(c.pt.x - pt.x, c.pt.y - pt.y) < 34)
        if (near) { near.items.push(...g); if (top.level > near.top.level) { near.top = top; near.pt = pt } }
        else clusters.push({ top, pt, items: [...g] })
      }
      for (const { top, items } of clusters) {
        const el = document.createElement('button')
        el.type = 'button'
        el.className = 'medal-pin' + (items.some((m) => m.isNew) ? ' new' : '')
        el.setAttribute('aria-label', items.length > 1 ? `${items.length} logros: ver detalle` : `${top.name} ${top.levelName}: ver detalle`)
        el.onclick = (e) => { e.stopPropagation(); openMedal(top.lngLat, items) }
        el.innerHTML = `<svg class="badge lv${top.level}" viewBox="0 0 24 24"><path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z"/><text x="12" y="15.5" text-anchor="middle">${top.level}</text></svg>` +
          (items.length > 1 ? `<span>${items.length}</span>` : '')
        markers.current.push(new maplibregl.Marker({ element: el }).setLngLat(top.lngLat).addTo(map))
      }
    }
    draw()
    map.on('zoomend', draw)
    return () => map.off('zoomend', draw)
  }, [medals])

  return <div ref={ref} className="map" role="region" aria-label="Mapa de exploración de la Ciudad de México" />
}
