import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App'
import { AvisoActualizacion } from './componentes/AvisoActualizacion'
import { config } from './lib/config'
import './estilos.css'

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <BrowserRouter>
      <App config={config} />
      <AvisoActualizacion />
    </BrowserRouter>
  </StrictMode>,
)
