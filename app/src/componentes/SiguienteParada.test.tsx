import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SiguienteParada } from './SiguienteParada'
import type { Parada } from '../lib/ruta'

const par = (id: number, orden: number, o: Partial<Parada> = {}): Parada => ({
  id, salida_id: 1, orden, plan_id: `9001-0${id}-01`, trabajo_id: id * 10, accion: 'RECOGIDA', confirmacion: 'CONFIRMADA', cita_hora: '10:00:00', notas: null,
  cliente: `Cliente 9001-0${id}`, centro: `9001-0${id}-01`, direccion: `Calle de Prueba, ${id} · Zona 9001`, telefono: '000 000 001', telefono_movil: '055 000 001',
  contacto: null, equipos: null, trabajos: [{ id: id * 10, tipo: 'MANTENIMIENTO', progreso: { recogidos: 0, entregados: 0, por_entregar: 0, previstos: 3 } }], ...o })
const ver = (paradas: Parada[], extra: object = {}) => render(<MemoryRouter><SiguienteParada paradas={paradas} fecha="2026-12-14" confirmadaId={1} confirmacion="efectiva" {...extra} /></MemoryRouter>)

describe('SiguienteParada', () => {
  it('con la parada siguiente muestra Llamar y Llamar al móvil como enlaces, sin Navegar ni Ver mapa y sin botones que escriban', () => {
    ver([par(1, 1), par(2, 2)])
    expect(screen.getByRole('region', { name: 'Siguiente parada' })).toBeTruthy()
    // «Navegar» y «Ver mapa» necesitan la decisión de Administración (DECISIONES 30/11): ningún enlace a mapas.
    expect(screen.queryByRole('link', { name: /Navegar|Ver mapa|Cómo llegar/i })).toBeNull()
    expect(screen.getAllByRole('link').every((a) => !/maps/i.test(a.getAttribute('href') ?? ''))).toBe(true)
    expect(screen.getByRole('link', { name: /Llamar$/ }).getAttribute('href')).toBe('tel:000000001')
    expect(screen.getByRole('link', { name: 'Llamar al móvil' }).getAttribute('href')).toBe('tel:055000001')
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })
  it('sin confirmación efectiva no pinta nada', () => {
    const { container } = ver([par(1, 1), par(2, 2)], { confirmacion: 'fallida' })
    expect(container.textContent).toBe('')
  })
  it('sin paradas pendientes: fin de ruta con el recuento', () => {
    ver([par(1, 1), par(2, 2, { confirmacion: 'APLAZADA' })])
    expect(screen.getByRole('region', { name: 'Fin de ruta' }).textContent).toContain('1 aplazada · 0 canceladas')
    expect(screen.getByRole('link', { name: 'Volver a la ruta' }).getAttribute('href')).toBe('/ruta?fecha=2026-12-14')
  })
  it('el recuento va en singular o plural según la cifra', () => {
    ver([par(1, 1), par(2, 2, { confirmacion: 'APLAZADA' }), par(3, 3, { confirmacion: 'APLAZADA' })])
    expect(screen.getByRole('region', { name: 'Fin de ruta' }).textContent).toContain('2 aplazadas · 0 canceladas')
  })
})
