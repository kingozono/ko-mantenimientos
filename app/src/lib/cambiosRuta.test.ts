// Cambios en una ruta en marcha (#297): lógica del móvil con datos ficticios.
import { describe, expect, it } from 'vitest'
import { aplicarOrden, cambiosEntreRutas, lineaActualizacion, mover, movibles, siguienteParada, situacionParada, textoCambio } from './cambiosRuta'
import type { Parada } from './ruta'

const p = (id: number, orden: number, extra: Partial<Parada & { cancelada_en: string | null; cancelada_motivo: string | null }> = {}) => ({
  id, salida_id: 1, orden, plan_id: `9001-01-0${id}`, trabajo_id: 10 + id, accion: 'RECOGIDA' as const, confirmacion: 'CONFIRMADA' as const,
  cita_hora: null, notas: null, cliente: 'Cliente ficticio', centro: 'Centro ficticio', direccion: '', telefono: null, telefono_movil: null,
  contacto: null, equipos: null, trabajos: [{ id: 10 + id, tipo: 'MANTENIMIENTO' as const, progreso: { recogidos: 0, entregados: 0, por_entregar: 0, previstos: 2 } }],
  ...extra,
})
const hecha = (id: number, orden: number) => p(id, orden, { trabajos: [{ id: 10 + id, tipo: 'MANTENIMIENTO', progreso: { recogidos: 2, entregados: 0, por_entregar: 0, previstos: 2 } }] })

describe('cambios en una ruta en marcha (#297)', () => {
  it('situación: cancelada y aplazada no cuentan como hechas; a medias, empezada', () => {
    expect(situacionParada(p(1, 1, { cancelada_en: '2026-12-11T09:00:00Z' }))).toBe('CANCELADA')
    expect(situacionParada(p(2, 2, { confirmacion: 'APLAZADA' }))).toBe('APLAZADA')
    expect(situacionParada(hecha(3, 3))).toBe('HECHA')
    expect(situacionParada(p(4, 4, { trabajos: [{ id: 14, tipo: 'MANTENIMIENTO', progreso: { recogidos: 1, entregados: 0, por_entregar: 0, previstos: 2 } }] }))).toBe('EMPEZADA')
    expect(situacionParada(p(5, 5))).toBe('PENDIENTE')
  })
  it('«Siguiente» responde al orden vigente y salta lo hecho, cancelado y aplazado', () => {
    const ruta = [hecha(1, 1), p(2, 2, { cancelada_en: 'x' }), p(3, 3, { confirmacion: 'APLAZADA' }), p(4, 5), p(5, 4)]
    expect(siguienteParada(ruta)?.id).toBe(5)
  })
  it('reordenar tres pendientes sin mover la hecha', () => {
    const ruta = [hecha(1, 1), p(2, 2), p(3, 3), p(4, 4)]
    const ids = movibles(ruta)
    expect(ids).toEqual([2, 3, 4])
    expect(mover(mover(ids, 4, -1), 4, -1)).toEqual([4, 2, 3])
    expect(mover(ids, 2, -1)).toEqual([2, 3, 4])                      // ya es la primera
    expect(mover(ids, 1, 1)).toEqual([2, 3, 4])                       // la hecha no está en la lista
  })
  it('qué cambió: hora, cancelación, orden, nueva y quitada', () => {
    const antes = { paradas: [p(1, 1, { cita_hora: '09:00' }), p(2, 2), p(3, 3)] }
    const despues = { paradas: [p(1, 1, { cita_hora: '11:30' }), p(3, 2), p(2, 3, { cancelada_en: 'x', cancelada_motivo: 'El cliente cierra hoy' }), p(4, 4)] }
    expect(cambiosEntreRutas(antes, despues)).toEqual([
      { tipo: 'HORA', parada_id: 1, antes: '09:00', despues: '11:30' },
      { tipo: 'CANCELADA', parada_id: 2, motivo: 'El cliente cierra hoy' },
      { tipo: 'NUEVA', parada_id: 4 },
      { tipo: 'ORDEN' },
    ])
    expect(cambiosEntreRutas(despues, { paradas: despues.paradas.slice(0, 2) })).toEqual([{ tipo: 'QUITADA', parada_id: 2 }, { tipo: 'QUITADA', parada_id: 4 }])
    expect(cambiosEntreRutas(antes, antes)).toEqual([])
  })
  it('línea de actualización: con cobertura dice la hora; sin ella, que es la copia, y los cambios propios pendientes', () => {
    expect(lineaActualizacion('2026-12-11T08:15:00Z', false, 0)).toBe('Actualizada a las 09:15')
    expect(lineaActualizacion('2026-12-11T08:15:00Z', true, 2)).toBe('Sin conexión: es la ruta guardada a las 09:15, no la de la oficina ahora · 2 cambios tuyos pendientes de enviar')
  })
})

describe('aplicarOrden y textoCambio (#297)', () => {
  it('las movibles ocupan los puestos que tenían; la fija no se mueve', () => {
    const lista = [p(1, 1), p(2, 2), p(3, 3), p(4, 4)]
    expect(aplicarOrden(lista, [4, 3, 2]).map((x) => x.id)).toEqual([1, 4, 3, 2])
    expect(aplicarOrden(lista, [4, 2]).map((x) => x.id)).toEqual([1, 4, 3, 2])
    expect(aplicarOrden(lista, [4, 4]).map((x) => x.id)).toEqual([1, 2, 3, 4])   // no es permutación: tal cual
  })
  it('textos del aviso al técnico', () => {
    const n = (id: number) => `Parada ${id}`
    expect(textoCambio({ tipo: 'HORA', parada_id: 2, antes: '10:00:00', despues: '11:30:00' }, n)).toBe('Parada 2: hora 10:00 → 11:30')
    expect(textoCambio({ tipo: 'HORA', parada_id: 2, antes: null, despues: '11:30:00' }, n)).toBe('Parada 2: hora sin hora → 11:30')
    expect(textoCambio({ tipo: 'CANCELADA', parada_id: 3, motivo: 'Cierre ficticio' }, n)).toBe('Parada 3: cancelada (Cierre ficticio)')
    expect(textoCambio({ tipo: 'ORDEN' }, n)).toBe('Ha cambiado el orden de las paradas')
  })
})
