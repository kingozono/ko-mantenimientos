import { describe, expect, it } from 'vitest'
import { situacionFisica, titularVencimiento, type EquipoTrabajo, type Progreso, type Vencimiento } from './ficha'

const v = (p: Partial<Vencimiento>): Vencimiento => ({
  plan_id: '9001-01-01', estado: 'AL DÍA', prioridad: null, vencimiento: '2027-03-01', dias: 91,
  ultimo_servicio_vigente: null, periodicidad_aplicada: 12, periodicidad_origen: 'PLAN', ...p,
})
const t = (p: Partial<Progreso>): Progreso => ({
  trabajo_id: 1, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', nivel_detalle: 'CANTIDAD',
  alcance_vigente: 2, terminados: 0, pendientes: 2, pendientes_entrega: 0, entregados: 0, completo: false, ...p,
})
const e = (situacion: string, cantidad = 1, p: Partial<EquipoTrabajo> = {}): EquipoTrabajo => ({
  id: Math.random(), trabajo_id: 1, equipo_id: null, cantidad, situacion, anulado: false, ...p,
})

describe('titularVencimiento', () => {
  it('«AL DÍA · vence 01/03/2027»', () => expect(titularVencimiento(v({}), 'ACTIVO')).toBe('AL DÍA · vence 01/03/2027'))
  it('sin fecha: el estado', () => expect(titularVencimiento(v({ estado: 'FALTA FECHA', vencimiento: null }), 'ACTIVO')).toBe('FALTA FECHA'))
  it('de baja: «— · BAJA»', () => expect(titularVencimiento(v({ estado: '—' }), 'BAJA')).toBe('— · BAJA'))
})

describe('situacionFisica', () => {
  it('«2 equipos en taller, pendientes de entrega»', () => {
    expect(situacionFisica([t({})], [e('TERMINADO', 2)])).toEqual(['2 equipos en taller, pendientes de entrega'])
  })
  it('singular y varias situaciones, en orden útil', () => {
    expect(situacionFisica([t({ alcance_vigente: 3 })], [e('EN_TALLER'), e('TERMINADO')])).toEqual([
      '1 equipo en taller, pendiente de entrega', '1 equipo en taller', '1 equipo previsto sin anotar todavía',
    ])
  })
  it('las filas anuladas y las de trabajos cerrados no cuentan', () => {
    expect(situacionFisica([t({}), t({ trabajo_id: 2, estado: 'CERRADO' })],
      [e('TERMINADO', 2), e('EN_TALLER', 1, { anulado: true }), e('ENTREGADO', 2, { trabajo_id: 2 })]))
      .toEqual(['2 equipos en taller, pendientes de entrega'])
  })
  it('sin trabajos abiertos', () => {
    expect(situacionFisica([t({ estado: 'CERRADO' })], [])).toEqual(['Sin trabajos abiertos: los equipos están en el cliente.'])
  })
  it('trabajo sin cantidad y sin equipos', () => {
    expect(situacionFisica([t({ alcance_vigente: null })], [])).toEqual(['Trabajo abierto, sin equipos anotados todavía.'])
  })
})
