// Las rutas y el menú salen de los ficheros de app/src/rutas: mismas rutas y mismo menú que antes,
// en el mismo orden y para los mismos roles.
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { MENU, RUTAS, veEnlace } from './registro'
import { Marco } from '../componentes/Marco'

describe('registro de rutas', () => {
  it('todas las rutas de las pantallas, sin repetir (recogida sin enlace en el menú)', () => {
    const rutas = RUTAS.map((r) => r.ruta)
    expect(new Set(rutas).size).toBe(rutas.length)
    expect([...rutas].sort()).toEqual(
      ['', 'anotaciones', 'centros-revisar', 'datos', 'datos/:tabla/:registro', 'datos/:tabla/nuevo', 'datos/correcciones', 'llamadas', 'pedidos', 'pedidos/preparar', 'planes/:planId', 'ruta', 'salidas', 'salidas/:salidaId', 'salidas/nueva', 'taller', 'trabajos/:trabajoId/entrega', 'trabajos/:trabajoId/recogida', 'vencimientos'])
  })

  it('el menú de cada rol, en orden', () => {
    const de = (rol: { oficina: boolean; tecnico: boolean }) => MENU.filter((m) => veEnlace(m.para, rol)).map((m) => m.texto)
    expect(de({ oficina: true, tecnico: false })).toEqual(['Inicio', 'Vencimientos', 'Salidas', 'Pedidos', 'Llamadas', 'Revisar', 'Datos'])
    expect(de({ oficina: false, tecnico: true })).toEqual(['Ruta', 'Taller', 'Anotaciones'])
    expect(MENU.find((m) => m.texto === 'Inicio')).toMatchObject({ a: '/', exacto: true })
  })

  it('la cabecera pinta esos enlaces', () => {
    render(<MemoryRouter><Marco oficina /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    expect(within(nav).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      [['Inicio', '/'], ['Vencimientos', '/vencimientos'], ['Salidas', '/salidas'], ['Pedidos', '/pedidos'], ['Llamadas', '/llamadas'], ['Revisar', '/centros-revisar'], ['Datos', '/datos']])
  })
})
