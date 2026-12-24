// Respaldo de artículos y comparación antes de importar (23/12/2026). Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import { columnaOrigen, convertirFilas, filaCabecera, leerCatalogoEntero, reconocerColumnas, type Articulo } from './articulos'
import { comparar, manualCompleto, nombreRespaldo, repartir, tablaRespaldo } from './articulosRespaldo'
import { escribirExcel, leerExcel } from './excel'
import { clienteFalso } from '../pruebas/clienteFalso'

const A = (id: number, codigo: string, extra: Partial<Articulo> = {}): Articulo => ({
  id, codigo, descripcion: `Artículo ficticio ${id}`, pvp_centimos: 1250, iva_porcentaje: 21, es_servicio: false, vigente: true,
  familia_codigo: '007', familia_nombre: 'Familia ficticia', unidad: 'UD', origen: 'LIDER', importado_en: '2026-12-22T10:00:00Z', creado_en: '2026-12-01T10:00:00Z',
  actualizado_en: '2026-12-22T10:00:00Z', ...extra,
})
const leer = (b: Uint8Array) => {
  const { filas } = leerExcel(b)
  const i = filaCabecera(filas), datos = filas.slice(i + 1)
  return { ...convertirFilas(datos, reconocerColumnas(filas[i]), { primera: i + 2, origen: columnaOrigen(filas[i], datos) }), cabecera: filas[i], origen: columnaOrigen(filas[i], datos) }
}
const exportar = (l: Articulo[]) => { const t = tablaRespaldo(l); return escribirExcel('Artículos', t.columnas, t.filas) }

const CATALOGO = [
  A(1, '09001001'), A(2, '0', { pvp_centimos: 0, iva_porcentaje: 10.5 }), A(3, '9001-A', { es_servicio: true, unidad: 'hora', vigente: false }),
  A(4, '000123', { descripcion: '=SUMA(A1)', pvp_centimos: null, iva_porcentaje: null, es_servicio: null, familia_codigo: null, familia_nombre: null, unidad: null }),
  A(5, '9001-M', { origen: 'MANUAL', descripcion: '-Pieza ficticia', pvp_centimos: 123456, importado_en: null }), A(6, '1E5', { unidad: '@' }),
]

describe('respaldo de artículos', () => {
  it('ida y vuelta: exportar e importar da «sin cambios» y no manda nada', () => {
    const l = leer(exportar(CATALOGO))
    expect(l.errores).toEqual([])
    expect(l.filas.map((f) => f.codigo)).toEqual(CATALOGO.map((a) => a.codigo))
    const c = comparar(l, CATALOGO)
    expect(c.map((x) => x.estado)).toEqual(CATALOGO.map(() => 'igual'))
    expect(repartir(c, CATALOGO, true)).toEqual({ lider: [], manuales: [] })
  })
  it('sobre un catálogo vacío lo recupera todo, y el MANUAL no va por la importación de Líder', () => {
    const l = leer(exportar(CATALOGO))
    const r = repartir(comparar(l, []), [], true)
    expect(r.lider.map((f) => f.codigo)).toEqual(['09001001', '0', '9001-A', '000123', '1E5'])
    expect(r.manuales).toEqual([{ codigo: '9001-M', descripcion: '-Pieza ficticia', pvp_centimos: 123456, iva_porcentaje: 21, es_servicio: false, vigente: true,
      familia_codigo: '007', familia_nombre: 'Familia ficticia', unidad: 'UD' }])
  })
  it('lleva todos los campos, con las cabeceras que el importador reconoce solo y sin precio de compra', () => {
    const { cabecera } = leer(exportar(CATALOGO))
    expect(Object.keys(reconocerColumnas(cabecera))).toHaveLength(11)
    expect(cabecera).toEqual(['Código', 'Descripción', 'Precio de venta', '% de IVA', '¿Es de servicio?', '¿Vigente?', 'Código de la familia', 'Nombre de la familia',
      'Código del grupo/modelo', 'Nombre del grupo/modelo', 'Unidad', 'Origen', 'Última importación', 'Alta en la app', 'Último cambio', 'Número interno', 'Número interno de la familia', 'Número interno del grupo/modelo'])
    expect(cabecera.join()).not.toMatch(/compra|coste/i)
  })
  it('el nombre lleva la hora de Madrid, y lo filtrado lo dice', () => {
    expect(nombreRespaldo(new Date('2026-12-23T20:06:00Z'))).toBe('SAT-KO_Articulos_2026-12-23_2106.xlsx')
    expect(nombreRespaldo(new Date('2026-06-30T22:05:00Z'), true)).toBe('SAT-KO_Articulos_2026-07-01_0005_filtrado.xlsx')
  })
})

