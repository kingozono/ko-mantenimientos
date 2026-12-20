// #541 · Cálculo del día a partir de los fichajes. Horas ficticias.
import { describe, expect, it } from 'vitest'
import { horas, madridAISO, resumenDia, siguientes } from './jornada'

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
