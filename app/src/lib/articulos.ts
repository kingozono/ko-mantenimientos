// Catálogo de artículos (#545) e importador del fichero de Líder.
// Se leen directamente; se escriben SOLO con las funciones de la base de datos:
//   · fn_articulos_importar(p_clave, p_filas)   alta o actualización por código (Oficina y Administración)
//   · fn_articulo_guardar(p_clave, p_articulo)  alta a mano, pendiente de dar de alta en Líder
//   · fn_modelo_piezas_guardar(p_clave, p_modelo_id, p_piezas)  escandallo de un modelo
// Sin la migración aplicada, las lecturas devuelven null y las pantallas lo dicen: nada se rompe.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type Articulo = {
  id: number
  codigo: string
  descripcion: string
  pvp_centimos: number | null
  iva_porcentaje: number | null
  es_servicio: boolean | null
  vigente: boolean
  familia_codigo: string | null
  familia_nombre: string | null
  unidad: string | null
  origen: 'LIDER' | 'MANUAL'
}

/** Lo que se manda a la base de datos por cada artículo (las mismas claves que espera fn_articulo_fila). */
export type ArticuloEntrada = {
  codigo: string
  descripcion: string
  pvp_centimos?: number | null
  iva_porcentaje?: number | null
  es_servicio?: boolean | null
  vigente?: boolean | null
  familia_codigo?: string | null
  familia_nombre?: string | null
  unidad?: string | null
}

export type Pieza = { articulo_id: number; cantidad: number }

const COLUMNAS_ARTICULO = 'id, codigo, descripcion, pvp_centimos, iva_porcentaje, es_servicio, vigente, familia_codigo, familia_nombre, unidad, origen'

/** Base sin la migración: la tabla no existe. No es un fallo de la app; la pantalla lo explica. */
const faltaTabla = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|Could not find the table/i.test(e.message ?? ''))

/** Todo el catálogo, por código. null si la base aún no tiene la tabla. */
export async function leerArticulos(cliente: SupabaseClient): Promise<Articulo[] | null> {
  const todos: Articulo[] = []
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await cliente.from('articulos').select(COLUMNAS_ARTICULO).order('codigo').range(desde, desde + 999)
    if (error) { if (faltaTabla(error)) return null; throw new Error(error.message) }
    todos.push(...((data ?? []) as Articulo[]))
    if (!data || data.length < 1000) return todos
  }
}

/** Piezas de un modelo, en su orden. null si la base aún no tiene la tabla. */
export async function leerPiezas(cliente: SupabaseClient, modeloId: number): Promise<Pieza[] | null> {
  const { data, error } = await cliente.from('modelo_piezas').select('articulo_id, cantidad, orden').eq('modelo_id', modeloId).order('orden')
  if (error) { if (faltaTabla(error)) return null; throw new Error(error.message) }
  return ((data ?? []) as { articulo_id: number; cantidad: number }[]).map(({ articulo_id, cantidad }) => ({ articulo_id, cantidad }))
}

export const importarArticulos = (cliente: SupabaseClient, usuarioId: string, clave: string, filas: ArticuloEntrada[]) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_articulos_importar', { p_clave: clave, p_filas: filas })

export const guardarArticulo = (cliente: SupabaseClient, usuarioId: string, clave: string, articulo: ArticuloEntrada) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_articulo_guardar', { p_clave: clave, p_articulo: articulo })

export const guardarPiezas = (cliente: SupabaseClient, usuarioId: string, clave: string, modeloId: number, piezas: Pieza[]) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_modelo_piezas_guardar', { p_clave: clave, p_modelo_id: modeloId, p_piezas: piezas })

// ----------------------------------------------------------------------------- formato

export const euros = (c: number | null | undefined) =>
  c == null ? '—' : (c / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })

