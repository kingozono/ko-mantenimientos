// Iconos del menú lateral como en la maqueta v6 (petición del administrador, 15/12): uno por entrada, sin repetir.
import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Marco } from './Marco'

describe('Iconos del menú lateral (v6)', () => {
  it('Administración: cada entrada con su icono de la maqueta, sin repetir ninguno', () => {
    render(<MemoryRouter><Marco oficina campo /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    const pares = within(nav).getAllByRole('link').map((a) => [a.textContent, a.querySelector('svg')?.getAttribute('data-icono') ?? null])
    expect(pares).toEqual([
      ['Panel', 'panel'], ['Mi jornada', 'reloj'], ['Planes SAT', 'calendario'], ['Avisos', 'campana'], ['Avisar y confirmar visitas', 'telefono'],
      ['Ruta del día', 'ruta-dia'], ['Salidas', 'furgoneta'], ['Trabajos', 'maletin'], ['Taller', 'taller'], ['Equipos', 'paquete'], ['Movimientos', 'movimientos'],
      ['Enviado', 'enviado'], ['Pedidos', 'recibo'], ['Revisar', 'revision'], ['Datos', 'datos'],
    ])
    const iconos = pares.map(([, i]) => i)
    expect(new Set(iconos).size).toBe(iconos.length)
  })

  it('21/12: en el menú lateral del PC, «Revisar datos» va en Configurar, justo antes de «Datos», con el mismo icono', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
    try {
      localStorage.clear()
      render(<MemoryRouter initialEntries={['/datos']}><Marco oficina /></MemoryRouter>)
      const nav = screen.getByRole('navigation', { name: 'Principal' })
      const pares = within(nav).getAllByRole('link').map((a) => [a.textContent, a.querySelector('svg')?.getAttribute('data-icono') ?? null])
      const i = pares.findIndex(([t]) => t === 'Revisar datos')
      expect(pares.slice(i, i + 2)).toEqual([['Revisar datos', 'revision'], ['Datos', 'datos']])
      expect(pares.map(([t]) => t)).not.toContain('Revisar')
      expect(within(nav).getByRole('link', { name: 'Revisar datos' })).toHaveAttribute('href', '/centros-revisar')
      // Cada apartado con sus enlaces: Facturar se queda con Pedidos; Configurar empieza por «Revisar datos».
      const apartado = (t: string) => {
        const bloque = within(nav).getByRole('button', { name: t }).closest('.menu-bloque') as HTMLElement
        return [...bloque.querySelectorAll('a')].map((a) => a.textContent)
      }
      expect(apartado('Facturar')).toEqual(['Pedidos'])
      expect(apartado('Configurar').slice(0, 2)).toEqual(['Revisar datos', 'Datos'])
    } finally { vi.unstubAllGlobals() }
  })

  it('el técnico conserva su barra, con los iconos nuevos donde los hay', () => {
    render(<MemoryRouter><Marco tecnico /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    for (const a of within(nav).getAllByRole('link')) expect(a.querySelector('svg')).not.toBeNull()
  })
})
