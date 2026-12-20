// #541 · Cálculo del día a partir de los fichajes. Horas ficticias.
import { describe, expect, it } from 'vitest'
import { horas, resumenDia, siguientes } from './jornada'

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
