// Marco común: cabecera con navegación y contenido. Sirve igual en PC y en Android.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { EstadoConexion } from './EstadoConexion'
import { GRUPOS_MENU, MENU, veEnlace, type EnlaceMenu } from '../rutas/registro'
import { Icono } from './ui/Icono'
import { usePc } from '../lib/pantalla'
import logo from '../assets/logo-king-ozono.png'

export function Marco({ franja, derecha, oficina = false, tecnico = false, campo = tecnico }: { franja?: ReactNode; derecha?: ReactNode; oficina?: boolean; tecnico?: boolean; campo?: boolean }) {
  const marco = useRef<HTMLDivElement>(null)
  const nav = useRef<HTMLElement>(null)
  const { pathname } = useLocation()
  const pc = usePc()
  useBarraInferior(tecnico, marco, nav, pathname)
  return (
    <div ref={marco} className={`marco${tecnico ? ' tecnico' : ''}`}>
      {franja}
      <header className="cabecera">
        <span className="marca">
          <img src={logo} alt="King Ozono" width={175} height={34} />
          <span className="marca-app">KO-MTO</span>
        </span>
        <nav ref={nav} aria-label="Principal">
          {/* Los enlaces los declara cada pantalla en app/src/rutas/<pantalla>.tsx. */}
          {MENU.filter((m) => veEnlace(m.para, { oficina, tecnico, campo, pc })).map((m, i, lista) => (
            <EnlaceConApartado key={m.a} m={m} anterior={lista[i - 1]} tecnico={tecnico} />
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

/**
 * #300: en el móvil del técnico, la barra inferior es fija y su fila se desplaza de lado. Se mide su alto real
 * (con el área segura del sistema) y se deja en `--alto-barra-medida` para que el contenido y los botones fijos
 * se aparten exactamente eso (#289). Al cambiar de pantalla, la opción activa se trae a la vista dentro de la fila.
 */
function useBarraInferior(tecnico: boolean, marco: React.RefObject<HTMLDivElement | null>, nav: React.RefObject<HTMLElement | null>, pathname: string) {
  useEffect(() => {
    const m = marco.current, n = nav.current
    if (!tecnico || !m || !n) return
    const medir = () => {
      if (getComputedStyle(n).position === 'fixed') m.style.setProperty('--alto-barra-medida', `${Math.ceil(n.getBoundingClientRect().height)}px`)
      else m.style.removeProperty('--alto-barra-medida')
    }
    medir()
    if (typeof ResizeObserver !== 'function') { window.addEventListener('resize', medir); return () => window.removeEventListener('resize', medir) }
    const ro = new ResizeObserver(medir)
    ro.observe(n)
    window.addEventListener('resize', medir)
    return () => { ro.disconnect(); window.removeEventListener('resize', medir) }
  }, [tecnico, marco, nav])
  useEffect(() => {
    const n = nav.current
    if (!tecnico || !n) return
    // La opción con el foco de teclado se ve entera, aunque esté al final de la fila.
    const alFoco = (e: FocusEvent) => { if (e.target instanceof HTMLElement && e.target.matches('a')) traerALaVista(n, e.target) }
    n.addEventListener('focusin', alFoco)
    return () => n.removeEventListener('focusin', alFoco)
  }, [tecnico, nav])
  useEffect(() => {
    const n = nav.current
    const activo = n?.querySelector<HTMLElement>('a.active')
    if (tecnico && n && activo) traerALaVista(n, activo)
  }, [tecnico, nav, pathname])
}

/** Desplaza la fila (no la página) lo justo para que la opción se vea entera. Solo con la barra fija del móvil. */
function traerALaVista(n: HTMLElement, el: HTMLElement) {
  if (getComputedStyle(n).position !== 'fixed') return
  const a = el.getBoundingClientRect(), b = n.getBoundingClientRect()
  if (a.left < b.left) n.scrollLeft -= b.left - a.left + 16
  else if (a.right > b.right) n.scrollLeft += a.right - b.right + 16
}

/** #353: aviso entre los enlaces del menú: cuando uno enseña su nota, los demás esconden la suya (nunca dos a la vez). */
const EVENTO_AYUDA = 'ko-ayuda-menu'

/**
 * Enlace del menú con su nota breve: aparece al pasar el ratón y al llegar con el teclado (foco), se
 * anuncia como descripción del enlace (aria-describedby) y se oculta con Escape (todas las notas a la vista, también
 * la del enlace con el ratón encima). No tapa el enlace.
 * #353: al activarlo (clic o Enter) la nota se oculta aunque el enlace conserve el foco, y no vuelve hasta que
 * el ratón vuelva a entrar o se llegue con Tab; tampoco queda la de la página anterior al cambiar de página.
 */
/** #374 (PC B-2): el título del apartado va delante de su primer enlace. Solo en el menú lateral del PC (el CSS
 *  lo oculta por debajo de 1024 px) y nunca en la barra inferior del técnico. */
function EnlaceConApartado({ m, anterior, tecnico }: { m: EnlaceMenu; anterior?: EnlaceMenu; tecnico: boolean }) {
  const titulo = !tecnico && m.grupo && m.grupo !== anterior?.grupo ? GRUPOS_MENU.find((g) => g.clave === m.grupo)?.titulo : undefined
  return (
    <>
      {titulo && <span className="menu-grupo">{titulo}</span>}
      <EnlaceMenuItem m={m} />
    </>
  )
}

function EnlaceMenuItem({ m }: { m: EnlaceMenu }) {
  const [oculta, setOculta] = useState(false)
  const [pos, setPos] = useState<CSSProperties | undefined>(undefined)
  const id = `ayuda-menu${m.a.replace(/[^a-z0-9]+/gi, '-')}`
  const { key: claveRuta } = useLocation()
  useEffect(() => {
    const otra = (e: Event) => { if ((e as CustomEvent<string>).detail !== id) setOculta(true) }
    window.addEventListener(EVENTO_AYUDA, otra)
    return () => window.removeEventListener(EVENTO_AYUDA, otra)
  }, [id])
  // Al cambiar de página (también con Atrás/Adelante), ninguna nota se queda a la vista por el foco.
  useEffect(() => { setOculta(true) }, [claveRuta])
  // #288: con el menú lateral del PC (≥1024 px), la cabecera tiene desplazamiento propio y recortaría la nota;
  // se coloca entonces en posición fija, a la derecha del enlace, calculada al pasar el ratón o llegar con Tab.
  function colocar(el: HTMLElement) {
    if (!m.ayuda || typeof window.matchMedia !== 'function' || !window.matchMedia('(min-width: 1024px)').matches) { setPos(undefined); return }
    const r = el.getBoundingClientRect()
    setPos({ position: 'fixed', top: r.top + r.height / 2, left: r.right + 8, right: 'auto', transform: 'translateY(-50%)' })
  }
  function mostrar(el: HTMLElement) {
    colocar(el)
    setOculta(false)
    window.dispatchEvent(new CustomEvent(EVENTO_AYUDA, { detail: id }))
  }
  return (
    <span className={`menu-item${oculta ? ' sin-ayuda' : ''}`} onMouseEnter={(e) => mostrar(e.currentTarget)}>
      <NavLink to={m.a} end={m.exacto} aria-describedby={m.ayuda ? id : undefined}
        onFocus={(e) => mostrar(e.currentTarget.parentElement ?? e.currentTarget)}
        onClick={() => setOculta(true)}
        onKeyDown={(e) => {
          // Escape oculta la nota del enlace con foco y también la del enlace con el ratón encima (#354), sin mover el foco
          if (e.key === 'Escape') { setOculta(true); window.dispatchEvent(new CustomEvent(EVENTO_AYUDA, { detail: '' })) }
        }} onBlur={() => setOculta(false)}>
        {m.icono && <Icono nombre={m.icono} />}{m.texto}
      </NavLink>
      {m.ayuda && <span role="tooltip" id={id} className="ayuda-menu" style={pos}>{m.ayuda}</span>}
    </span>
  )
}
