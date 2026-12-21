// BD-16 (P1-1 del dictamen del 20/12 sobre #554): un equipo terminado en un trabajo del CENTRO que se recibió en el taller sigue bajo
// nuestra custodia hasta entregarlo. El PC lo ve en el taller, lo ofrece para entregar y avisa de que está listo. Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import { clienteFalso } from '../pruebas/clienteFalso'
import { marcarCustodiaTaller, terminadasEnCustodia, terminadoEnTaller, textoDonde, type FilaEquipo } from './paneles'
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

  it('P1 de Codex: con más de 1000 filas no se pierden marcas (se pagina y la marca se filtra en la consulta)', async () => {
    // 101 trabajos con 10 filas mantenidas en el cliente cada uno y, al final, 1005 filas con la marca: deben salir todas.
    const tabla: Record<string, unknown>[] = []
    let id = 1
    for (let t = 0; t < 101; t++) for (let k = 0; k < 10; k++) tabla.push({ id: id++, trabajo_id: 100 + t, equipo_id: null, situacion: 'TERMINADO', anulado: false, recibido_en: null })
    for (let k = 0; k < 1005; k++) tabla.push({ id: id++, trabajo_id: 100 + (k % 101), equipo_id: null, situacion: 'TERMINADO', anulado: false, recibido_en: '2026-12-20T09:00:00Z' })
    const f = clienteFalso({ tablas: { trabajo_equipos: tabla } })
    const r = await terminadasEnCustodia(f.cliente, Array.from({ length: 101 }, (_, i) => 100 + i))
    expect(r).toHaveLength(1005)
    expect(new Set(r!.map((x) => x.id)).size).toBe(1005)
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
