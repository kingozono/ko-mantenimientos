// Marco común: cabecera con navegación y contenido. Sirve igual en PC y en Android.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { EstadoConexion } from './EstadoConexion'
import { PildoraSincronizacion } from './movil/PildoraSincronizacion'
import { GRUPOS_MENU, MENU, enlacesBarra, enlacesMas, veEnlace, veEnMenu, type EnlaceMenu } from '../rutas/registro'
import { IconoMenu, type IconoDeMenu } from './ui/IconoMenu'
import { IconoBarra } from './IconoBarra'
import { BotonActualizar, ProveedorActualizar, useAccionActualizar } from './ActualizarCabecera'
import { usePc } from '../lib/pantalla'
import { usePantallaEstrecha } from '../lib/movilAdmin'
import { BarraAdmin } from './movilAdmin/BarraAdmin'
import logo from '../assets/logo-king-ozono.png'

export function Marco({ franja, derecha, oficina = false, tecnico = false, campo = tecnico }: { franja?: ReactNode; derecha?: ReactNode; oficina?: boolean; tecnico?: boolean; campo?: boolean }) {
  const marco = useRef<HTMLDivElement>(null)
  const nav = useRef<HTMLElement>(null)
  const { pathname } = useLocation()
  const pc = usePc()
  // El menú lateral de la oficina en el PC: apartados con título, plegables, y sus propios textos y entradas.
  const menuPc = pc && !tecnico
  // Decisión del 20/12/2026 (maquetas MovilRuta/MovilTrabajos/MovilMas), ampliada el 21/12 (encargo 3A): el técnico, fuera del PC,
  // lleva abajo Trabajos · Ruta · Equipos · Más (orden del 23/12), con sus iconos propios; lo demás de su menú está en «Más». En el PC el técnico
  // conserva su menú de siempre.
  const barra = tecnico && !pc
  // 23/12 (administración): fuera del PC, administración (oficina que además hace trabajo de campo) lleva su propia barra de abajo:
  // Hoy · Rutas · Trabajos · Buscar · Más. La oficina sigue con el menú de siempre.
  const estrecha = usePantallaEstrecha()
  const barraAdmin = estrecha && !pc && oficina && campo && !tecnico
  const rol = { oficina, tecnico, campo, pc }
  const enlaces = barra ? enlacesBarra(rol) : MENU.filter((m) => veEnlace(m.para, rol) && veEnMenu(m, menuPc))
  // «Más» sale marcada también en las pantallas a las que se llega desde ella (Taller, Equipos…).
  const enMas = barra && enlacesMas(rol).some((g) => g.items.some((m) => enRuta(pathname, m.a)))
  const [plegados, plegar] = useGruposPlegados()
  // 21/12 (administración): el apartado de la pantalla en la que estás sale abierto al entrar, pero se puede plegar
  // después. Lo que se pliega aquí solo cuenta mientras no cambies de pantalla; al entrar en otra, vuelve a mandar
  // lo guardado más la regla de «el apartado actual, abierto».
  const [cerradosAqui, setCerradosAqui] = useState<{ ruta: string; claves: Set<string> }>({ ruta: pathname, claves: new Set() })
  const cerrados = cerradosAqui.ruta === pathname ? cerradosAqui.claves : NINGUNO
  const alternar = (clave: string, abierto: boolean) => {
    plegar(clave, abierto)
    setCerradosAqui((antes) => {
      const claves = new Set(antes.ruta === pathname ? antes.claves : [])
      if (abierto) claves.add(clave); else claves.delete(clave)
      return { ruta: pathname, claves }
    })
  }
  // 23/12 (administración): en el PC, el menú lateral se contrae a una columna de iconos con las 3 rayas de arriba.
  const [contraidoGuardado, contraer] = useMenuContraido()
  const contraido = menuPc && contraidoGuardado
  const [enfocar, setEnfocar] = useState<string | null>(null)
  // Al desplegar desde el icono de un apartado, el foco pasa a su título (para seguir con el teclado).
  useEffect(() => {
    if (contraido || !enfocar) return
    nav.current?.querySelector<HTMLElement>(`[aria-controls="menu-grupo-${enfocar}"]`)?.focus()
    setEnfocar(null)
  }, [contraido, enfocar])
  const abrirDesdeIcono = (clave: string) => { alternar(clave, false); contraer(false); setEnfocar(clave) }
  useBarraInferior(tecnico || barraAdmin, marco, nav, pathname)
  // 21/12 (encargo 3A): «Actualizar» arriba a la derecha en el móvil del técnico; relanza la lectura de la pantalla que se apunta.
  const [accionActualizar, ctxActualizar] = useAccionActualizar()
  return (
    <div ref={marco} className={`marco${tecnico ? ' tecnico' : ''}${barra ? ' con-barra' : ''}${barraAdmin ? ' con-barra-admin' : ''}${contraido ? ' menu-contraido' : ''}`}>
      {franja}
      <header className="cabecera">
        {/* Móvil V1.2 · 1A (23/12/2026): en el móvil del técnico, la marca en texto como en la maqueta validada. */}
        {barra
          ? <span className="marca marca-texto"><strong>KING-OZONO®</strong><small>SAT-KO</small></span>
          : menuPc
            ? <div className="cabecera-arriba">
                <button type="button" className="menu-hamburguesa" aria-controls="menu-lateral" aria-expanded={!contraido}
                  aria-label={contraido ? 'Expandir menú' : 'Contraer menú'} title={contraido ? 'Expandir menú' : 'Contraer menú'}
                  onClick={() => contraer(!contraido)}>
                  <IconoMenu nombre="hamburguesa" />
                </button>
                {!contraido && <Marca />}
              </div>
            : <Marca />}
        {/* Menú lateral estilo Chrome (15/12): accesos rápidos de la oficina, solo en el PC. */}
        {pc && oficina && !tecnico && (
          <div className="menu-rapidas" role="group" aria-label="Accesos rápidos">
            {ACCESOS_RAPIDOS.map((r) => contraido
              ? <ConNota key={r.a} texto={r.texto}>
                  <Link to={r.a} className="menu-rapida" aria-label={r.texto}><IconoMenu nombre={r.icono} /></Link>
                </ConNota>
              // Link, no NavLink: son acciones, no secciones; no se marcan como «activas» (P2-1 de #435).
              : <Link key={r.a} to={r.a} className="menu-rapida"><IconoMenu nombre={r.icono} />{r.texto}</Link>
            )}
          </div>
        )}
        {barraAdmin ? <BarraAdmin ref={nav} /> : <nav ref={nav} aria-label="Principal" id={menuPc ? 'menu-lateral' : undefined}>
          {/* Los enlaces los declara cada pantalla en app/src/rutas/<pantalla>.tsx. En el PC cada apartado va en su
              tarjeta; por debajo de 1024 px y en la barra del técnico las envolturas no cuentan (display: contents). */}
          {bloquesMenu(enlaces).map((b) => {
            // El apartado de la pantalla en la que estás sale abierto al entrar, aunque estuviera plegado; si lo pliegas
            // estando en ella, se pliega.
            const actual = b.items.some((m) => (m.exacto ? pathname === m.a : enRuta(pathname, m.a)) || marcadaTambien(pathname, m))
            const abierto = !menuPc || !b.titulo || (actual ? !cerrados.has(b.clave) : !plegados.has(b.clave))
            const idTarjeta = `menu-grupo-${b.clave}`
            // Contraído (solo PC): un icono por apartado y uno por cada entrada suelta, con su nombre al pasar el ratón.
            if (contraido) {
              if (!b.titulo) return b.items.map((m) => {
                const texto = m.textoPc ?? m.texto
                return (
                  <ConNota key={m.a} texto={texto}>
                    <NavLink to={m.a} end={m.exacto} aria-label={texto} className={({ isActive }) => (isActive || marcadaTambien(pathname, m) ? 'active' : '')}>
                      {m.icono && <IconoMenu nombre={m.icono} />}
                    </NavLink>
                  </ConNota>
                )
              })
              return (
                <ConNota key={b.clave} texto={b.titulo}>
                  <button type="button" className={`menu-grupo-icono${actual ? ' active' : ''}`} aria-label={b.titulo}
                    aria-expanded={false} onClick={() => abrirDesdeIcono(b.clave)}>
                    <IconoMenu nombre={ICONO_GRUPO[b.clave] ?? 'panel'} />
                  </button>
                </ConNota>
              )
            }
            return (
              <div key={b.clave} className={`menu-bloque${abierto ? '' : ' plegado'}`}>
                {!tecnico && b.titulo && (menuPc
                  ? <TituloGrupo clave={b.clave} titulo={b.titulo} abierto={abierto} idTarjeta={idTarjeta}
                      onAlternar={() => alternar(b.clave, abierto)} />
                  : <span className="menu-grupo">{b.titulo}</span>)}
                <div className="menu-tarjeta" id={idTarjeta} hidden={!abierto}>
                  {b.items.map((m) => <EnlaceMenuItem key={m.a} m={menuPc && m.textoPc ? { ...m, texto: m.textoPc } : m} vista={menuPc ? m.vistaPc : undefined}
                    marcada={(menuPc && marcadaTambien(pathname, m)) || (enMas && m.a === '/mas')} enBarra={barra} />)}
                </div>
              </div>
            )
          })}
        </nav>}
        <div className="cabecera-derecha">
          {/* Móvil V1.2 · 1A: la píldora de sincronización («Al día» / «n pendientes» / «Sin red · n») lleva a Enviado y
              sustituye en el móvil del técnico al aviso «Sin conexión» y al contador de la cola. */}
          {barra ? <PildoraSincronizacion /> : <EstadoConexion />}
          {derecha}
          {(barra || barraAdmin) && accionActualizar && <BotonActualizar accion={accionActualizar} />}
        </div>
      </header>
      <main className="contenido">
        <ProveedorActualizar valor={barra || barraAdmin ? ctxActualizar : null}>
          <Outlet />
        </ProveedorActualizar>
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

function Marca() {
  return (
    <span className="marca">
      <img src={logo} alt="King Ozono" width={175} height={34} />
      <span className="marca-app">SAT-KO</span>
    </span>
  )
}

/** Icono de cada apartado del menú lateral del PC (se ve en su título y, con el menú contraído, solo). Aquí y no en
 *  app/src/rutas: solo es presentación. */
const ICONO_GRUPO: Record<string, IconoDeMenu> = { planificar: 'planificar', seguir: 'seguir', facturar: 'facturar', configurar: 'configurar' }

/** Dónde se recuerda si el menú lateral del PC está contraído: en el navegador de cada persona. */
export const CLAVE_CONTRAIDO = 'ko-menu-contraido'

/** ¿Menú contraído? Si no hay nada guardado o el almacenamiento falla, expandido. */
export function leerContraido(): boolean {
  try { return window.localStorage.getItem(CLAVE_CONTRAIDO) === '1' } catch { return false }
}

function useMenuContraido(): [boolean, (v: boolean) => void] {
  const [contraido, setContraido] = useState<boolean>(leerContraido)
  const contraer = (v: boolean) => {
    setContraido(v)
    try { window.localStorage.setItem(CLAVE_CONTRAIDO, v ? '1' : '0') } catch { /* sin almacenamiento: solo esta visita */ }
  }
  return [contraido, contraer]
}

/** Con el menú contraído: el nombre del icono al pasar el ratón o llegar con el teclado. Va en posición fija (la
 *  columna tiene desplazamiento propio y la recortaría). El nombre accesible ya lo da aria-label: la nota es visual. */
function ConNota({ texto, children }: { texto: string; children: ReactNode }) {
  const [pos, setPos] = useState<CSSProperties | undefined>(undefined)
  const mostrar = (el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    setPos({ top: r.top + r.height / 2, left: r.right + 8 })
  }
  const ocultar = () => setPos(undefined)
  return (
    <span className="menu-contraido-item" onMouseEnter={(e) => mostrar(e.currentTarget)} onMouseLeave={ocultar}
      onFocus={(e) => mostrar(e.currentTarget)} onBlur={ocultar} onClick={ocultar}
      onKeyDown={(e) => { if (e.key === 'Escape') ocultar() }}>
      {children}
      {pos && <span className="nota-contraido" aria-hidden="true" style={pos}>{texto}</span>}
    </span>
  )
}

/** Dónde se recuerdan los apartados plegados: en el navegador de cada persona. Sin tabla ni columna. */
export const CLAVE_PLEGADOS = 'ko-menu-plegados'

const NINGUNO: ReadonlySet<string> = new Set()
const enRuta = (pathname: string, a: string) => pathname === a || pathname.startsWith(`${a}/`)
/** «Rutas» también sale marcada en /salidas, que en el PC es una de sus pestañas. Solo en el menú del PC. */
const marcadaTambien = (pathname: string, m: EnlaceMenu) => !!m.activaTambien?.some((a) => enRuta(pathname, a))

/** Apartados plegados del menú lateral del PC. Si no hay nada guardado o el almacenamiento falla, todos abiertos:
 *  nunca una pantalla sin menú. */
export function leerPlegados(): Set<string> {
  try {
    const v = JSON.parse(window.localStorage.getItem(CLAVE_PLEGADOS) ?? '[]')
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch { return new Set() }
}

function useGruposPlegados(): [Set<string>, (clave: string, plegarlo: boolean) => void] {
  const [plegados, setPlegados] = useState<Set<string>>(leerPlegados)
  const plegar = (clave: string, plegarlo: boolean) => setPlegados((antes) => {
    const n = new Set(antes)
    if (plegarlo) n.add(clave); else n.delete(clave)
    try { window.localStorage.setItem(CLAVE_PLEGADOS, JSON.stringify([...n])) } catch { /* sin almacenamiento: solo esta visita */ }
    return n
  })
  return [plegados, plegar]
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
/** 23/12 (administración): texto de guía de cada apartado del menú del PC, como la nota de las entradas. */
export const AYUDA_GRUPO: Record<string, string> = {
  planificar: 'Organizar lo que viene: avisos de clientes, planes de mantenimiento, salidas, confirmar visitas y rutas',
  seguir: 'Ver cómo va lo que está en marcha: trabajos, taller, equipos y sus movimientos, materiales y cargos',
  facturar: 'Lo hecho que hay que pasar a pedido en Líder: pedidos, trabajos por facturar y lo ya enviado',
  configurar: 'Datos de clientes, centros, planes y equipos, revisar datos, usuarios, series y registro de jornada',
}

/** Título de apartado del menú del PC: pliega y despliega el apartado y enseña su texto de guía al pasar el ratón o con Tab. */
function TituloGrupo({ clave, titulo, abierto, idTarjeta, onAlternar }:
  { clave: string; titulo: string; abierto: boolean; idTarjeta: string; onAlternar: () => void }) {
  const [oculta, setOculta] = useState(false)
  const [pos, setPos] = useState<CSSProperties | undefined>(undefined)
  const ayuda = AYUDA_GRUPO[clave]
  const id = `ayuda-grupo-${clave}`
  useEffect(() => {
    const otra = (e: Event) => { if ((e as CustomEvent<string>).detail !== id) setOculta(true) }
    window.addEventListener(EVENTO_AYUDA, otra)
    return () => window.removeEventListener(EVENTO_AYUDA, otra)
  }, [id])
  function mostrar(el: HTMLElement) {
    if (ayuda && typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1024px)').matches) {
      const r = el.getBoundingClientRect()
      setPos({ position: 'fixed', top: r.top + r.height / 2, left: r.right + 8, right: 'auto', transform: 'translateY(-50%)' })
    } else setPos(undefined)
    setOculta(false)
    window.dispatchEvent(new CustomEvent(EVENTO_AYUDA, { detail: id }))
  }
  return (
    <span className={`menu-item menu-item-grupo${oculta ? ' sin-ayuda' : ''}`} onMouseEnter={(e) => mostrar(e.currentTarget)}>
      <button type="button" className="menu-grupo" aria-expanded={abierto} aria-controls={idTarjeta}
        aria-describedby={ayuda ? id : undefined}
        onFocus={(e) => mostrar(e.currentTarget.parentElement ?? e.currentTarget)} onBlur={() => setOculta(false)}
        onKeyDown={(e) => { if (e.key === 'Escape') { setOculta(true); window.dispatchEvent(new CustomEvent(EVENTO_AYUDA, { detail: '' })) } }}
        onClick={() => { setOculta(true); onAlternar() }}>
        {ICONO_GRUPO[clave] && <IconoMenu nombre={ICONO_GRUPO[clave]} />}
        <span className="menu-grupo-texto">{titulo}</span>
        <IconoMenu nombre="flecha" className="icono menu-grupo-flecha" />
      </button>
      {ayuda && <span role="tooltip" id={id} className="ayuda-menu" style={pos}>{ayuda}</span>}
    </span>
  )
}

/** Accesos rápidos de la oficina, arriba del menú lateral del PC (como «Nueva pestaña» en Chrome). */
const ACCESOS_RAPIDOS: { texto: string; a: string; icono: 'furgoneta' | 'campana' | 'paquete' }[] = [
  { texto: 'Preparar salida', a: '/salidas/nueva', icono: 'furgoneta' },
  { texto: 'Nuevo aviso', a: '/avisos?nuevo=1', icono: 'campana' },
  { texto: 'Buscar equipo', a: '/equipos', icono: 'paquete' },
]

/** #374 (PC B-2): los enlaces, agrupados por apartado y en su orden; el primero (Inicio) va sin título. */
export function bloquesMenu(enlaces: EnlaceMenu[]): { clave: string; titulo?: string; items: EnlaceMenu[] }[] {
  const bloques: { clave: string; titulo?: string; items: EnlaceMenu[] }[] = []
  for (const m of enlaces) {
    const clave = m.grupo ?? 'sin-apartado'
    const ultimo = bloques[bloques.length - 1]
    if (ultimo && ultimo.clave === clave) ultimo.items.push(m)
    else bloques.push({ clave, titulo: m.grupo ? GRUPOS_MENU.find((g) => g.clave === m.grupo)?.titulo : undefined, items: [m] })
  }
  return bloques
}

function EnlaceMenuItem({ m, marcada = false, enBarra = false, vista = '' }: { m: EnlaceMenu; marcada?: boolean; enBarra?: boolean; vista?: string }) {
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
      <NavLink to={`${m.a}${vista}`} end={m.exacto} aria-describedby={m.ayuda ? id : undefined}
        className={({ isActive }) => (isActive || marcada ? 'active' : '')} aria-current={marcada ? 'page' : undefined}
        onFocus={(e) => mostrar(e.currentTarget.parentElement ?? e.currentTarget)}
        onClick={() => setOculta(true)}
        onKeyDown={(e) => {
          // Escape oculta la nota del enlace con foco y también la del enlace con el ratón encima (#354), sin mover el foco
          if (e.key === 'Escape') { setOculta(true); window.dispatchEvent(new CustomEvent(EVENTO_AYUDA, { detail: '' })) }
        }} onBlur={() => setOculta(false)}>
        {enBarra && m.barra ? <IconoBarra nombre={m.barra.icono} /> : m.icono && <IconoMenu nombre={m.icono} />}{m.texto}
      </NavLink>
      {m.ayuda && <span role="tooltip" id={id} className="ayuda-menu" style={pos}>{m.ayuda}</span>}
    </span>
  )
}
