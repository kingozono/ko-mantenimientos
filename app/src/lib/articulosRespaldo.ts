// Datos → Artículos: el respaldo en Excel y la comparación antes de importar (23/12/2026). Sin red ni datos reales.
import { CAMPOS_IMPORTACION, euros, type Articulo, type ArticuloEntrada, type Lectura } from './articulos'
import type { CeldaExcel, ColumnaExcel } from './excel'

// ----------------------------------------------------------------------------- el fichero

const fecha = (t: string | null | undefined) => (t ? new Date(t) : null)
const siNo = (v: boolean | null) => (v == null ? null : v ? 'Sí' : 'No')

/** Todos los campos de la tabla. Los títulos de los nueve primeros son los que el importador reconoce solo
 *  (CAMPOS_IMPORTACION); una prueba lo comprueba. El precio de compra no existe en la base y no sale. */
const COLUMNAS: (ColumnaExcel & { valor: (a: Articulo) => CeldaExcel })[] = [
  { titulo: 'Código', tipo: 'texto', ancho: 16, valor: (a) => a.codigo },
  { titulo: 'Descripción', tipo: 'texto', ancho: 60, valor: (a) => a.descripcion },
  { titulo: 'Precio de venta', tipo: 'euros', ancho: 16, valor: (a) => a.pvp_centimos },
  { titulo: '% de IVA', tipo: 'numero', ancho: 10, valor: (a) => a.iva_porcentaje },
  { titulo: '¿Es de servicio?', tipo: 'texto', ancho: 16, valor: (a) => siNo(a.es_servicio) },
  { titulo: '¿Vigente?', tipo: 'texto', ancho: 11, valor: (a) => siNo(a.vigente) },
  { titulo: 'Código de la familia', tipo: 'texto', ancho: 20, valor: (a) => a.familia_codigo },
  { titulo: 'Nombre de la familia', tipo: 'texto', ancho: 28, valor: (a) => a.familia_nombre },
  { titulo: 'Unidad', tipo: 'texto', ancho: 12, valor: (a) => a.unidad },
  { titulo: 'Origen', tipo: 'texto', ancho: 10, valor: (a) => a.origen },
  { titulo: 'Última importación', tipo: 'fecha', ancho: 18, valor: (a) => fecha(a.importado_en) },
  { titulo: 'Alta en la app', tipo: 'fecha', ancho: 18, valor: (a) => fecha(a.creado_en) },
  { titulo: 'Último cambio', tipo: 'fecha', ancho: 18, valor: (a) => fecha(a.actualizado_en) },
  { titulo: 'Número interno', tipo: 'numero', ancho: 15, valor: (a) => a.id },
]

export const tablaRespaldo = (lista: Articulo[]): { columnas: ColumnaExcel[]; filas: CeldaExcel[][] } =>
  ({ columnas: COLUMNAS.map(({ titulo, tipo, ancho }) => ({ titulo, tipo, ancho })), filas: lista.map((a) => COLUMNAS.map((c) => c.valor(a))) })

/** SAT-KO_Articulos_AAAA-MM-DD_HHMM.xlsx, con la hora de Madrid. Lo filtrado lo dice en el nombre: no es un respaldo entero. */
export function nombreRespaldo(ahora: Date, filtrado = false): string {
  const [d, h] = ahora.toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).split(' ')
  return `SAT-KO_Articulos_${d}_${h.slice(0, 5).replace(':', '')}${filtrado ? '_filtrado' : ''}.xlsx`
}

