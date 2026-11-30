import { describe, expect, it } from 'vitest'
import { SIN_FILTROS, SIN_PRIORIDAD, SIN_ZONA, fechaCorta, filtrar, opciones, ordenar, unir, zonaNivel2 } from './vencimientos'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'

const filas = unir(VISTA, CENTROS, ZONAS)
const ids = (xs: { plan_id: string }[]) => xs.map((x) => x.plan_id)

describe('vencimientos', () => {
  it('une la vista con nombres y zona de nivel 2 sin tocar estado, prioridad ni días', () => {
    const x = filas.find((f) => f.plan_id === '9001-01-01')!
    expect(x).toMatchObject({ cliente: 'Cliente ficticio', centro: 'Centro ficticio 01', zona: '48.01',
      zonaNombre: 'Zona ficticia uno', estado: 'PRÓXIMO', prioridad: 'P2', dias: 13 })
  })
  it('zona de nivel 2', () => {
    expect(zonaNivel2('48.01.02')).toBe('48.01')
    expect(zonaNivel2('48.01')).toBe('48.01')
    expect(zonaNivel2('31')).toBe('31')
    expect(zonaNivel2(null)).toBe('')
  })
  it('orden: prioridad (P1 primero, sin prioridad al final) y después días', () => {
    expect(ids(ordenar(filas))).toEqual(['9001-01-02', '9001-03-01', '9001-01-01', '9001-03-02', '9001-02-02', '9001-02-01'])
  })
  it('filtra por estado, prioridad (también «sin») y zona (también «sin»)', () => {
    expect(ids(filtrar(filas, { ...SIN_FILTROS, estado: 'VENCIDO' }))).toEqual(['9001-01-02', '9001-03-02'])
    expect(ids(filtrar(filas, { ...SIN_FILTROS, prioridad: 'P1' }))).toEqual(['9001-01-02', '9001-03-01'])
    expect(ids(filtrar(filas, { ...SIN_FILTROS, prioridad: SIN_PRIORIDAD }))).toEqual(['9001-02-01', '9001-02-02'])
    expect(ids(filtrar(filas, { ...SIN_FILTROS, zona: '48.01' }))).toEqual(['9001-01-01', '9001-01-02'])
    expect(ids(filtrar(filas, { ...SIN_FILTROS, zona: SIN_ZONA }))).toEqual(['9001-03-01', '9001-03-02'])
  })
  it('filtros combinados y búsqueda sin acentos', () => {
    expect(ids(filtrar(filas, { ...SIN_FILTROS, estado: 'VENCIDO', zona: '48.01' }))).toEqual(['9001-01-02'])
    expect(ids(filtrar(filas, { ...SIN_FILTROS, texto: 'municipio n' }))).toEqual(['9001-03-01', '9001-03-02'])
  })
  it('opciones de los filtros salen de los datos', () => {
    const o = opciones(filas)
    expect(o.prioridades).toEqual(['P1', 'P2', 'P3'])
    expect(o.hayPrioridadVacia).toBe(true)
    expect(o.zonas.map((z) => z.codigo)).toEqual(['48.01', '48.02'])
    expect(o.hayZonaVacia).toBe(true)
  })
  it('fecha dd/mm/aaaa sin desfase horario', () => {
    expect(fechaCorta('2026-12-01')).toBe('01/12/2026')
    expect(fechaCorta(null)).toBe('—')
  })
})
