import { describe, expect, it } from 'vitest'
import { faltaCanceladaEn, enlaceMapas, enlaceTelefono, enlaceVerMapa, estadoRegistroParada, hoyEnEspana, lineaDireccion, textoRegistroParada, trabajoDeParada } from './ruta'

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
  it('enlace de «Ver mapa»: solo la dirección, codificada; sin dirección, nada', () => {
    expect(enlaceVerMapa('Calle Ficticia 1, 00001 Municipio ñ')).toBe('https://www.google.com/maps/search/?api=1&query=Calle%20Ficticia%201%2C%2000001%20Municipio%20%C3%B1')
    expect(enlaceVerMapa(' ')).toBeNull()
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

describe('estadoRegistroParada (#283)', () => {
  const pr = (recogidos: number, entregados: number, por_entregar: number, previstos: number | null) => ({ recogidos, entregados, por_entregar, previstos })
  it('nada, anotada sin enviar, a medias, completa y sin cantidad prevista', () => {
    expect(estadoRegistroParada('RECOGIDA', undefined, false)).toEqual({ tipo: 'nada' })
    expect(estadoRegistroParada('RECOGIDA', pr(0, 0, 0, 3), true)).toEqual({ tipo: 'anotada' })
    expect(estadoRegistroParada('RECOGIDA', pr(2, 0, 0, 3), false)).toEqual({ tipo: 'registrada', hechos: 2, de: 3, completa: false, pendiente: false })
    expect(estadoRegistroParada('RECOGIDA', pr(4, 0, 0, 3), false)).toEqual({ tipo: 'registrada', hechos: 4, de: 4, completa: true, pendiente: false })
    expect(estadoRegistroParada('RECOGIDA', pr(2, 0, 0, null), false)).toEqual({ tipo: 'registrada', hechos: 2, de: null, completa: false, pendiente: false })
    expect(estadoRegistroParada('ENTREGA', pr(3, 1, 2, 3), false)).toEqual({ tipo: 'registrada', hechos: 1, de: 3, completa: false, pendiente: false })
    expect(estadoRegistroParada('ENTREGA', pr(3, 3, 0, 3), false)).toEqual({ tipo: 'registrada', hechos: 3, de: 3, completa: true, pendiente: false })
  })
  it('textos', () => {
    expect(textoRegistroParada('RECOGIDA', { tipo: 'registrada', hechos: 2, de: 3, completa: false, pendiente: false })).toBe('Recogida registrada (2 de 3)')
    expect(textoRegistroParada('RECOGIDA', { tipo: 'registrada', hechos: 1, de: null, completa: false, pendiente: false })).toBe('Recogida registrada (1 equipo)')
    expect(textoRegistroParada('ENTREGA', { tipo: 'anotada' })).toBe('Entrega anotada · pendiente de enviar')
  })
})

describe('estadoRegistroParada: solo queda trabajo en el taller (#362, P1-05)', () => {
  it('1 entregado y 1 a medias: no ofrece «Registrar más» en la entrega, manda al taller', () => {
    const e = estadoRegistroParada('ENTREGA', { recogidos: 2, entregados: 1, por_entregar: 0, en_taller: 1, previstos: 2 }, false)
    expect(e).toEqual({ tipo: 'registrada', hechos: 1, de: 2, completa: false, pendiente: false, soloTaller: true })
    // Con algo terminado sí hay qué entregar.
    expect(estadoRegistroParada('ENTREGA', { recogidos: 3, entregados: 1, por_entregar: 1, en_taller: 1, previstos: 3 }, false))
      .toEqual({ tipo: 'registrada', hechos: 1, de: 3, completa: false, pendiente: false })
  })
})

describe('estadoRegistroParada: entrega pendiente con solo trabajo en el taller (#362, dictamen R13)', () => {
  it('con una entrega en camino y nada terminado: soloTaller y pendiente (sin «Registrar más»)', () => {
    expect(estadoRegistroParada('ENTREGA', { recogidos: 2, entregados: 1, por_entregar: 0, en_taller: 1, previstos: 2 }, true))
      .toEqual({ tipo: 'registrada', hechos: 1, de: 2, completa: false, pendiente: true, soloTaller: true })
  })
  it('sin entregados y solo a medias: «taller», con o sin anotación en camino', () => {
    expect(estadoRegistroParada('ENTREGA', { recogidos: 2, entregados: 0, por_entregar: 0, en_taller: 2, previstos: 2 }, false)).toEqual({ tipo: 'taller', pendiente: false })
    expect(estadoRegistroParada('ENTREGA', { recogidos: 2, entregados: 0, por_entregar: 0, en_taller: 2, previstos: 2 }, true)).toEqual({ tipo: 'taller', pendiente: true })
    expect(textoRegistroParada('ENTREGA', { tipo: 'taller', pendiente: true })).toBe('Nada terminado para entregar todavía · una entrega anotada, pendiente de enviar')
  })
})

describe('estadoRegistroParada con algo confirmado y otro pendiente (P1 de #291)', () => {
  it('no cuenta lo pendiente como confirmado y avisa de las dos cosas', () => {
    const e = estadoRegistroParada('ENTREGA', { recogidos: 2, entregados: 1, por_entregar: 1, previstos: 2 }, true)
    expect(e).toEqual({ tipo: 'registrada', hechos: 1, de: 2, completa: false, pendiente: true })
    expect(textoRegistroParada('ENTREGA', e as Extract<typeof e, { tipo: 'registrada' }>)).toBe('Entrega registrada (1 de 2) · otra entrega anotada, pendiente de enviar')
    const r = estadoRegistroParada('RECOGIDA', { recogidos: 2, entregados: 0, por_entregar: 0, previstos: 2 }, true)
    expect(r).toMatchObject({ hechos: 2, de: 2, completa: false, pendiente: true })        // pendiente: aún no «Ver o corregir»
  })
})

describe('faltaCanceladaEn (#310)', () => {
  it('solo la ausencia de la columna cancelada_en indica la base anterior a 070000', () => {
    expect(faltaCanceladaEn({ code: '42703', message: 'column paradas.cancelada_en does not exist' })).toBe(true)
    expect(faltaCanceladaEn({ code: '42703', message: 'column paradas.aplazada_motivo does not exist' })).toBe(false)
    expect(faltaCanceladaEn({ code: '42501', message: 'permission denied for table paradas (cancelada_en)' })).toBe(false)
    expect(faltaCanceladaEn({ message: 'column cancelada_en does not exist' })).toBe(false)
    expect(faltaCanceladaEn(null)).toBe(false)
  })
})
