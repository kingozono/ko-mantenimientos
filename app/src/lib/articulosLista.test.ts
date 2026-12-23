// Buscar, filtrar y ordenar artículos (23/12/2026). Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import type { Articulo } from './articulos'
import { SIN_FAMILIA, SIN_FILTROS, buscar, escribirVista, familias, filtrar, indexar, leerVista, ordenar } from './articulosLista'

const A = (id: number, codigo: string, descripcion: string, extra: Partial<Articulo> = {}): Articulo => ({ id, codigo, descripcion, pvp_centimos: id * 100, iva_porcentaje: 21,
  es_servicio: false, vigente: true, familia_codigo: null, familia_nombre: null, unidad: null, origen: 'LIDER', ...extra })
const L = [
  A(1, '09001', 'Lámpara de ozono ficticia', { familia_codigo: '01', familia_nombre: 'Lámparas' }),
  A(2, '9001', 'Cañón ficticio', { es_servicio: null, pvp_centimos: null }),
  A(3, '19001', 'Hora de técnico', { es_servicio: true, familia_codigo: '02', familia_nombre: 'Mano de obra' }),
  A(4, 'M-1', 'Lámpara a mano', { origen: 'MANUAL', familia_nombre: 'LAMPARAS' }),
  A(5, 'V-1', 'Lámpara vieja', { vigente: false, familia_codigo: '01', familia_nombre: 'Lámparas' }),
]
const I = indexar(L)
const cods = (l: { a: Articulo }[]) => l.map((x) => x.a.codigo)

describe('artículos · buscar', () => {
  it('sin acentos ni mayúsculas, varias palabras en cualquier orden, y también por familia', () => {
    expect(cods(buscar(I, 'FICTICIA lampara'))).toEqual(['09001'])
    expect(cods(buscar(I, 'canon'))).toEqual(['9001'])
    expect(cods(buscar(I, 'obra mano'))).toEqual(['19001'])
    expect(cods(buscar(I, '   '))).toHaveLength(5)
  })
  it('el código exacto, el primero, se ordene como se ordene', () => {
    expect(ordenar(buscar(I, '9001'), 'codigo', 'asc', '9001').map((a) => a.codigo)).toEqual(['9001', '09001', '19001'])
    expect(ordenar(buscar(I, '9001'), 'pvp', 'desc', ' 9001 ').map((a) => a.codigo)[0]).toBe('9001')
  })
})

describe('artículos · filtros y orden', () => {
  it('de entrada solo los vigentes; y por tipo, familia, estado y pendientes', () => {
    const f = (x: Partial<typeof SIN_FILTROS>) => cods(filtrar(I, { ...SIN_FILTROS, ...x }))
    expect(f({})).toEqual(['09001', '9001', '19001', 'M-1'])
    expect(f({ tipo: 'sin' })).toEqual(['9001'])
    expect(f({ tipo: 'producto' })).toEqual(['09001', 'M-1'])
    expect(f({ estado: 'no' })).toEqual(['V-1'])
    expect(f({ estado: 'todos' })).toHaveLength(5)
    expect(f({ pendientes: true })).toEqual(['M-1'])
    // El alta a mano solo trae el nombre: se junta con la familia de Líder que se llama igual.
    expect(f({ familia: '01' })).toEqual(['09001', 'M-1'])
  })
  it('cada familia dice cuántos se verán al elegirla', () => {
    expect(familias(I, I, SIN_FILTROS)).toEqual([{ clave: '01', nombre: 'Lámparas', cuantos: 2 }, { clave: '02', nombre: 'Mano de obra', cuantos: 1 }, { clave: SIN_FAMILIA, nombre: 'Sin familia', cuantos: 1 }])
    expect(familias(I, buscar(I, 'vieja'), { ...SIN_FILTROS, familia: '02' })).toEqual([{ clave: '02', nombre: 'Mano de obra', cuantos: 0 }])
  })
  it('por precio, los que no tienen van al final en los dos sentidos', () => {
    expect(ordenar(I, 'pvp', 'asc').map((a) => a.codigo)).toEqual(['09001', '19001', 'M-1', 'V-1', '9001'])
    expect(ordenar(I, 'pvp', 'desc').map((a) => a.codigo)).toEqual(['V-1', 'M-1', '19001', '09001', '9001'])
  })
  it('la vista va y vuelve por la dirección, y lo que no se conoce se ignora', () => {
    const v = { q: 'lámpara 1', filtros: { tipo: 'sin' as const, familia: '01', estado: 'todos' as const, pendientes: true }, por: 'pvp' as const, sentido: 'desc' as const }
    expect(leerVista(escribirVista(v))).toEqual(v)
    expect(escribirVista(leerVista(new URLSearchParams('tipo=raro&estado=x&orden=y'))).toString()).toBe('')
  })
})
