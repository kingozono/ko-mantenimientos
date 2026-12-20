import { describe, expect, it } from 'vitest'
import { codigoDeTipo, nombreTipo } from './tiposTrabajo'

// Un solo fichero de tipos (decisión del 16/12/2026): tiposTrabajo.ts. Estas pruebas sustituyen a las del
// fichero duplicado tipoTrabajo.ts, que se retira.
describe('tipo de trabajo: un solo sitio', () => {
  it('MANTENIMIENTO y REPARACION de la base son MTO y REP; los otros guardan su código; vacío, vacío', () => {
    expect(codigoDeTipo('MANTENIMIENTO')).toBe('MTO')
    expect(codigoDeTipo('REPARACION')).toBe('REP')
    expect(codigoDeTipo('INC')).toBe('INC')
    expect(codigoDeTipo('XYZ')).toBe('XYZ')
    expect(codigoDeTipo(null)).toBe('')
    expect(codigoDeTipo(undefined)).toBe('')
  })
  it('el nombre sale igual desde el valor de la base y desde el código', () => {
    expect(nombreTipo('MANTENIMIENTO')).toBe('Mantenimiento')
    expect(nombreTipo('MTO')).toBe('Mantenimiento')
    expect(nombreTipo('REPARACION')).toBe('Reparación')
    expect(nombreTipo('REP')).toBe('Reparación')
    expect(nombreTipo('INT')).toBe('Trabajo interno')
  })
  it('un tipo desconocido se dice tal cual, y sin tipo se dice «Trabajo» (comportamiento de siempre)', () => {
    expect(nombreTipo('XYZ')).toBe('XYZ')
    expect(nombreTipo(undefined)).toBe('Trabajo')
  })
  it('el catálogo de la base manda sobre el de la app', () => {
    const base = new Map([['MANTENIMIENTO', 'Mantenimiento preventivo']])
    expect(nombreTipo('MANTENIMIENTO', base)).toBe('Mantenimiento preventivo')
  })
})
