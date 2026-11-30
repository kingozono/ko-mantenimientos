import { describe, expect, it } from 'vitest'
import { enlaceMapas, enlaceTelefono, hoyEnEspana, lineaDireccion } from './ruta'

describe('ruta', () => {
  it('hoy en España aunque en UTC aún sea ayer', () => {
    expect(hoyEnEspana(new Date('2026-12-01T23:30:00Z'))).toBe('2026-12-02')
    expect(hoyEnEspana(new Date('2026-07-01T22:30:00Z'))).toBe('2026-07-02')   // horario de verano
  })
  it('dirección en una línea', () => {
    expect(lineaDireccion({ direccion: 'Calle Ficticia 1', codigo_postal: '00001', poblacion: 'Municipio ficticio', provincia: 'Bizkaia' }))
      .toBe('Calle Ficticia 1, 00001 Municipio ficticio, Bizkaia')
    expect(lineaDireccion({ direccion: null, codigo_postal: null, poblacion: 'Bizkaia', provincia: 'Bizkaia' })).toBe('Bizkaia')
  })
  it('enlace de Google Maps: URL pública, sin clave de API y solo con la dirección', () => {
    const url = enlaceMapas('Calle Ficticia 1, 00001 Municipio ñ')!
    expect(url).toBe('https://www.google.com/maps/dir/?api=1&destination=Calle%20Ficticia%201%2C%2000001%20Municipio%20%C3%B1')
    expect(url).not.toMatch(/key=/)
    expect(enlaceMapas('  ')).toBeNull()
  })
  it('enlace de teléfono', () => {
    expect(enlaceTelefono('000 000 001')).toBe('tel:000000001')
    expect(enlaceTelefono(null)).toBeNull()
    expect(enlaceTelefono('—')).toBeNull()
  })
})
