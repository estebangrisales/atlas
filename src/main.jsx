import React from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './App'
import { initialTheme } from './theme'

document.documentElement.dataset.theme = initialTheme()   // evita un destello del tema equivocado
createRoot(document.getElementById('root')).render(<App />)
