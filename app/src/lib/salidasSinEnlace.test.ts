// #395: una parada sin trabajo enlazado solo deja de avisarse con evidencia de ESA visita. Solo datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { registroDeEvento, trabajoDeVisita, visitaAcreditada, type ContextoSinEnlace } from './salidas'

const p = { id: 70, plan_id: '9001-03-01', accion: 'RECOGIDA' as const }
const base = (c: Partial<ContextoSinEnlace> = {}): ContextoSinEnlace => ({
  fecha: '2026-12-11', trabajosDelPlan: { '9001-03-01': [11] }, rivales: { '9001-03-01|RECOGIDA': 1 },
  registros: [{ tipo: 'trabajo_recoger', trabajo_id: 11, fecha: '2026-12-11', parada_id: null }], ...c,
})

describe('#395 · visitaAcreditada', () => {
  it('recogida anotada ese día, un solo trabajo y una sola visita: acreditada', () => {
    expect(visitaAcreditada(p, base())).toBe(true)
  })
  it('entrega cerrada atribuible ese día: acreditada', () => {
    expect(visitaAcreditada({ ...p, accion: 'ENTREGA' }, base({ rivales: { '9001-03-01|ENTREGA': 1 },
      registros: [{ tipo: 'trabajo_entregar', trabajo_id: 11, fecha: '2026-12-11', parada_id: null }] }))).toBe(true)
  })
  it('sin registros: pendiente auténtica', () => {
    expect(visitaAcreditada(p, base({ registros: [] }))).toBe(false)
  })
  it('dos salidas del mismo día con el mismo plan y acción: no se atribuye', () => {
    expect(visitaAcreditada(p, base({ rivales: { '9001-03-01|RECOGIDA': 2 } }))).toBe(false)
  })
  it('dos trabajos del mismo plan con registros ese día: no se atribuye', () => {
    expect(visitaAcreditada(p, base({ trabajosDelPlan: { '9001-03-01': [11, 13] }, registros: [
      { tipo: 'trabajo_recoger', trabajo_id: 11, fecha: '2026-12-11', parada_id: null },
      { tipo: 'trabajo_recoger', trabajo_id: 13, fecha: '2026-12-11', parada_id: null }] }))).toBe(false)
  })
  it('operación posterior (otro día): no acredita esta visita', () => {
    expect(visitaAcreditada(p, base({ registros: [{ tipo: 'trabajo_recoger', trabajo_id: 11, fecha: '2026-12-14', parada_id: null }] }))).toBe(false)
  })
  it('entrega histórica (de antes): no acredita esta visita', () => {
    expect(visitaAcreditada({ ...p, accion: 'ENTREGA' }, base({ rivales: { '9001-03-01|ENTREGA': 1 },
      registros: [{ tipo: 'trabajo_entregar', trabajo_id: 11, fecha: '2026-11-20', parada_id: null }] }))).toBe(false)
  })
  it('otra acción (una entrega no acredita una recogida)', () => {
    expect(visitaAcreditada(p, base({ registros: [{ tipo: 'trabajo_entregar', trabajo_id: 11, fecha: '2026-12-11', parada_id: null }] }))).toBe(false)
  })
  it('un trabajo de otro plan no acredita', () => {
    expect(visitaAcreditada(p, base({ registros: [{ tipo: 'trabajo_recoger', trabajo_id: 99, fecha: '2026-12-11', parada_id: null }] }))).toBe(false)
  })
  it('el registro dice venir de ESTA visita: acreditada aunque haya otra visita del plan ese día', () => {
    expect(visitaAcreditada(p, base({ rivales: { '9001-03-01|RECOGIDA': 2 },
      registros: [{ tipo: 'trabajo_recoger', trabajo_id: 11, fecha: '2026-12-11', parada_id: 70 }] }))).toBe(true)
  })
  it('el registro dice venir de OTRA visita: no acredita esta, aunque sea del mismo día', () => {
    expect(visitaAcreditada(p, base({ registros: [{ tipo: 'trabajo_recoger', trabajo_id: 11, fecha: '2026-12-11', parada_id: 71 }] }))).toBe(false)
  })
  it('mantenimiento en el centro, reparación o presupuesto sin enlace: nunca por el plan', () => {
    expect(visitaAcreditada({ ...p, accion: 'MANTENIMIENTO_CENTRO' }, base())).toBe(false)
  })
})

describe('#395 · trabajoDeVisita (P1 de R13 sobre 53467ae)', () => {
  it('atribuye el trabajo, no dice si la visita se completó', () => {
    expect(trabajoDeVisita(p, base())).toBe(11)
  })
  it('esta visita y misma fecha: atribuida', () => {
    expect(trabajoDeVisita(p, base({ registros: [{ tipo: 'trabajo_recoger', trabajo_id: 11, fecha: '2026-12-11', parada_id: 70 }] }))).toBe(11)
  })
  it('esta visita pero otro día (discrepan visita y fecha): ambiguo, no se atribuye', () => {
    expect(trabajoDeVisita(p, base({ registros: [{ tipo: 'trabajo_recoger', trabajo_id: 11, fecha: '2026-12-12', parada_id: 70 }] }))).toBeNull()
  })
  it('esta visita en dos trabajos distintos: ambiguo', () => {
    expect(trabajoDeVisita(p, base({ trabajosDelPlan: { '9001-03-01': [11, 13] }, registros: [
      { tipo: 'trabajo_recoger', trabajo_id: 11, fecha: '2026-12-11', parada_id: 70 },
      { tipo: 'trabajo_recoger', trabajo_id: 13, fecha: '2026-12-11', parada_id: 70 }] }))).toBeNull()
  })
})

describe('#395 · registroDeEvento', () => {
  it('recogida: trabajo en registro_id, fecha del registro', () => {
    expect(registroDeEvento({ tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '11', datos: { fecha: '2026-12-11' }, ocurrido_en: '2026-12-14T09:00:00Z' }))
      .toEqual({ tipo: 'trabajo_recoger', trabajo_id: 11, fecha: '2026-12-11', parada_id: null })
  })
  it('entrega: trabajo en datos; sin fecha, la del momento en España; con su visita', () => {
    expect(registroDeEvento({ tipo: 'trabajo_entregar', tabla: 'trabajo_equipos', registro_id: '2', datos: { trabajo_id: 11, parada_id: '70' }, ocurrido_en: '2026-12-10T23:30:00Z' }))
      .toEqual({ tipo: 'trabajo_entregar', trabajo_id: 11, fecha: '2026-12-11', parada_id: 70 })
  })
  it('otros eventos o sin trabajo: nada', () => {
    expect(registroDeEvento({ tipo: 'salida_cerrar', tabla: 'salidas', registro_id: '7', datos: {}, ocurrido_en: null })).toBeNull()
    expect(registroDeEvento({ tipo: 'trabajo_entregar', tabla: 'x', registro_id: null, datos: {}, ocurrido_en: null })).toBeNull()
  })
})
