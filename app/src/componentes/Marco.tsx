// Marco común: cabecera con navegación y contenido. Sirve igual en PC y en Android.
import { useState, type CSSProperties, type ReactNode } from 'react'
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
          <img src={logo} alt="King Ozono" width={175} height={34} />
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
  const [pos, setPos] = useState<CSSProperties | undefined>(undefined)
  const id = `ayuda-menu${m.a.replace(/[^a-z0-9]+/gi, '-')}`
  // #288: con el menú lateral del PC (≥1024 px), la cabecera tiene desplazamiento propio y recortaría la nota;
  // se coloca entonces en posición fija, a la derecha del enlace, calculada al pasar el ratón o llegar con Tab.
  function colocar(el: HTMLElement) {
    if (!m.ayuda || typeof window.matchMedia !== 'function' || !window.matchMedia('(min-width: 1024px)').matches) { setPos(undefined); return }
    const r = el.getBoundingClientRect()
    setPos({ position: 'fixed', top: r.top + r.height / 2, left: r.right + 8, right: 'auto', transform: 'translateY(-50%)' })
  }
  return (
    <span className={`menu-item${oculta ? ' sin-ayuda' : ''}`}
      onMouseEnter={(e) => colocar(e.currentTarget)} onMouseLeave={() => setOculta(false)}>
      <NavLink to={m.a} end={m.exacto} aria-describedby={m.ayuda ? id : undefined}
        onFocus={(e) => colocar(e.currentTarget.parentElement ?? e.currentTarget)}
        onKeyDown={(e) => { if (e.key === 'Escape') setOculta(true) }} onBlur={() => setOculta(false)}>
        {m.icono && <Icono nombre={m.icono} />}{m.texto}
      </NavLink>
      {m.ayuda && <span role="tooltip" id={id} className="ayuda-menu" style={pos}>{m.ayuda}</span>}
    </span>
  )
}
