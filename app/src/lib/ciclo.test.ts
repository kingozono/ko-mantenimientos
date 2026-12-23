// Ciclo anclado (21/12/2026): textos y margen. Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import { diaMes, diasEntre, faltaCiclo, fueraDelMargen, textoEstado } from './ciclo'

describe('textoEstado', () => {
  it('un vencido con visita: «VENCIDO · visita dd/mm»', () =>
    expect(textoEstado({ estado: 'VENCIDO', fecha_visita: '2027-01-20' })).toBe('VENCIDO · visita 20/01'))
  it('sin visita, el estado tal cual', () => expect(textoEstado({ estado: 'VENCIDO', fecha_visita: null })).toBe('VENCIDO'))
  it('un PROGRAMADO no repite la visita', () => expect(textoEstado({ estado: 'PROGRAMADO', fecha_visita: '2027-01-20' })).toBe('PROGRAMADO'))
  it('ciclo por decidir se añade', () =>
    expect(textoEstado({ estado: 'VENCIDO', ciclo_por_decidir: true })).toBe('VENCIDO · ciclo por decidir'))
  it('sin datos del ciclo (base antigua), el de siempre', () => expect(textoEstado({ estado: 'PROGRAMADO' })).toBe('PROGRAMADO'))
})

describe('margen', () => {
  it('días entre fechas', () => { expect(diasEntre('2027-06-15', '2027-03-27')).toBe(-80); expect(diasEntre('2027-02-28', '2027-03-01')).toBe(1) })
  it('a 90 días está dentro; a 91, fuera (antes o después)', () => {
    expect(fueraDelMargen('2027-06-15', 90, '2027-09-13')).toBe(false)
    expect(fueraDelMargen('2027-06-15', 90, '2027-09-14')).toBe(true)
    expect(fueraDelMargen('2027-06-15', 90, '2027-03-17')).toBe(false)
    expect(fueraDelMargen('2027-06-15', 90, '2027-03-16')).toBe(true)
  })
  it('sin margen o sin vencimiento no se puede decir', () => {
    expect(fueraDelMargen('2027-06-15', null, '2028-01-01')).toBe(false)
    expect(fueraDelMargen(null, 90, '2028-01-01')).toBe(false)
  })
  it('dd/mm', () => expect(diaMes('2027-01-05')).toBe('05/01'))
  it('reconoce la base sin el ciclo', () => {
    expect(faltaCiclo({ code: 'PGRST205', message: 'Could not find the table public.v_vencimientos_ciclo' })).toBe(true)
    expect(faltaCiclo({ code: 'PGRST202', message: 'Could not find the function public.fn_plan_ciclo_decidir' })).toBe(true)
    expect(faltaCiclo({ code: '42501', message: 'permission denied' })).toBe(false)
    expect(faltaCiclo(null)).toBe(false)
  })
})
