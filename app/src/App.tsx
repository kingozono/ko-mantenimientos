import { Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Marco } from './componentes/Marco'
import { Usuario } from './componentes/Usuario'
import { Inicio } from './pantallas/Inicio'
import { Entrar } from './pantallas/Entrar'
import { NoEncontrada } from './pantallas/NoEncontrada'
import { FaltaConfiguracion } from './pantallas/FaltaConfiguracion'
import { ProveedorSesion, useSesion } from './lib/sesion'
import type { Config } from './lib/config'

function Rutas() {
  const { estado } = useSesion()
  if (estado.tipo === 'cargando') {
    return <main className="centrado"><p className="suave">Cargando…</p></main>
  }
  // Sin sesión, cualquier dirección lleva a la pantalla de entrar.
  if (estado.tipo === 'fuera') return <Entrar key={estado.aviso ?? ''} aviso={estado.aviso} />
  return (
    <Routes>
      <Route element={<Marco derecha={<Usuario />} />}>
        <Route index element={<Inicio />} />
        <Route path="*" element={<NoEncontrada />} />
      </Route>
    </Routes>
  )
}

export function App({ config, cliente }: { config: Config; cliente: SupabaseClient | null }) {
  if (!config.ok || !cliente) {
    return <FaltaConfiguracion motivo={config.ok ? 'No se ha podido crear la conexión.' : config.motivo} />
  }
  return (
    <ProveedorSesion cliente={cliente}>
      <Rutas />
    </ProveedorSesion>
  )
}
