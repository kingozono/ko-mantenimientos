import type { ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Marco } from './componentes/Marco'
import { Usuario } from './componentes/Usuario'
import { Inicio } from './pantallas/Inicio'
import { Vencimientos } from './pantallas/Vencimientos'
import { Salidas } from './pantallas/Salidas'
import { EditarSalida } from './pantallas/EditarSalida'
import { Anotaciones } from './pantallas/Anotaciones'
import { IndicadorCola } from './componentes/IndicadorCola'
import { ProveedorCola } from './lib/cola/ProveedorCola'
import type { Almacen } from './lib/cola/almacen'
import { FichaPlan } from './pantallas/FichaPlan'
import { Llamadas } from './pantallas/Llamadas'
import { RutaDia } from './pantallas/RutaDia'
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

/** La cola vive siempre (también sin sesión, para no perder nada); solo envía con sesión. */
function ConCola({ cliente, almacen, children }: { cliente: SupabaseClient; almacen?: Almacen; children: ReactNode }) {
  const { estado } = useSesion()
  const usuarioId = estado.tipo === 'dentro' ? estado.perfil.id : null
  return <ProveedorCola cliente={cliente} usuarioId={usuarioId} almacen={almacen}>{children}</ProveedorCola>
}

function SoloTecnico({ children }: { children: (usuarioId: string) => ReactNode }) {
  const { estado } = useSesion()
  if (estado.tipo === 'dentro' && estado.perfil.rol === 'tecnico') return <>{children(estado.perfil.id)}</>
  return <section><h1>Solo para el técnico</h1><p>Esta pantalla es del técnico.</p></section>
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
      <Route element={<Marco derecha={<><IndicadorCola /><Usuario /></>} oficina={esOficina(estado.perfil.rol)}
                               tecnico={estado.perfil.rol === 'tecnico'} />}>
        <Route index element={estado.perfil.rol === 'tecnico' ? <Navigate to="/ruta" replace /> : <Inicio />} />
        <Route path="ruta" element={<SoloTecnico>{(id) => <RutaDia cliente={cliente} usuarioId={id} />}</SoloTecnico>} />
        <Route path="anotaciones" element={<Anotaciones />} />
        <Route path="vencimientos" element={<SoloOficina><Vencimientos cliente={cliente} /></SoloOficina>} />
        <Route path="salidas" element={<SoloOficina><Salidas cliente={cliente} /></SoloOficina>} />
        <Route path="salidas/nueva" element={<SoloOficina><EditarSalida cliente={cliente} /></SoloOficina>} />
        <Route path="salidas/:salidaId" element={<SoloOficina><EditarSalida cliente={cliente} /></SoloOficina>} />
        <Route path="planes/:planId" element={<SoloOficina><FichaPlan cliente={cliente} /></SoloOficina>} />
        <Route path="llamadas" element={<SoloOficina><Llamadas cliente={cliente} /></SoloOficina>} />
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
