import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App'
import { AvisoActualizacion } from './componentes/AvisoActualizacion'
import { config } from './lib/config'
import { supabase } from './lib/supabase'
import '@fontsource/open-sans/latin-300.css'
import '@fontsource/open-sans/latin-400.css'
import '@fontsource/open-sans/latin-500.css'
import '@fontsource/open-sans/latin-600.css'
import '@fontsource/open-sans/latin-700.css'
import './tokens.css'
import './estilos.css'
import './estilos/pantallas'      // los de cada pantalla, DESPUÉS de los comunes

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <BrowserRouter>
      <App config={config} cliente={supabase} />
      <AvisoActualizacion />
    </BrowserRouter>
  </StrictMode>,
)
