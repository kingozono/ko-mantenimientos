// Familias y grupos/modelos de artículos (24/12/2026): árbol, parecidos y qué falta en un fichero. Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import { arbolApartados, apartadosNuevos, buscadorApartados, conInternos, leerApartados, normalizarNombre, parecidas, problemasApartados, type Apartado, type FilaDeFichero } from './clasificacionArticulos'
import { comparar, manualCompleto } from './articulosRespaldo'
import { leerArticulos, reconocerColumnas, type Articulo } from './articulos'
import { clienteFalso } from '../pruebas/clienteFalso'

const F = (id: number, codigo: string | null, nombre: string, padre: number | null = null, activo = true): Apartado => ({ id, codigo, nombre, familia_padre_id: padre, activo, articulos: 0 })
const L = [F(1, '01', 'Repuestos'), F(2, '01-02', 'Lámparas', 1), F(3, '01-10', 'Filtros', 1), F(4, null, 'Mano de obra'), F(5, null, 'Filtros'), F(6, '09', 'Antigua', null, false)]
const G = [F(1, '7', 'Grupo A'), F(2, null, 'Grupo B')]
const nadie = () => null

describe('familias y grupos de artículos', () => {
  it('normaliza igual que la base', () => {
    expect(normalizarNombre('  Ñandú  ÁRBOL\u00a0x')).toBe('nandu arbol x')
    expect(normalizarNombre('n\u0303andu\u0301 arbol x')).toBe('nandu arbol x')
  })
  it('ordena el árbol y da la ruta y las que cuelgan', () => {
    const a = arbolApartados(L)
    expect(a.enOrden.map(({ f, nivel }) => `${nivel}${f.id}`)).toEqual(['01', '12', '13', '06', '05', '04'])
    expect(a.ruta(L[1])).toBe('Repuestos › Lámparas')
    expect(a.encima(L[1])).toBe('Repuestos')
    expect([...a.debajo(1)]).toEqual([2, 3])
  })
  it('avisa de las que se parecen, no de las distintas', () => {
    expect(parecidas('lampara', L).map((f) => f.id)).toEqual([2])
    expect(parecidas('Lanparas', L).map((f) => f.id)).toEqual([2])
    expect(parecidas('Tubos', L)).toEqual([])
  })
  it('manda el código; sin código, el nombre; si hay dos, no adivina salvo que ya sea la suya', () => {
    const b = buscadorApartados(L)
    expect(b('01-02', 'Otro nombre')).toEqual({ id: 2 })
    expect(b(null, 'LAMPARAS')).toEqual({ id: 2 })
    expect(b(null, 'Filtros')).toEqual({ varias: 2 })
    expect(b(null, 'Filtros', 5)).toEqual({ id: 5 })
    expect(b('40', 'mano de  obra')).toEqual({ id: 4, completar: true })
    expect(b('40', 'Nueva')).toEqual({ nueva: 'c:40' })
    expect(b(null, 'antigua')).toEqual({ id: 6 })
    expect(b(null, null)).toBeNull()
  })
  it('junta las que faltan, propone de quién cuelgan por su código y una sin código que se llama igual no se repite', () => {
    const n = apartadosNuevos('familia', [
      { codigo: 'a', familia_codigo: '01-02-05', familia_nombre: 'Germicidas' }, { codigo: 'b', familia_codigo: '77-01', familia_nombre: 'Hija' },
      { codigo: 'c', familia_codigo: '77', familia_nombre: 'Madre' }, { codigo: 'd', familia_nombre: 'GERMICIDAS' }, { codigo: 'e', familia_nombre: 'Suelta' },
      { codigo: 'f', familia_codigo: '40', familia_nombre: 'Mano de obra' }, { codigo: 'g', familia_codigo: '01' }, { codigo: 'h' }], L, nadie)
    expect(n.map((x) => [x.clave, x.nombre, x.cuantos, x.padre, x.fijo, x.completa?.id ?? null])).toEqual([
      ['c:01-02-05', 'Germicidas', 2, '2', true, null], ['c:40', 'Mano de obra', 1, '', false, 4], ['c:77', 'Madre', 1, '', false, null],
      ['c:77-01', 'Hija', 1, 'c:77', false, null], ['n:suelta', 'Suelta', 1, '', true, null]])
  })
  it('un grupo no cuelga de otro por su código', () => {
    expect(apartadosNuevos('grupo', [{ codigo: 'a', grupo_codigo: '7-1', grupo_nombre: 'Otro' }, { codigo: 'b', familia_codigo: '99', grupo_nombre: 'grupo b' }], G, nadie).map((x) => [x.clave, x.padre])).toEqual([['c:7-1', '']])
  })
  it('dice qué impide crearlas: sin nombre, o dos iguales en el mismo sitio', () => {
    const n = apartadosNuevos('familia', [{ codigo: 'a', familia_codigo: '50' }, { codigo: 'b', familia_codigo: '51', familia_nombre: 'Repuestos' },
      { codigo: 'c', familia_codigo: '52', familia_nombre: 'Igual' }, { codigo: 'd', familia_codigo: '53', familia_nombre: 'igual' }], L, nadie)
    const p = problemasApartados('familia', n, L)
    expect([...p.keys()]).toEqual(['c:50', 'c:51', 'c:53'])
    expect(p.get('c:51')).toMatch(/Ya hay una familia «Repuestos», con el código 01, en ese mismo sitio/)
    expect(problemasApartados('familia', [{ ...n[1], padre: '1' }], L).size).toBe(0)
  })
  it('sin la migración no hay ni familias ni grupos, y los artículos se leen igual', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { articulos: [{ id: 1, codigo: '9001' }] }, sinColumna: { tabla: 'articulos', columna: 'familia_id' } } as never)
    expect(await leerApartados(f.cliente)).toBeNull()
    expect(await leerArticulos(f.cliente)).toEqual([{ id: 1, codigo: '9001' }])
  })
  it('el grupo llega con el artículo, y «sin grupo» no es lo mismo que «no se sabe»', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { articulos: [{ id: 1, codigo: 'a', grupo_id: 1, grupo: { codigo: '7', nombre: 'Grupo A' } }, { id: 2, codigo: 'b', grupo_id: null, grupo: null }] } } as never)
    expect(await leerArticulos(f.cliente)).toEqual([{ id: 1, codigo: 'a', grupo_id: 1, grupo_codigo: '7', grupo_nombre: 'Grupo A' }, { id: 2, codigo: 'b', grupo_id: null, grupo_codigo: null, grupo_nombre: null }])
  })
  it('reconoce las columnas de Líder', () => {
    expect(reconocerColumnas(['Código', 'Descripción', 'Código de la familia', 'Grupo/Modelo', 'Nombre del grupo/modelo'])).toEqual({ codigo: 0, descripcion: 1, familia_codigo: 2, grupo_codigo: 3, grupo_nombre: 4 })
  })
})

