// Seguimiento de rutas: lógica pura, con datos ficticios (planes 9001-xx-xx).
import { describe, expect, it } from 'vitest'
import type { ProgresoParada } from './ruta'
import {
  resumirSeguimiento, textoAvisoSinRegistros, textoPosicion, textoProgreso,
  type EventoSeg, type ParadaSeg, type SalidaSeg,
} from './seguimientoRuta'

const HOY = '2026-12-14'
const T1 = '00000000-0000-4000-8000-0000000000a1'
const T2 = '00000000-0000-4000-8000-0000000000a2'
const AHORA = new Date('2026-12-14T11:30:00+01:00')

const salida = (id: number, tecnico: string | null, estado = 'CONFIRMADA'): SalidaSeg => ({ id, fecha: HOY, estado, tecnico_id: tecnico })
const parada = (id: number, salida_id: number, orden: number, plan: string, extra: Partial<ParadaSeg> = {}): ParadaSeg => ({
  id, salida_id, orden, plan_id: plan, trabajo_id: id * 10, accion: 'RECOGIDA', confirmacion: 'CONFIRMADA', cita_hora: null,
  parada_origen_id: null, etiqueta: `Cliente ficticio ${plan} · Centro ficticio`, ...extra,
})
// Forma REAL de cada evento (según las migraciones): recoger → tabla trabajos y registro_id = trabajo; entregar →
// registro_id = nº de equipos entregados y el trabajo en datos.trabajo_id; resultado / no realizado → tabla servicios,
// registro_id = servicio y el trabajo en datos.trabajo_id.
const evento = (trabajo: number, autor: string, hora: string, extra: Partial<EventoSeg> = {}): EventoSeg => {
  const tipo = extra.tipo ?? 'trabajo_recoger'
  const real = tipo === 'trabajo_recoger' ? { tabla: 'trabajos', registro_id: String(trabajo), datos: {} }
    : tipo === 'trabajo_entregar' ? { tabla: 'trabajos', registro_id: '2', datos: { trabajo_id: trabajo, filas: 2 } }
    : { tabla: 'servicios', registro_id: '777', datos: { trabajo_id: trabajo } }
  const { datos, ...resto } = extra
  return {
    tipo, ...real, origen: 'MOVIL', autor,
    ocurrido_en: `2026-12-14T${hora}:00+01:00`, registrado_en: `2026-12-14T${hora}:30+01:00`, ...resto,
    datos: { ...real.datos, ...(datos ?? {}) },
  }
}

// Con las unidades al día (todo recogido), una visita con evento está completa.
const COMPLETOS: Record<number, ProgresoParada> = Object.fromEntries([10, 20, 30, 40, 50, 60].map((id) => [id, { recogidos: 1, entregados: 0, por_entregar: 0, en_taller: 1, previstos: 1 }]))
const resumir = (fecha: string, d: Parameters<typeof resumirSeguimiento>[1]) => resumirSeguimiento(fecha, { progresos: COMPLETOS, ...d })

