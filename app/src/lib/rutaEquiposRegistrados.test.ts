// 21/12: en la ruta mandan los equipos REGISTRADOS del plan; el texto previsto del Excel solo si no hay ninguno. Datos ficticios.
import { describe, expect, it } from 'vitest'
import { clienteFalso } from '../pruebas/clienteFalso'
import { leerEquiposRegistrados, textoEquiposRegistrados } from './ruta'

describe('Ruta · equipos registrados del plan', () => {
  it('un equipo: modelo y número de serie', () => {
    expect(textoEquiposRegistrados([{ modelo: 'Modelo ficticio A', serie: '901' }])).toBe('1× Modelo ficticio A nº 901')
    expect(textoEquiposRegistrados([{ modelo: 'Modelo ficticio A', serie: null }])).toBe('1× Modelo ficticio A')
  })
  it('varios: agrupados por modelo, con sus números de serie ordenados', () => {
    expect(textoEquiposRegistrados([
      { modelo: 'Modelo ficticio B', serie: '10' }, { modelo: 'Modelo ficticio A', serie: '2' },
      { modelo: 'Modelo ficticio B', serie: '9' }, { modelo: 'Modelo ficticio B', serie: null },
    ])).toBe('1× Modelo ficticio A nº 2 · 3× Modelo ficticio B (nº 9, nº 10)')
  })
  it('lee plan_equipos vigentes; ignora los equipos dados de baja; si falla, mapa vacío (texto previsto)', async () => {
    const f = clienteFalso({ tablas: { plan_equipos: [
      { plan_id: '9001-01-01', equipo_id: 1, baja_en: null, equipos: { modelo: 'Modelo ficticio A', numero_serie: '901', activo: true } },
      { plan_id: '9001-01-01', equipo_id: 2, baja_en: '2026-12-01', equipos: { modelo: 'Modelo ficticio Z', numero_serie: '1', activo: true } },
      { plan_id: '9001-02-01', equipo_id: 3, baja_en: null, equipos: { modelo: 'Modelo ficticio C', numero_serie: '5', activo: false } },
    ] } })
    const m = await leerEquiposRegistrados(f.cliente, ['9001-01-01', '9001-02-01'])
    expect(m.get('9001-01-01')).toBe('1× Modelo ficticio A nº 901')
    expect(m.has('9001-02-01')).toBe(false)
    const roto = clienteFalso({ tablas: { plan_equipos: [] }, errorTabla: 'fallo ficticio' })
    expect((await leerEquiposRegistrados(roto.cliente, ['9001-01-01'])).size).toBe(0)
  })
})