/** «12,50», «12.50», «1.234,56», «1,234.56», «12 €» → céntimos. null si está vacío; NaN si no es un precio. */
export function aCentimos(texto: string | null | undefined): number | null {
  let t = (texto ?? '').replace(/[€\s]/g, '')
  if (!t) return null
  const coma = t.lastIndexOf(','), punto = t.lastIndexOf('.')
  if (coma > -1 && punto > -1) t = coma > punto ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')
  else if (coma > -1) t = t.replace(',', '.')
  else if (punto > -1 && /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
  if (!/^\d+(\.\d+)?$/.test(t)) return NaN
  return Math.round(Number(t) * 100)
}

/** «21», «21,00», «21 %» → 21. null si vacío; NaN si no es un porcentaje. */
export function aPorcentaje(texto: string | null | undefined): number | null {
  const t = (texto ?? '').replace(/[%\s]/g, '').replace(',', '.')
  if (!t) return null
  return /^\d{1,3}(\.\d{1,2})?$/.test(t) && Number(t) <= 100 ? Number(t) : NaN
}

/** Sí/No en cualquiera de las formas habituales. null si está vacío o no se entiende. */
export function aSiNo(texto: string | null | undefined): boolean | null {
  const t = (texto ?? '').trim().toLowerCase()
  if (['si', 'sí', 's', 'true', 'verdadero', '1', 'x', 'yes'].includes(t)) return true
  if (['no', 'n', 'false', 'falso', '0'].includes(t)) return false
  return null
}

// ----------------------------------------------------------------------------- fichero de Líder

/** Los campos que se piden a Líder (decisión del 16/12) y los nombres de columna con que se reconocen. */
export const CAMPOS_IMPORTACION = [
  { campo: 'codigo', texto: 'Código', obligatorio: true, nombres: ['codigo', 'cod', 'referencia', 'ref', 'codigo articulo', 'articulo'] },
  { campo: 'descripcion', texto: 'Descripción', obligatorio: true, nombres: ['descripcion', 'nombre', 'denominacion', 'descripcion articulo'] },
  { campo: 'pvp', texto: 'Precio de venta', obligatorio: false, nombres: ['pvp', 'precio', 'precio venta', 'precio de venta', 'p.v.p.', 'tarifa', 'precio 1'] },
  { campo: 'iva', texto: '% de IVA', obligatorio: false, nombres: ['iva', '% iva', 'iva %', 'tipo iva', 'porcentaje iva'] },
  { campo: 'servicio', texto: '¿Es de servicio?', obligatorio: false, nombres: ['es de servicio', 'servicio', 'es servicio', '¿es de servicio?'] },
  { campo: 'vigente', texto: '¿Vigente?', obligatorio: false, nombres: ['vigente', '¿vigente?', 'activo'] },
  { campo: 'familia_codigo', texto: 'Familia (código)', obligatorio: false, nombres: ['familia', 'cod familia', 'codigo familia', 'familia codigo'] },
  { campo: 'familia_nombre', texto: 'Familia (nombre)', obligatorio: false, nombres: ['nombre familia', 'familia nombre', 'descripcion familia'] },
  { campo: 'unidad', texto: 'Unidad', obligatorio: false, nombres: ['unidad', 'unidades', 'ud', 'unidad venta'] },
] as const
export type CampoImportacion = (typeof CAMPOS_IMPORTACION)[number]['campo']
export type Correspondencia = Partial<Record<CampoImportacion, number>>

const normalizar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[¿?:]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** Separa el texto en filas y columnas. Admite lo copiado de Excel (tabuladores), CSV con «;» o «,» y comillas. */
export function leerTabla(texto: string): string[][] {
  // Se conservan las líneas vacías intermedias para que el número de fila coincida con el del fichero.
  const lineas = texto.replace(/^\uFEFF/, '').split(/\r?\n/)
  while (lineas.length && lineas[lineas.length - 1].trim() === '') lineas.pop()
  if (!lineas.length || lineas[0].trim() === '') return []
  const cab = lineas[0]
  const sep = cab.includes('\t') ? '\t' : (cab.split(';').length >= cab.split(',').length ? ';' : ',')
  return lineas.map((l) => {
    const celdas: string[] = []
    let actual = '', comillas = false
    for (let i = 0; i < l.length; i++) {
      const c = l[i]
      if (c === '"') { if (comillas && l[i + 1] === '"') { actual += '"'; i++ } else comillas = !comillas }
      else if (c === sep && !comillas) { celdas.push(actual.trim()); actual = '' }
      else actual += c
    }
    celdas.push(actual.trim())
    return celdas
  })
}

/** Reconoce las columnas por el nombre de la cabecera. Lo que no reconoce, se elige a mano en la pantalla. */
export function reconocerColumnas(cabecera: string[]): Correspondencia {
  const r: Correspondencia = {}
  const usadas = new Set<number>()
  for (const def of CAMPOS_IMPORTACION) {
    const i = cabecera.findIndex((c, j) => !usadas.has(j) && (def.nombres as readonly string[]).includes(normalizar(c)))
    if (i > -1) { r[def.campo] = i; usadas.add(i) }
  }
  return r
}

export type Lectura = { filas: ArticuloEntrada[]; errores: string[] }

/** Convierte las filas del fichero (sin la cabecera) en artículos, y lista lo que está mal, con su número de fila. */
export function convertirFilas(datos: string[][], col: Correspondencia): Lectura {
  const filas: ArticuloEntrada[] = []
  const errores: string[] = []
  const vistos = new Map<string, number>()
  const celda = (f: string[], c: CampoImportacion) => (col[c] == null ? '' : (f[col[c]!] ?? '').trim())
  datos.forEach((f, i) => {
    const n = i + 2 // fila del fichero: la 1 es la cabecera
    const codigo = celda(f, 'codigo'), descripcion = celda(f, 'descripcion')
    if (!codigo && !descripcion) return
    if (!codigo) { errores.push(`Fila ${n}: sin código`); return }
    if (!descripcion) { errores.push(`Fila ${n}: el artículo ${codigo} no tiene descripción`); return }
    if (vistos.has(codigo)) { errores.push(`Fila ${n}: el código ${codigo} ya venía en la fila ${vistos.get(codigo)}`); return }
    vistos.set(codigo, n)
    const pvp = aCentimos(celda(f, 'pvp')), iva = aPorcentaje(celda(f, 'iva'))
    if (Number.isNaN(pvp)) { errores.push(`Fila ${n}: el precio de ${codigo} no se entiende («${celda(f, 'pvp')}»)`); return }
    if (Number.isNaN(iva)) { errores.push(`Fila ${n}: el IVA de ${codigo} no se entiende («${celda(f, 'iva')}»)`); return }
    filas.push({
      codigo, descripcion, pvp_centimos: pvp, iva_porcentaje: iva,
      es_servicio: col.servicio == null ? null : aSiNo(celda(f, 'servicio')),
      vigente: col.vigente == null ? true : aSiNo(celda(f, 'vigente')) ?? true,
      familia_codigo: celda(f, 'familia_codigo') || null, familia_nombre: celda(f, 'familia_nombre') || null,
      unidad: celda(f, 'unidad') || null,
    })
  })
  return { filas, errores }
}
