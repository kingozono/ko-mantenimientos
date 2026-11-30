import type { ReactNode } from 'react'
import { Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Marco } from './componentes/Marco'
import { Usuario } from './componentes/Usuario'
import { Inicio } from './pantallas/Inicio'
import { Vencimientos } from './pantallas/Vencimientos'
import { Salidas } from './pantallas/Salidas'
import { EditarSalida } from './pantallas/EditarSalida'
import { Entrar } from './pantallas/Entrar'
import { NoEncontrada } from './pantallas/NoEncontrada'
import { FaltaConfiguracion } from './pantallas/FaltaConfiguracion'
import { ProveedorSesion, esOficina, useSesion } from './lib/sesion'
import type { Config } from './lib/config'

function SoloOficina({ children }: { children: ReactNode }) {
  const { estado } = useSesion()
  if (estado.tipo === 'dentro' && esOficina(estado.perfil.rol)) return <>{children}</>
  return <section><h1>Solo para la oficina</h1><p>Esta pantalla es de la oficina.</p></section>
}

function Rutas({ cliente }: { cliente: SupabaseClient }) {
  const { estado } = useSesion()
  if (estado.tipo === 'cargando') {
    return <main className="centrado"><p className="suave">Cargando…</p></main>
  }
  // Sin sesión, cualquier dirección lleva a la pantalla de entrar.
  if (estado.tipo === 'fuera') return <Entrar key={estado.aviso ?? ''} aviso={estado.aviso} />
  return (
    <Routes>
      <Route element={<Marco derecha={<Usuario />} oficina={esOficina(estado.perfil.rol)} />}>
        <Route index element={<Inicio />} />
        <Route path="vencimientos" element={<SoloOficina><Vencimientos cliente={cliente} /></SoloOficina>} />
        <Route path="salidas" element={<SoloOficina><Salidas cliente={cliente} /></SoloOficina>} />
        <Route path="salidas/nueva" element={<SoloOficina><EditarSalida cliente={cliente} /></SoloOficina>} />
        <Route path="salidas/:salidaId" element={<SoloOficina><EditarSalida cliente={cliente} /></SoloOficina>} />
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
      <Rutas cliente={cliente} />
    </ProveedorSesion>
  )
}
