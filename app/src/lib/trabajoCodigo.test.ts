// Código de trabajo y lectura de la lista «Trabajos abiertos». Datos ficticios (planes 9001-xx-xx).
import { describe, expect, it } from 'vitest'
import { antiguedad, avanceDe, codigoTrabajo, coincideBusqueda, idDeCodigo } from './trabajoCodigo'

const t = (id: number, extra: Record<string, unknown> = {}) => ({ id, plan_id: '9001-01-01', cliente: 'Cliente ficticio', centro: 'Centro ficticio', tecnico: null as string | null, ...extra })

describe('código de trabajo', () => {
  it('se deriva del id, con ceros, y es distinto para cada trabajo (sea del tipo que sea)', () => {
    expect(codigoTrabajo(9)).toBe('T-00009')
    expect(codigoTrabajo(12345)).toBe('T-12345')
    expect(codigoTrabajo(123456)).toBe('T-123456')
    expect(new Set([1, 2, 3, 10, 11].map(codigoTrabajo)).size).toBe(5)
  })
  it('se entiende escrito a mano', () => {
    expect(idDeCodigo('T-9')).toBe(9)
    expect(idDeCodigo(' t00009 ')).toBe(9)
    expect(idDeCodigo('9001-01-01')).toBeNull()      // un plan no es un código de trabajo
    expect(idDeCodigo('9')).toBeNull()               // un número suelto no se toma por código (puede ser parte de un plan)
  })
})

describe('búsqueda', () => {
  it('«T-9» encuentra el trabajo 9 y solo ese; «T-00009» también', () => {
    expect(coincideBusqueda(t(9), 'T-9')).toBe(true)
    expect(coincideBusqueda(t(90), 'T-9')).toBe(false)
    expect(coincideBusqueda(t(9), 't-00009')).toBe(true)
  })
  it('sigue buscando por plan, cliente, centro y técnico', () => {
    expect(coincideBusqueda(t(1), '9001-01')).toBe(true)
    expect(coincideBusqueda(t(1), 'cliente fic')).toBe(true)
    expect(coincideBusqueda(t(1, { tecnico: 'Técnico ficticio' }), 'técnico')).toBe(true)
    expect(coincideBusqueda(t(1), 'otro')).toBe(false)
    expect(coincideBusqueda(t(1), '   ')).toBe(true)
  })
})

describe('antigüedad', () => {
  const AHORA = new Date('2026-12-14T09:00:00+01:00')
  it('cuenta días naturales de España', () => {
    expect(antiguedad('2026-12-14T00:10:00+01:00', AHORA)).toBe('hoy')
    expect(antiguedad('2026-12-13T23:50:00+01:00', AHORA)).toBe('ayer')
    expect(antiguedad('2026-12-10T08:00:00+01:00', AHORA)).toBe('hace 4 días')
  })
})

describe('avance', () => {
  it('sin cantidad prevista no inventa números', () => {
    expect(avanceDe({ alcance_vigente: null, pendientes: null, pendientes_entrega: null })).toEqual({ tipo: 'sin_cantidad' })
  })
  it('terminados = previstos menos «por terminar» (la cuenta de siempre)', () => {
    expect(avanceDe({ alcance_vigente: 3, pendientes: 2, pendientes_entrega: 1 })).toEqual({ tipo: 'cantidad', terminados: 1, total: 3, porEntregar: 1, completo: false })
    expect(avanceDe({ alcance_vigente: 7, pendientes: 7, pendientes_entrega: null })).toMatchObject({ terminados: 0, total: 7, porEntregar: 0, completo: false })
    expect(avanceDe({ alcance_vigente: 4, pendientes: 0, pendientes_entrega: 2 })).toMatchObject({ terminados: 4, completo: true })
  })
  it('si no consta cuántos faltan, no dice que haya terminados', () => {
    expect(avanceDe({ alcance_vigente: 5, pendientes: null, pendientes_entrega: null })).toMatchObject({ terminados: 0, completo: false })
  })
})
