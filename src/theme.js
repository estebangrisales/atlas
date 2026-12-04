// Sistema de color de ATLAS: cartografía sobria, sin neón.
// La niebla usa el color del propio fondo: el territorio explorado es literalmente el mapa que aparece.
// Las fuentes tienen un tono cada una; el estado de exploración no usa ninguno de esos tonos.

export const THEMES = {
  light: {
    style: 'https://tiles.openfreemap.org/styles/positron',
    ground: '#ECEEEA', land: '#F4F5F2', park: '#DCE5D8', water: '#C9D6DD', building: '#E4E6E1',
    roadMinor: '#FFFFFF', roadMajor: '#FBFBF9', roadCasing: '#D9DCD6', label: '#1D2421', labelHalo: '#F4F5F2',
    fog: '#D9DCD6', fogUnknown: 0.8, fogDiscovered: 0.5, high: '#1F2A26', highOpacity: 0.07,
    boundary: '#3F4A45', line: 0.45, accent: '#6B4FB3',
    intensity: ['#E9E1CC', '#D8B97A', '#B5832E', '#7A5418'],
    neon: { google: '#1E7BFF', ecobici: '#00C98A', uber: '#FF6A1F', transit: '#D63FB0' },
    transit: '#A8358F',
    // Un color por medio de transporte (validado con dataviz: CVD y contraste sobre el mapa claro)
    mode: { auto: '#2F6DB5', caminata: '#B4491A', transporte_publico: '#A8358F', bicicleta: '#178F6A', desconocido: '#8A938E', dudoso: '#8A938E' },
    modeNeon: { auto: '#1E7BFF', caminata: '#FF6A1F', transporte_publico: '#D63FB0', bicicleta: '#00C98A', desconocido: '#B9C0BC', dudoso: '#B9C0BC' },
    src: { google: '#2F6DB5', ecobici: '#178F6A', uber: '#B4491A' }   // validado CVD (dataviz),
  },
  dark: {
    style: 'https://tiles.openfreemap.org/styles/dark',
    ground: '#151918', land: '#1A1F1D', park: '#1E2A24', water: '#1B2730', building: '#1F2422',
    roadMinor: '#262C2A', roadMajor: '#323935', roadCasing: '#1A1F1D', label: '#EEF1EF', labelHalo: '#0E1110',
    fog: '#101312', fogUnknown: 0.76, fogDiscovered: 0.5, high: '#E8ECE9', highOpacity: 0.06,
    boundary: '#C9CFCB', line: 0.35, accent: '#A992EC',
    intensity: ['#2D2A20', '#6E5A2C', '#B98D3C', '#EBC77A'],
    neon: { google: '#7DB4FF', ecobici: '#3DFFB8', uber: '#FFA05C', transit: '#FF8AD0' },
    transit: '#E05FA8',
    // Mapa oscuro: CVD 7.1 (bici ↔ transporte) se compensa con la muestra de color junto a cada nombre en los filtros
    mode: { auto: '#5285D6', caminata: '#D96B2B', transporte_publico: '#E05FA8', bicicleta: '#24A070', desconocido: '#7E8782', dudoso: '#8E9792' },
    modeNeon: { auto: '#7DB4FF', caminata: '#FFA05C', transporte_publico: '#FF8AD0', bicicleta: '#3DFFB8', desconocido: '#C5CCC8', dudoso: '#C5CCC8' },
    src: { google: '#5285D6', ecobici: '#24A070', uber: '#D96B2B' }   // validado CVD (dataviz),
  },
}

export function initialTheme() {
  const saved = localStorage.getItem('atlas-theme')
  if (saved === 'light' || saved === 'dark') return saved
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}
