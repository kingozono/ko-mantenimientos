// Marco común: cabecera con navegación y contenido. Sirve igual en PC y en Android.
import type { ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { EstadoConexion } from './EstadoConexion'
import { MENU, veEnlace } from '../rutas/registro'
import { Icono } from './ui/Icono'
import logo from '../assets/logo-king-ozono.png'

export function Marco({ derecha, oficina = false, tecnico = false }: { derecha?: ReactNode; oficina?: boolean; tecnico?: boolean }) {
  return (
    <div className={`marco${tecnico ? ' tecnico' : ''}`}>
      <header className="cabecera">
        <span className="marca">
          <img src={logo} alt="King Ozono" width={135} height={34} />
          <span className="marca-app">KO-MTO</span>
        </span>
        <nav aria-label="Principal">
          {/* Los enlaces los declara cada pantalla en app/src/rutas/<pantalla>.tsx. */}
          {MENU.filter((m) => veEnlace(m.para, { oficina, tecnico })).map((m) => (
            <NavLink key={m.a} to={m.a} end={m.exacto}>{m.icono && <Icono nombre={m.icono} />}{m.texto}</NavLink>
          ))}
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
