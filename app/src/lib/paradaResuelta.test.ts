// 22/12: qué se ve en una parada que ya no hay que hacer (lógica pura). Datos ficticios (cliente 9001).
import { describe, expect, it } from 'vitest'
import { resolucionParada, textoErrorQuitar, textoResolucion } from './paradaResuelta'
import type { Parada } from './ruta'
import { resolucionSeguimiento, resumirSeguimiento, type ParadaSeg } from './seguimientoRuta'

const TEC = '00000000-0000-4000-8000-000000000001'
const OFI = '00000000-0000-4000-8000-0000000000f1'
const base = (extra: Partial<Parada> = {}): Parada => ({
  id: 1, salida_id: 1, orden: 1, plan_id: '9001-01-01', trabajo_id: 7, accion: 'ENTREGA', confirmacion: 'PENDIENTE',
  cita_hora: null, notas: null, cliente: 'Cliente ficticio', centro: 'Centro ficticio', direccion: '', telefono: null,
  telefono_movil: null, contacto: null, equipos: null, trabajos: [], ...extra,
})
const cerrado = (progreso = { recogidos: 2, entregados: 2, por_entregar: 0, previstos: 2 }, extra = {}) =>
  ({ id: 7, estado: 'CERRADO', tecnico_id: TEC, cerrado_en: '2026-12-22T09:17:00Z', anulado_en: null, progreso, ...extra })

describe('resolucionParada', () => {
  it('base HECHA por la oficina → hecha por oficina con su hora', () => {
    const r = resolucionParada(base({ resuelta_como: 'HECHA', resuelta_por: OFI, resuelta_en: '2026-12-22T09:15:00Z' }), TEC)
    expect(r).toMatchObject({ tipo: 'hecha', porOficina: true })
    expect(textoResolucion(r!)).toBe('✓ Entregado · registrado por oficina 10:15')
  })
  it('base HECHA por el técnico con su trabajo abierto → como siempre', () => {
    expect(resolucionParada(base({ resuelta_como: 'HECHA', resuelta_por: TEC, resuelta_en: 'x', trabajos: [{ id: 7, tipo: 'MANTENIMIENTO' }] }), TEC)).toBeNull()
  })
  it('base NO_HACE_FALTA → quitada, con «se anuló» si el motivo lo dice', () => {
    const r = resolucionParada(base({ resuelta_como: 'NO_HACE_FALTA', cancelada_en: 'x', cancelada_motivo: 'Ya no hace falta: el trabajo T-00007 se anuló' }), TEC)
    expect(r).toEqual({ tipo: 'no_hace_falta', trabajoId: 7, como: 'anuló', quitada: true })
    expect(textoResolucion(r!)).toBe('Ya no hace falta esta parada: el trabajo T-00007 se anuló')
  })
  it('sin la migración: trabajo cerrado con la entrega hecha por otro → hecha por oficina a la hora de la entrega', () => {
    const r = resolucionParada(base({ trabajo_enlazado: cerrado({ recogidos: 2, entregados: 2, por_entregar: 0, previstos: 2, entregado_en: '2026-12-22T09:15:00Z', entregado_por_otro: true } as never) }), TEC)
    expect(textoResolucion(r!)).toBe('✓ Entregado · registrado por oficina 10:15')
  })
  it('sin la migración: trabajo cerrado con la entrega hecha por el propio técnico → «✓ Entregado» sin «oficina»', () => {
    const r = resolucionParada(base({ trabajo_enlazado: cerrado({ recogidos: 2, entregados: 2, por_entregar: 0, previstos: 2, entregado_en: '2026-12-22T09:00:00Z', entregado_por_otro: false } as never) }), TEC)
    expect(textoResolucion(r!)).toBe('✓ Entregado 10:00')
  })
  it('sin la migración: trabajo cerrado sin entregar → ya no hace falta (no quitada)', () => {
    expect(resolucionParada(base({ trabajo_enlazado: cerrado({ recogidos: 0, entregados: 0, por_entregar: 0, previstos: 2 }) }), TEC))
      .toEqual({ tipo: 'no_hace_falta', trabajoId: 7, como: 'cerró', quitada: false })
  })
  it('sin la migración: mantenimiento en el centro con el trabajo cerrado → «✓ Hecho · trabajo cerrado»', () => {
    const r = resolucionParada(base({ accion: 'MANTENIMIENTO_CENTRO', trabajo_enlazado: cerrado() }), TEC)
    expect(textoResolucion(r!)).toBe('✓ Hecho · trabajo cerrado 10:17')
  })
  it('trabajo que no se puede leer → de otro técnico; abierto y asignado a otro → también', () => {
    expect(resolucionParada(base({ trabajo_enlazado: null }), TEC)).toEqual({ tipo: 'otro_tecnico', trabajoId: 7 })
    expect(resolucionParada(base({ trabajo_enlazado: { ...cerrado(), estado: 'ABIERTO', tecnico_id: OFI } }), TEC)?.tipo).toBe('otro_tecnico')
    expect(textoResolucion({ tipo: 'otro_tecnico', trabajoId: 7 })).toBe('Este trabajo está asignado a otro técnico')
  })
  it('sin saber nada del trabajo enlazado (copia antigua), aplazada o cancelada por la oficina → como siempre', () => {
    expect(resolucionParada(base(), TEC)).toBeNull()
    expect(resolucionParada(base({ confirmacion: 'APLAZADA', trabajo_enlazado: null }), TEC)).toBeNull()
    expect(resolucionParada(base({ cancelada_en: 'x', trabajo_enlazado: null }), TEC)).toBeNull()
  })
  it('trabajo abierto con la entrega completa registrada por otro → hecha; a medias o por el técnico → como siempre', () => {
    const t = (pr: object) => base({ trabajos: [{ id: 7, tipo: 'MANTENIMIENTO', progreso: { recogidos: 2, entregados: 2, por_entregar: 0, previstos: 2, ...pr } }] })
    expect(resolucionParada(t({ entregado_por_otro: true, entregado_en: '2026-12-22T09:15:00Z' }), TEC)?.tipo).toBe('hecha')
    expect(resolucionParada(t({ entregado_por_otro: true, entregados: 1, por_entregar: 1 }), TEC)).toBeNull()
    expect(resolucionParada(t({ entregado_por_otro: false }), TEC)).toBeNull()
  })
  it('errores de «Quitar de mi ruta»', () => {
    expect(textoErrorQuitar({ code: 'PGRST202', message: 'x' })).toBe('Todavía no se puede quitar desde el móvil: avisa a la oficina.')
    expect(textoErrorQuitar({ message: 'El trabajo de esta parada sigue abierto: avisa a la oficina' }))
      .toBe('No se ha podido quitar: El trabajo de esta parada sigue abierto: avisa a la oficina')
  })
})

