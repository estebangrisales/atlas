import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
// base relativa: el build funciona en local y en GitHub Pages (cualquier subruta)
// maplibre va en su propio chunk: cambia poco y el navegador lo cachea aparte
export default defineConfig({
  plugins: [react()], base: './',
  build: { chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: (id) => (id.includes('maplibre-gl') ? 'maplibre' : id.includes('node_modules') ? 'vendor' : undefined) } } },
})