export function descargarExcel(nombre: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ----------------------------------------------------------------------------- qué va a cambiar

type Clave = Exclude<keyof ArticuloEntrada, 'codigo'>
const CLAVES: { clave: Clave; texto: string; ver: (v: unknown) => string }[] = [
  { clave: 'pvp_centimos', texto: 'Precio de venta', ver: (v) => euros(v as number | null) },
  { clave: 'descripcion', texto: 'Descripción', ver: String },
  { clave: 'iva_porcentaje', texto: 'IVA', ver: (v) => `${String(v).replace('.', ',')} %` },
  { clave: 'es_servicio', texto: 'Tipo', ver: (v) => (v ? 'Servicio' : 'Producto') },
  { clave: 'vigente', texto: 'Vigente', ver: (v) => (v ? 'Sí' : 'No') },
  { clave: 'familia_codigo', texto: 'Código de familia', ver: String },
  { clave: 'familia_nombre', texto: 'Familia', ver: String },
  { clave: 'unidad', texto: 'Unidad', ver: String },
]

export type Diferencia = { clave: Clave | 'origen'; texto: string; antes: string; despues: string }
export type Cambio = {
  codigo: string; descripcion: string
  /** ya_lider: el respaldo lo trae como MANUAL, pero hoy ya es de Líder: no se toca. */
  estado: 'nuevo' | 'cambia' | 'igual' | 'ya_lider'
  diferencias: Diferencia[]
  /** Cuánto cambia el precio, en céntimos (solo si había precio y cambia). */
  precio: number | null
  /** MANUAL: se guarda uno a uno como pendiente de Líder, no por la importación. */
  manual: boolean
  fila: ArticuloEntrada
  /** Un alta cuyo código, sin los ceros de delante, es el de otro que ya está: seguramente el Excel se comió los ceros. */
  parecido: string | null
}

const sinCeros = (c: string) => c.replace(/^0+(?=.)/, '')
const vacio = (v: unknown) => v == null || v === ''

/** Compara lo leído con el catálogo de ahora, con la misma regla que la base: lo que no viene (o viene vacío) se conserva. */
export function comparar({ filas, manuales }: Pick<Lectura, 'filas' | 'manuales'>, catalogo: Articulo[]): Cambio[] {
  const hoy = new Map(catalogo.map((a) => [a.codigo, a]))
  const pelados = new Map(catalogo.map((a) => [sinCeros(a.codigo), a.codigo]))
  return filas.map((fila) => {
    const a = hoy.get(fila.codigo)
    const manual = manuales.has(fila.codigo)
    const c: Cambio = { codigo: fila.codigo, descripcion: fila.descripcion, estado: 'nuevo', diferencias: [], precio: null, manual, fila, parecido: null }
    if (!a) return { ...c, parecido: pelados.get(sinCeros(fila.codigo)) ?? null }
    if (manual && a.origen === 'LIDER') return { ...c, estado: 'ya_lider' }
    const diferencias: Diferencia[] = CLAVES.filter(({ clave }) => clave in fila && fila[clave] !== a[clave])
      .map(({ clave, texto, ver }) => ({ clave, texto, antes: vacio(a[clave]) ? 'vacío' : ver(a[clave]), despues: ver(fila[clave]) }))
    if (!manual && a.origen === 'MANUAL') diferencias.push({ clave: 'origen', texto: 'Origen', antes: 'Pendiente de Líder', despues: 'De Líder' })
    const precio = diferencias.some((d) => d.clave === 'pvp_centimos') && a.pvp_centimos != null ? fila.pvp_centimos! - a.pvp_centimos : null
    return { ...c, estado: diferencias.length ? 'cambia' : 'igual', diferencias, precio }
  })
}

/** Lo que se manda a guardar de un MANUAL: esa función sustituye el artículo ENTERO, así que lo que el fichero no trae se
 *  rellena con lo que hay hoy. Sin esto, una celda vacía borraría el dato. */
export function manualCompleto(fila: ArticuloEntrada, a: Articulo | undefined): ArticuloEntrada {
  const base = { pvp_centimos: a?.pvp_centimos ?? null, iva_porcentaje: a?.iva_porcentaje ?? null, es_servicio: a?.es_servicio ?? null,
    vigente: a?.vigente ?? true, familia_codigo: a?.familia_codigo ?? null, familia_nombre: a?.familia_nombre ?? null, unidad: a?.unidad ?? null }
  return { ...base, ...fila }
}

/** Qué hay que mandar. De un fichero de Líder va todo (la base anota cuándo llegó cada artículo). De un respaldo, solo lo
 *  que cambia: si no, quedaría escrito que hoy ha llegado de Líder algo que no ha llegado. */
export function repartir(cambios: Cambio[], catalogo: Articulo[], respaldo: boolean): { lider: ArticuloEntrada[]; manuales: ArticuloEntrada[] } {
  const hoy = new Map(catalogo.map((a) => [a.codigo, a]))
  const toca = (c: Cambio) => c.estado === 'nuevo' || c.estado === 'cambia'
  return {
    lider: cambios.filter((c) => !c.manual && (!respaldo || toca(c))).map((c) => c.fila),
    manuales: cambios.filter((c) => c.manual && toca(c)).map((c) => manualCompleto(c.fila, hoy.get(c.codigo))),
  }
}

export const nombresCampos = (l: Lectura, vienen: boolean) => CAMPOS_IMPORTACION.filter((c) => l.columnas.includes(c.campo) === vienen).map((c) => c.texto).join(', ')
