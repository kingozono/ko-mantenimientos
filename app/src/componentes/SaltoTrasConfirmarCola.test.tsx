// P2-1 (revisión de #416): la operación anotada en la cola solo cuenta para la acción que le corresponde.
// Datos ficticios 9001. Sin red ni escrituras.
import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SaltoTrasConfirmar } from './SiguienteParada'
import { anotadaEnCola } from '../lib/siguienteParada'
import { hoyEnEspana, type Parada } from '../lib/ruta'
import type { Anotacion } from '../lib/cola/tipos'

const TECNICO = 'tecnico-9001'
const par = (id: number, orden: number, o: Partial<Parada> = {}): Parada => ({
  id, salida_id: 1, orden, plan_id: `9001-0${id}-01`, trabajo_id: id * 10, accion: 'RECOGIDA', confirmacion: 'CONFIRMADA', cita_hora: '10:00:00', notas: null,
  cliente: `Cliente 9001-0${id}`, centro: `9001-0${id}-01`, direccion: `Calle de Prueba, ${id} · Zona 9001`, telefono: null, telefono_movil: null,
  contacto: null, equipos: null, trabajos: [{ id: id * 10, tipo: 'MANTENIMIENTO', progreso: { recogidos: 0, entregados: 0, por_entregar: 0, previstos: 3 } }], ...o })
const op = (operacion: Anotacion['operacion'], trabajo: number, estado: Anotacion['estado'] = 'PENDIENTE'): Anotacion => ({
  clave: `clave-${operacion}-${trabajo}`, operacion, args: { trabajo_id: trabajo }, hecho_en: new Date().toISOString(), usuario_id: TECNICO,
  descripcion: `${operacion} · 9001`, orden: 1, estado, intentos: 0 })
const sembrar = (paradas: Parada[]) => localStorage.setItem('ko-mto-ruta', JSON.stringify({ usuarioId: TECNICO,
  ruta: { fecha: hoyEnEspana(), salidas: [{ id: 1, estado: 'EN_CURSO', notas: null }], paradas, leida_en: new Date().toISOString() } }))
const ver = (anotaciones: Anotacion[]) => render(<MemoryRouter><SaltoTrasConfirmar usuarioId={TECNICO} confirmadaId={1} anotaciones={anotaciones} /></MemoryRouter>)

beforeEach(() => localStorage.clear())

describe('anotadaEnCola (emparejamiento acción ↔ operación)', () => {
  const pend = [op('trabajo_entregar', 20)]
  it('una recogida no se da por anotada por una entrega pendiente del mismo trabajo', () => {
    expect(anotadaEnCola(pend)({ accion: 'RECOGIDA', trabajo_id: 20 })).toBe(false)
  })
  it('una entrega no se da por anotada por una recogida pendiente del mismo trabajo', () => {
    expect(anotadaEnCola([op('trabajo_recoger', 20)])({ accion: 'ENTREGA', trabajo_id: 20 })).toBe(false)
  })
  it('cada acción sí con su operación', () => {
    expect(anotadaEnCola([op('trabajo_recoger', 20)])({ accion: 'RECOGIDA', trabajo_id: 20 })).toBe(true)
    expect(anotadaEnCola(pend)({ accion: 'ENTREGA', trabajo_id: 20 })).toBe(true)
  })
  it('solo cuentan las pendientes, de ese trabajo, y solo recogida y entrega', () => {
    expect(anotadaEnCola([op('trabajo_recoger', 20, 'REGISTRADA')])({ accion: 'RECOGIDA', trabajo_id: 20 })).toBe(false)
    expect(anotadaEnCola([op('trabajo_recoger', 21)])({ accion: 'RECOGIDA', trabajo_id: 20 })).toBe(false)
    expect(anotadaEnCola([op('trabajo_recoger', 20)])({ accion: 'REPARACION', trabajo_id: 20 })).toBe(false)
    expect(anotadaEnCola([op('trabajo_recoger', 20)])({ accion: 'RECOGIDA', trabajo_id: null })).toBe(false)
  })
})

describe('SaltoTrasConfirmar con la cola', () => {
  it('una entrega pendiente del trabajo de la parada 2 NO esconde su recogida: sigue siendo la siguiente', () => {
    sembrar([par(1, 1), par(2, 2)])
    ver([op('trabajo_entregar', 20)])
    expect(screen.getByRole('region', { name: 'Siguiente parada' }).textContent).toContain('Cliente 9001-02')
  })
  it('su recogida anotada sí la saca de pendientes: fin de ruta', () => {
    sembrar([par(1, 1), par(2, 2)])
    ver([op('trabajo_recoger', 20)])
    expect(screen.getByRole('region', { name: 'Fin de ruta' })).toBeTruthy()
  })
})
