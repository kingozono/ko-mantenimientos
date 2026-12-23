// Borrador de fechas y propuesta por zonas (23/12/2026). Solo datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { antesYDespues, avisosFila, faltaBorrador, mesesDesde, textoCambio, textoDesplazamiento, type FilaBorrador } from './borradorPlanes'
import { proponerPorZonas, type OpcionesPropuesta } from './propuestaZonas'
import type { Fila } from './vencimientos'

const HOY = '2026-12-23'
const plan = (n: string, vencimiento: string | null, o: Partial<Fila> = {}): Fila => ({
  plan_id: `9001-${n}`, centro_id: 1, situacion: 'ACTIVO', reclama: false, vencimiento, dias: 1, estado: 'AL DÍA', prioridad: null, ultimo_servicio_vigente: null,
  activo_efectivo: true, cliente: 'Cliente ficticio', centro: 'Centro ficticio', poblacion: '', zona: '48.01', zonaNombre: 'Zona ficticia', provincia: '48', provinciaNombre: 'Provincia ficticia',
  fecha_visita: null, margen_dias: 90, ciclo_por_decidir: false, ...o })
const op: OpcionesPropuesta = { hoy: HOY, desde: '2026-12', hasta: '2027-03', zona: '', maximo: 6, fuera: new Set() }

describe('propuesta por zonas: junta sin pasar del vencimiento ni salirse del margen', () => {
  it('todos al vencimiento del que vence antes (viernes si cae en fin de semana), cada fila con su porqué', () => {
    // El 16/01/2027 es sábado: el día propuesto es el viernes 15.
    const r = proponerPorZonas([plan('01-01', '2027-02-20'), plan('01-02', '2027-01-16'), plan('01-03', '2027-03-01')], op)
    expect(r.grupos).toHaveLength(1)
    expect(r.grupos[0]).toMatchObject({ zona: '48.01', fecha: '2027-01-15' })
    expect(r.grupos[0].filas.map((f) => [f.plan_id, f.antes, f.fecha, f.origen])).toEqual([
      ['9001-01-02', null, '2027-01-15', 'PROPUESTA'], ['9001-01-01', null, '2027-01-15', 'PROPUESTA'], ['9001-01-03', null, '2027-01-15', 'PROPUESTA']])
    expect(r.grupos[0].filas[1].motivo).toBe('Zona 48.01: el 15/01/2027 va con otros 2 planes de la zona. Faltan 36 días para que venza (margen de 90).')
  })
  it('un plan cuyo margen no llega a ese día no se adelanta; si se queda solo, se dice', () => {
    const r = proponerPorZonas([plan('01-01', '2027-01-15'), plan('01-02', '2027-01-20'), plan('01-03', '2027-03-20', { margen_dias: 13 })], op)
    expect(r.grupos[0].planes.map((p) => p.fila.plan_id)).toEqual(['9001-01-01', '9001-01-02'])
    expect(r.solos).toEqual(['9001-01-03'])
  })
  it('respeta el máximo por día y no pone dos zonas el mismo día', () => {
    const filas = ['01', '02', '03', '04'].map((n) => plan(`01-${n}`, '2027-01-15'))
    const otra = ['01', '02'].map((n) => plan(`02-${n}`, '2027-01-15', { zona: '48.02', zonaNombre: 'Otra' }))
    const r = proponerPorZonas([...filas, ...otra], { ...op, maximo: 2 })
    expect(r.grupos.map((g) => [g.zona, g.fecha, g.planes.length])).toEqual([['48.02', '2027-01-13', 2], ['48.01', '2027-01-14', 2], ['48.01', '2027-01-15', 2]])
  })
  it('los que no entran salen con su motivo: sin zona, vencidos, excluidos', () => {
    const r = proponerPorZonas([plan('01-01', '2027-01-15', { zona: '' }), plan('01-02', '2026-12-01', { estado: 'VENCIDO' }), plan('01-03', '2027-01-15')], { ...op, fuera: new Set(['9001-01-03']) })
    expect(r).toMatchObject({ grupos: [], sinZona: ['9001-01-01'], vencidos: ['9001-01-02'], excluidos: ['9001-01-03'] })
  })
  it('si ya están juntos ese día no propone nada; nunca propone hoy ni el pasado', () => {
    expect(proponerPorZonas([plan('01-01', '2027-01-15', { fecha_visita: '2027-01-15' }), plan('01-02', '2027-01-20', { fecha_visita: '2027-01-15' })], op).grupos).toEqual([])
    const r = proponerPorZonas([plan('01-01', '2026-12-24'), plan('01-02', '2026-12-24'), plan('02-01', '2026-12-24', { zona: '48.02' }), plan('02-02', '2026-12-24', { zona: '48.02' })], op)
    expect(r.grupos.map((g) => g.fecha)).toEqual(['2026-12-24'])
    expect(r.solos).toEqual(['9001-02-01', '9001-02-02'])
  })
})

