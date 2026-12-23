import { describe, expect, it } from 'vitest'
import { eventoDelPlan, situacionFisica, titularVencimiento, type EquipoTrabajo, type Evento, type Progreso, type Vencimiento } from './ficha'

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
  it('ciclo anclado: vencido con visita «VENCIDO · visita 20/01 · vence…»', () =>
    expect(titularVencimiento(v({ estado: 'VENCIDO' }), 'ACTIVO', '2027-01-20')).toBe('VENCIDO · visita 20/01 · vence 01/03/2027'))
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
  it('en el centro del cliente, «terminado» no es «en taller, pendiente de entrega»', () => {
    expect(situacionFisica([t({ donde_se_hace: 'CENTRO' })], [e('TERMINADO', 2)])).toEqual(['2 equipos mantenidos en el cliente'])
    expect(situacionFisica([t({ donde_se_hace: 'CENTRO', alcance_vigente: 1 })], [e('EN_CLIENTE')]))
      .toEqual(['1 equipo en el cliente, por mantener allí'])
  })
  it('trabajo sin cantidad y sin equipos', () => {
    expect(situacionFisica([t({ alcance_vigente: null })], [])).toEqual(['Trabajo abierto, sin equipos anotados todavía.'])
  })
})

describe('eventoDelPlan', () => {
  const ev = (p: Partial<Evento>): Evento => ({ id: 1, tipo: 'x', tabla: 'trabajos', registro_id: '1', datos: {}, origen: 'MOVIL',
    ocurrido_en: '', registrado_en: '', ...p })
  it('manda datos.trabajo_id aunque registro_id diga otra cosa', () => {
    expect(eventoDelPlan(ev({ registro_id: '11', datos: { trabajo_id: 77 } }), '9001-01-01', [11])).toBe(false)
    expect(eventoDelPlan(ev({ registro_id: '2', datos: { trabajo_id: 11 } }), '9001-01-01', [11])).toBe(true)
  })
  it('sin trabajo_id: datos.plan_id y, si no, registro_id de trabajos', () => {
    expect(eventoDelPlan(ev({ datos: { plan_id: '9001-01-01' }, registro_id: '5' }), '9001-01-01', [11])).toBe(true)
    expect(eventoDelPlan(ev({ datos: { plan_id: '9001-02-01' }, registro_id: '11' }), '9001-01-01', [11])).toBe(false)
    expect(eventoDelPlan(ev({ registro_id: '11' }), '9001-01-01', [11])).toBe(true)
    expect(eventoDelPlan(ev({ tabla: 'servicios', registro_id: '11' }), '9001-01-01', [11])).toBe(false)
  })
})
