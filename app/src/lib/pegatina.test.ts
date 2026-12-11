// Pegatina del taller (#282), con datos ficticios.
import { describe, expect, it } from 'vitest'
import { esPegatina, serieAEnviar, textoSerie } from './pegatina'

describe('pegatina del taller (#282)', () => {
  it('con la casilla: KO- y 5 cifras; acepta que se escriba con KO o con espacios', () => {
    expect(serieAEnviar('00001', true)).toEqual({ valor: 'KO-00001' })
    expect(serieAEnviar(' ko-00012 ', true)).toEqual({ valor: 'KO-00012' })
    expect(serieAEnviar('KO00123', true)).toEqual({ valor: 'KO-00123' })
    expect(serieAEnviar('1', true)).toEqual({ error: 'La pegatina del taller tiene 5 cifras, por ejemplo 00001.' })
    expect(serieAEnviar('000012', true)).toHaveProperty('error')
    expect(serieAEnviar('A0001', true)).toHaveProperty('error')
  })
  it('sin la casilla: lo escrito tal cual (un número de fábrica de 5 cifras no es pegatina)', () => {
    expect(serieAEnviar(' 00001 ', false)).toEqual({ valor: '00001' })
    expect(esPegatina('00001')).toBe(false)
    expect(esPegatina('KO-00001')).toBe(true)
    expect(textoSerie('KO-00001')).toBe('pegatina 00001')
    expect(textoSerie('A-123')).toBe('A-123')
  })
})
