import { describe, expect, it } from 'vitest'
import { camposConZonaDependiente, conElValorActual, textoAyudaZonas, zonasParaCodigoPostal } from './zonasCentro'
import type { Fila } from './datosMaestros'

// Zonas de ejemplo (sin datos reales): Bizkaia (48) con dos repartos, Madrid (28) solo con provincia.
const ZONAS: Fila[] = [
  { codigo: '48', nombre: 'Bizkaia', nivel: 1, codigos_postales: null, activo: true },
  { codigo: '48.01', nombre: 'Gran Bilbao', nivel: 2, codigos_postales: null, activo: true },
  { codigo: '48.01.01', nombre: 'Bilbao centro', nivel: 3, codigos_postales: ['48001', '48002'], activo: true },
  { codigo: '48.01.02', nombre: 'Bilbao norte', nivel: 3, codigos_postales: ['48003'], activo: true },
  { codigo: '48.02.01', nombre: 'Durangaldea', nivel: 3, codigos_postales: [], activo: true },
  { codigo: '48.02.09', nombre: 'Reparto cerrado', nivel: 3, codigos_postales: ['48003'], activo: false },
  { codigo: '28', nombre: 'Madrid', nivel: 1, codigos_postales: null, activo: true },
]

describe('zonasParaCodigoPostal', () => {
  it('ofrece solo la zona que declara el código postal', () => {
    const d = zonasParaCodigoPostal('48001', ZONAS)
    expect(d.motivo).toBe('cp')
    expect(d.opciones.map((o) => o.codigo)).toEqual(['48.01.01'])
  })

  it('no ofrece una zona de baja aunque declare el código postal', () => {
    const d = zonasParaCodigoPostal('48003', ZONAS)
    expect(d.opciones.map((o) => o.codigo)).toEqual(['48.01.02'])
  })

  it('si ninguna zona declara el código postal, ofrece las de reparto de la provincia', () => {
    const d = zonasParaCodigoPostal('48200', ZONAS)
    expect(d.motivo).toBe('provincia')
    expect(d.opciones.map((o) => o.codigo)).toEqual(['48.01.01', '48.01.02', '48.02.01'])
  })

  it('avisa cuando la provincia no tiene zonas de reparto', () => {
    const d = zonasParaCodigoPostal('28005', ZONAS)
    expect(d.motivo).toBe('sin_zonas')
    expect(d.opciones).toEqual([])
    expect(textoAyudaZonas(d)).toContain('28')
  })

  it('nunca ofrece zonas de provincia ni de comarca', () => {
    for (const cp of ['48001', '48200', '', '4820']) {
      const codigos = zonasParaCodigoPostal(cp, ZONAS).opciones.map((o) => o.codigo)
      expect(codigos.every((c) => c.split('.').length === 3)).toBe(true)
    }
  })

  it('sin código postal, o con uno incompleto, ofrece todas las de reparto', () => {
    for (const cp of ['', '   ', '480', 'XXXXX']) {
      const d = zonasParaCodigoPostal(cp, ZONAS)
      expect(d.motivo).toBe('todas')
      expect(d.opciones.map((o) => o.codigo)).toEqual(['48.01.01', '48.01.02', '48.02.01'])
    }
  })

  it('deduce el nivel del código cuando la fila no lo trae', () => {
    const d = zonasParaCodigoPostal('', [{ codigo: '48.01.01', nombre: 'Sin nivel', codigos_postales: [] }])
    expect(d.opciones.map((o) => o.codigo)).toEqual(['48.01.01'])
  })
})

describe('conElValorActual', () => {
  it('mantiene la zona que ya tiene el centro aunque la regla no la ofrezca', () => {
    const d = zonasParaCodigoPostal('48001', ZONAS)
    const l = conElValorActual(d, '48.01')
    expect(l.map((o) => o.codigo)).toEqual(['48.01', '48.01.01'])
  })

  it('no repite la zona si ya está en la lista', () => {
    const d = zonasParaCodigoPostal('48001', ZONAS)
    expect(conElValorActual(d, '48.01.01').map((o) => o.codigo)).toEqual(['48.01.01'])
  })

  it('con el centro sin zona, deja la lista como está', () => {
    const d = zonasParaCodigoPostal('48001', ZONAS)
    expect(conElValorActual(d, '')).toEqual(d.opciones)
  })
})

describe('camposConZonaDependiente', () => {
  const CAMPOS = [
    { nombre: 'codigo_postal', etiqueta: 'Código postal', tipo: 'texto' as const },
    { nombre: 'zona_codigo', etiqueta: 'Zona', tipo: 'texto' as const, patron: { re: /^\d{2}$/, texto: 'NN' } },
  ]

  it('convierte la zona en desplegable con las zonas del código postal', () => {
    const c = camposConZonaDependiente(CAMPOS, ZONAS, '48001', '')
    const zona = c.find((x) => x.nombre === 'zona_codigo')!
    expect(zona.tipo).toBe('opciones')
    expect(zona.opciones).toEqual(['48.01.01'])
    expect(zona.etiquetasOpciones!['48.01.01']).toBe('48.01.01 · Bilbao centro')
  })

  it('quita el patrón de texto libre (ya no se escribe a mano)', () => {
    const zona = camposConZonaDependiente(CAMPOS, ZONAS, '48001', '').find((x) => x.nombre === 'zona_codigo')!
    expect(zona.patron).toBeUndefined()
  })

  it('no toca los demás campos', () => {
    const c = camposConZonaDependiente(CAMPOS, ZONAS, '48001', '')
    expect(c.find((x) => x.nombre === 'codigo_postal')).toEqual(CAMPOS[0])
  })

  it('sin zonas cargadas todavía, deja el campo como estaba', () => {
    expect(camposConZonaDependiente(CAMPOS, [], '48001', '')).toEqual(CAMPOS)
  })

  it('deja elegida la zona que ya tiene el centro aunque no sea de reparto', () => {
    const zona = camposConZonaDependiente(CAMPOS, ZONAS, '48001', '48.01').find((x) => x.nombre === 'zona_codigo')!
    expect(zona.opciones).toEqual(['48.01', '48.01.01'])
  })
})

describe('el aviso nombra la provincia', () => {
  it('usa el nombre que tiene el centro', () => {
    const d = zonasParaCodigoPostal('28005', ZONAS)
    expect(textoAyudaZonas(d, 'MADRID')).toBe('No hay zonas de reparto para MADRID: créalas en Datos → Zonas.')
  })

  it('si el centro no tiene provincia escrita, usa las dos cifras del código postal', () => {
    const d = zonasParaCodigoPostal('28005', ZONAS)
    expect(textoAyudaZonas(d, '  ')).toContain('para 28')
  })

  it('el campo recibe el aviso con el nombre de la provincia', () => {
    const campos = [{ nombre: 'zona_codigo', etiqueta: 'Zona', tipo: 'texto' as const }]
    const zona = camposConZonaDependiente(campos, ZONAS, '28005', '', 'MADRID').find((c) => c.nombre === 'zona_codigo')!
    expect(zona.ayuda).toContain('MADRID')
    expect(zona.opciones).toEqual([])
  })
})
