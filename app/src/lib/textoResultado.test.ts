import { describe, expect, it } from 'vitest'
import { textoResultado } from './entrega'

describe('texto de «Resultado del trabajo» (#246)', () => {
  const t = { tipo: 'MANTENIMIENTO' as const, pendientes: 0, fecha_ultimo_terminado: '2026-12-04' }
  it('completo: realizado y renueva desde el último terminado', () => {
    expect(textoResultado(t, true)).toEqual({ boton: 'Registrar mantenimiento realizado',
      linea: 'Renueva el vencimiento del plan desde el día en que se terminó el último equipo (04/12/2026).' })
    expect(textoResultado({ ...t, fecha_ultimo_terminado: null }, true).linea).toBe('Renueva el vencimiento del plan desde el día en que se terminó el último equipo.')
  })
  it('parcial: no renueva y dice cuántos faltan', () => {
    expect(textoResultado({ ...t, pendientes: 2 }, false)).toEqual({ boton: 'Anotar servicio parcial', linea: 'No renueva el vencimiento del plan: faltan 2 por terminar.' })
    expect(textoResultado({ ...t, pendientes: 1 }, false).linea).toBe('No renueva el vencimiento del plan: falta 1 por terminar.')
  })
  it('reparación: realizado sin tocar el vencimiento; sin decidir aún, el texto neutro', () => {
    expect(textoResultado({ ...t, tipo: 'REPARACION' }, true)).toEqual({ boton: 'Registrar reparación realizada', linea: 'Es una reparación: no cambia el vencimiento del plan.' })
    expect(textoResultado({ ...t, tipo: 'ALQ' }, true).boton).toBe('Registrar trabajo realizado')
    expect(textoResultado(t, null)).toEqual({ boton: 'Registrar el resultado del servicio', linea: 'Indica si está completo.' })
  })
})