describe('seguimiento de rutas', () => {
  it('progreso, último registro y último envío del móvil de una salida', () => {
    const [g] = resumir(HOY, {
      ahora: AHORA,
      salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01'), parada(2, 1, 2, '9001-02-01'), parada(3, 1, 3, '9001-03-01'), parada(4, 1, 4, '9001-04-01')],
      eventos: [evento(10, T1, '09:10'), evento(20, T1, '10:40', { registrado_en: '2026-12-14T10:55:00+01:00' })],
    })
    expect(g.hechas).toBe(2)
    expect(g.total).toBe(4)
    expect(textoProgreso(g.hechas, g.total)).toBe('2 de 4 paradas')
    expect(g.ultimoRegistro).toBe('2026-12-14T10:40:00+01:00')
    expect(g.ultimoEnvioMovil).toBe('2026-12-14T10:55:00+01:00')
    expect(g.posicion).toEqual({ tipo: 'entre', desde: 2, hasta: 3 })
    expect(textoPosicion(g.posicion)).toBe('Entre la parada 2 y la 3')
    expect(g.avisoSinRegistros).toBeNull()
  })

  it('agrupa las salidas del mismo técnico y día, y no mezcla técnicos', () => {
    const grupos = resumir(HOY, {
      ahora: AHORA,
      salidas: [salida(1, T1), salida(2, T1), salida(3, T2)],
      paradas: [parada(1, 1, 1, '9001-01-01'), parada(2, 2, 1, '9001-02-01'), parada(3, 3, 1, '9001-03-01')],
      eventos: [],
    })
    expect(grupos).toHaveLength(2)
    expect(grupos[0].salidas.map((s) => s.id)).toEqual([1, 2])
    expect(grupos[0].total).toBe(2)
    expect(grupos[1].salidas.map((s) => s.id)).toEqual([3])
  })

  it('una visita aplazada y vuelta a citar ese día cuenta una sola vez y no se borra el historial', () => {
    const [g] = resumir(HOY, {
      ahora: AHORA,
      salidas: [salida(1, T1), salida(2, T1)],
      paradas: [
        parada(1, 1, 1, '9001-01-01', { confirmacion: 'APLAZADA' }),
        parada(2, 1, 2, '9001-02-01'),
        parada(3, 2, 1, '9001-01-01', { parada_origen_id: 1 }),
      ],
      eventos: [],
    })
    expect(g.total).toBe(2)
    expect(g.aplazadasFundidas).toBe(1)
    expect(g.aplazadas).toEqual([])
    expect(g.visitas.find((v) => v.id === 3)?.aplazadaAntes).toBe(1)
  })

  it('sin parada_origen_id no se supone que otra visita del mismo plan sea la nueva cita: cada una cuenta por separado', () => {
    const [g] = resumir(HOY, {
      ahora: AHORA,
      salidas: [salida(1, T1), salida(2, T1)],
      paradas: [parada(1, 1, 1, '9001-01-01', { confirmacion: 'APLAZADA' }), parada(2, 2, 1, '9001-01-01')],
      eventos: [],
    })
    expect(g.total).toBe(1)
    expect(g.aplazadasFundidas).toBe(0)
    expect(g.aplazadas.map((a) => a.id)).toEqual([1])
    expect(g.visitas[0].aplazadaAntes).toBeNull()
  })

  it('una aplazada sin nueva cita no cuenta en el total y se enseña aparte', () => {
    const [g] = resumir(HOY, {
      ahora: AHORA,
      salidas: [salida(1, T1)],
      paradas: [parada(1, 1, 1, '9001-01-01', { confirmacion: 'APLAZADA' }), parada(2, 1, 2, '9001-02-01')],
      eventos: [],
    })
    expect(g.total).toBe(1)
    expect(g.aplazadas.map((a) => a.id)).toEqual([1])
    expect(g.aplazadasFundidas).toBe(0)
  })

  it('avisa si pasa más de 1 h sin registros y hay paradas pendientes', () => {
    const [g] = resumir(HOY, {
      ahora: AHORA,   // 11:30
      salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01'), parada(2, 1, 2, '9001-02-01')],
      eventos: [evento(10, T1, '09:58')],
    })
    expect(g.avisoSinRegistros).toBe(92)
    expect(textoAvisoSinRegistros(92)).toMatch(/1 h 32 min/)
  })

  it('no avisa con justo 1 h, ni si ya ha terminado, ni si aún no ha registrado nada', () => {
    const base = { ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')] }
    const exacto = resumir(HOY, { ...base, paradas: [parada(1, 1, 1, '9001-01-01'), parada(2, 1, 2, '9001-02-01')], eventos: [evento(10, T1, '10:30')] })
    expect(exacto[0].avisoSinRegistros).toBeNull()
    const hecho = resumir(HOY, { ...base, paradas: [parada(1, 1, 1, '9001-01-01')], eventos: [evento(10, T1, '08:00')] })
    expect(hecho[0].terminado).toBe(true)
    expect(hecho[0].avisoSinRegistros).toBeNull()
    const nada = resumir(HOY, { ...base, paradas: [parada(1, 1, 1, '9001-01-01')], eventos: [] })
    expect(nada[0].avisoSinRegistros).toBeNull()
  })

  it('posición: sin salir, hacia la primera, y terminada', () => {
    const p = [parada(1, 1, 1, '9001-01-01'), parada(2, 1, 2, '9001-02-01')]
    expect(resumir(HOY, { ahora: AHORA, salidas: [salida(1, T1)], paradas: p, eventos: [] })[0].posicion).toEqual({ tipo: 'sin_salir' })
    expect(resumir(HOY, { ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')], paradas: p, eventos: [] })[0].posicion)
      .toEqual({ tipo: 'antes_de_la_primera', hasta: 1 })
    const fin = resumir(HOY, { ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')], paradas: p, eventos: [evento(10, T1, '09:00'), evento(20, T1, '09:30')] })[0]
    expect(fin.posicion).toEqual({ tipo: 'terminada' })
    expect(textoPosicion(fin.posicion)).toBe('Ha registrado todas las paradas')
  })

  it('ignora eventos de otro técnico, de otro día, de otro tipo y los conflictos', () => {
    const [g] = resumir(HOY, {
      ahora: AHORA,
      salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01'), parada(2, 1, 2, '9001-02-01'), parada(3, 1, 3, '9001-03-01'), parada(4, 1, 4, '9001-04-01')],
      eventos: [
        evento(10, T2, '09:00'),
        evento(20, T1, '09:00', { ocurrido_en: '2026-12-13T09:00:00+01:00', registrado_en: '2026-12-13T09:00:30+01:00' }),
        evento(30, T1, '09:00', { tipo: 'trabajo_abrir' }),
        evento(40, T1, '09:00', { tipo: 'movil_en_conflicto' }),
      ],
    })
    expect(g.hechas).toBe(0)
    expect(g.ultimoRegistro).toBeNull()
    expect(g.ultimoEnvioMovil).toBe('2026-12-14T09:00:30+01:00')
  })

  it('una parada sin trabajo enlazado no se da por hecha', () => {
    const [g] = resumir(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: null })], eventos: [evento(10, T1, '09:00')],
    })
    expect(g.hechas).toBe(0)
  })

  it('ignora las salidas anuladas y las de otro día; sin salidas, no hay grupos', () => {
    expect(resumir(HOY, {
      ahora: AHORA,
      salidas: [salida(1, T1, 'ANULADA'), { ...salida(2, T1), fecha: '2026-12-15' }],
      paradas: [parada(1, 1, 1, '9001-01-01'), parada(2, 2, 1, '9001-02-01')], eventos: [],
    })).toEqual([])
  })

  it('la cita ordena las visitas del grupo entre salidas', () => {
    const [g] = resumir(HOY, {
      ahora: AHORA, salidas: [salida(1, T1), salida(2, T1)],
      paradas: [parada(1, 1, 1, '9001-01-01', { cita_hora: '12:00:00' }), parada(2, 2, 1, '9001-02-01', { cita_hora: '09:00:00' })],
      eventos: [],
    })
    expect(g.visitas.map((v) => v.id)).toEqual([2, 1])
    expect(g.visitas[0].cita).toBe('09:00')
  })
})

describe('criterios de aceptación #379', () => {
  const prog = (p: Partial<ProgresoParada>): ProgresoParada => ({ recogidos: 0, entregados: 0, por_entregar: 0, en_taller: 0, previstos: null, ...p })
  const dosVisitas = (eventos: EventoSeg[], progresos: Record<number, ProgresoParada> = { 10: prog({ recogidos: 2, previstos: 2 }) }) => resumirSeguimiento(HOY, {
    ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO'), salida(2, T1)],
    // Mismo trabajo (10) y misma acción en dos visitas.
    paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 2, 1, '9001-01-01', { trabajo_id: 10 })],
    eventos, progresos,
  })[0]
  const conParada = (id: number, hora: string, extra: Partial<EventoSeg> = {}) => evento(10, T1, hora, { datos: { parada_id: id }, ...extra })

  it('un evento que identifica su parada cuenta solo para esa visita, aunque sea la segunda del mismo trabajo', () => {
    const g = dosVisitas([conParada(2, '09:10')])
    expect(g.visitas.find((v) => v.id === 2)?.estado).toBe('completa')
    expect(g.visitas.find((v) => v.id === 1)?.estado).toBe('pendiente')
    expect(g.hechas).toBe(1)
  })

  it('el parada_id también vale como texto numérico', () => {
    const g = dosVisitas([conParada(2, '09:10', { datos: { parada_id: '2' } })])
    expect(g.visitas.find((v) => v.id === 2)?.estado).toBe('completa')
    expect(g.visitas.find((v) => v.id === 1)?.estado).toBe('pendiente')
  })

  it('sin parada en el evento y con varias visitas posibles, no se atribuye a ninguna', () => {
    const g = dosVisitas([evento(10, T1, '09:10')])
    expect(g.visitas.map((v) => v.estado)).toEqual(['pendiente', 'pendiente'])
    expect(g.hechas).toBe(0)
    // El técnico sí ha actuado: el último registro y el envío del móvil se ven.
    expect(g.ultimoRegistro).toBe('2026-12-14T09:10:00+01:00')
  })

  it('un evento sin parada no completa dos visitas de grupos distintos (técnico y sin técnico)', () => {
    const grupos = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO'), salida(2, null)],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 2, 1, '9001-01-01', { trabajo_id: 10 })],
      eventos: [evento(10, T1, '09:10')], progresos: { 10: prog({ recogidos: 1, previstos: 1 }) },
    })
    const visitas = grupos.flatMap((g) => g.visitas)
    expect(visitas).toHaveLength(2)
    expect(visitas.every((v) => v.estado === 'pendiente' && v.registradaEn === null)).toBe(true)
    expect(grupos.reduce((n, g) => n + g.hechas, 0)).toBe(0)
  })

  it('un evento sin parada de otro técnico no se atribuye a una visita ajena', () => {
    const grupos = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO'), salida(2, T2)],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 2, 1, '9001-01-01', { trabajo_id: 10 })],
      eventos: [evento(10, T1, '09:10')], progresos: { 10: prog({ recogidos: 1, previstos: 1 }) },
    })
    const de = (t: string) => grupos.find((g) => g.visitas[0].salidaId === (t === T1 ? 1 : 2))!.visitas[0]
    expect(de(T1).estado).toBe('completa')
    expect(de(T2).estado).toBe('pendiente')
  })

  it('una recogida parcial de un grupo no pasa a completa porque otro grupo termine después el mismo trabajo', () => {
    const grupos = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO'), salida(2, T2, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 2, 1, '9001-01-01', { trabajo_id: 10 })],
      eventos: [
        evento(10, T1, '09:00', { datos: { parada_id: 1, equipos: [{ fila: 1, equipo_id: 1, cantidad: 1 }] } }),
        evento(10, T2, '10:00', { datos: { parada_id: 2, equipos: [{ fila: 2, equipo_id: 2, cantidad: 2 }] } }),
      ],
      progresos: { 10: prog({ recogidos: 3, previstos: 3 }) },   // el trabajo ya está completo al acabar la segunda
    })
    const de = (salidaId: number) => grupos.flatMap((g) => g.visitas).find((v) => v.salidaId === salidaId)!
    expect(de(1).estado).toBe('parcial')     // solo recogió 1 de 3 en su visita
    expect(de(1).hecha).toBe(false)
    expect(de(2).estado).toBe('completa')    // la última del trabajo se juzga por el trabajo
  })

  it('una operación posterior sin atribuir no completa retroactivamente la recogida parcial anterior', () => {
    // Dos visitas del mismo trabajo (previstos 3). La de la mañana recoge 1 con parada_id; después hay una recogida de 2
    // sin parada_id y con dos visitas posibles: no se atribuye. El acumulado del trabajo ya es 3 de 3.
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 1, 2, '9001-01-01', { trabajo_id: 10 })],
      eventos: [
        evento(10, T1, '09:00', { datos: { parada_id: 1, equipos: [{ fila: 1, equipo_id: 1, cantidad: 1 }] } }),
        evento(10, T1, '11:00', { datos: { equipos: [{ fila: 2, equipo_id: 2, cantidad: 2 }] } }),   // sin parada_id
      ],
      progresos: { 10: prog({ recogidos: 3, previstos: 3 }) },
    })
    const v1 = g.visitas.find((v) => v.id === 1)!
    expect(v1.estado).toBe('parcial')               // su propia evidencia: 1 de 3 en esta visita
    expect(v1.detalle).toBe('Recogidas 1 de 3 en esta visita')
    expect(v1.hecha).toBe(false)
    expect(g.visitas.find((v) => v.id === 2)?.estado).toBe('pendiente')   // la operación sin atribuir no se duplica en la 2.ª
    expect(g.hechas).toBe(0)
  })

  it('con esa operación posterior sin atribuir y sin unidades en la visita anterior: «sin detalle»', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 1, 2, '9001-01-01', { trabajo_id: 10 })],
      eventos: [evento(10, T1, '09:00', { datos: { parada_id: 1 } }), evento(10, T1, '11:00')],
      progresos: { 10: prog({ recogidos: 3, previstos: 3 }) },
    })
    expect(g.visitas.find((v) => v.id === 1)?.estado).toBe('sin_detalle')
    expect(g.hechas).toBe(0)
  })

  it('con la MISMA marca temporal que la visita no hay orden fiable: se conserva su evidencia (Parcial), no se completa por el acumulado', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 1, 2, '9001-01-01', { trabajo_id: 10 })],
      eventos: [
        evento(10, T1, '09:00', { datos: { parada_id: 1, equipos: [{ fila: 1, equipo_id: 1, cantidad: 1 }] } }),
        evento(10, T1, '09:00', { datos: { equipos: [{ fila: 2, equipo_id: 2, cantidad: 2 }] } }),   // sin parada_id, misma hora
      ],
      progresos: { 10: prog({ recogidos: 3, previstos: 3 }) },
    })
    const v1 = g.visitas.find((v) => v.id === 1)!
    expect(v1.estado).toBe('parcial')
    expect(v1.detalle).toBe('Recogidas 1 de 3 en esta visita')
    expect(v1.hecha).toBe(false)
    expect(g.visitas.find((v) => v.id === 2)?.estado).toBe('pendiente')
    expect(g.hechas).toBe(0)
  })

  it('con la MISMA marca temporal y sin unidades en la visita: «sin detalle», no completa', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 1, 2, '9001-01-01', { trabajo_id: 10 })],
      eventos: [evento(10, T1, '09:00', { datos: { parada_id: 1 } }), evento(10, T1, '09:00')],
      progresos: { 10: prog({ recogidos: 3, previstos: 3 }) },
    })
    expect(g.visitas.find((v) => v.id === 1)?.estado).toBe('sin_detalle')
    expect(g.hechas).toBe(0)
  })

  it('una operación anterior sin atribuir no impide que la última visita se juzgue por el trabajo', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 1, 2, '9001-01-01', { trabajo_id: 10 })],
      eventos: [evento(10, T1, '08:00'), evento(10, T1, '09:00', { datos: { parada_id: 1 } })],
      progresos: { 10: prog({ recogidos: 2, previstos: 2 }) },
    })
    expect(g.visitas.find((v) => v.id === 1)?.estado).toBe('completa')
  })

  it('una entrega se asocia al trabajo real (datos.trabajo_id), no a la cantidad de registro_id', () => {
    const entrega = (id: number, sal: number, trabajo: number) => parada(id, sal, 1, `9001-0${id}-01`, { trabajo_id: trabajo, accion: 'ENTREGA' })
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      // Trabajo 2 y trabajo 10. El evento es del trabajo 10, pero su registro_id es «2» (equipos entregados).
      paradas: [entrega(1, 1, 2), entrega(2, 1, 10)],
      eventos: [evento(10, T1, '09:10', { tipo: 'trabajo_entregar' })],
      progresos: { 2: prog({ entregados: 0, por_entregar: 2, recogidos: 2 }), 10: prog({ entregados: 2, por_entregar: 0, recogidos: 2 }) },
    })
    expect(g.visitas.find((v) => v.id === 1)?.estado).toBe('pendiente')
    expect(g.visitas.find((v) => v.id === 2)?.registradaEn).not.toBeNull()
  })

  it('un resultado o un «no realizado» (tabla servicios) se asocia por datos.trabajo_id', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10, accion: 'MANTENIMIENTO_CENTRO' }), parada(2, 1, 2, '9001-02-01', { trabajo_id: 20, accion: 'MANTENIMIENTO_CENTRO' })],
      eventos: [evento(10, T1, '09:10', { tipo: 'trabajo_registrar_resultado' }), evento(20, T1, '09:40', { tipo: 'trabajo_no_realizado' })],
    })
    expect(g.visitas.map((v) => v.estado)).toEqual(['completa', 'completa'])
  })

  it('sin parada en el evento y con una única visita posible, se atribuye a ella', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 })], eventos: [evento(10, T1, '09:10')],
      progresos: { 10: prog({ recogidos: 1, previstos: 1 }) },
    })
    expect(g.visitas[0].estado).toBe('completa')
  })

  it('cada visita toma su propio evento cuando los dos dicen su parada', () => {
    const g = dosVisitas([conParada(1, '09:10'), conParada(2, '10:20')])
    expect(g.visitas.map((v) => v.registradaEn)).toEqual(['2026-12-14T09:10:00+01:00', '2026-12-14T10:20:00+01:00'])
    // Cada una tiene su evento; solo la última se juzga por el trabajo completo, la primera sin unidades propias queda «sin detalle».
    expect(g.visitas.map((v) => v.estado)).toEqual(['sin_detalle', 'completa'])
    expect(g.hechas).toBe(1)
  })

  it('un evento con parada de otro trabajo, de otra acción o ajena al grupo no cuenta para nadie', () => {
    const g = dosVisitas([
      conParada(99, '09:00'),                                   // parada que no es de este grupo
      conParada(2, '09:05', { tipo: 'trabajo_entregar' }),      // otra acción
      evento(20, T1, '09:06', { datos: { parada_id: 1 } }),     // la parada 1 es del trabajo 10, no del 20
    ])
    expect(g.visitas.map((v) => v.estado)).toEqual(['pendiente', 'pendiente'])
  })

  it('una recogida parcial se ve parcial, no completa, y no cuenta como parada hecha (con parada en el evento)', () => {
    const g = dosVisitas([conParada(2, '09:10')], { 10: prog({ recogidos: 2, previstos: 3 }) })
    const v = g.visitas.find((x) => x.id === 2)!
    expect(v.estado).toBe('parcial')
    expect(v.hecha).toBe(false)
    expect(v.detalle).toBe('Recogida registrada (2 de 3)')
    expect(g.hechas).toBe(0)
    expect(g.parciales).toBe(1)
    expect(g.terminado).toBe(false)
  })

  it('una recogida parcial se ve parcial, no completa, y no cuenta como parada hecha', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 1, 2, '9001-02-01', { trabajo_id: 20 })],
      eventos: [evento(10, T1, '09:10')],
      progresos: { 10: prog({ recogidos: 2, previstos: 3 }) },
    })
    const v = g.visitas[0]
    expect(v.estado).toBe('parcial')
    expect(v.hecha).toBe(false)
    expect(v.detalle).toBe('Recogida registrada (2 de 3)')
    expect(g.hechas).toBe(0)
    expect(g.parciales).toBe(1)
    expect(g.posicion).toEqual({ tipo: 'parcial', parada: 1 })
    expect(g.terminado).toBe(false)
  })

  it('una recogida con todo registrado se ve completa', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 })], eventos: [evento(10, T1, '09:10')],
      progresos: { 10: prog({ recogidos: 3, previstos: 3 }) },
    })
    expect(g.visitas[0].estado).toBe('completa')
    expect(g.terminado).toBe(true)
  })

  it('sin poder leer las unidades, la visita sale sin detalle y nunca como completa; tampoco si no se sabe cuántas eran', () => {
    const sin = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 })], eventos: [evento(10, T1, '09:10')],
    })[0]
    expect(sin.visitas[0].estado).toBe('sin_detalle')
    expect(sin.visitas[0].detalle).toBe('Registrada, sin detalle de unidades')
    // Sin detalle NO es completa: no suma al progreso, no termina la ruta y no llena la barra.
    expect(sin.visitas[0].hecha).toBe(false)
    expect(sin.hechas).toBe(0)
    expect(sin.sinDetalle).toBe(1)
    expect(sin.terminado).toBe(false)
    expect(sin.posicion).toEqual({ tipo: 'sin_detalle', parada: 1 })
    expect(textoPosicion(sin.posicion)).toBe('En la parada 1: registrada, sin detalle de unidades')
    const nosabe = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 })], eventos: [evento(10, T1, '09:10')],
      progresos: { 10: prog({ recogidos: 2, previstos: null }) },
    })[0]
    expect(nosabe.visitas[0].estado).toBe('sin_detalle')
  })

  it('una entrega parcial (quedan terminados por entregar) se ve parcial; una recogida no cuenta como entrega', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10, accion: 'ENTREGA' })],
      eventos: [evento(10, T1, '09:10'), evento(10, T1, '09:20', { tipo: 'trabajo_entregar' })],
      progresos: { 10: prog({ entregados: 1, por_entregar: 2 }) },
    })
    expect(g.visitas[0].estado).toBe('parcial')
    expect(g.visitas[0].detalle).toBe('Entrega registrada (1 de 3)')
    const soloRecogida = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10, accion: 'ENTREGA' })], eventos: [evento(10, T1, '09:10')],
    })[0]
    expect(soloRecogida.visitas[0].estado).toBe('pendiente')
  })

  // ── Revisión funcional adicional de Dot (#380) ───────────────────────────────────────────────────────────
  it('con registro en la última parada pero una anterior pendiente, nunca dice «Ha registrado todas las paradas»', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 1, 2, '9001-02-01', { trabajo_id: 20 })],
      eventos: [evento(20, T1, '10:15')],
      progresos: { 10: prog({ recogidos: 0, previstos: 1 }), 20: prog({ recogidos: 1, previstos: 1 }) },
    })
    expect(g.visitas.map((v) => v.estado)).toEqual(['pendiente', 'completa'])
    expect(g.hechas).toBe(1)
    expect(g.terminado).toBe(false)
    expect(g.posicion).toEqual({ tipo: 'pendiente_anterior', parada: 1 })
    expect(textoPosicion(g.posicion)).not.toBe('Ha registrado todas las paradas')
    expect(textoPosicion(g.posicion)).toBe('Queda sin completar la parada 1')
  })

  it('lo mismo con tres paradas: la del medio pendiente y la última registrada', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 1, 2, '9001-02-01', { trabajo_id: 20 }), parada(3, 1, 3, '9001-03-01', { trabajo_id: 30 })],
      eventos: [evento(10, T1, '09:00'), evento(30, T1, '11:00')],
      progresos: { 10: prog({ recogidos: 1, previstos: 1 }), 20: prog({ recogidos: 0, previstos: 1 }), 30: prog({ recogidos: 1, previstos: 1 }) },
    })
    expect(g.terminado).toBe(false)
    expect(g.posicion).toEqual({ tipo: 'pendiente_anterior', parada: 2 })
  })

  it('dos recogidas del mismo trabajo, primero parcial y luego se completa el total: la primera NO pasa a completa retroactivamente', () => {
    const recoger = (idParada: number, hora: string, cantidades: number[]) => evento(10, T1, hora, {
      datos: { parada_id: idParada, equipos: cantidades.map((c, i) => ({ fila: i + 1, equipo_id: null, cantidad: c })) },
    })
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO'), salida(2, T1)],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 2, 1, '9001-01-01', { trabajo_id: 10 })],
      // Visita 1: 2 unidades (de 3). Después, visita 2: la que falta. El trabajo ya está completo (3 de 3).
      eventos: [recoger(1, '09:10', [2]), recoger(2, '10:20', [1])],
      progresos: { 10: prog({ recogidos: 3, previstos: 3 }) },
    })
    const [v1, v2] = g.visitas
    expect(v1.estado).toBe('parcial')
    expect(v1.hecha).toBe(false)
    expect(v1.detalle).toBe('Recogidas 2 de 3 en esta visita')
    expect(v2.estado).toBe('completa')
    expect(v2.detalle).toBe('Recogida registrada (3 de 3)')
    expect(g.hechas).toBe(1)
    expect(g.parciales).toBe(1)
    expect(g.terminado).toBe(false)
    expect(g.posicion).toEqual({ tipo: 'parcial', parada: 1 })
  })

  it('sin evidencia de unidades por visita, la primera de dos recogidas del mismo trabajo sale «sin detalle», nunca completa', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO'), salida(2, T1)],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 2, 1, '9001-01-01', { trabajo_id: 10 })],
      eventos: [evento(10, T1, '09:10', { datos: { parada_id: 1 } }), evento(10, T1, '10:20', { datos: { parada_id: 2 } })],
      progresos: { 10: prog({ recogidos: 3, previstos: 3 }) },
    })
    expect(g.visitas[0].estado).toBe('sin_detalle')
    expect(g.visitas[0].hecha).toBe(false)
    expect(g.visitas[1].estado).toBe('completa')
  })

  it('una primera recogida que ya cubría todo lo previsto sigue siendo completa por su propia evidencia', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO'), salida(2, T1)],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 2, 1, '9001-01-01', { trabajo_id: 10 })],
      eventos: [evento(10, T1, '09:10', { datos: { parada_id: 1, equipos: [{ fila: 1, equipo_id: null, cantidad: 3 }] } }), evento(10, T1, '10:20', { datos: { parada_id: 2 } })],
      progresos: { 10: prog({ recogidos: 3, previstos: 3 }) },
    })
    expect(g.visitas[0].estado).toBe('completa')
  })

  it('dos entregas del mismo trabajo: la primera no pasa a completa por el acumulado; sin unidades por visita, «sin detalle»', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO'), salida(2, T1)],
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10, accion: 'ENTREGA' }), parada(2, 2, 1, '9001-01-01', { trabajo_id: 10, accion: 'ENTREGA' })],
      eventos: [evento(10, T1, '09:10', { tipo: 'trabajo_entregar', datos: { parada_id: 1 } }), evento(10, T1, '10:20', { tipo: 'trabajo_entregar', datos: { parada_id: 2 } })],
      progresos: { 10: prog({ entregados: 3, por_entregar: 0, en_taller: 0 }) },
    })
    expect(g.visitas[0].estado).toBe('sin_detalle')
    expect(g.visitas[1].estado).toBe('completa')
  })
})

