// Marco común: cabecera con navegación y contenido. Sirve igual en PC y en Android.
import type { ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { EstadoConexion } from './EstadoConexion'

export function Marco({ derecha, oficina = false, tecnico = false }: { derecha?: ReactNode; oficina?: boolean; tecnico?: boolean }) {
  return (
    <div className="marco">
      <header className="cabecera">
        <span className="marca">KO-MTO</span>
        <nav aria-label="Principal">
          {!tecnico && <NavLink to="/" end>Inicio</NavLink>}
          {tecnico && <NavLink to="/ruta">Ruta</NavLink>}
          {oficina && <NavLink to="/vencimientos">Vencimientos</NavLink>}
          {oficina && <NavLink to="/salidas">Salidas</NavLink>}
          {oficina && <NavLink to="/llamadas">Llamadas</NavLink>}
          {tecnico && <NavLink to="/anotaciones">Anotaciones</NavLink>}
        </nav>
        <div className="cabecera-derecha">
          <EstadoConexion />
          {derecha}
        </div>
      </header>
      <main className="contenido">
        <Outlet />
      </main>
    </div>
  )
}
