// #541 · Cálculo del día a partir de los fichajes. Horas ficticias.
import { describe, expect, it } from 'vitest'
import { horas, leerFichajes, madridAISO, resumenDia, siguientes } from './jornada'

const h = (hm: string) => `2026-12-21T${hm}:00Z`
describe('#541 · resumen del día', () => {
  it('entrada, pausa, fin de pausa y salida: cuenta solo el tiempo trabajado', () => {
    const r = resumenDia([{ tipo: 'ENTRADA', hora: h('07:00') }, { tipo: 'PAUSA', hora: h('11:00') }, { tipo: 'FIN_PAUSA', hora: h('11:30') }, { tipo: 'SALIDA', hora: h('15:00') }])
    expect(r).toEqual({ situacion: 'terminada', minutos: 450, incompleto: false })
    expect(horas(r.minutos)).toBe('7 h 30 min')
  })
  it('hoy, trabajando: cuenta hasta ahora', () => {
    expect(resumenDia([{ tipo: 'ENTRADA', hora: h('07:00') }], new Date(h('09:15')))).toEqual({ situacion: 'trabajando', minutos: 135, incompleto: false })
  })
  it('un día pasado sin salida queda para revisar, no se inventa la salida', () => {
    expect(resumenDia([{ tipo: 'ENTRADA', hora: h('07:00') }])).toEqual({ situacion: 'trabajando', minutos: 0, incompleto: true })
  })
  it('dos entradas seguidas se señalan', () => {
    expect(resumenDia([{ tipo: 'ENTRADA', hora: h('07:00') }, { tipo: 'ENTRADA', hora: h('08:00') }, { tipo: 'SALIDA', hora: h('09:00') }]).incompleto).toBe(true)
  })
  it('los botones que tocan', () => {
    expect(siguientes('sin_empezar')).toEqual(['ENTRADA'])
    expect(siguientes('trabajando')).toEqual(['PAUSA', 'SALIDA'])
    expect(siguientes('en_pausa')).toEqual(['FIN_PAUSA', 'SALIDA'])
    expect(siguientes('terminada')).toEqual(['ENTRADA'])
  })
})

describe('#541 · hora de Madrid en las correcciones (P1 del dictamen), sea cual sea la zona del dispositivo', () => {
  it('invierno (+1) y verano (+2)', () => {
    expect(madridAISO('2026-12-21', '08:00')).toBe('2026-12-21T07:00:00.000Z')
    expect(madridAISO('2026-07-15', '08:00')).toBe('2026-07-15T06:00:00.000Z')
  })
  it('el día que se adelanta el reloj, las 02:30 no existen', () => {
    expect(madridAISO('2026-03-29', '02:30')).toBeNull()
    expect(madridAISO('2026-03-29', '03:30')).toBe('2026-03-29T01:30:00.000Z')
  })
  it('el día que se atrasa, las 02:30 se toman la primera vez (aún en verano)', () => {
    expect(madridAISO('2026-10-25', '02:30')).toBe('2026-10-25T00:30:00.000Z')
  })
  it('formato no válido', () => { expect(madridAISO('21/12/2026', '8:00')).toBeNull() })
})

describe('leerFichajes · P1-1 del dictamen del 20/12: lee todas las páginas', () => {
  it('con más de 1000 fichajes (varias personas) los devuelve todos, en orden estable por hora e id', async () => {
    // Servidor de mentira con el tope de la API: sin «range», devolvería solo 1000 filas.
    const filas = Array.from({ length: 2345 }, (_, i) => ({ id: 2345 - i, usuario_id: `persona-${i % 3}`, tipo: 'ENTRADA',
      hora: `2026-12-${String(1 + (i % 28)).padStart(2, '0')}T08:00:00Z`, fecha: '2026-12-01', origen: 'APP', corregido: false }))
    const rangos: [number, number][] = []
    const ordenes: string[] = []
    const from = () => {
      let r: [number, number] | null = null
      const q = {
        select: () => q, gte: () => q, lte: () => q, eq: () => q,
        order: (c: string) => { ordenes.push(c); return q },
        range: (d: number, h: number) => { r = [d, h]; rangos.push(r); return q },
        then: (ok: (x: unknown) => unknown) => {
          const todas = [...filas].sort((a, b) => a.hora < b.hora ? -1 : a.hora > b.hora ? 1 : a.id - b.id)
          const trozo = r ? todas.slice(r[0], r[1] + 1) : todas
          return Promise.resolve(ok({ data: trozo.slice(0, 1000), error: null }))
        },
      }
      return q
    }
    const f = await leerFichajes({ from } as never, '2026-12-01', '2026-12-31')
    expect(f).toHaveLength(2345)
    expect(new Set(f.map((x) => x.id)).size).toBe(2345)
    expect(rangos).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
    expect(ordenes.slice(0, 2)).toEqual(['hora', 'id'])
  })
})
