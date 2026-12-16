// Las rutas y el menú salen de los ficheros de app/src/rutas: mismas rutas y mismo menú que antes,
// en el mismo orden y para los mismos roles.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { MENU, RUTAS, veEnlace } from './registro'
import { Marco } from '../componentes/Marco'

describe('registro de rutas', () => {
  it('todas las rutas de las pantallas, sin repetir (recogida sin enlace en el menú)', () => {
    const rutas = RUTAS.map((r) => r.ruta)
    expect(new Set(rutas).size).toBe(rutas.length)
    expect([...rutas].sort()).toEqual(
      ['', 'anotaciones', 'avisos', 'centros-revisar', 'datos', 'datos/:tabla/:registro', 'datos/:tabla/nuevo', 'datos/correcciones', 'entregados', 'equipos', 'equipos-revisar', 'llamadas', 'mis-trabajos', 'movimientos', 'movimientos/entregados', 'movimientos/recibidos', 'movimientos/recogidos', 'pedidos', 'pedidos/borradores', 'pedidos/borradores/:trabajoId', 'pedidos/preparar', 'planes/:planId', 'recogidos', 'ruta', 'salidas', 'salidas/:salidaId', 'salidas/:salidaId/ruta', 'salidas/nueva', 'seguimiento-ruta', 'taller', 'trabajos', 'trabajos/:trabajoId', 'trabajos/:trabajoId/centro', 'trabajos/:trabajoId/cerrar', 'trabajos/:trabajoId/entrega', 'trabajos/:trabajoId/recogida', 'trabajos/nuevo', 'vencimientos'])
  })

  it('el menú de cada rol, en orden', () => {
    const de = (rol: { oficina: boolean; tecnico: boolean; campo?: boolean; pc?: boolean }) => MENU.filter((m) => veEnlace(m.para, rol)).map((m) => m.texto)
    // #374 (PC B-2): por apartados (Planificación, Operativa, Administración) y, dentro, en el orden del proceso.
    // La oficina ve además «Trabajos abiertos» y «Taller» (su tablero) y, desde el 15/12, «Ruta del día» (su seguimiento),
    // solo en el PC; los accesos de cada pantalla no cambian.
    expect(de({ oficina: true, tecnico: false, pc: true })).toEqual(['Inicio', 'Agenda Planes', 'Avisos', 'Confirmar visitas', 'Salidas',
      'Ruta del día', 'Trabajos abiertos', 'Taller', 'Equipos', 'Movimientos', 'Pedidos', 'Revisar', 'Datos'])
    expect(de({ oficina: true, tecnico: false })).not.toContain('Taller')
    expect(de({ oficina: true, tecnico: false })).not.toContain('Ruta del día')
    expect(de({ oficina: false, tecnico: true })).toEqual(['Ruta del día', 'Taller', 'Mis trabajos', 'Equipos', 'Materiales y cargos', 'Enviado'])
    // Administración ve todo, también lo del técnico: ruta del día, taller y lo enviado desde su móvil.
    expect(de({ oficina: true, tecnico: false, campo: true })).toEqual(
      ['Inicio', 'Agenda Planes', 'Avisos', 'Confirmar visitas', 'Salidas', 'Ruta del día', 'Trabajos abiertos', 'Taller', 'Equipos', 'Movimientos', 'Enviado', 'Pedidos', 'Revisar', 'Datos'])
    expect(MENU.find((m) => m.texto === 'Inicio')).toMatchObject({ a: '/', exacto: true })
  })

  it('la cabecera pinta esos enlaces', () => {
    render(<MemoryRouter><Marco oficina /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(nav).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      [['Inicio', '/'], ['Agenda Planes', '/vencimientos'], ['Avisos', '/avisos'], ['Confirmar visitas', '/llamadas'], ['Salidas', '/salidas'],
       ['Trabajos abiertos', '/trabajos'], ['Equipos', '/equipos'], ['Movimientos', '/movimientos'],
       ['Pedidos', '/pedidos'], ['Revisar', '/centros-revisar'], ['Datos', '/datos']])
    // #374 (PC B-2): el título de cada apartado va delante de su primer enlace (el CSS solo lo enseña en el PC).
    expect([...nav.querySelectorAll('.menu-grupo')].map((e) => [e.textContent, e.nextElementSibling?.querySelector('a')?.textContent]))
      .toEqual([['Planificación', 'Agenda Planes'], ['Operativa', 'Trabajos abiertos'], ['Administración', 'Pedidos']])
  })

  it('#374: el menú del técnico (barra inferior del móvil) no lleva títulos de apartado ni cambia de orden', () => {
    render(<MemoryRouter><Marco tecnico /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    expect(nav.querySelectorAll('.menu-grupo')).toHaveLength(0)
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Ruta del día', 'Taller', 'Mis trabajos', 'Equipos', 'Materiales y cargos', 'Enviado'])
  })

  it('cada enlace del menú lleva su nota breve, como descripción accesible (ratón y teclado)', () => {
    expect(MENU.filter((m) => !m.ayuda).map((m) => m.texto)).toEqual([])
    render(<MemoryRouter><Marco oficina /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(nav).getByRole('link', { name: 'Confirmar visitas' }))
      .toHaveAccessibleDescription('Llamar al cliente el día antes para confirmar o aplazar la visita')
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
    fireEvent.mouseEnter(item('Confirmar visitas'))
    expect(item('Salidas')).toHaveClass('sin-ayuda')
    expect(item('Confirmar visitas')).not.toHaveClass('sin-ayuda')
    // Volver con el ratón a «Salidas»: su nota vuelve y la de Confirmar visitas se esconde
    fireEvent.mouseEnter(item('Salidas'))
    expect(item('Salidas')).not.toHaveClass('sin-ayuda')
    expect(item('Confirmar visitas')).toHaveClass('sin-ayuda')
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
    const confirmar = within(nav).getByRole('link', { name: 'Confirmar visitas' })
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
    const confirmar = within(nav).getByRole('link', { name: 'Confirmar visitas' }).parentElement as HTMLElement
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
    expect(within(nav).getByRole('link', { name: 'Taller' }))
      .toHaveAccessibleDescription('Equipos en el taller: terminar, dejar pendiente o rectificar')
  })

  describe('menú lateral del PC (#288)', () => {
    afterEach(() => { vi.unstubAllGlobals() })
    const comoPc = (pc: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: pc && q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))

    it('con ≥1024 px la nota sale en posición fija junto al enlace (no la recorta el menú), con ratón y con Tab; Escape la oculta', () => {
      comoPc(true)
      render(<MemoryRouter><Marco oficina /></MemoryRouter>)
      const nav = screen.getByRole('navigation', { name: 'Principal' })
      const salidas = within(nav).getByRole('link', { name: 'Salidas' })
      const nota = document.getElementById(salidas.getAttribute('aria-describedby')!)!
      expect(nota.style.position).toBe('')
      fireEvent.mouseEnter(salidas.parentElement!)
      expect(nota.style.position).toBe('fixed')
      expect(nota.textContent).toBe('Preparar la salida del técnico: paradas, citas y equipos')
      const datos = within(nav).getByRole('link', { name: 'Datos' })
      const notaDatos = document.getElementById(datos.getAttribute('aria-describedby')!)!
      fireEvent.focus(datos)
      expect(notaDatos.style.position).toBe('fixed')
      fireEvent.keyDown(datos, { key: 'Escape' })
      expect(datos.parentElement).toHaveClass('sin-ayuda')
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
