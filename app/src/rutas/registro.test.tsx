// Las rutas y el menú salen de los ficheros de app/src/rutas: mismas rutas y mismo menú que antes,
// en el mismo orden y para los mismos roles.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { MENU, RUTAS, veEnlace } from './registro'
import { Marco } from '../componentes/Marco'

describe('registro de rutas', () => {
  it('todas las rutas de las pantallas, sin repetir (recogida sin enlace en el menú)', () => {
    const rutas = RUTAS.map((r) => r.ruta)
    expect(new Set(rutas).size).toBe(rutas.length)
    expect([...rutas].sort()).toEqual(
      ['', 'anotaciones', 'avisos', 'centros-revisar', 'datos', 'datos/:tabla/:registro', 'datos/:tabla/nuevo', 'datos/correcciones', 'entregados', 'equipos', 'equipos-revisar', 'llamadas', 'pedidos', 'pedidos/borradores', 'pedidos/borradores/:trabajoId', 'pedidos/preparar', 'planes/:planId', 'recogidos', 'ruta', 'salidas', 'salidas/:salidaId', 'salidas/:salidaId/ruta', 'salidas/nueva', 'simular-tecnico', 'taller', 'trabajos', 'trabajos/:trabajoId/centro', 'trabajos/:trabajoId/entrega', 'trabajos/:trabajoId/recogida', 'vencimientos'])
  })

  it('el menú de cada rol, en orden', () => {
    const de = (rol: { oficina: boolean; tecnico: boolean; campo?: boolean }) => MENU.filter((m) => veEnlace(m.para, rol)).map((m) => m.texto)
    // En el orden del proceso: qué toca → avisos → pedido → confirmar visitas → salida → ruta → taller; después, consulta y datos.
    expect(de({ oficina: true, tecnico: false })).toEqual(['Inicio', 'Agenda Planes', 'Avisos', 'Pedidos', 'Confirmar visitas', 'Salidas', 'Equipos', 'Recogidos', 'Entregados', 'Revisar', 'Datos'])
    expect(de({ oficina: false, tecnico: true })).toEqual(['Ruta del día', 'Taller', 'Equipos', 'Materiales y cargos', 'Enviado'])
    // Administración ve todo, también lo del técnico: ruta del día, taller y lo enviado desde su móvil.
    expect(de({ oficina: true, tecnico: false, campo: true })).toEqual(
      ['Inicio', 'Agenda Planes', 'Avisos', 'Pedidos', 'Confirmar visitas', 'Salidas', 'Ruta del día', 'Taller', 'Equipos', 'Recogidos', 'Entregados', 'Revisar', 'Datos', 'Enviado'])
    expect(MENU.find((m) => m.texto === 'Inicio')).toMatchObject({ a: '/', exacto: true })
  })

  it('la cabecera pinta esos enlaces', () => {
    render(<MemoryRouter><Marco oficina /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(nav).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      [['Inicio', '/'], ['Agenda Planes', '/vencimientos'], ['Avisos', '/avisos'], ['Pedidos', '/pedidos'], ['Confirmar visitas', '/llamadas'], ['Salidas', '/salidas'], ['Equipos', '/equipos'], ['Recogidos', '/recogidos'], ['Entregados', '/entregados'], ['Revisar', '/centros-revisar'], ['Datos', '/datos']])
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