describe('respaldo con familias y grupos', () => {
  const A = { id: 1, codigo: '9001', descripcion: 'X', familia_id: 5, familia_codigo: null, familia_nombre: 'Filtros', grupo_id: 1, grupo_codigo: '7', grupo_nombre: 'Grupo A', origen: 'MANUAL', vigente: true } as unknown as Articulo
  const cambios = (fila: object) => comparar({ filas: [{ codigo: '9001', descripcion: 'X', ...fila }], manuales: new Set(['9001']) }, [A], { familia: L, grupo: G })[0].diferencias
  it('compara cuál es, no cómo está escrita; y lo que no viene no cambia', () => {
    expect(cambios({ familia_nombre: 'FILTROS', grupo_codigo: '7', grupo_nombre: 'Como sea' })).toEqual([])
    expect(cambios({ familia_codigo: '01-02' })).toEqual([{ clave: 'familia', texto: 'Familia', antes: 'Filtros', despues: 'Lámparas' }])
    expect(cambios({ grupo_nombre: 'grupo b' })).toEqual([{ clave: 'grupo', texto: 'Grupo/modelo', antes: 'Grupo A', despues: 'Grupo B' }])
    expect(cambios({ familia_nombre: 'Inventada', grupo_nombre: 'Inventado' }).map((d) => d.despues)).toEqual(['Inventada (nueva)', 'Inventado (nuevo)'])
    expect(cambios({})).toEqual([])
  })
  it('un pendiente de Líder no mezcla la familia del fichero con la de hoy, y sin grupo en el fichero no manda ninguno', () => {
    const f = { codigo: '9001', descripcion: 'X' }
    expect(manualCompleto(f, A, true)).toMatchObject({ familia_id: 5 })
    const con = manualCompleto({ ...f, familia_nombre: 'Lámparas' }, { ...A, familia_codigo: '01-10' }, true)
    expect(con).toMatchObject({ familia_nombre: 'Lámparas' })
    for (const k of ['familia_codigo', 'familia_id', 'grupo_id', 'grupo_nombre']) expect(con).not.toHaveProperty(k)
  })
  it('el número interno solo vale sin código y si se sigue llamando igual', () => {
    const f = (x: Omit<FilaDeFichero, 'codigo'>): FilaDeFichero => conInternos([{ codigo: 'a', ...x }], { familia: L, grupo: G })[0]
    expect(f({ familia_nombre: 'filtros', familia_id: 5 }).familia_id).toBe(5)
    expect(f({ familia_nombre: 'Filtros', familia_codigo: '01-10', familia_id: 5 })).not.toHaveProperty('familia_id')
    expect(f({ familia_nombre: 'Lámparas', familia_id: 5 })).not.toHaveProperty('familia_id')
    expect(f({ familia_nombre: 'Filtros', familia_id: 999 })).not.toHaveProperty('familia_id')
    expect(f({ familia_id: 5 })).not.toHaveProperty('familia_id')
    expect(f({ grupo_nombre: 'Grupo B', grupo_id: 2 }).grupo_id).toBe(2)
    // Sin la migración, la base rechazaría el campo: no se manda.
    expect(conInternos([{ codigo: 'a', familia_nombre: 'Filtros', familia_id: 5 }], null)[0]).not.toHaveProperty('familia_id')
  })
})
