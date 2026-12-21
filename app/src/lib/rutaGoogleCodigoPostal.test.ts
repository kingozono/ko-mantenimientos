// Rutas con Google: cada dirección se busca dentro de su código postal. Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import {
  codigoPostalDe, cuerpoGoogle, enlacesMaps, parametrosGeocodificar, puntoDesdeGeocodificacion,
} from './rutaGoogle'

const DIR = 'Calle Ficticia 5, 28999 Municipio ficticio, Provincia ficticia'
const respuesta = (extra: Record<string, unknown> = {}, cp = '28999') => ({
  status: 'OK',
  results: [{
    address_components: [{ long_name: cp, types: ['postal_code'] }],
    geometry: { location: { lat: 40.1234567, lng: -3.7654321 }, location_type: 'ROOFTOP' },
    ...extra,
  }],
})

describe('código postal de la dirección', () => {
  it('toma el código postal (el último grupo de 5 cifras válido)', () => {
    expect(codigoPostalDe(DIR)).toBe('28999')
    expect(codigoPostalDe('Calle Ficticia 12345, 28999 Municipio ficticio')).toBe('28999')
  })
  it('sin código postal válido: null (00xxx o 99xxx no son de España)', () => {
    expect(codigoPostalDe('Calle Ficticia 1, Municipio ficticio')).toBeNull()
    expect(codigoPostalDe('Calle Ficticia 1, 00001 Municipio ficticio')).toBeNull()
    expect(codigoPostalDe('Calle Ficticia 1, 99001 Municipio ficticio')).toBeNull()
  })
  it('la búsqueda obliga al código postal y a España; sin código postal no se busca', () => {
    const q = parametrosGeocodificar(DIR)!
    // El código postal va solo en el filtro, no repetido en el texto (Google puede dar ZERO_RESULTS).
    expect(q.get('address')).toBe('Calle Ficticia 5, Municipio ficticio, Provincia ficticia')
    expect(q.get('address')).not.toContain('28999')
    expect(parametrosGeocodificar('Calle Ficticia 5, 28999, Provincia ficticia')!.get('address')).toBe('Calle Ficticia 5, Provincia ficticia')
    expect(parametrosGeocodificar('Calle Ficticia 5 28999')!.get('address')).toBe('Calle Ficticia 5')
    expect(q.get('components')).toBe('postal_code:28999|country:ES')
    expect(q.get('key')).toBeNull()
    expect(parametrosGeocodificar('Calle Ficticia 1, Municipio ficticio')).toBeNull()
  })
})

describe('respuesta de la búsqueda', () => {
  it('encontrada en su código postal: punto, sin aviso', () => {
    expect(puntoDesdeGeocodificacion(respuesta(), '28999')).toEqual({ punto: { lat: 40.123457, lng: -3.765432 }, aviso: null })
  })
  it('en otro código postal (la calle de igual nombre en otra población): sin punto y aviso', () => {
    const r = puntoDesdeGeocodificacion(respuesta({}, '28111'), '28999')
    expect(r.punto).toBeNull()
    expect(r.aviso).toMatch(/otro código postal \(28111\)/)
  })
  it('solo aproximada: punto del código postal y aviso para revisar', () => {
    const a = puntoDesdeGeocodificacion(respuesta({ partial_match: true }), '28999')
    expect(a.punto).not.toBeNull()
    expect(a.aviso).toMatch(/calle exacta/)
    const b = puntoDesdeGeocodificacion(respuesta({ geometry: { location: { lat: 40, lng: -3 }, location_type: 'APPROXIMATE' } }), '28999')
    expect(b.aviso).toMatch(/calle exacta/)
  })
  it('no encontrada o respuesta rara: sin punto y aviso', () => {
    expect(puntoDesdeGeocodificacion({ status: 'ZERO_RESULTS', results: [] }, '28999').aviso).toMatch(/no encuentra/)
    expect(puntoDesdeGeocodificacion(null, '28999').punto).toBeNull()
    expect(puntoDesdeGeocodificacion(respuesta({ geometry: { location: { lat: 'x' } } }), '28999').punto).toBeNull()
  })
})

describe('a Google y a Maps va el punto comprobado', () => {
  const p = { origen: 'Calle Taller Ficticia 9, 28998 Municipio ficticio', paradas: [
    { id: '1', direccion: DIR }, { id: '2', direccion: 'Calle Ficticia 6, 28997 Municipio ficticio' }] }
  const puntos = new Map([['1', { lat: 40.1, lng: -3.2 }]])
  it('Routes: con punto, latLng; sin punto, el texto como antes', () => {
    const c = cuerpoGoogle(p, puntos)
    expect(c.intermediates).toEqual([
      { location: { latLng: { latitude: 40.1, longitude: -3.2 } } },
      { address: 'Calle Ficticia 6, 28997 Municipio ficticio' }])
    expect(c.origin).toEqual({ address: p.origen })
    expect(c.destination).toEqual({ address: p.origen })
    expect(cuerpoGoogle(p).intermediates).toEqual(p.paradas.map((x) => ({ address: x.direccion })))
  })
  it('vuelta igual que la salida: también usa el punto de la salida', () => {
    const c = cuerpoGoogle(p, new Map([['origen', { lat: 40.5, lng: -3.5 }]]))
    expect(c.destination).toEqual({ location: { latLng: { latitude: 40.5, longitude: -3.5 } } })
  })
  it('Maps: la parada comprobada va como «lat,lng»', () => {
    const [enlace] = enlacesMaps(p, ['2', '1'], puntos)
    const q = new URL(enlace).searchParams
    expect(q.get('waypoints')).toBe('Calle Ficticia 6, 28997 Municipio ficticio|40.1,-3.2')
    expect(q.get('origin')).toBe(p.origen)
    expect(q.get('destination')).toBe(p.origen)
  })
})
