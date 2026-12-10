import { describe, expect, it } from 'vitest'
import { enlaceMapas, enlaceTelefono, hoyEnEspana, lineaDireccion, trabajoDeParada } from './ruta'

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

describe('trabajoDeParada (#236)', () => {
  const t = (id: number) => ({ id, tipo: 'MANTENIMIENTO' as const })
  it('enlazado y abierto → ese; enlazado y no abierto/visible → no válido', () => {
    expect(trabajoDeParada({ trabajo_id: 5, trabajos: [t(5), t(6)] })).toEqual({ tipo: 'uno', id: 5 })
    expect(trabajoDeParada({ trabajo_id: 5, trabajos: [t(6)] })).toEqual({ tipo: 'enlazado_no_valido' })
  })
  it('sin enlazar: uno → ese; ninguno → ninguno; varios → varios (no elige)', () => {
    expect(trabajoDeParada({ trabajo_id: null, trabajos: [t(6)] })).toEqual({ tipo: 'uno', id: 6 })
    expect(trabajoDeParada({ trabajo_id: null, trabajos: [] })).toEqual({ tipo: 'ninguno' })
    expect(trabajoDeParada({ trabajo_id: null, trabajos: [t(6), t(7)] })).toEqual({ tipo: 'varios', trabajos: [t(6), t(7)] })
  })
  it('copia antigua sin la lista: solo el enlazado; sin enlazar, pide actualizar con cobertura', () => {
    expect(trabajoDeParada({ trabajo_id: 5 })).toEqual({ tipo: 'uno', id: 5 })
    expect(trabajoDeParada({ trabajo_id: null })).toEqual({ tipo: 'sin_datos' })
  })
})

describe('progresoParada (#283, opción B)', () => {
  it('recogida y entrega, con y sin total; nada si no hay nada registrado o no hay datos', async () => {
    const { progresoParada } = await import('./ruta')
    const t = { id: 1, tipo: 'MANTENIMIENTO' as const }
    expect(progresoParada('RECOGIDA', { ...t, total: 3, recogidos: 2, entregados: 0 })).toEqual({ texto: 'Recogida registrada (2 de 3)', completa: false })
    expect(progresoParada('RECOGIDA', { ...t, total: 2, recogidos: 2, entregados: 0 })).toEqual({ texto: 'Recogida registrada (2 de 2)', completa: true })
    expect(progresoParada('ENTREGA', { ...t, total: 3, recogidos: 3, entregados: 1 })).toEqual({ texto: 'Entrega registrada (1 de 3)', completa: false })
    expect(progresoParada('RECOGIDA', { ...t, total: null, recogidos: 1, entregados: 0 })).toEqual({ texto: 'Recogida registrada (1)', completa: false })
    expect(progresoParada('RECOGIDA', { ...t, total: 3, recogidos: 0, entregados: 0 })).toBeNull()
    expect(progresoParada('RECOGIDA', t)).toBeNull()
    expect(progresoParada('MANTENIMIENTO_CENTRO', { ...t, total: 3, recogidos: 3, entregados: 3 })).toBeNull()
  })
})
