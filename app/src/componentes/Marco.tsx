// Marco común: cabecera con navegación y contenido. Sirve igual en PC y en Android.
import { useState, type ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { EstadoConexion } from './EstadoConexion'
import { MENU, veEnlace, type EnlaceMenu } from '../rutas/registro'
import { Icono } from './ui/Icono'
import logo from '../assets/logo-king-ozono.png'

export function Marco({ franja, derecha, oficina = false, tecnico = false, campo = tecnico }: { franja?: ReactNode; derecha?: ReactNode; oficina?: boolean; tecnico?: boolean; campo?: boolean }) {
  return (
    <div className={`marco${tecnico ? ' tecnico' : ''}`}>
      {franja}
      <header className="cabecera">
        <span className="marca">
          <img src={logo} alt="King Ozono" width={135} height={34} />
          <span className="marca-app">KO-MTO</span>
        </span>
        <nav aria-label="Principal">
          {/* Los enlaces los declara cada pantalla en app/src/rutas/<pantalla>.tsx. */}
          {MENU.filter((m) => veEnlace(m.para, { oficina, tecnico, campo })).map((m) => <EnlaceMenuItem key={m.a} m={m} />)}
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

/**
 * Enlace del menú con su nota breve: aparece al pasar el ratón y al llegar con el teclado (foco), se
 * anuncia como descripción del enlace (aria-describedby) y se oculta con Escape. No tapa el enlace.
 */
function EnlaceMenuItem({ m }: { m: EnlaceMenu }) {
  const [oculta, setOculta] = useState(false)
  const id = `ayuda-menu${m.a.replace(/[^a-z0-9]+/gi, '-')}`
  return (
    <span className={`menu-item${oculta ? ' sin-ayuda' : ''}`} onMouseLeave={() => setOculta(false)}>
      <NavLink to={m.a} end={m.exacto} aria-describedby={m.ayuda ? id : undefined}
        onKeyDown={(e) => { if (e.key === 'Escape') setOculta(true) }} onBlur={() => setOculta(false)}>
        {m.icono && <Icono nombre={m.icono} />}{m.texto}
      </NavLink>
      {m.ayuda && <span role="tooltip" id={id} className="ayuda-menu">{m.ayuda}</span>}
    </span>
  )
}
