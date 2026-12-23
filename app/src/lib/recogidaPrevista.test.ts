// 23/12 (18:29): el botón principal según dónde están los equipos. Datos ficticios 9001. Repositorio público.
import { describe, expect, it } from 'vitest'
import { leerParadasRecogida, opcionesEnCliente, SIN_LEER_SALIDAS, SIN_PLAN, situacionRecogida, type ParadaRecogida } from './recogidaPrevista'
import { clienteFalso } from '../pruebas/clienteFalso'

const HOY = '2026-12-23'
const t = { id: 9, plan_id: '9001-01-01' as string | null, abierto_en: '2026-12-18T09:00:00Z' }
const P = (id: number, fecha: string, estado = 'CONFIRMADA', o: Partial<ParadaRecogida> = {}): ParadaRecogida =>
  ({ id, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', salidas: { id: 70 + id, fecha, estado }, ...o })
const APLAZADA = { confirmacion: 'APLAZADA', aplazada_en: '2026-12-22T10:00:00Z', aplazada_motivo: 'CENTRO_CERRADO' }
const ok = (...paradas: ParadaRecogida[]) => ({ estado: 'ok' as const, paradas })
const op = (paradas: ParadaRecogida[], x = t, rol = 'oficina') => opcionesEnCliente(x, rol, ok(...paradas), HOY)

describe('opcionesEnCliente', () => {
  it('sin recogida prevista: programarla (con el plan elegido) y, de segunda, «Han llegado al taller»', () => {
    expect(op([])).toEqual({ principal: { a: '/salidas/nueva?planes=9001-01-01', texto: 'Programar recogida' },
      secundaria: { a: '/trabajos/9/recogida', texto: 'Han llegado al taller' }, notas: [] })
  })
  it('con recogida prevista por plan (parada sin trabajo): ver esa salida; si hay varias, la próxima', () => {
    expect(op([P(1, '2026-12-30'), P(2, '2026-12-28'), P(3, '2026-12-21')])).toMatchObject({ principal: { a: '/salidas/72', texto: 'Ver la salida del 28/12' },
      secundaria: { texto: 'Han llegado al taller' }, notas: [{ texto: 'Recogida prevista el 28/12.', aviso: false }] })
    expect(op([P(1, HOY)]).principal?.texto).toBe('Ver la salida del 23/12')
  })
  it('enlazada al trabajo vale aunque la salida sea anterior a la apertura; enlazada a otro trabajo del plan, no', () => {
    expect(situacionRecogida(t, [P(1, '2026-12-17', 'EN_CURSO', { trabajo_id: 9 })], HOY).prevista).toMatchObject({ salidaId: 71 })
    expect(op([P(1, '2026-12-28', 'CONFIRMADA', { trabajo_id: 10 })]).principal?.texto).toBe('Programar recogida')
  })
  it('una recogida vieja del mismo plan no es de este trabajo, ni como prevista ni como intento', () => {
    expect(situacionRecogida(t, [P(1, '2026-12-10'), P(2, '2026-12-10', 'CERRADA', { ...APLAZADA, aplazada_en: '2026-12-10T10:00:00Z' })], HOY)).toEqual({ prevista: null, intento: null })
    // El mismo día de la apertura sí. La apertura se cuenta en hora de España: las 23:30 UTC del 17 son ya el 18.
    const deNoche = { ...t, abierto_en: '2026-12-17T23:30:00Z' }
    expect(situacionRecogida(deNoche, [P(1, '2026-12-18')], HOY).prevista).not.toBeNull()
    expect(situacionRecogida(deNoche, [P(1, '2026-12-17')], HOY).prevista).toBeNull()
  })
  it('aplazada, cancelada, resuelta, de otra acción o en una salida cerrada o anulada: no está prevista', () => {
    const no = [P(1, '2026-12-28', 'CONFIRMADA', APLAZADA), P(2, '2026-12-28', 'CONFIRMADA', { cancelada_en: '2026-12-22T10:00:00Z' }),
      P(3, '2026-12-28', 'CONFIRMADA', { resuelta_como: 'HECHA' }), P(4, '2026-12-28', 'CERRADA'), P(5, '2026-12-28', 'ANULADA'),
      P(6, '2026-12-28', 'CONFIRMADA', { accion: 'ENTREGA' })]
    for (const p of no) expect(op([p]).principal?.texto).toBe('Programar recogida')
  })
  it('una salida de fecha pasada sin cerrar no se presenta como prevista', () => {
    const o = op([P(1, '2026-12-21')])
    expect(o.principal?.texto).toBe('Ver la salida del 21/12')
    expect(o.notas).toEqual([{ texto: 'La salida del 21/12 sigue sin cerrar.', aviso: true }])
  })
  it('el último intento aplazado se dice, sin recogida prevista y con ella', () => {
    const viejo = P(1, '2026-12-19', 'CERRADA', { ...APLAZADA, aplazada_en: '2026-12-19T10:00:00Z', aplazada_motivo: 'OTRO', aplazada_notas: 'Nota ficticia' })
    const ultimo = P(2, '2026-12-22', 'CERRADA', APLAZADA)
    expect(op([viejo, ultimo]).notas).toEqual([{ texto: 'Recogida aplazada el 22/12: centro cerrado', aviso: true }])
    expect(op([viejo]).notas[0].texto).toBe('Recogida aplazada el 19/12: Nota ficticia')
    expect(op([ultimo, P(3, '2026-12-28')]).notas.map((n) => n.texto)).toEqual(['Recogida prevista el 28/12.', 'Recogida aplazada el 22/12: centro cerrado'])
    // Aplazada por la oficina sin motivo ni hora: la fecha de su salida.
    expect(op([P(4, '2026-12-22', 'CERRADA', { confirmacion: 'APLAZADA' })]).notas[0].texto).toBe('Recogida aplazada el 22/12')
  })
  it('lectura fallida: no se ofrece programar otra; solo «Han llegado» y el aviso', () => {
    expect(opcionesEnCliente(t, 'oficina', { estado: 'error' }, HOY)).toEqual({ principal: { a: '/trabajos/9/recogida', texto: 'Han llegado al taller' },
      secundaria: null, notas: [{ texto: SIN_LEER_SALIDAS, aviso: true }] })
    expect(opcionesEnCliente(t, 'oficina', { estado: 'leyendo' }, HOY).principal).toBeNull()
  })
  it('trabajo sin plan: «Han llegado al taller» es lo único, con su explicación', () => {
    const o = op([P(1, '2026-12-28')], { ...t, plan_id: null })
    expect(o).toEqual({ principal: { a: '/trabajos/9/recogida', texto: 'Han llegado al taller' }, secundaria: null, notas: [{ texto: SIN_PLAN, aviso: false }] })
  })
  it('un rol que no prepara salidas no ve ni programar ni la salida', () => {
    expect(op([P(1, '2026-12-28')], t, 'tecnico')).toEqual({ principal: { a: '/trabajos/9/recogida', texto: 'Han llegado al taller' }, secundaria: null, notas: [] })
  })
})

describe('leerParadasRecogida', () => {
  it('una sola consulta para varios trabajos: por trabajo o, sin trabajo enlazado, por plan; sin `resuelta_como` en la base también vale', async () => {
    const f = clienteFalso({ tablas: { paradas: [P(1, '2026-12-28'), P(2, '2026-12-28', 'CONFIRMADA', { plan_id: '9001-09-01', trabajo_id: 11 }),
      P(3, '2026-12-28', 'CONFIRMADA', { trabajo_id: 99 }), P(4, '2026-12-28', 'CONFIRMADA', { accion: 'ENTREGA' })] } })
    const r = await leerParadasRecogida(f.cliente, [t, { ...t, id: 11, plan_id: null }])
    expect(r.map((p) => p.id)).toEqual([1, 2])
    expect(f.from).toHaveBeenCalledTimes(1)
  })
  it('si la base falla, lanza (no se toma por «sin recogida»)', async () => {
    await expect(leerParadasRecogida(clienteFalso({ errorTabla: 'fallo ficticio' }).cliente, [t])).rejects.toThrow('fallo ficticio')
  })
})