const fila = (o: Partial<FilaBorrador> = {}): FilaBorrador => ({
  id: 1, borrador_id: 1, borrador_estado: 'BORRADOR', plan_id: '9001-01-01', cliente: 'Cliente ficticio', centro_id: 1, centro: 'Centro ficticio', poblacion: null,
  zona_codigo: '48.01', zona_nombre: null, zona_estado: 'CONFIRMADA', vencimiento: '2027-02-20', margen_dias: 90, plan_estado: 'AL DÍA', fecha_anterior: null, fecha_partida: '2027-02-20',
  fecha_propuesta: '2027-01-15', fecha_actual: null, desplazamiento: -36, origen: 'MANUAL', motivo: null, marcada: true, resultado: null, resultado_motivo: null,
  fuera_de_margen: false, pasa_del_vencimiento: false, trabajos_abiertos: [], salidas: [], visita_confirmada: false, sin_zona: false, zona_por_confirmar: false,
  periodicidad_sin_confirmar: false, otros_borradores: [], cambios: [], fecha_pasada: false, no_se_devuelve: null, ...o })

describe('borrador: textos y cuentas', () => {
  it('avisos: cada indicador de la base tiene su texto', () => {
    expect(avisosFila(fila())).toEqual([])
    expect(avisosFila(fila({ visita_confirmada: true, fuera_de_margen: true, pasa_del_vencimiento: true, trabajos_abiertos: [23], sin_zona: true, zona_por_confirmar: true,
      periodicidad_sin_confirmar: true, otros_borradores: ['Otro'], salidas: [{ salida_id: 1, fecha: '2027-01-10', estado: 'PREPARADA', confirmacion: 'CONFIRMADA' }] })).map((a) => a.texto)).toEqual([
      'Visita confirmada: llamar al cliente', 'Fuera del margen', 'Pasa del vencimiento', 'En la salida del 10/01/2027', 'Trabajo abierto T-00023', 'Sin zona', 'Zona sin confirmar', 'Periodicidad sin confirmar', 'También en «Otro»'])
  })
  it('lo que ha cambiado se dice en una frase', () => {
    expect(textoCambio(fila())).toBeNull()
    expect(textoCambio(fila({ cambios: ['FECHA'], fecha_actual: '2027-01-12' }))).toBe('Ha cambiado: ahora tiene fecha 12/01/2027')
    expect(textoCambio(fila({ cambios: ['FECHA', 'BAJA'] }))).toBe('El plan está de baja')
    expect(textoCambio(fila({ fecha_pasada: true }))).toBe('La fecha propuesta ya ha pasado')
  })
  it('desplazamiento, meses y base sin la migración', () => {
    expect([textoDesplazamiento(-1), textoDesplazamiento(12), textoDesplazamiento(0), textoDesplazamiento(null)]).toEqual(['1 día antes', '12 días después', 'el mismo día', 'sin fecha antes'])
    expect(mesesDesde(HOY, 3)).toEqual(['2026-12', '2027-01', '2027-02'])
    expect(faltaBorrador({ code: 'PGRST205' })).toBe(true)
    expect(faltaBorrador({ code: '42501', message: 'permission denied' })).toBe(false)
  })
  it('antes y después: cuenta toda la cartera, también si cambia el año', () => {
    const filas = [plan('01-01', '2027-02-20'), plan('01-02', '2027-01-10'), plan('01-03', '2027-02-03')]
    expect(antesYDespues(filas, [fila({ fecha_propuesta: '2026-12-29' })], HOY)).toEqual([
      { mes: '2026-12', antes: 0, despues: 1, llegan: 1, salen: 0 }, { mes: '2027-02', antes: 2, despues: 1, llegan: 0, salen: 1 }])
  })
})
