// Número del centro siguiente (#278), con datos ficticios.
import { describe, expect, it } from 'vitest'
import { siguienteNumeroCentro } from './datosMaestros'

describe('siguienteNumeroCentro (#278)', () => {
  it('el mayor + 1 con 2 cifras, 01 sin centros, cuenta todos y no pasa de 99', () => {
    expect(siguienteNumeroCentro([])).toBe('01')
    expect(siguienteNumeroCentro(['01', '02', '03'])).toBe('04')
    expect(siguienteNumeroCentro(['01', '07', '03'])).toBe('08')     // con un hueco: el mayor manda, no se rellena
    expect(siguienteNumeroCentro(['09'])).toBe('10')
    expect(siguienteNumeroCentro(['98'])).toBe('99')
    expect(siguienteNumeroCentro(['99'])).toBeNull()
    expect(siguienteNumeroCentro(['', null, 'xx', '05'])).toBe('06')
  })
})

describe('número de serie en Datos maestros (#282)', () => {
  it('si empieza por KO tiene que ser la pegatina KO- y 5 cifras; un número de fábrica vale tal cual', async () => {
    const { DEF } = await import('./datosMaestros')
    const campo = DEF.equipos.campos.find((c) => c.nombre === 'numero_serie')!
    const vale = (t: string) => campo.patron!.re.test(t)
    expect(vale('KO-00001')).toBe(true)
    expect(vale('A-123')).toBe(true)
    expect(vale('00001')).toBe(true)
    expect(vale('So-99')).toBe(true)
    expect(vale('KO-1')).toBe(false)
    expect(vale('ko00001')).toBe(false)
  })
})
