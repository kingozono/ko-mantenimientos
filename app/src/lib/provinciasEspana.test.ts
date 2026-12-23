// Tabla fija CP → provincia → comunidad (Mapa de Planes SAT). Sin datos de clientes: solo códigos públicos.
import { describe, expect, it } from 'vitest'
import atlas from 'es-atlas/es/provinces.json'
import {
  COMUNIDADES, PROVINCIAS, comunidadDeCp, comunidadDeProvincia, nombreComunidad, nombreProvincia, provinciaDeCp, provinciasDeComunidad,
} from './provinciasEspana'

describe('código postal → provincia → comunidad', () => {
  it('la provincia son los 2 primeros dígitos del código postal', () => {
    expect(provinciaDeCp('48001')).toBe('48')
    expect(provinciaDeCp('20001')).toBe('20')
    expect(provinciaDeCp('28001')).toBe('28')
    expect(provinciaDeCp('52001')).toBe('52')
  })
  it('admite espacios y puntos y el código de 4 cifras sin el cero de delante', () => {
    expect(provinciaDeCp('48 950')).toBe('48')
    expect(provinciaDeCp('48.950')).toBe('48')
    expect(provinciaDeCp('1001')).toBe('01')
    expect(provinciaDeCp(' 08001 ')).toBe('08')
  })
  it('no adivina: vacío, letras, longitudes raras o prefijos que no son provincia → null', () => {
    for (const cp of [null, undefined, '', 'Bizkaia', '480', '480011', '00001', '53001', '99001', '48A01']) expect(provinciaDeCp(cp)).toBeNull()
  })
  it('comunidad de la provincia y del código postal', () => {
    expect(comunidadDeProvincia('48')).toBe('16')
    expect(comunidadDeProvincia('31')).toBe('15')
    expect(comunidadDeProvincia('35')).toBe('05')
    expect(comunidadDeProvincia('99')).toBeNull()
    expect(comunidadDeCp('01001')).toBe('16')
    expect(comunidadDeCp('38001')).toBe('05')
    expect(comunidadDeCp('xx')).toBeNull()
    expect(provinciasDeComunidad('16')).toEqual(['01', '20', '48'])
    expect(nombreProvincia('48')).toBe('Bizkaia')
    expect(nombreProvincia('31')).toBe('Navarra')
    expect(nombreComunidad('16')).toBe('País Vasco')
  })
  it('52 provincias y 19 comunidades; toda provincia tiene comunidad y toda comunidad, provincias', () => {
    expect(PROVINCIAS).toHaveLength(52)
    expect(COMUNIDADES).toHaveLength(19)
    expect(PROVINCIAS.map((p) => p.codigo)).toEqual(Array.from({ length: 52 }, (_, i) => String(i + 1).padStart(2, '0')))
    for (const c of COMUNIDADES) expect(provinciasDeComunidad(c.codigo).length).toBeGreaterThan(0)
  })
  it('los códigos coinciden con los del contorno (es-atlas, INE): misma provincia dentro de la misma comunidad', () => {
    type G = { id: string; properties: { name: string } }
    const objetos = (atlas as unknown as { objects: Record<string, { geometries: G[] }> }).objects
    const idsProv = objetos.provinces.geometries.map((g) => g.id).filter((id) => id !== '54')
    const idsCom = objetos.autonomous_regions.geometries.map((g) => g.id).filter((id) => id !== '20')
    expect([...idsProv].sort()).toEqual(PROVINCIAS.map((p) => p.codigo))
    expect([...idsCom].sort()).toEqual(COMUNIDADES.map((c) => c.codigo))
  })
})
