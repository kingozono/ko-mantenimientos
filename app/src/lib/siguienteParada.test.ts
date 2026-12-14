import { describe, expect, it } from 'vitest'
import { enlaceConsulta, saltoTrasConfirmar, situacionSig, type ParadaSig } from './siguienteParada'

// Datos ficticios 9001. Cada parada de recogida/entrega lleva su progreso de unidades.
const prog = (recogidos: number, previstos: number, extra: object = {}) => ({ recogidos, entregados: 0, por_entregar: 0, previstos, ...extra })
const rec = (id: number, orden: number, over: Partial<ParadaSig> = {}, p = prog(0, 3)): ParadaSig =>
  ({ id, orden, accion: 'RECOGIDA', confirmacion: 'CONFIRMADA', trabajo_id: id * 10, trabajos: [{ id: id * 10, tipo: 'MANTENIMIENTO', progreso: p }], ...over })
const ok = { confirmacion: 'efectiva' as const }

describe('situacionSig', () => {
  it('cancelada y aplazada no son vigentes; parcial = empezada; completa = hecha', () => {
    expect(situacionSig(rec(1, 1, { cancelada_en: '2026-12-14T08:00:00Z' }))).toBe('CANCELADA')
    expect(situacionSig(rec(1, 1, { confirmacion: 'APLAZADA' }))).toBe('APLAZADA')
    expect(situacionSig(rec(1, 1, {}, prog(2, 3)))).toBe('EMPEZADA')
    expect(situacionSig(rec(1, 1, {}, prog(3, 3)))).toBe('HECHA')
    expect(situacionSig(rec(1, 1))).toBe('PENDIENTE')
  })
  it('una operación anotada sin enviar cuenta como empezada, no como hecha', () => {
    expect(situacionSig(rec(1, 1), () => true)).toBe('EMPEZADA')
  })
})

describe('saltoTrasConfirmar', () => {
  const ruta = [rec(1, 1), rec(2, 2, { confirmacion: 'APLAZADA' }), rec(3, 3, { cancelada_en: '2026-12-14T08:00:00Z' }),
    rec(4, 4, {}, prog(2, 5)), rec(5, 5), rec(6, 6, {}, prog(3, 3))]
  it('sin confirmación efectiva no hay salto (fallida o aún sin confirmar)', () => {
    expect(saltoTrasConfirmar(ruta, { confirmadaId: 1, confirmacion: 'fallida' })).toEqual({ tipo: 'sin_salto', motivo: 'sin_confirmacion_efectiva' })
    expect(saltoTrasConfirmar(ruta, { confirmadaId: 1, confirmacion: 'ninguna' })).toEqual({ tipo: 'sin_salto', motivo: 'sin_confirmacion_efectiva' })
  })
  it('tras confirmar la 1, la siguiente es la 5: ni la aplazada 2, ni la cancelada 3, ni la parcial 4, ni la hecha 6', () => {
    const s = saltoTrasConfirmar(ruta, { confirmadaId: 1, ...ok })
    expect(s.tipo === 'siguiente' && s.parada.id).toBe(5)
  })
  it('la parada confirmada nunca es su propia siguiente, aunque la copia aún la traiga sin registrar', () => {
    const s = saltoTrasConfirmar([rec(1, 1), rec(2, 2)], { confirmadaId: 1, ...ok })
    expect(s.tipo === 'siguiente' && s.parada.id).toBe(2)
  })
  it('cita activa: si la confirmada está cancelada o aplazada no hay salto', () => {
    expect(saltoTrasConfirmar(ruta, { confirmadaId: 2, ...ok })).toEqual({ tipo: 'sin_salto', motivo: 'cita_no_activa' })
    expect(saltoTrasConfirmar(ruta, { confirmadaId: 3, ...ok })).toEqual({ tipo: 'sin_salto', motivo: 'cita_no_activa' })
    expect(saltoTrasConfirmar(ruta, { confirmadaId: 99, ...ok })).toEqual({ tipo: 'sin_salto', motivo: 'sin_parada' })
    expect(saltoTrasConfirmar(ruta, { confirmadaId: null, ...ok })).toEqual({ tipo: 'sin_salto', motivo: 'sin_parada' })
  })
  it('#301: la aplazada y su cita vigente son paradas distintas; con otra pendiente delante, manda el orden', () => {
    const r = [rec(1, 1), rec(2, 2, { confirmacion: 'APLAZADA' }), rec(8, 3, { parada_origen_id: 2 }), rec(9, 4)]
    const s = saltoTrasConfirmar(r, { confirmadaId: 1, ...ok })
    expect(s.tipo === 'siguiente' && s.parada.id).toBe(8)
    // misma plan/centro: la 2 sigue aplazada, no se fusiona con la 8
    expect(situacionSig(r[1])).toBe('APLAZADA')
  })
  it('fin de ruta cuando no queda ninguna pendiente, con el recuento del resto de la ruta (sin la recién confirmada)', () => {
    const r = [rec(1, 1), rec(2, 2, { confirmacion: 'APLAZADA' }), rec(3, 3, { cancelada_en: 'x' }), rec(4, 4, {}, prog(2, 5)), rec(6, 6, {}, prog(3, 3))]
    expect(saltoTrasConfirmar(r, { confirmadaId: 1, ...ok })).toEqual({ tipo: 'fin', hechas: 1, empezadas: 1, aplazadas: 1, canceladas: 1 })
  })
  it('una anotación sin enviar de otra parada la deja empezada (no es siguiente)', () => {
    const r = [rec(1, 1), rec(2, 2), rec(3, 3)]
    const s = saltoTrasConfirmar(r, { confirmadaId: 1, ...ok, anotada: (p) => p.id === 2 })
    expect(s.tipo === 'siguiente' && s.parada.id).toBe(3)
  })
  it('es determinista: abrir otra vez (reabrir la app) da lo mismo y no cambia las paradas', () => {
    const antes = JSON.stringify(ruta)
    const a = saltoTrasConfirmar(ruta, { confirmadaId: 1, ...ok }), b = saltoTrasConfirmar(ruta, { confirmadaId: 1, ...ok })
    expect(a).toEqual(b); expect(JSON.stringify(ruta)).toBe(antes)
  })
  it('entrega: la confirmada cuenta, y otra entrega con trabajo aún en el taller sigue pendiente (no hay nada hecho)', () => {
    const ent = (id: number, orden: number): ParadaSig => ({ id, orden, accion: 'ENTREGA', confirmacion: 'CONFIRMADA', trabajo_id: id * 10,
      trabajos: [{ id: id * 10, tipo: 'REPARACION', progreso: { recogidos: 2, entregados: 0, por_entregar: 0, previstos: 2, en_taller: 2 } }] })
    const s = saltoTrasConfirmar([ent(1, 1), ent(2, 2)], { confirmadaId: 1, ...ok })
    expect(s.tipo === 'siguiente' && s.parada.id).toBe(2)
  })
})

describe('mapa', () => {
  it('consultar es búsqueda y no navegación; sin dirección no hay enlace; sin clave de API', () => {
    const u = enlaceConsulta('Calle de Prueba 1, 00001 Zona 9001')!
    expect(u).toContain('/maps/search/?api=1&query=')
    expect(u).not.toMatch(/key=|\/dir\//)
    expect(enlaceConsulta('  ')).toBeNull()
  })
})
