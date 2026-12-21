// Iconos del menú lateral como en la maqueta v6 (petición del administrador, 15/12): uno por entrada, sin repetir.
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Marco } from './Marco'

describe('Iconos del menú lateral (v6)', () => {
  it('Administración: cada entrada con su icono de la maqueta, sin repetir ninguno', () => {
    render(<MemoryRouter><Marco oficina campo /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    const pares = within(nav).getAllByRole('link').map((a) => [a.textContent, a.querySelector('svg')?.getAttribute('data-icono') ?? null])
    expect(pares).toEqual([
      ['Panel', 'panel'], ['Mi jornada', 'reloj'], ['Agenda Planes', 'calendario'], ['Avisos', 'campana'], ['Confirmar visitas', 'telefono'],
      ['Ruta del día', 'ruta-dia'], ['Salidas', 'furgoneta'], ['Trabajos', 'maletin'], ['Taller', 'taller'], ['Equipos', 'paquete'], ['Movimientos', 'movimientos'],
      ['Enviado', 'enviado'], ['Pedidos', 'recibo'], ['Revisar', 'revision'], ['Datos', 'datos'],
    ])
    const iconos = pares.map(([, i]) => i)
    expect(new Set(iconos).size).toBe(iconos.length)
  })

  it('el técnico conserva su barra, con los iconos nuevos donde los hay', () => {
    render(<MemoryRouter><Marco tecnico /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    for (const a of within(nav).getAllByRole('link')) expect(a.querySelector('svg')).not.toBeNull()
  })
})
