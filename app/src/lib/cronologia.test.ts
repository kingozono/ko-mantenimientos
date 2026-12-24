import { describe, expect, it } from 'vitest'
import { agruparPorDia, diasEntre, EVENTO_DESCONOCIDO, origenEvento, textoEvento } from './cronologia'
import { situacionEquipos } from './equiposFicha'
import { resumirEquipos } from './trabajoEquipos'
import type { FilaParaTerminar } from './terminarTrabajo'

// Tipos que las funciones de la base escriben ligados a un trabajo (supabase/migrations a 23/12/2026).
const DE_UN_TRABAJO = `trabajo_abrir trabajo_asignar trabajo_recoger trabajo_recibir trabajo_identificar trabajo_alcance_ajustar trabajo_equipo_terminar
 trabajo_equipo_situacion trabajo_equipo_intercambiar trabajo_equipo_sustituir trabajo_registrar_resultado trabajo_no_realizado trabajo_entregar
 trabajo_terminar trabajo_cerrar trabajo_anular trabajo_urgencia trabajo_remoto_cargo trabajo_pieza_marcar trabajo_pieza_quitar trabajo_pieza_revisar
 trabajo_equipo_diagnosticar justificante_registrar foto_registrar pedido_lineas_guardar pedido_borrador_guardar pedidos_generar pedidos_preparar
 rectificar movil_en_conflicto conflicto_resolver parada_cancelar parada_resuelta parada_quitar_de_ruta parada_posponer salida_cerrar albaran_vincular
 aviso_registrar plan_crear_desde_trabajo transporte_prever transporte_enviar transporte_estado transporte_llegada servicio_historico_guardar
 equipo_baja trabajo_trasladar recepcion_directa viaje_revisar MIGRACION_SERVICIO MIGRACION_SERVICIO_ANULADO MIGRACION_SERVICIO_REACTIVADO`.split(/\s+/)

describe('textos de la cronología', () => {
  it.each(DE_UN_TRABAJO)('%s tiene texto propio en español', (tipo) => {
    expect(textoEvento(tipo)).not.toBe(EVENTO_DESCONOCIDO)
    expect(textoEvento(tipo)).not.toMatch(/_/)
  })
  it('los cuatro que salían en crudo', () => {
    expect(['trabajo_terminar', 'trabajo_recibir', 'justificante_registrar', 'pedido_lineas_guardar'].map(textoEvento))
      .toEqual(['Trabajo terminado', 'Entrada en el taller', 'Justificante guardado', 'Líneas del pedido guardadas'])
  })
  it('un tipo desconocido (o un nombre raro) da un texto genérico, nunca el código', () => {
    for (const t of ['algo_nuevo', '', 'constructor', 'toString']) expect(textoEvento(t)).toBe(EVENTO_DESCONOCIDO)
    expect(origenEvento('RARO')).toBe('otro origen')
  })
})

describe('fechas', () => {
  const ev = (id: number, ocurrido_en: string) => ({ id, tipo: 'x', tabla: null, registro_id: null, datos: {}, origen: 'OFICINA', ocurrido_en, registrado_en: ocurrido_en })
  it('agrupa por día de Madrid, sin cambiar el orden', () => {
    const d = agruparPorDia([ev(3, '2026-12-22T23:30:00Z'), ev(2, '2026-12-22T22:30:00Z'), ev(1, '2026-12-22T08:00:00Z')])
    expect(d.map((x) => [x.clave, x.eventos.map((e) => e.id)])).toEqual([['2026-12-23', [3]], ['2026-12-22', [2, 1]]])
  })
  it('días naturales entre dos fechas', () => {
    expect(diasEntre('2026-12-18T11:20:00Z', '2026-12-23T08:00:00Z')).toBe(5)
    expect(diasEntre('2026-12-18T11:20:00Z', '2026-12-18T20:00:00Z')).toBe(0)
  })
})

describe('situacionEquipos: equipos dados de baja', () => {
  const fila = (activo: boolean, baja_motivo: string | null, situacion = 'EN_TALLER'): FilaParaTerminar =>
    ({ equipo_id: 5, cantidad: 1, situacion, recibido_en: null, anulado: false, equipo: { id: 5, modelo: 'M', numero_serie: 'F-5', activo, baja_motivo } })
  const lineas = (f: FilaParaTerminar[] | null, tipo: string, estado: 'ABIERTO' | 'CERRADO', situacion = 'EN_TALLER') =>
    situacionEquipos(resumirEquipos([{ cantidad: 1, situacion }]), f, { tipo, estado, donde_se_hace: 'TALLER' })?.lineas
  it('desinstalación: de baja con motivo cuenta; abierta y sin motivo, sigue pendiente como en la base', () => {
    expect(lineas([fila(false, 'X')], 'DES', 'ABIERTO')).toEqual(['1 dado de baja'])
    expect(lineas([fila(false, null)], 'DES', 'ABIERTO')).toEqual(['1 en el taller'])
    expect(lineas([fila(false, null)], 'DES', 'CERRADO')).toEqual(['1 dado de baja'])
  })
  it('2A: un equipo pasado a otro trabajo tiene su situación en la lista y no cuenta en el total', () => {
    const f = [fila(true, null, 'TRASLADADO')]
    const s = situacionEquipos(resumirEquipos([{ cantidad: 1, situacion: 'TRASLADADO' }]), f, { tipo: 'REPARACION', estado: 'ABIERTO', donde_se_hace: 'TALLER' })
    expect([s?.total, s?.lineas, s?.filas[0].situacion]).toEqual([0, ['1 pasado a otro trabajo'], 'Pasó a otro trabajo'])
  })
  it('otro tipo de trabajo, o un equipo entregado, no cambia; sin lectura uno a uno, el resumen', () => {
    expect(lineas([fila(false, 'X')], 'REPARACION', 'ABIERTO')).toEqual(['1 en el taller'])
    expect(lineas([fila(false, 'X', 'ENTREGADO')], 'DES', 'CERRADO', 'ENTREGADO')).toEqual(['1 entregado'])
    expect(lineas(null, 'DES', 'CERRADO')).toEqual(['1 en el taller'])
  })
})
