// Las rutas y el menú salen de los ficheros de app/src/rutas: mismas rutas y mismo menú que antes,
// en el mismo orden y para los mismos roles.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { MENU, RUTAS, enlacesBarra, enlacesMas, veEnlace, veEnMenu } from './registro'
import { Marco } from '../componentes/Marco'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('registro de rutas', () => {
  it('todas las rutas de las pantallas, sin repetir (recogida sin enlace en el menú)', () => {
    const rutas = RUTAS.map((r) => r.ruta)
    expect(new Set(rutas).size).toBe(rutas.length)
    expect([...rutas].sort()).toEqual(
      ['', 'anotaciones', 'avisos', 'buscar', 'calendario-laboral', 'centros-revisar', 'datos', 'datos/:tabla/:registro', 'datos/:tabla/nuevo', 'datos/articulos', 'datos/coberturas', 'datos/correcciones', 'datos/equipos/:registro', 'datos/familias-articulos', 'datos/grupos-articulos', 'datos/tarifa-sat', 'datos/tipos-servicio', 'entregados', 'enviados', 'equipos', 'equipos-revisar', 'equipos/:equipoId', 'jornada', 'llamadas', 'mapa-sat', 'mas', 'menu', 'mis-trabajos', 'mis-trabajos/nuevo', 'movimientos', 'movimientos/entregados', 'movimientos/recibidos', 'movimientos/recogidos', 'pedidos', 'pedidos/borradores', 'pedidos/borradores/:trabajoId', 'pedidos/preparar', 'planes/:planId', 'recogidos', 'registro-jornada', 'ruta', 'salidas', 'salidas/:salidaId', 'salidas/:salidaId/ruta', 'salidas/nueva', 'seguimiento-ruta', 'series', 'taller', 'trabajos', 'trabajos/:trabajoId', 'trabajos/:trabajoId/centro', 'trabajos/:trabajoId/cerrar', 'trabajos/:trabajoId/diagnostico/:filaId', 'trabajos/:trabajoId/entrega', 'trabajos/:trabajoId/recogida', 'trabajos/nuevo', 'trabajos/sin-entrega', 'usuarios', 'vencimientos'])
  })

  it('el menú de cada rol, en orden', () => {
    // Encargo 1 de la estructura (16/12/2026): apartados Planificar, Seguir, Facturar y Configurar. En el menú lateral
    // del PC, «Rutas» junta Ruta del día y Salidas, Taller es una pestaña de Trabajos y Enviado va a Configurar.
    // Fuera de él (móvil y barra del técnico) todo sigue como estaba.
    const de = (rol: { oficina: boolean; tecnico: boolean; campo?: boolean; pc?: boolean }, menuPc: boolean) =>
      MENU.filter((m) => veEnlace(m.para, rol) && veEnMenu(m, menuPc)).map((m) => (menuPc && m.textoPc) || m.texto)
    expect(de({ oficina: true, tecnico: false, pc: true }, true)).toEqual(['Panel', 'Mi jornada', 'Planes SAT', 'Mapa de Planes SAT', 'Avisos', 'Avisar y confirmar visitas', 'Rutas', 'Trabajos', 'Equipos', 'Movimientos', 'Pedidos', 'Revisar datos', 'Datos', 'Series', 'Usuarios', 'Calendario laboral', 'Registro de jornada'])
    expect(de({ oficina: true, tecnico: false, campo: true, pc: true }, true)).toEqual(['Panel', 'Mi jornada', 'Planes SAT', 'Mapa de Planes SAT', 'Avisos', 'Avisar y confirmar visitas', 'Rutas', 'Trabajos', 'Equipos', 'Movimientos', 'Pedidos', 'Revisar datos', 'Datos', 'Series', 'Usuarios', 'Calendario laboral', 'Registro de jornada', 'Enviados'])
    // Fuera del PC: la oficina conserva Salidas. El técnico en el PC, su menú de siempre (en el móvil lleva la barra: ver abajo).
    expect(de({ oficina: true, tecnico: false }, false)).toEqual(['Panel', 'Mi jornada', 'Planes SAT', 'Avisos', 'Avisar y confirmar visitas', 'Salidas', 'Trabajos', 'Equipos', 'Movimientos', 'Pedidos', 'Revisar', 'Datos'])
    expect(de({ oficina: false, tecnico: true }, false)).toEqual(['Mi jornada', 'Ruta del día', 'Taller', 'Mis trabajos', 'Equipos', 'Materiales y cargos', 'Enviado'])
    expect(de({ oficina: true, tecnico: false, campo: true }, false)).toEqual(['Panel', 'Mi jornada', 'Planes SAT', 'Avisos', 'Avisar y confirmar visitas', 'Ruta del día', 'Salidas', 'Trabajos', 'Taller', 'Equipos', 'Movimientos', 'Enviado', 'Pedidos', 'Revisar', 'Datos'])
    expect(MENU.find((m) => m.texto === 'Panel')).toMatchObject({ a: '/', exacto: true })
    // 21/12 (administración): «Revisar» sale de Facturar y va a Configurar, junto a «Datos», como «Revisar datos» en el PC.
    // Mismo enlace, mismo icono y mismos permisos (solo oficina).
    expect(MENU.find((m) => m.a === '/centros-revisar')).toMatchObject(
      { grupo: 'configurar', texto: 'Revisar', textoPc: 'Revisar datos', para: 'oficina', icono: 'revision' })
  })

  it('la cabecera pinta esos enlaces', () => {
    render(<MemoryRouter><Marco oficina /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(nav).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      [['Panel', '/'], ['Mi jornada', '/jornada'], ['Planes SAT', '/vencimientos'], ['Avisos', '/avisos'], ['Avisar y confirmar visitas', '/llamadas'], ['Salidas', '/salidas'],
       ['Trabajos', '/trabajos'], ['Equipos', '/equipos'], ['Movimientos', '/movimientos'],
       ['Pedidos', '/pedidos'], ['Revisar', '/centros-revisar'], ['Datos', '/datos']])
    // #374 (PC B-2): el título de cada apartado va delante de su primer enlace (el CSS solo lo enseña en el PC).
    expect([...nav.querySelectorAll('.menu-grupo')].map((e) => [e.textContent, e.nextElementSibling?.querySelector('a')?.textContent]))
      .toEqual([['Planificar', 'Planes SAT'], ['Seguir', 'Trabajos'], ['Facturar', 'Pedidos'], ['Configurar', 'Revisar']])
  })

  it('23/12: la barra inferior del técnico en el móvil es Trabajos · Ruta · Equipos · Más, sin títulos de apartado', () => {
    render(<MemoryRouter><Marco tecnico /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    expect(nav.querySelectorAll('.menu-grupo')).toHaveLength(0)
    expect(within(nav).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]))
      .toEqual([['Trabajos', '/mis-trabajos'], ['Ruta', '/ruta'], ['Equipos', '/equipos'], ['Más', '/mas']])
  })

  it('21/12: cada pestaña de la barra lleva su icono propio (portapapeles, chincheta, tres cubos, tres rayas), fijado por data-icono', () => {
    render(<MemoryRouter initialEntries={['/equipos']}><Marco tecnico /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(nav).getAllByRole('link').map((a) => [a.textContent, [...a.querySelectorAll('svg')].map((s) => s.getAttribute('data-icono'))]))
      .toEqual([['Trabajos', ['portapapeles']], ['Ruta', ['chincheta']], ['Equipos', ['cubos']], ['Más', ['rayas']]])
    // La activa, una sola, en azul con fondo claro (clase .active; el estilo está en estilos/barra-tecnico.css).
    expect(within(nav).getAllByRole('link').filter((a) => a.classList.contains('active')).map((a) => a.textContent)).toEqual(['Equipos'])
    // Fuera de la barra (oficina) los iconos siguen siendo los del menú de siempre.
    cleanup()
    render(<MemoryRouter><Marco oficina /></MemoryRouter>)
    const equipos = within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Equipos' })
    expect(equipos.querySelector('svg')?.getAttribute('data-icono')).toBe('paquete')
  })

  it('21/12: en el móvil del técnico, «Nuevo trabajo» (dentro de /mis-trabajos) deja marcada la pestaña Trabajos', () => {
    render(<MemoryRouter initialEntries={['/mis-trabajos/nuevo']}><Marco tecnico /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(nav).getByRole('link', { name: 'Trabajos' })).toHaveClass('active')
    expect(within(nav).getByRole('link', { name: 'Más' })).not.toHaveClass('active')
  })

  it('20/12: nada desaparece: lo que el técnico tenía en su menú y no va en la barra está en «Más», por apartados', () => {
    const tecnico = { oficina: false, tecnico: true }
    const antes = MENU.filter((m) => veEnlace(m.para, tecnico) && veEnMenu(m, false)).map((m) => m.a)
    expect(antes).toEqual(['/jornada', '/ruta', '/taller', '/mis-trabajos', '/equipos', '/pedidos/borradores', '/anotaciones'])
    const barra = enlacesBarra(tecnico).map((m) => m.a)
    const mas = enlacesMas(tecnico).flatMap((g) => g.items.map((m) => m.a))
    expect([...barra, ...mas].filter((a) => a !== '/mas').sort()).toEqual([...antes].sort())
    // 21/12: Equipos pasa a la barra; ya no sale también en «Más» (ninguna pantalla dos veces).
    expect(barra).toEqual(['/mis-trabajos', '/ruta', '/equipos', '/mas'])   // 23/12: Trabajos a la izquierda, Ruta después
    expect(mas).not.toContain('/equipos')
    expect(enlacesMas(tecnico).map((g) => [g.titulo, g.items.map((m) => m.texto)]))
      .toEqual([['Mi día', ['Mi jornada', 'Enviado']], ['Trabajo', ['Taller']], ['Consultar', ['Materiales y cargos']]])
    // «Más» es solo de la barra: ni la oficina, ni administración, ni el técnico en el PC la ven en su menú.
    expect(MENU.filter((m) => m.a === '/mas' && veEnMenu(m, false))).toEqual([])
    // (La barra solo se pinta al técnico; para administración el cálculo da lo que le dejan sus permisos, sin «Más» ni «Trabajos».)
    expect(enlacesBarra({ oficina: true, tecnico: false, campo: true }).map((m) => m.a)).toEqual(['/ruta', '/equipos'])
  })

  it('20/12: «Más» sale marcada en las pantallas a las que se llega desde ella', () => {
    render(<MemoryRouter initialEntries={['/taller']}><Marco tecnico /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(nav).getByRole('link', { name: 'Más' })).toHaveClass('active')
    expect(within(nav).getByRole('link', { name: 'Trabajos' })).not.toHaveClass('active')
  })

  it('20/12: el técnico en el PC conserva su menú de siempre (sin «Más»)', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
    try {
      render(<MemoryRouter><Marco tecnico /></MemoryRouter>)
      const nav = screen.getByRole('navigation', { name: 'Principal' })
      expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Mi jornada', 'Ruta del día', 'Taller', 'Mis trabajos', 'Equipos', 'Materiales y cargos', 'Enviado'])
    } finally { vi.unstubAllGlobals() }
  })

  it('cada enlace del menú lleva su nota breve, como descripción accesible (ratón y teclado)', () => {
    expect(MENU.filter((m) => !m.ayuda).map((m) => m.texto)).toEqual([])
    render(<MemoryRouter><Marco oficina /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(nav).getByRole('link', { name: 'Avisar y confirmar visitas' }))
      .toHaveAccessibleDescription('Avisar al cliente de la visita por teléfono, WhatsApp o correo y anotar si la confirma o la aplaza')
    expect(within(nav).getByRole('link', { name: 'Avisos' }))
      .toHaveAccessibleDescription('Llamadas que recibimos del cliente: incidencia, pedido de mantenimiento, reparación o presupuesto')
    expect(within(nav).getByRole('link', { name: 'Salidas' }))
      .toHaveAccessibleDescription('Preparar la salida del técnico: paradas, citas y equipos')
    // La nota no forma parte del nombre del enlace y Escape la oculta.
    const salidas = within(nav).getByRole('link', { name: 'Salidas' })
    fireEvent.keyDown(salidas, { key: 'Escape' })
    expect(salidas.parentElement).toHaveClass('sin-ayuda')
    fireEvent.blur(salidas)
    expect(salidas.parentElement).not.toHaveClass('sin-ayuda')
  })

  it('#353: al activar un enlace se oculta su nota aunque conserve el foco; vuelve con el ratón o con Tab; nunca dos a la vez', async () => {
    render(<MemoryRouter><Marco oficina /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    const item = (t: string) => within(nav).getByRole('link', { name: t }).parentElement as HTMLElement
    const salidas = within(nav).getByRole('link', { name: 'Salidas' })
    // Ratón sobre «Salidas» y clic: el enlace conserva el foco, pero su nota se oculta
    fireEvent.mouseEnter(item('Salidas'))
    expect(item('Salidas')).not.toHaveClass('sin-ayuda')
    act(() => salidas.focus())
    fireEvent.click(salidas)
    expect(document.activeElement).toBe(salidas)
    expect(item('Salidas')).toHaveClass('sin-ayuda')
    // Ratón a «Confirmar visitas»: la de Confirmar visitas se ve y la de Salidas sigue oculta (ya no quedan dos)
    fireEvent.mouseLeave(item('Salidas'))
    fireEvent.mouseEnter(item('Avisar y confirmar visitas'))
    expect(item('Salidas')).toHaveClass('sin-ayuda')
    expect(item('Avisar y confirmar visitas')).not.toHaveClass('sin-ayuda')
    // Volver con el ratón a «Salidas»: su nota vuelve y la de Confirmar visitas se esconde
    fireEvent.mouseEnter(item('Salidas'))
    expect(item('Salidas')).not.toHaveClass('sin-ayuda')
    expect(item('Avisar y confirmar visitas')).toHaveClass('sin-ayuda')
    // Clic en el enlace ya activo: también se oculta
    fireEvent.click(salidas)
    expect(item('Salidas')).toHaveClass('sin-ayuda')
    // Con teclado: llegar a Avisos la muestra (y esconde las demás); Escape la oculta sin mover el foco
    const avisos = within(nav).getByRole('link', { name: 'Avisos' })
    act(() => avisos.focus())
    expect(item('Avisos')).not.toHaveClass('sin-ayuda')
    fireEvent.keyDown(avisos, { key: 'Escape' })
    expect(item('Avisos')).toHaveClass('sin-ayuda')
    expect(document.activeElement).toBe(avisos)
    expect(avisos).toHaveAccessibleDescription(/Llamadas que recibimos del cliente/)
  })

  it('#353: al cambiar de página no queda la nota del enlace que conserva el foco', async () => {
    render(<MemoryRouter initialEntries={['/']}><Marco oficina /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    const confirmar = within(nav).getByRole('link', { name: 'Avisar y confirmar visitas' })
    act(() => confirmar.focus())
    expect(confirmar.parentElement).not.toHaveClass('sin-ayuda')
    await userEvent.keyboard('{Enter}')                      // navega: cambia la ruta con el foco en Confirmar visitas
    expect(confirmar.parentElement).toHaveClass('sin-ayuda')
    expect(document.activeElement).toBe(confirmar)
  })

  it('#353/#354: Atrás y Adelante (navegación POP) no dejan la nota del enlace que conserva el foco', async () => {
    let ir: ((n: number) => void) | null = null
    function Historial() { const navegar = useNavigate(); ir = (n) => navegar(n); return null }
    render(<MemoryRouter initialEntries={['/', '/salidas', '/llamadas']} initialIndex={2}><Historial /><Marco oficina /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    const avisos = within(nav).getByRole('link', { name: 'Avisos' })
    const ruta = () => within(nav).getByRole('link', { name: 'Salidas' }).getAttribute('aria-current')
    act(() => avisos.focus())                                 // llega con Tab: se ve su nota
    expect(avisos.parentElement).not.toHaveClass('sin-ayuda')
    act(() => ir!(-1))                                        // Atrás
    expect(ruta()).toBe('page')                               // ya está en /salidas
    expect(avisos.parentElement).toHaveClass('sin-ayuda')
    expect(document.activeElement).toBe(avisos)               // no se quita el foco
    act(() => { avisos.blur(); avisos.focus() })              // vuelve a llegar con Tab: se ve otra vez
    expect(avisos.parentElement).not.toHaveClass('sin-ayuda')
    act(() => ir!(1))                                         // Adelante
    expect(ruta()).toBeNull()                                 // otra vez en /llamadas
    expect(avisos.parentElement).toHaveClass('sin-ayuda')
    expect(document.activeElement).toBe(avisos)
    // Con el ratón encima de otro enlace al ir Atrás: tampoco queda; vuelve al entrar otra vez el ratón
    const confirmar = within(nav).getByRole('link', { name: 'Avisar y confirmar visitas' }).parentElement as HTMLElement
    fireEvent.mouseEnter(confirmar)
    expect(confirmar).not.toHaveClass('sin-ayuda')
    act(() => ir!(-1))
    expect(confirmar).toHaveClass('sin-ayuda')
    fireEvent.mouseLeave(confirmar); fireEvent.mouseEnter(confirmar)
    expect(confirmar).not.toHaveClass('sin-ayuda')
  })

  it('#354: Escape con el ratón sobre otro enlace oculta también esa nota, sin mover el foco', () => {
    render(<MemoryRouter><Marco oficina /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    const pedidos = within(nav).getByRole('link', { name: 'Pedidos' })
    const salidas = within(nav).getByRole('link', { name: 'Salidas' }).parentElement as HTMLElement
    act(() => pedidos.focus())
    fireEvent.mouseEnter(salidas)                             // ratón sobre Salidas: solo su nota
    expect(salidas).not.toHaveClass('sin-ayuda')
    expect(pedidos.parentElement).toHaveClass('sin-ayuda')
    fireEvent.keyDown(pedidos, { key: 'Escape' })
    expect(salidas).toHaveClass('sin-ayuda')
    expect(pedidos.parentElement).toHaveClass('sin-ayuda')
    expect(document.activeElement).toBe(pedidos)
    fireEvent.mouseLeave(salidas); fireEvent.mouseEnter(salidas)   // vuelve a entrar el ratón: se ve
    expect(salidas).not.toHaveClass('sin-ayuda')
  })

  it('también en el menú del técnico', () => {
    render(<MemoryRouter><Marco tecnico /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(nav).getByRole('link', { name: 'Trabajos' }))
      .toHaveAccessibleDescription('Tus trabajos abiertos, por tipo, y cómo seguir con cada uno')
  })

  describe('menú lateral del PC (#288)', () => {
    afterEach(() => { vi.unstubAllGlobals() })
    const comoPc = (pc: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: pc && q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))

    it('con ≥1024 px la nota sale en posición fija junto al enlace (no la recorta el menú), con ratón y con Tab; Escape la oculta', () => {
      comoPc(true)
      render(<MemoryRouter><Marco oficina /></MemoryRouter>)
      const nav = screen.getByRole('navigation', { name: 'Principal' })
      // En el PC, Salidas va dentro de «Rutas» (encargo 1 de la estructura): se prueba con «Confirmar visitas».
      const salidas = within(nav).getByRole('link', { name: 'Avisar y confirmar visitas' })
      const nota = document.getElementById(salidas.getAttribute('aria-describedby')!)!
      expect(nota.style.position).toBe('')
      fireEvent.mouseEnter(salidas.parentElement!)
      expect(nota.style.position).toBe('fixed')
      expect(nota.textContent).toBe('Avisar al cliente de la visita por teléfono, WhatsApp o correo y anotar si la confirma o la aplaza')
      const datos = within(nav).getByRole('link', { name: 'Datos' })
      const notaDatos = document.getElementById(datos.getAttribute('aria-describedby')!)!
      fireEvent.focus(datos)
      expect(notaDatos.style.position).toBe('fixed')
      fireEvent.keyDown(datos, { key: 'Escape' })
      expect(datos.parentElement).toHaveClass('sin-ayuda')
    })

    it('encargo 1: en el PC los apartados se pliegan al pulsar su título, lo recuerdan y el de la pantalla actual sale abierto', async () => {
      comoPc(true)
      window.localStorage.removeItem('ko-menu-plegados')
      const { unmount } = render(<MemoryRouter initialEntries={['/datos']}><Marco oficina /></MemoryRouter>)
      const nav = screen.getByRole('navigation', { name: 'Principal' })
      const seguir = within(nav).getByRole('button', { name: 'Seguir' })
      expect(seguir).toHaveAttribute('aria-expanded', 'true')
      expect(document.getElementById(seguir.getAttribute('aria-controls')!)).toBeVisible()
      await userEvent.click(seguir)
      expect(seguir).toHaveAttribute('aria-expanded', 'false')
      expect(within(nav).queryByRole('link', { name: 'Trabajos' })).toBeNull()
      expect(JSON.parse(window.localStorage.getItem('ko-menu-plegados')!)).toEqual(['seguir'])
      // Se vuelve a desplegar al pulsarlo otra vez.
      await userEvent.click(seguir)
      expect(seguir).toHaveAttribute('aria-expanded', 'true')
      expect(within(nav).getByRole('link', { name: 'Trabajos' })).toBeInTheDocument()
      await userEvent.click(seguir)
      // 21/12: «Configurar» es el apartado de la pantalla actual (/datos): sale abierto al entrar, pero se puede plegar.
      const configurar = within(nav).getByRole('button', { name: 'Configurar' })
      expect(configurar).toHaveAttribute('aria-expanded', 'true')
      await userEvent.click(configurar)
      expect(configurar).toHaveAttribute('aria-expanded', 'false')
      expect(within(nav).queryByRole('link', { name: 'Datos' })).toBeNull()
      unmount()
      // Al volver a entrar en /datos, su apartado sale abierto aunque se dejara plegado.
      const otra = render(<MemoryRouter initialEntries={['/datos']}><Marco oficina /></MemoryRouter>)
      expect(within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('button', { name: 'Configurar' })).toHaveAttribute('aria-expanded', 'true')
      otra.unmount()
      // Se recuerda en otra visita.
      render(<MemoryRouter initialEntries={['/']}><Marco oficina /></MemoryRouter>)
      expect(within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('button', { name: 'Seguir' })).toHaveAttribute('aria-expanded', 'false')
      window.localStorage.removeItem('ko-menu-plegados')
    })

    it('21/12: pulsar «Planificar» oculta sus enlaces y volver a pulsarlo los muestra; la flecha sigue el estado', async () => {
      comoPc(true)
      window.localStorage.removeItem('ko-menu-plegados')
      render(<MemoryRouter initialEntries={['/']}><Marco oficina /></MemoryRouter>)
      const nav = screen.getByRole('navigation', { name: 'Principal' })
      const planificar = within(nav).getByRole('button', { name: 'Planificar' })
      const tarjeta = document.getElementById(planificar.getAttribute('aria-controls')!)!
      expect(planificar).toHaveAttribute('aria-expanded', 'true')
      expect(within(tarjeta).getByRole('link', { name: 'Planes SAT' })).toBeVisible()
      await userEvent.click(planificar)
      expect(planificar).toHaveAttribute('aria-expanded', 'false')
      expect(tarjeta).not.toBeVisible()
      expect(within(nav).queryByRole('link', { name: 'Planes SAT' })).toBeNull()
      await userEvent.click(planificar)
      expect(planificar).toHaveAttribute('aria-expanded', 'true')
      expect(within(nav).getByRole('link', { name: 'Planes SAT' })).toBeVisible()
      window.localStorage.removeItem('ko-menu-plegados')
    })

    it('21/12: la regla que esconde la tarjeta plegada pesa al menos como la que la pinta (antes la pisaba y no se plegaba)', () => {
      // La tarjeta del PC se pinta con «.marco:not(.tecnico) .cabecera nav .menu-tarjeta { display: flex }»; la que la
      // esconde tiene que llevar el mismo prefijo, o el navegador ignora el atributo hidden.
      const estilos = readFileSync(join(process.cwd(), existsSync('src/estilos.css') ? 'src/estilos.css' : 'app/src/estilos.css'), 'utf8')
      expect(estilos).toMatch(/\.marco:not\(\.tecnico\) \.cabecera nav \.menu-tarjeta\[hidden\][^{]*\{\s*display:\s*none/)
    })

    it('encargo 1: si lo guardado está roto o el almacenamiento falla, todos los apartados salen abiertos', () => {
      comoPc(true)
      window.localStorage.setItem('ko-menu-plegados', '{roto')
      const { unmount } = render(<MemoryRouter><Marco oficina /></MemoryRouter>)
      expect(within(screen.getByRole('navigation', { name: 'Principal' })).getAllByRole('button').every((b) => b.getAttribute('aria-expanded') === 'true')).toBe(true)
      unmount()
      window.localStorage.removeItem('ko-menu-plegados')
      const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('sin almacenamiento') })
      render(<MemoryRouter><Marco oficina /></MemoryRouter>)
      expect(within(screen.getByRole('navigation', { name: 'Principal' })).getAllByRole('button').every((b) => b.getAttribute('aria-expanded') === 'true')).toBe(true)
      getItem.mockRestore()
    })

    it('encargo 1: en el PC sale «Rutas» y no «Salidas», «Taller» ni «Enviado»; las rutas antiguas siguen declaradas', () => {
      comoPc(true)
      render(<MemoryRouter><Marco oficina campo /></MemoryRouter>)
      const nav = screen.getByRole('navigation', { name: 'Principal' })
      expect(within(nav).getByRole('link', { name: 'Rutas' })).toHaveAttribute('href', '/ruta')
      for (const t of ['Salidas', 'Taller', 'Enviado', 'Ruta del día']) expect(within(nav).queryByRole('link', { name: t })).toBeNull()
      expect(within(nav).getByRole('link', { name: 'Enviados' })).toHaveAttribute('href', '/enviados')
      const rutas = RUTAS.map((r) => r.ruta)
      for (const r of ['taller', 'salidas', 'ruta', 'anotaciones']) expect(rutas).toContain(r)
    })

    it('por debajo de 1024 px la nota sigue en su sitio de siempre', () => {
      comoPc(false)
      render(<MemoryRouter><Marco oficina /></MemoryRouter>)
      const salidas = within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Salidas' })
      fireEvent.mouseEnter(salidas.parentElement!)
      expect(document.getElementById(salidas.getAttribute('aria-describedby')!)!.style.position).toBe('')
    })
  })
})
