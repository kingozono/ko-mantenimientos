// Dónde están los equipos de un trabajo (datos ficticios).
import { describe, expect, it } from 'vitest'
import { lineasDondeEstan, porDarEntrada, resumirEquipos } from './trabajoEquipos'

describe('equipos de un trabajo', () => {
  const e = resumirEquipos([{ cantidad: 2, situacion: 'EN_CLIENTE' }, { cantidad: 1, situacion: 'RECOGIDO' }, { cantidad: 3, situacion: 'EN_TALLER' },
    { cantidad: null, situacion: 'TERMINADO' }, { cantidad: 1, situacion: 'RARA' }])
  it('suma por situación (cantidad vacía = 1) e ignora situaciones desconocidas', () => {
    expect(e).toEqual({ enCliente: 2, recogidos: 1, enTaller: 3, aMedias: 0, terminados: 1, entregados: 0, total: 7 })
  })
  it('por dar entrada: solo en un trabajo de taller, en el cliente o recogidos', () => {
    expect(porDarEntrada(e, 'TALLER')).toBe(3)
    expect(porDarEntrada(e, 'CENTRO')).toBe(0)
  })
  it('una línea por situación, en el orden del proceso', () => {
    expect(lineasDondeEstan(e)).toEqual(['2 en el cliente', '1 recogido, de camino al taller', '3 en el taller', '1 terminado, por entregar'])
  })
})
