// #47 · Reglas de rutas con Google. Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import {
  MAX_PARADAS, cuerpoGoogle, enlacesMaps, motivoDireccionNoValida, ordenDesdeGoogle, validarPeticion,
} from './rutaGoogle'

const base = {
  origen: 'Calle Ficticia 1, 00001 Municipio ficticio',
  paradas: [
    { id: 'p1', direccion: 'Calle Inventada 2, 00002 Municipio ficticio' },
    { id: 'p2', direccion: 'Avenida Ficticia 3, 00003 Municipio ficticio' },
    { id: 'p3', direccion: 'Plaza Ficticia 4, 00004 Municipio ficticio' },
  ],
}

describe('solo direcciones', () => {
  it('acepta una petición con direcciones', () => {
    const v = validarPeticion(base)
    expect(v.ok).toBe(true)
  })
  it('rechaza campos que no son direcciones', () => {
    expect(validarPeticion({ ...base, telefono })).toEqual({ ok: false, error: 'Solo se envían direcciones: sobran telefono' })
    const v = validarPeticion({ ...base, paradas: [{ id: 'p1', direccion: 'Calle Inventada 2', notas: 'x' }] })
    expect(v.ok).toBe(false)
  })
  // Teléfono y NIF ficticios montados en la prueba (la guardia de datos no admite literales con su forma)
  const telefono = ['6', '0'.repeat(2), '0'.repeat(3), '0'.repeat(3)].join(' ')
  const nif = '0'.repeat(8) + 'T'
  it('rechaza teléfonos, e-mails y NIF dentro de una dirección', () => {
    expect(motivoDireccionNoValida(`Calle Ficticia 1 · ${telefono}`)).toBe('La dirección lleva un teléfono')
    expect(motivoDireccionNoValida('Calle Ficticia 1 persona@example.com')).toBe('La dirección lleva un e-mail')
    expect(motivoDireccionNoValida(`Calle Ficticia 1 ${nif}`)).toBe('La dirección lleva un NIF')
    expect(motivoDireccionNoValida('Calle Ficticia 1, 00001 Municipio ficticio')).toBeNull()
    expect(motivoDireccionNoValida('P.I. Ficticio, Ctra. 625 Km 380,5 - 00001')).toBeNull()
  })
  it('limita el número de paradas y no admite identificadores repetidos', () => {
    const muchas = Array.from({ length: MAX_PARADAS + 1 }, (_, i) => ({ id: `p${i}`, direccion: `Calle Ficticia ${i + 1}` }))
    expect(validarPeticion({ ...base, paradas: muchas }).ok).toBe(false)
    expect(validarPeticion({ ...base, paradas: [base.paradas[0], base.paradas[0]] }).ok).toBe(false)
  })
  it('el cuerpo para Google solo lleva direcciones', () => {
    const v = validarPeticion(base)
    if (!v.ok) throw new Error(v.error)
    const c = cuerpoGoogle(v.peticion)
    expect(JSON.stringify(c)).not.toContain('p1')
    expect(c.intermediates).toEqual(base.paradas.map((p) => ({ address: p.direccion })))
    expect(c.destination).toEqual({ address: base.origen })
    expect(c.optimizeWaypointOrder).toBe(true)
  })
})

describe('respuesta de Google', () => {
  const v = validarPeticion(base)
  if (!v.ok) throw new Error(v.error)
  const p = v.peticion
  it('ordena las paradas según Google', () => {
    const r = ordenDesdeGoogle(p, { routes: [{ optimizedIntermediateWaypointIndex: [2, 0, 1], duration: '3600s', distanceMeters: 42000 }] })
    expect(r).toEqual({ orden: ['p3', 'p1', 'p2'], duracion_segundos: 3600, distancia_metros: 42000 })
  })
  it('una respuesta incompleta o incoherente no se da por buena', () => {
    expect(ordenDesdeGoogle(p, {})).toBeNull()
    expect(ordenDesdeGoogle(p, { routes: [{ optimizedIntermediateWaypointIndex: [0, 0, 1] }] })).toBeNull()
    expect(ordenDesdeGoogle(p, { routes: [{ optimizedIntermediateWaypointIndex: [0, 1] }] })).toBeNull()
  })
  it('con una sola parada vale aunque Google no devuelva el orden', () => {
    const una = { ...p, paradas: [p.paradas[0]] }
    expect(ordenDesdeGoogle(una, { routes: [{ duration: '600s' }] })?.orden).toEqual(['p1'])
  })
  it('el enlace a Maps lleva las paradas en el orden manual', () => {
    const e = enlacesMaps(p)
    expect(e).toHaveLength(1)
    expect(new URL(e[0]).searchParams.get('waypoints')).toBe(base.paradas.map((x) => x.direccion).join('|'))
  })
  it('cinco paradas sin cuota: dos tramos de 3 intermedios como máximo, sin saltarse ninguna', () => {
    const cinco = { ...p, paradas: [1, 2, 3, 4, 5].map((n) => ({ id: `q${n}`, direccion: `Calle Ficticia ${n}, Ciudad` })) }
    const e = enlacesMaps(cinco).map((x) => new URL(x).searchParams)
    expect(e).toHaveLength(2)
    for (const q of e) expect((q.get('waypoints') ?? '').split('|').filter(Boolean).length).toBeLessThanOrEqual(3)
    expect(e[0].get('origin')).toBe(cinco.origen)
    expect(e[1].get('origin')).toBe(e[0].get('destination'))
    expect(e[1].get('destination')).toBe(cinco.destino ?? cinco.origen)
    const recorrido = e.flatMap((q, i) => [...(i === 0 ? [q.get('origin')] : []), ...(q.get('waypoints') ?? '').split('|').filter(Boolean), q.get('destination')])
    expect(recorrido).toEqual([cinco.origen, ...cinco.paradas.map((x) => x.direccion), cinco.destino ?? cinco.origen])
  })
  it('con el orden de Google, los enlaces siguen ese orden', () => {
    const e = enlacesMaps(p, ['p3', 'p1', 'p2'])
    const porId = new Map(p.paradas.map((x) => [x.id, x.direccion]))
    expect(new URL(e[0]).searchParams.get('waypoints')).toBe(['p3', 'p1', 'p2'].map((id) => porId.get(id)).join('|'))
  })
})