// #383, dictamen de 1746bcd (P1): cancelada por Administración y servicio parcial en el centro.
describe('seguimiento: parada cancelada y servicio parcial en el centro', () => {
  const centro = (id: number, salida_id: number, orden: number, extra: Partial<ParadaSeg> = {}) =>
    parada(id, salida_id, orden, '9001-07-01', { accion: 'MANTENIMIENTO_CENTRO', ...extra })
  const resultado = (trabajo: number, hora: string, res: 'PARCIAL' | 'REALIZADO') =>
    evento(trabajo, T1, hora, { tipo: 'trabajo_registrar_resultado', datos: { trabajo_id: trabajo, resultado: res } })

  it('una parada cancelada que conserva «confirmacion» no cuenta ni deja la ruta abierta', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')], progresos: COMPLETOS,
      paradas: [parada(1, 1, 1, '9001-01-01'), parada(2, 1, 2, '9001-02-01', { cancelada_en: '2026-12-14T08:00:00+01:00' })],
      eventos: [evento(10, T1, '09:10')],
    })
    expect(g.total).toBe(1)
    expect(g.visitas.map((v) => v.id)).toEqual([1])
    expect(g.terminado).toBe(true)
    expect(g.posicion.tipo).toBe('terminada')
    expect(g.avisoSinRegistros).toBeNull()
  })

  it('una cancelada tampoco cuenta como candidata para atribuir una operación sin parada', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')], progresos: { 10: { recogidos: 1, entregados: 0, por_entregar: 0, en_taller: 1, previstos: 1 } },
      paradas: [parada(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), parada(2, 1, 2, '9001-01-01', { trabajo_id: 10, cancelada_en: '2026-12-14T08:00:00+01:00' })],
      eventos: [evento(10, T1, '09:10')],   // sin parada_id: con la cancelada fuera, la única visita posible es la 1
    })
    expect(g.visitas.find((v) => v.id === 1)?.estado).toBe('completa')
    expect(g.terminado).toBe(true)
  })

  it('un mantenimiento en el centro con resultado PARCIAL no cuenta como parada hecha ni cierra la ruta', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [centro(1, 1, 1, { trabajo_id: 10 })],
      eventos: [resultado(10, '09:30', 'PARCIAL')],
    })
    const v = g.visitas[0]
    expect(v.estado).toBe('parcial')
    expect(v.hecha).toBe(false)
    expect(g.hechas).toBe(0)
    expect(g.parciales).toBe(1)
    expect(g.terminado).toBe(false)
    expect(g.posicion).toEqual({ tipo: 'parcial', parada: 1 })
    expect(g.avisoSinRegistros).toBe(120)   // 09:30 → 11:30: sigue el aviso de falta de registros
  })

  it('control positivo: el mismo mantenimiento con resultado REALIZADO sí cuenta como hecho', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [centro(1, 1, 1, { trabajo_id: 10 })],
      eventos: [resultado(10, '09:30', 'REALIZADO')],
    })
    expect(g.visitas[0].estado).toBe('completa')
    expect(g.hechas).toBe(1)
    expect(g.terminado).toBe(true)
  })

  it('si el servicio fue PARCIAL y luego REALIZADO en la misma visita, vale lo último', () => {
    const [g] = resumirSeguimiento(HOY, {
      ahora: AHORA, salidas: [salida(1, T1, 'EN_CURSO')],
      paradas: [centro(1, 1, 1, { trabajo_id: 10 })],
      eventos: [resultado(10, '09:30', 'PARCIAL'), resultado(10, '10:15', 'REALIZADO')],
    })
    expect(g.visitas[0].estado).toBe('completa')
  })
})