describe('seguimiento del PC: paradas resueltas', () => {
  const HOY = '2026-12-22'
  const p = (id: number, extra: Partial<ParadaSeg> = {}): ParadaSeg => ({
    id, salida_id: 1, orden: id, plan_id: `9001-0${id}-01`, trabajo_id: id * 10, accion: 'ENTREGA', confirmacion: 'PENDIENTE',
    cita_hora: null, parada_origen_id: null, etiqueta: `Centro ficticio ${id}`, ...extra,
  })
  const salidas = [{ id: 1, fecha: HOY, estado: 'CONFIRMADA', tecnico_id: TEC }]
  it('con la migración: HECHA cuenta como hecha y NO_HACE_FALTA (cancelada) no cuenta', () => {
    const [g] = resumirSeguimiento(HOY, { salidas, eventos: [], paradas: [
      p(1, { resuelta_como: 'HECHA' }), p(2, { resuelta_como: 'NO_HACE_FALTA', cancelada_en: 'x' }), p(3, { resuelta_como: null }), p(4, { resuelta_como: null })] })
    expect([g.hechas, g.total]).toEqual([1, 3])
    expect(g.visitas[0]).toMatchObject({ hecha: true, detalle: 'Hecha · registrada desde la oficina' })
  })
  it('sin la migración: el caso del 22/12 (entregado y cerrado por la oficina) cuenta como hecho, el cerrado sin entregar no cuenta', () => {
    const progresos = { 10: { recogidos: 2, entregados: 2, por_entregar: 0, previstos: 2 }, 20: { recogidos: 0, entregados: 0, por_entregar: 0, previstos: 2 },
      30: { recogidos: 2, entregados: 2, por_entregar: 0, previstos: 2 }, 40: { recogidos: 1, entregados: 0, por_entregar: 1, previstos: 1 } }
    const [g] = resumirSeguimiento(HOY, { salidas, eventos: [], progresos, paradas: [
      p(1, { trabajo_estado: 'CERRADO' }), p(2, { trabajo_estado: 'CERRADO' }), p(3, { trabajo_estado: 'ABIERTO' }), p(4, { trabajo_estado: 'ABIERTO' })] })
    expect([g.hechas, g.total]).toEqual([2, 3])
    expect(resolucionSeguimiento(p(2, { trabajo_estado: 'ANULADO' }), progresos[20])).toBe('NO_HACE_FALTA')
  })
})
