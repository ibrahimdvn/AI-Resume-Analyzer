import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './styles.css'

try {
  if (localStorage.getItem('resume-theme') === 'dark') document.documentElement.dataset.theme = 'dark'
} catch (error) {
  console.error('Tema tercihi okunamadı:', error)
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
