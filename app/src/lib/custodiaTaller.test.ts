// BD-16 (P1-1 del dictamen del 20/12 sobre #554): un equipo terminado en un trabajo del CENTRO que se recibió en el taller sigue bajo
// nuestra custodia hasta entregarlo. El PC lo ve en el taller, lo ofrece para entregar y avisa de que está listo. Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import { clienteFalso } from '../pruebas/clienteFalso'
import { marcarCustodiaTaller, terminadoEnTaller, textoDonde, type FilaEquipo } from './paneles'
import { columnaDe } from '../pantallas/TableroTaller'
import { esListoParaEntregar, leerListosEntregar } from './listosEntregar'
import { resumirEquipos } from './trabajoEquipos'
import { accionesFicha } from './fichaTrabajo'

const fila = (x: Partial<FilaEquipo>): FilaEquipo => ({
  fila_id: null, equipo_id: null, modelo: null, numero_serie: null, cantidad: 1, situacion: 'TERMINADO', situacion_desde: null, dias_en_situacion: null,
  terminado_en: null, entregado_en: null, trabajos_abiertos: 1, trabajo_id: 50, trabajo_visible: true, trabajo_tipo: 'MANTENIMIENTO', donde_se_hace: 'CENTRO',
  tecnico_id: null, plan_id: '9001-86-01', centro_id: 1, cliente_codigo: null, cliente: null, centro_numero: null, centro: null, poblacion: null, zona_codigo: null,
  alcance_vigente: null, trabajo_terminados: null, trabajo_pendientes: null, trabajo_pendientes_entrega: null, vencimiento: null, dias_vencimiento: null,
  estado_plan: null, prioridad: null, ...x,
})

describe('BD-16 · custodia del taller en trabajos del centro (PC)', () => {
  it('marca solo las filas terminadas del centro que llevan recibido_en (por fila o por equipo)', async () => {
    const f = clienteFalso({ tablas: { trabajo_equipos: [
      { id: 1, trabajo_id: 50, equipo_id: null, situacion: 'TERMINADO', anulado: false, recibido_en: '2026-12-20T09:00:00Z' },
      { id: 2, trabajo_id: 50, equipo_id: 900, situacion: 'TERMINADO', anulado: false, recibido_en: '2026-12-20T09:00:00Z' },
      { id: 3, trabajo_id: 50, equipo_id: null, situacion: 'TERMINADO', anulado: false, recibido_en: null },
    ] } })
    const filas = [fila({ fila_id: 1 }), fila({ equipo_id: 900 }), fila({ fila_id: 3 }), fila({ fila_id: 1, donde_se_hace: 'TALLER' })]
    const r = await marcarCustodiaTaller(f.cliente, filas)
    expect(r.map((x) => !!x.custodia_taller)).toEqual([true, true, false, false])
    expect(r.map((x) => columnaDe(x))).toEqual(['entregar', 'entregar', null, 'entregar'])
    expect(textoDonde(r[0])).toBe('Terminado en el taller, por entregar')
    expect(textoDonde(r[2])).toBe('Mantenido en el centro')
    expect(terminadoEnTaller(r[0])).toBe(true)
  })

  it('sin la columna en la base (migración sin aplicar) todo sigue como antes; otro error se ve', async () => {
    const sin = clienteFalso({ tablas: { trabajo_equipos: [] }, sinColumna: { tabla: 'trabajo_equipos', columna: 'recibido_en' } })
    const filas = [fila({ fila_id: 1 })]
    expect((await marcarCustodiaTaller(sin.cliente, filas))[0].custodia_taller).toBeUndefined()
    const roto = clienteFalso({ tablas: { trabajo_equipos: [] }, errorTabla: 'fallo ficticio' })
    await expect(marcarCustodiaTaller(roto.cliente, filas)).rejects.toThrow('fallo ficticio')
  })

  it('aviso «listo para entregar»: un trabajo del centro con terminados en el taller sale; uno mantenido en el cliente, no', async () => {
    const f = clienteFalso({ tablas: {
      v_trabajos_progreso: [
        { trabajo_id: 50, plan_id: '9001-86-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', completo: true, terminados: 1, pendientes_entrega: 1 },
        { trabajo_id: 51, plan_id: '9001-86-02', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', completo: true, terminados: 2, pendientes_entrega: 2 },
      ],
      trabajos: [{ id: 50, donde_se_hace: 'CENTRO', planes: null }, { id: 51, donde_se_hace: 'CENTRO', planes: null }],
      trabajo_equipos: [
        { id: 1, trabajo_id: 50, equipo_id: null, situacion: 'TERMINADO', anulado: false, recibido_en: '2026-12-20T09:00:00Z' },
        { id: 2, trabajo_id: 51, equipo_id: null, situacion: 'TERMINADO', anulado: false, recibido_en: null },
      ] } })
    expect((await leerListosEntregar(f.cliente)).map((x) => x.trabajo_id)).toEqual([50])
  })

  it('ficha del trabajo: con equipos terminados en el taller, ofrece Entrega y el borrador de «listo para entregar»', () => {
    const e = resumirEquipos([{ cantidad: 1, situacion: 'TERMINADO', recibido_en: '2026-12-20T09:00:00Z' }, { cantidad: 2, situacion: 'TERMINADO', recibido_en: null }])
    expect(e.terminadosEnTaller).toBe(1)
    expect(esListoParaEntregar(e, { estado: 'ABIERTO', donde_se_hace: 'CENTRO' })).toBe(true)
    expect(accionesFicha({ estado: 'ABIERTO', tipo: 'MANTENIMIENTO', donde_se_hace: 'CENTRO' }, 'oficina', e.terminadosEnTaller)).toEqual(['entrega'])
    expect(accionesFicha({ estado: 'ABIERTO', tipo: 'MANTENIMIENTO', donde_se_hace: 'CENTRO' }, 'administracion', 1)).toEqual(['centro', 'entrega'])
    const soloCliente = resumirEquipos([{ cantidad: 2, situacion: 'TERMINADO', recibido_en: null }])
    expect(esListoParaEntregar(soloCliente, { estado: 'ABIERTO', donde_se_hace: 'CENTRO' })).toBe(false)
    expect(accionesFicha({ estado: 'ABIERTO', tipo: 'MANTENIMIENTO', donde_se_hace: 'CENTRO' }, 'oficina', 0)).toEqual([])
  })
})
