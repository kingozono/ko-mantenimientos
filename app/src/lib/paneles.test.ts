import { describe, expect, it } from 'vitest'
import { desdeCuando } from './paneles'

const base = { situacion: 'TERMINADO' as const, terminado_en: '2026-12-04', situacion_desde: '2026-12-06T10:00:00+01:00', dias_en_situacion: 0 }

describe('desdeCuando', () => {
  it('terminado: cuenta desde la fecha en que se terminó, no desde la última edición', () => {
    expect(desdeCuando(base, '2026-12-06')).toEqual({ dias: 2, fecha: '2026-12-04' })
  })
  it('terminado hoy: 0 días', () => {
    expect(desdeCuando({ ...base, terminado_en: '2026-12-06' }, '2026-12-06')).toEqual({ dias: 0, fecha: '2026-12-06' })
  })
  it('terminado_en con hora: se pasa a la fecha de España', () => {
    expect(desdeCuando({ ...base, terminado_en: '2026-12-03T23:30:00Z' }, '2026-12-06')).toEqual({ dias: 2, fecha: '2026-12-04' })
  })
  it('no terminado: cuenta desde la situación', () => {
    expect(desdeCuando({ ...base, situacion: 'EN_TALLER', terminado_en: null, situacion_desde: '2026-12-05T09:00:00+01:00' }, '2026-12-06')).toEqual({ dias: 1, fecha: '2026-12-05' })
  })
  it('sin fechas: usa los días de la vista, sin fecha', () => {
    expect(desdeCuando({ situacion: 'RECOGIDO', terminado_en: null, situacion_desde: null, dias_en_situacion: 3 }, '2026-12-06')).toEqual({ dias: 3, fecha: '' })
    expect(desdeCuando({ situacion: 'RECOGIDO', terminado_en: null, situacion_desde: null, dias_en_situacion: null }, '2026-12-06')).toBeNull()
  })
})
