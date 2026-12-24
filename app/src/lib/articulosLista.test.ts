// Buscar, filtrar y ordenar artículos (23/12/2026). Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import type { Articulo } from './articulos'
import { SIN_FAMILIA, SIN_FILTROS, TIPOS, agrupar, buscar, escribirVista, filtrar, indexar, leerVista, opciones, ordenar } from './articulosLista'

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
    expect(f({ tipo: ['sin'] })).toEqual(['9001'])
    expect(f({ tipo: ['producto'] })).toEqual(['09001', 'M-1'])
    expect(f({ tipo: ['servicio', 'sin'] })).toEqual(['9001', '19001'])
    expect(f({ tipo: [] })).toEqual([])
    expect(f({ estado: 'no' })).toEqual(['V-1'])
    expect(f({ estado: 'todos' })).toHaveLength(5)
    expect(f({ pendientes: true })).toEqual(['M-1'])
    // El alta a mano solo trae el nombre: se junta con la familia de Líder que se llama igual.
    expect(f({ familia: '01' })).toEqual(['09001', 'M-1'])
  })
  it('cada familia dice cuántos se verán al elegirla', () => {
    expect(opciones('familia', I, I, SIN_FILTROS)).toEqual([{ clave: '01', nombre: 'Lámparas', cuantos: 2 }, { clave: '02', nombre: 'Mano de obra', cuantos: 1 }, { clave: SIN_FAMILIA, nombre: 'Sin familia', cuantos: 1 }])
    expect(opciones('familia', I, buscar(I, 'vieja'), { ...SIN_FILTROS, familia: '02' })).toEqual([{ clave: '02', nombre: 'Mano de obra', cuantos: 0 }])
  })
  it('por precio, los que no tienen van al final en los dos sentidos', () => {
    expect(ordenar(I, 'pvp', 'asc').map((a) => a.codigo)).toEqual(['09001', '19001', 'M-1', 'V-1', '9001'])
    expect(ordenar(I, 'pvp', 'desc').map((a) => a.codigo)).toEqual(['V-1', 'M-1', '19001', '09001', '9001'])
  })
  it('la vista va y vuelve por la dirección, y lo que no se conoce se ignora', () => {
    const v = { q: 'lámpara 1', filtros: { tipo: ['producto', 'sin'] as const, familia: '01', grupo: 'g3', estado: 'todos' as const, pendientes: true }, por: 'pvp' as const, sentido: 'desc' as const, agrupar: 'grupo' as const }
    expect(leerVista(escribirVista(v))).toEqual(v)
    expect(escribirVista(leerVista(new URLSearchParams('tipo=raro&estado=x&orden=y&agrupar=z'))).toString()).toBe('')
  })
  it('las direcciones guardadas con el filtro «tipo» anterior siguen valiendo; todas marcadas no se escribe y ninguna, sí', () => {
    const tipo = (t: string) => leerVista(new URLSearchParams(t)).filtros.tipo
    expect(tipo('tipo=producto')).toEqual(['producto'])
    expect(tipo('tipo=servicio')).toEqual(['servicio'])
    expect(tipo('tipo=sin')).toEqual(['sin'])
    expect(tipo('')).toEqual(TIPOS)
    const con = (t: typeof SIN_FILTROS.tipo) => escribirVista({ ...leerVista(new URLSearchParams()), filtros: { ...SIN_FILTROS, tipo: t } }).toString()
    expect([con(TIPOS), con(['producto', 'sin']), con([])]).toEqual(['', 'tipo=producto.sin', 'tipo=ninguno'])
    expect(tipo('tipo=ninguno')).toEqual([])
  })
})

describe('artículos · agrupar', () => {
  const FAM = [{ id: 1, codigo: '02', nombre: 'Lámparas', familia_padre_id: 3, activo: true, articulos: 0 }, { id: 2, codigo: '01', nombre: 'Zócalos', familia_padre_id: null, activo: true, articulos: 0 },
    { id: 3, codigo: '05', nombre: 'Repuestos', familia_padre_id: null, activo: true, articulos: 0 }]
  const de = (id: number, familia: number | null, grupo: number | null) => { const f = FAM.find((x) => x.id === familia)
    return A(id, `9001-${id}`, `Artículo ${id}`, { familia_id: familia, familia_codigo: f?.codigo ?? null, familia_nombre: f?.nombre ?? null, grupo_id: grupo, grupo_codigo: null, grupo_nombre: grupo ? `Grupo ${grupo}` : null }) }
  const M = [de(1, 1, 9), de(2, null, null), de(3, 2, 9), de(4, 1, 8)], J = indexar(M)

  it('las familias en el orden de su árbol, diciendo de quién cuelgan, y «Sin familia» al final', () => {
    expect(agrupar('familia', ordenar(J, 'codigo', 'desc'), J, FAM).map((b) => [b.nombre, b.codigo, b.encima, b.lista.map((a) => a.id)])).toEqual([
      ['Zócalos', '01', '', [3]], ['Lámparas', '02', 'Repuestos', [4, 1]], ['Sin familia', null, '', [2]]])
  })
  it('los grupos por nombre, y «Sin grupo» al final', () => {
    expect(agrupar('grupo', M, J, []).map((b) => [b.nombre, b.lista.length])).toEqual([['Grupo 8', 1], ['Grupo 9', 2], ['Sin grupo', 1]])
  })
  it('busca y filtra también por grupo', () => {
    expect(cods(buscar(J, 'grupo 8'))).toEqual(['9001-4'])
    expect(cods(filtrar(J, { ...SIN_FILTROS, grupo: 'g8', familia: 'f1' }))).toEqual(['9001-4'])
    expect(opciones('grupo', J, J, SIN_FILTROS).map((o) => `${o.nombre} ${o.cuantos}`)).toEqual(['Grupo 8 1', 'Grupo 9 2', 'Sin grupo 1'])
  })
  it('sin las familias en la base, agrupa por el texto de cada una', () => {
    expect(agrupar('familia', L, I, null).map((b) => [b.nombre, b.lista.length])).toEqual([['Lámparas', 3], ['Mano de obra', 1], ['Sin familia', 1]])
  })
})
