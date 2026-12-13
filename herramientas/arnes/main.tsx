// Arnés local (no se sube): la app real con el cliente ficticio y datos 9001, para recorrerla en Chrome.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import '@fontsource/open-sans/latin-300.css'
import '@fontsource/open-sans/latin-400.css'
import '@fontsource/open-sans/latin-500.css'
import '@fontsource/open-sans/latin-600.css'
import '../src/tokens.css'
import '../src/estilos.css'
import '../src/estilos/pantallas'
import { App } from '../src/App'
import { AlmacenMemoria } from '../src/lib/cola/almacen'
import { clienteFalso } from '../src/pruebas/clienteFalso'
import { tablasPaneles } from '../src/pruebas/panelesFicticios'
import { CENTROS, VISTA, ZONAS } from '../src/pruebas/vencimientosFicticios'

const q = new URLSearchParams(location.search)
const solicitado = q.get('rol')
const rol = solicitado === 'administracion' || solicitado === 'tecnico' ? solicitado : 'oficina'
const ruta = q.get('ruta') ?? '/'
const t = tablasPaneles()
const base = t.v_equipos_situacion[0]
t.v_equipos_situacion.push({ ...base, equipo_id: 907, modelo: 'Generador ficticio F', numero_serie: 'KO-00007', situacion: 'EN_CLIENTE' })
const f = clienteFalso({ sesionInicial: true, tablas: { ...t, v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS },
  perfil: { nombre: rol === 'oficina' ? 'Oficina ficticia' : 'Administración ficticia', rol, activo: true } })
createRoot(document.getElementById('raiz')!).render(
  <StrictMode><MemoryRouter initialEntries={[ruta]}><App config={{ ok: true, url: 'https://supabase.invalid', clave: 'x' }} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter></StrictMode>,
)
