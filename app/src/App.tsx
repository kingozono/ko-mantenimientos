import type { ReactNode } from 'react'
import { Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Marco } from './componentes/Marco'
import { Usuario } from './componentes/Usuario'
import { IndicadorCola } from './componentes/IndicadorCola'
import { ProveedorCola } from './lib/cola/ProveedorCola'
import type { Almacen } from './lib/cola/almacen'
import { Entrar } from './pantallas/Entrar'
import { ContrasenaNueva } from './pantallas/ContrasenaNueva'
import { NoEncontrada } from './pantallas/NoEncontrada'
import { FaltaConfiguracion } from './pantallas/FaltaConfiguracion'
import { ProveedorSesion, esOficina, haceDeTecnico, useSesion } from './lib/sesion'
import type { Config } from './lib/config'
import { RUTAS } from './rutas/registro'

/** La cola vive siempre (también sin sesión, para no perder nada); solo envía con sesión. */
function ConCola({ cliente, almacen, children }: { cliente: SupabaseClient; almacen?: Almacen; children: ReactNode }) {
  const { estado, caducar } = useSesion()
  const usuarioId = estado.tipo === 'dentro' ? estado.perfil.id : null
  return (
    <ProveedorCola cliente={cliente} usuarioId={usuarioId} almacen={almacen} alCaducarSesion={caducar}>
      {children}
    </ProveedorCola>
  )
}

function Rutas({ cliente }: { cliente: SupabaseClient }) {
  const { estado, recuperando } = useSesion()
  // Con el enlace de recuperación abierto, lo único que se ve es elegir la contraseña nueva.
  if (recuperando) return <ContrasenaNueva />
  if (estado.tipo === 'cargando') {
    return <main className="centrado"><p className="suave">Cargando…</p></main>
  }
  // Sin sesión, cualquier dirección lleva a la pantalla de entrar.
  if (estado.tipo === 'fuera') return <Entrar key={estado.aviso ?? ''} aviso={estado.aviso} />
  const contexto = { cliente, perfil: estado.perfil }
  return (
    <Routes>
      <Route element={<Marco derecha={<><IndicadorCola /><Usuario /></>} oficina={esOficina(estado.perfil.rol)}
                               tecnico={estado.perfil.rol === 'tecnico'} campo={haceDeTecnico(estado.perfil.rol)} />}>
        {/* Cada pantalla declara su ruta en app/src/rutas/<pantalla>.tsx (ver rutas/tipos.ts). */}
        {RUTAS.map((r) => r.ruta === ''
          ? <Route key="(inicio)" index element={r.elemento(contexto)} />
          : <Route key={r.ruta} path={r.ruta} element={r.elemento(contexto)} />)}
        <Route path="*" element={<NoEncontrada />} />
      </Route>
    </Routes>
  )
}

export function App({ config, cliente, almacen }: { config: Config; cliente: SupabaseClient | null; almacen?: Almacen }) {
  if (!config.ok || !cliente) {
    return <FaltaConfiguracion motivo={config.ok ? 'No se ha podido crear la conexión.' : config.motivo} />
  }
  return (
    <ProveedorSesion cliente={cliente}>
      <ConCola cliente={cliente} almacen={almacen}>
        <Rutas cliente={cliente} />
      </ConCola>
    </ProveedorSesion>
  )
}
