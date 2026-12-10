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
