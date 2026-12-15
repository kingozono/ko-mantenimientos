import { describe, expect, it } from 'vitest'
import { codigoDeTipo, nombreDeTipo } from './tipoTrabajo'

describe('tipo de trabajo en el móvil', () => {
  it('MANTENIMIENTO y REPARACION de la base son MTO y REP; los otros guardan su código', () => {
    expect(codigoDeTipo('MANTENIMIENTO')).toBe('MTO')
    expect(codigoDeTipo('REPARACION')).toBe('REP')
    expect(codigoDeTipo('INC')).toBe('INC')
    expect(codigoDeTipo(null)).toBe('')
  })
  it('nombre del catálogo; si no se conoce, el código tal cual; vacío, vacío', () => {
    expect(nombreDeTipo('MANTENIMIENTO')).toBe('Mantenimiento')
    expect(nombreDeTipo('REPARACION')).toBe('Reparación')
    expect(nombreDeTipo('INT')).toBe('Trabajo interno')
    expect(nombreDeTipo('XYZ')).toBe('XYZ')
    expect(nombreDeTipo(undefined)).toBe('')
  })
})