describe('qué va a cambiar', () => {
  const lectura = (filas: Parameters<typeof comparar>[0]['filas'], manuales: string[] = []) => ({ filas, manuales: new Set(manuales) })
  it('dice el antes y el después, y cuánto cambia el precio', () => {
    const [c] = comparar(lectura([{ codigo: '09001001', descripcion: 'Artículo ficticio 1', pvp_centimos: 1400, unidad: 'caja' }]), CATALOGO)
    expect(c).toMatchObject({ estado: 'cambia', precio: 150 })
    expect(c.diferencias.map((d) => [d.texto, d.antes.replace(/\s/g, ' '), d.despues.replace(/\s/g, ' ')])).toEqual([['Precio de venta', '12,50 €', '14,00 €'], ['Unidad', 'UD', 'caja']])
  })
  it('de un fichero de Líder se manda todo, también lo igual: la base anota que ha llegado', () => {
    const c = comparar(lectura([{ codigo: '09001001', descripcion: 'Artículo ficticio 1' }]), CATALOGO)
    expect(c[0].estado).toBe('igual')
    expect(repartir(c, CATALOGO, false).lider).toHaveLength(1)
  })
  it('un pendiente de Líder que llega en un fichero de Líder pasa a ser de Líder, y se avisa', () => {
    const [c] = comparar(lectura([{ codigo: '9001-M', descripcion: '-Pieza ficticia' }]), CATALOGO)
    expect(c).toMatchObject({ estado: 'cambia', manual: false, diferencias: [{ clave: 'origen', antes: 'Pendiente de Líder' }] })
  })
  it('un MANUAL del respaldo que hoy ya es de Líder no se toca', () => {
    const c = comparar(lectura([{ codigo: '09001001', descripcion: 'Otra' }], ['09001001']), CATALOGO)
    expect(c[0].estado).toBe('ya_lider')
    expect(repartir(c, CATALOGO, true)).toEqual({ lider: [], manuales: [] })
  })
  it('un MANUAL se guarda entero: lo que el fichero no trae se rellena con lo de hoy, no se borra', () => {
    expect(manualCompleto({ codigo: '9001-M', descripcion: 'Nueva' }, CATALOGO[4])).toEqual({ codigo: '9001-M', descripcion: 'Nueva', pvp_centimos: 123456,
      iva_porcentaje: 21, es_servicio: false, vigente: true, familia_codigo: '007', familia_nombre: 'Familia ficticia', unidad: 'UD' })
  })
  it('avisa si un código nuevo es otro que ya está pero sin los ceros de delante', () => {
    const c = comparar(lectura([{ codigo: '9001001', descripcion: 'X' }, { codigo: '9001999', descripcion: 'Y' }]), CATALOGO)
    expect(c.map((x) => x.parecido)).toEqual(['09001001', null])
  })
})

describe('leer el fichero', () => {
  it('la cabecera puede no ser la primera fila, y los errores dicen la fila del fichero', () => {
    const t = [['Listado ficticio'], [], ['Código', 'Descripción', 'PVP'], ['09001001', 'X', '#N/A']]
    expect(filaCabecera(t)).toBe(2)
    expect(convertirFilas(t.slice(3), reconocerColumnas(t[2]), { primera: 4 }).errores).toEqual(['Fila 4: la celda de Precio de venta tiene un error de Excel («#N/A»)'])
  })
  it('una columna «Origen» de otra cosa no se toma por la del respaldo', () => {
    expect(columnaOrigen(['Código', 'Origen'], [['1', 'España'], ['2', 'MANUAL']])).toBeNull()
    expect(columnaOrigen(['Código', 'Origen'], [['1', 'LIDER'], ['2', '']])).toBe(1)
  })
})

describe('leer el catálogo entero', () => {
  const muchos = Array.from({ length: 2350 }, (_, i) => A(i + 1, `9001-${String(i).padStart(5, '0')}`))
  it('va por páginas y lo trae todo', async () => {
    const f = clienteFalso({ tablas: { articulos: muchos }, maxFilas: 1000 })
    const l = await leerCatalogoEntero(f.cliente)
    expect(new Set(l.map((a) => a.codigo)).size).toBe(2350)
    expect(f.from).toHaveBeenCalledTimes(3)
  })
  it('si la base dice que hay más de lo que llega, es un error: nunca una parte', async () => {
    const paginas = [{ data: muchos.slice(0, 500), count: 900, error: null }, { data: [], count: 900, error: null }]
    const q: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => Promise.resolve(paginas.shift()).then(ok) }
    for (const m of ['select', 'order', 'range']) q[m] = () => q
    await expect(leerCatalogoEntero({ from: () => q } as never)).rejects.toThrow('solo se han podido leer 500 de 900')
  })
})
