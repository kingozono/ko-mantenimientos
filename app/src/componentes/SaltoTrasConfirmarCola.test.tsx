// P2-1 (revisión de #416): la operación anotada en la cola solo cuenta para la acción que le corresponde.
// Datos ficticios 9001. Sin red ni escrituras.
import { beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SaltoTrasConfirmar } from './SiguienteParada'
import { anotadaEnCola, aplazadaEnCola } from '../lib/siguienteParada'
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

// Misma regla que la Ruta (RutaDia.aplazadaEfectiva): una anotación parada_posponer no rechazada aplaza la parada.
const posponer = (parada: number, estado: Anotacion['estado'] = 'PENDIENTE'): Anotacion => ({
  clave: `clave-posponer-${parada}`, operacion: 'parada_posponer', args: { parada_id: parada, motivo: 'CENTRO_CERRADO', notas: null }, hecho_en: new Date().toISOString(),
  usuario_id: TECNICO, descripcion: 'Pospuesta · 9001', orden: 2, estado, intentos: 0 })

describe('aplazadaEnCola (mismo criterio que la Ruta)', () => {
  it('pendiente, registrada o en conflicto: aplazada; rechazada, otra parada u otra operación: no', () => {
    expect(aplazadaEnCola([posponer(2)])({ id: 2 })).toBe(true)
    expect(aplazadaEnCola([posponer(2, 'REGISTRADA')])({ id: 2 })).toBe(true)
    expect(aplazadaEnCola([posponer(2, 'CONFLICTO')])({ id: 2 })).toBe(true)
    expect(aplazadaEnCola([posponer(2, 'RECHAZADA')])({ id: 2 })).toBe(false)
    expect(aplazadaEnCola([posponer(3)])({ id: 2 })).toBe(false)
    expect(aplazadaEnCola([op('trabajo_recoger', 20)])({ id: 2 })).toBe(false)
  })
})

describe('SaltoTrasConfirmar con paradas pospuestas en el móvil', () => {
  it('la parada pospuesta en el móvil no se ofrece como siguiente: se pasa a la siguiente', () => {
    sembrar([par(1, 1), par(2, 2), par(3, 3)])
    ver([posponer(2)])
    const r = screen.getByRole('region', { name: 'Siguiente parada' }).textContent ?? ''
    expect(r).toContain('Cliente 9001-03')
    expect(r).not.toContain('Cliente 9001-02')
  })
  it('si la única que quedaba está pospuesta en el móvil: fin de ruta, contada como aplazada', () => {
    sembrar([par(1, 1), par(2, 2)])
    ver([posponer(2)])
    expect(screen.getByRole('region', { name: 'Fin de ruta' }).textContent).toContain('1 aplazada')
  })
  it('un posponer rechazado no aplaza: la parada sigue siendo la siguiente', () => {
    sembrar([par(1, 1), par(2, 2)])
    ver([posponer(2, 'RECHAZADA')])
    expect(screen.getByRole('region', { name: 'Siguiente parada' }).textContent).toContain('Cliente 9001-02')
  })
  it('si la parada confirmada está pospuesta en el móvil no hay salto', () => {
    sembrar([par(1, 1), par(2, 2)])
    const { container } = ver([posponer(1)])
    expect(container.textContent).toBe('')
  })
})

// F3 (#297, P1-1 de R-039): «Siguiente parada» sale del orden que el técnico ha anotado en este móvil.
const sembrarOrdenable = (paradas: Parada[], leidaEn = '2026-12-02T08:00:00.000Z') => localStorage.setItem('ko-mto-ruta', JSON.stringify({ usuarioId: TECNICO,
  ruta: { fecha: hoyEnEspana(), salidas: [{ id: 1, estado: 'EN_CURSO', notas: null }], paradas, leida_en: leidaEn, movibles: { 1: paradas.map((p) => p.id) } } }))
const reordenar = (nuevo: number[], o: Partial<Anotacion> = {}): Anotacion => ({
  clave: 'clave-reordenar-1', operacion: 'salida_reordenar', args: { salida_id: 1, antes: [1, 2, 3], nuevo }, hecho_en: '2026-12-02T09:00:00.000Z',
  usuario_id: TECNICO, descripcion: 'Orden de la ruta · 3 paradas', orden: 3, estado: 'PENDIENTE', intentos: 0, ...o })
const siguiente = () => screen.getByRole('region', { name: 'Siguiente parada' }).textContent ?? ''

describe('SaltoTrasConfirmar con el orden anotado en el móvil', () => {
  it('sin orden anotado, la siguiente es la de su puesto leído', () => {
    sembrarOrdenable([par(1, 1), par(2, 2), par(3, 3)])
    ver([])
    expect(siguiente()).toContain('Cliente 9001-02')
  })
  it('con un orden pendiente de enviar, la siguiente es la primera pendiente de ESE orden', () => {
    sembrarOrdenable([par(1, 1), par(2, 2), par(3, 3)])
    ver([reordenar([1, 3, 2])])
    expect(siguiente()).toContain('Cliente 9001-03')
    expect(siguiente()).not.toContain('Cliente 9001-02')
  })
  it('también si el orden ya está enviado pero la ruta leída aún no lo refleja', () => {
    sembrarOrdenable([par(1, 1), par(2, 2), par(3, 3)])
    ver([reordenar([1, 3, 2], { estado: 'REGISTRADA', enviada_en: '2026-12-02T09:30:00.000Z' })])
    expect(siguiente()).toContain('Cliente 9001-03')
  })
  it('un orden rechazado, o ya reflejado en la ruta leída, no cambia la siguiente', () => {
    sembrarOrdenable([par(1, 1), par(2, 2), par(3, 3)])
    ver([reordenar([1, 3, 2], { estado: 'RECHAZADA' })])
    expect(siguiente()).toContain('Cliente 9001-02')
    cleanup()
    ver([reordenar([1, 3, 2], { estado: 'REGISTRADA', enviada_en: '2026-12-02T07:00:00.000Z' })])
    expect(siguiente()).toContain('Cliente 9001-02')
  })
  it('combina con lo pospuesto: la primera pendiente del orden nuevo que no esté pospuesta', () => {
    sembrarOrdenable([par(1, 1), par(2, 2), par(3, 3)])
    ver([reordenar([1, 3, 2]), posponer(3)])
    expect(siguiente()).toContain('Cliente 9001-02')
  })
})
