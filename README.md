# ATLAS V2

¿Cuánto de la Ciudad de México conoces de verdad? Carga tu cronología de Google Maps y descúbrelo hexágono por hexágono.

- **Solo Google Timeline**, en el formato que se exporta desde el teléfono (Android o iPhone).
- **Todo pasa en el navegador:** el archivo se procesa en un Web Worker y el resultado se guarda en IndexedDB. No hay servidor ni cuentas, y ningún dato del usuario viaja por la red. Lo único que se descarga de internet son los mosaicos del mapa base (OpenFreeMap).
- **Sitio estático:** `npm run build` y se publica `dist/` en GitHub Pages, Netlify o similar.

## Desarrollo

```bash
npm install
npm run dev
```

## Estructura

| Ruta | Qué es |
|---|---|
| `src/engine/timeline.js` | Motor: lectura del Timeline, tramos confirmados, celdas H3 y eventos (port de `atlas/pipeline/build.py`, solo Google) |
| `src/engine/worker.js` | Corre el motor fuera del hilo principal |
| `src/engine/store.js` | Guarda y borra el modelo procesado en IndexedDB |
| `public/geo/` | Paquete geográfico público: colonias, alcaldías y municipios convertidos a celdas H3 compactadas (~130 KB gzip) |
| `tools/build_geo.py` | Regenera `public/geo/` desde los polígonos oficiales (solo para mantenimiento) |
| `tools/parity.mjs`, `tools/eval_transit.mjs`, `tools/features.mjs`, `tools/nb.mjs` | Validación y calibración del motor contra un historial propio con datos de Ecobici (requieren archivos locales que no están en el repo) |
| `tools/bench.mjs` | Mide el tiempo del motor y de la reproducción con un Timeline |

## Cómo clasifica los viajes

- **Moto:** Google casi nunca la distingue del auto, así que se cuentan juntos ("Auto o moto").
- **Bici que Google marca como autobús:** cada viaje de transporte público se compara con dos perfiles, bici y transporte, por distancia a estaciones Ecobici, longitud y velocidad. Solo pasa a bici con 90 % de probabilidad o más. Los perfiles se calibraron con un historial Ecobici real.
- **Errores de GPS:** se descarta cualquier viaje que no sea avión y vaya a más de 250 km/h.

## Supuestos

- **Zona horaria:** las horas se leen en hora de la Ciudad de México.
- **CO₂ evitado en bici:** km en bicicleta × 0.17 kg de CO₂ por km (auto particular en ciudad).
- **Energía en bici:** ≈ 30 kcal por km.
