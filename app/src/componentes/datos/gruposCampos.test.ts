// Ningún campo de Datos desaparece al agruparlos (alta, edición y consulta de cada tabla).
import { describe, expect, it } from 'vitest'
import { DEF, TABLAS_DATOS, camposDe, type Campo } from '../../lib/datosMaestros'
import { gruposCampos } from './gruposCampos'

const nombres = (cs: Campo[]) => cs.map((c) => c.nombre).sort()

describe('gruposCampos', () => {
  it.each(TABLAS_DATOS)('%s: están todos los campos, una vez cada uno, y con grupo propio', (tabla) => {
    for (const campos of [camposDe(tabla, false), camposDe(tabla, true), DEF[tabla].campos.filter((c) => c.tipo !== 'referencia')]) {
      const g = gruposCampos(tabla, campos)
      expect(nombres(g.flatMap((x) => x.campos))).toEqual(nombres(campos))
      expect(g.map((x) => x.titulo)).not.toContain('Otros datos')
      expect(g.every((x) => x.campos.length > 0)).toBe(true)
    }
  })
  it('un campo nuevo que nadie ha colocado sale en «Otros datos», antes de «Estado»', () => {
    const nuevo: Campo = { nombre: 'campo_nuevo', etiqueta: 'Campo nuevo', tipo: 'texto' }
    const g = gruposCampos('centros', [...camposDe('centros', false), nuevo])
    expect(g.slice(-2).map((x) => x.titulo)).toEqual(['Otros datos', 'Estado'])
    expect(g.at(-2)!.campos).toEqual([nuevo])
  })
})
