// Catálogo de artículos (#545) e importador del fichero de Líder.
// Se leen directamente; se escriben SOLO con las funciones de la base de datos:
//   · fn_articulos_importar(p_clave, p_filas)   alta o actualización por código (Oficina y Administración); no pisa familia ni grupo
//   · fn_articulo_guardar(p_clave, p_articulo)  alta a mano, pendiente de dar de alta en Líder; de uno de Líder, solo familia y grupo
//   · fn_modelo_piezas_guardar(p_clave, p_modelo_id, p_piezas)  escandallo de un modelo
// Sin la migración aplicada, las lecturas devuelven null y las pantallas lo dicen: nada se rompe.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'
import type { Causa, TransportePor } from './coberturas'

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
  /** La familia de verdad (24/12/2026); código y nombre son su copia. Sin definir si la base aún no la tiene. */
  familia_id?: number | null
  /** Grupo/modelo de artículos (24/12/2026), aparte de la familia. Sin definir si la base aún no lo tiene. */
  grupo_id?: number | null
  grupo_codigo?: string | null
  grupo_nombre?: string | null
  unidad: string | null
  origen: 'LIDER' | 'MANUAL'
  /** Última vez que llegó en una importación (vacío si nunca), alta en la app y último cambio. */
  importado_en?: string | null
  creado_en?: string
  actualizado_en?: string
}

/** Lo que se manda a la base de datos por cada artículo (las mismas claves que espera fn_articulo_fila).
 *  Al importar, una clave AUSENTE significa «no tocar ese dato» (columna que no viene o celda vacía). */
export type ArticuloEntrada = {
  codigo: string
  descripcion: string
  pvp_centimos?: number | null
  iva_porcentaje?: number | null
  es_servicio?: boolean | null
  vigente?: boolean | null
  /** A mano, o de un respaldo; un fichero de Líder trae código o nombre. */
  familia_id?: number | null
  grupo_id?: number | null
  grupo_codigo?: string | null
  grupo_nombre?: string | null
  familia_codigo?: string | null
  familia_nombre?: string | null
  unidad?: string | null
}

export type Pieza = { articulo_id: number; cantidad: number; cubre_total?: boolean; cubre_select?: boolean
  /** Coberturas puestas a mano, por código (24/12/2026). Las que no salen heredan la regla de la cobertura. Solo si la base ya las calcula. */
  excepciones?: Record<string, boolean> }

const COLUMNAS_ARTICULO = 'id, codigo, descripcion, pvp_centimos, iva_porcentaje, es_servicio, vigente, familia_codigo, familia_nombre, unidad, origen, importado_en, creado_en, actualizado_en'
/** Con su familia y su grupo y, si la base aún no los tiene (migración 20261224110000 sin aplicar), sin ellos. */
async function conApartados<R extends { error: { code?: string; message?: string } | null }>(leer: (columnas: string) => PromiseLike<R>): Promise<R> {
  const r = await leer(`${COLUMNAS_ARTICULO}, familia_id, grupo_id, grupo:grupos_articulos(codigo, nombre)`)
  return r.error && (r.error.code === '42703' || r.error.code === 'PGRST200') ? leer(COLUMNAS_ARTICULO) : r
}
const articulo = ({ grupo, ...a }: Articulo & { grupo?: { codigo: string | null; nombre: string } | null }): Articulo =>
  (grupo === undefined ? a : { ...a, grupo_codigo: grupo?.codigo ?? null, grupo_nombre: grupo?.nombre ?? null })

/** Base sin la migración: la tabla no existe. No es un fallo de la app; la pantalla lo explica. */
const faltaTabla = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|Could not find the table/i.test(e.message ?? ''))

/** Todo el catálogo, por código. null si la base aún no tiene la tabla. */
export async function leerArticulos(cliente: SupabaseClient): Promise<Articulo[] | null> {
  const todos: Articulo[] = []
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await conApartados((c) => cliente.from('articulos').select(c).order('codigo').range(desde, desde + 999))
    if (error) { if (faltaTabla(error)) return null; throw new Error(error.message) }
    todos.push(...((data ?? []) as unknown as Articulo[]).map(articulo))
    if (!data || data.length < 1000) return todos
  }
}

/** El catálogo ENTERO y al momento, para el respaldo y para comparar antes de importar. Va por orden de alta (id): como
 *  nada se borra, un alta a media lectura solo puede quedar al final y no descoloca las páginas. Cualquier fallo, o leer
 *  menos artículos de los que la base dice tener, es un error: nunca devuelve una parte. */
export async function leerCatalogoEntero(cliente: SupabaseClient): Promise<Articulo[]> {
  const todos: Articulo[] = []
  for (;;) {
    const { data, error, count } = await conApartados((c) => cliente.from('articulos').select(c, { count: 'exact' }).order('id').range(todos.length, todos.length + 999))
    if (error) throw new Error(error.message)
    const pagina = ((data ?? []) as unknown as Articulo[]).map(articulo)
    todos.push(...pagina)
    // Se acaba con una página sin llenar, y solo si está todo lo que la base dice tener.
    const faltan = typeof count === 'number' && todos.length < count
    if (pagina.length < 1000 && !faltan) return todos
    if (!pagina.length) throw new Error(`solo se han podido leer ${todos.length} de ${count} artículos`)
  }
}

export type ModeloConPieza = { id: number; nombre: string; cantidad: number }

/** Modelos que llevan este artículo en su lista de piezas vigente. null si la base aún no tiene la tabla. */
export async function leerModelosConPieza(cliente: SupabaseClient, articuloId: number): Promise<ModeloConPieza[] | null> {
  const { data, error } = await cliente.from('modelo_piezas').select('cantidad, modelo:modelos_equipos(id, nombre)')
    .eq('articulo_id', articuloId).is('baja_en', null)
  if (error) { if (faltaTabla(error)) return null; throw new Error(error.message) }
  return ((data ?? []) as unknown as { cantidad: number; modelo: { id: number; nombre: string } | null }[])
    .flatMap((p) => (p.modelo ? [{ ...p.modelo, cantidad: p.cantidad }] : [])).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}

/** Piezas de un modelo, en su orden. null si la base aún no tiene la tabla. Con las coberturas (#545) si la base ya
 *  las tiene; si no, sin ellas. */
export async function leerPiezas(cliente: SupabaseClient, modeloId: number): Promise<Pieza[] | null> {
  // Solo la composición vigente: las filas con baja son el histórico (nada se borra).
  const leer = (columnas: string) => cliente.from('modelo_piezas').select(columnas).eq('modelo_id', modeloId).is('baja_en', null).order('orden')
  let { data, error } = await leer('articulo_id, cantidad, orden, cubre_total, cubre_select')
  if (error && (error.code === '42703' || /cubre_/.test(error.message ?? ''))) ({ data, error } = await leer('articulo_id, cantidad, orden'))
  if (error) { if (faltaTabla(error)) return null; throw new Error(error.message) }
  return ((data ?? []) as unknown as Pieza[]).map(({ articulo_id, cantidad, cubre_total, cubre_select }) =>
    (cubre_total === undefined ? { articulo_id, cantidad } : { articulo_id, cantidad, cubre_total: !!cubre_total, cubre_select: !!cubre_select }))
}

/** `cambiarApartados`: cambia también la familia y el grupo de los artículos que ya los tienen. Sin él, la base solo rellena los que
 *  faltan. Solo se manda si se pide: la base sin la migración no conoce ese parámetro. */
export const importarArticulos = (cliente: SupabaseClient, usuarioId: string, clave: string, filas: ArticuloEntrada[], cambiarApartados = false) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_articulos_importar', { p_clave: clave, p_filas: filas, ...(cambiarApartados && { p_cambiar_apartados: true }) })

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

/** Los campos que se piden a Líder (decisión del 16/12, confirmada el 20/12) y los nombres de columna con que se
 *  reconocen, incluidos los rótulos del importador de Líder («Código de Artículo», «Porcentaje de IVA», «Código de la
 *  Familia»…). Precio de compra, tarifas 2 a 9 y el resto de campos de Líder no se leen nunca. */
export const CAMPOS_IMPORTACION = [
  { campo: 'codigo', texto: 'Código', obligatorio: true, nombres: ['codigo', 'cod', 'referencia', 'ref', 'codigo articulo', 'codigo de articulo', 'articulo'] },
  { campo: 'descripcion', texto: 'Descripción', obligatorio: true, nombres: ['descripcion', 'nombre', 'denominacion', 'descripcion articulo'] },
  { campo: 'pvp', texto: 'Precio de venta', obligatorio: false, nombres: ['pvp', 'precio', 'precio venta', 'precio de venta', 'p.v.p.', 'tarifa', 'precio 1'] },
  { campo: 'iva', texto: '% de IVA', obligatorio: false, nombres: ['iva', '% iva', 'iva %', 'tipo iva', 'porcentaje iva', 'porcentaje de iva', '% de iva'] },
  { campo: 'servicio', texto: '¿Es de servicio?', obligatorio: false, nombres: ['es de servicio', 'servicio', 'es servicio', 'servicio tecnico'] },
  { campo: 'vigente', texto: '¿Vigente?', obligatorio: false, nombres: ['vigente', '¿vigente?', 'activo'] },
  { campo: 'familia_codigo', texto: 'Familia (código)', obligatorio: false, nombres: ['familia', 'cod familia', 'codigo familia', 'familia codigo', 'codigo de la familia'] },
  { campo: 'familia_nombre', texto: 'Familia (nombre)', obligatorio: false, nombres: ['nombre familia', 'familia nombre', 'descripcion familia', 'nombre de la familia'] },
  { campo: 'grupo_codigo', texto: 'Grupo/modelo (código)', obligatorio: false, nombres: ['grupo/modelo', 'grupo', 'codigo grupo/modelo', 'cod grupo/modelo', 'codigo de grupo/modelo', 'codigo del grupo/modelo', 'codigo grupo', 'codigo del grupo'] },
  { campo: 'grupo_nombre', texto: 'Grupo/modelo (nombre)', obligatorio: false, nombres: ['nombre grupo/modelo', 'nombre de grupo/modelo', 'nombre del grupo/modelo', 'descripcion grupo/modelo', 'descripcion del grupo/modelo', 'nombre grupo', 'nombre del grupo'] },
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

/** Fila (posición en la lista) donde está la cabecera: la primera, entre las diez primeras, con código y descripción. Si
 *  no hay ninguna así, la primera que no esté vacía y se eligen las columnas a mano. -1 si no hay nada. */
export function filaCabecera(tabla: string[][]): number {
  const buena = tabla.slice(0, 10).findIndex((f) => { const c = reconocerColumnas(f); return c.codigo != null && c.descripcion != null })
  return buena > -1 ? buena : tabla.findIndex((f) => f.some((x) => x.trim() !== ''))
}

/** Columna «Origen» de un respaldo de SAT-KO: solo si todo lo que trae es LIDER o MANUAL. null en un fichero de Líder. */
export function columnaOrigen(cabecera: string[], datos: string[][]): number | null {
  const i = cabecera.findIndex((c) => normalizar(c) === 'origen')
  if (i < 0) return null
  const valores = datos.map((f) => (f[i] ?? '').trim().toUpperCase()).filter(Boolean)
  return valores.length > 0 && valores.every((v) => v === 'LIDER' || v === 'MANUAL') ? i : null
}

/** Los números internos de la familia y del grupo, que solo lleva un respaldo de SAT-KO. */
export const TITULO_INTERNO = { familia: 'Número interno de la familia', grupo: 'Número interno del grupo/modelo' } as const
export type Internos = { familia: number; grupo: number }
export const columnasInternas = (cabecera: string[]): Internos => {
  const de = (t: string) => cabecera.findIndex((c) => normalizar(c) === normalizar(t))
  return { familia: de(TITULO_INTERNO.familia), grupo: de(TITULO_INTERNO.grupo) }
}

export type Lectura = {
  filas: ArticuloEntrada[]; errores: string[]; columnas: CampoImportacion[]
  /** Códigos que el respaldo trae como MANUAL (pendientes de Líder): no pueden ir por la importación de Líder. */
  manuales: Set<string>
}

const ERROR_EXCEL = /^#(N\/[AD]|¡?REF!|¡?VALUE!|¡?VALOR!|¡?DIV\/0!|¿?NAME\?|¿?NOMBRE\?|¡?NUM!|¡?NULL!|¡?NULO!)$/

/** Convierte las filas del fichero (sin la cabecera) en artículos, y lista lo que está mal, con su número de fila.
 *  Una columna que no viene, o una celda vacía, NO se manda: el dato guardado se conserva (en un artículo nuevo queda
 *  vacío, y «vigente» por defecto). Un valor que no se entiende es un error: no se adivina. */
export function convertirFilas(datos: string[][], col: Correspondencia, { primera = 2, origen = null, internos = null }: {
  /** Número de fila del fichero de la primera fila de `datos` (2 si la cabecera es la 1). */
  primera?: number
  /** Columna «Origen», si es un respaldo de SAT-KO (columnaOrigen). */
  origen?: number | null
  /** Columnas con los números internos (columnasInternas). Solo se miran en un respaldo. */
  internos?: Internos | null
} = {}): Lectura {
  const manuales = new Set<string>()
  const filas: ArticuloEntrada[] = []
  const errores: string[] = []
  const vistos = new Map<string, number>()
  const celda = (f: string[], c: CampoImportacion) => (col[c] == null ? '' : (f[col[c]!] ?? '').trim())
  datos.forEach((f, i) => {
    const n = i + primera
    const codigo = celda(f, 'codigo'), descripcion = celda(f, 'descripcion')
    if (!f.some((x) => x.trim() !== '')) return
    const rota = CAMPOS_IMPORTACION.find((c) => ERROR_EXCEL.test(celda(f, c.campo)))
    if (rota) { errores.push(`Fila ${n}: la celda de ${rota.texto} tiene un error de Excel («${celda(f, rota.campo)}»)`); return }
    if (!codigo) { errores.push(`Fila ${n}: sin código`); return }
    if (!descripcion) { errores.push(`Fila ${n}: el artículo ${codigo} no tiene descripción`); return }
    if (vistos.has(codigo)) { errores.push(`Fila ${n}: el código ${codigo} ya venía en la fila ${vistos.get(codigo)}`); return }
    vistos.set(codigo, n)
    const a: ArticuloEntrada = { codigo, descripcion }
    const mal = (que: string, campo: CampoImportacion) => errores.push(`Fila ${n}: ${que} de ${codigo} no se entiende («${celda(f, campo)}»)`)
    if (celda(f, 'pvp')) { const v = aCentimos(celda(f, 'pvp')); if (Number.isNaN(v)) return void mal('el precio', 'pvp'); a.pvp_centimos = v }
    if (celda(f, 'iva')) { const v = aPorcentaje(celda(f, 'iva')); if (Number.isNaN(v)) return void mal('el IVA', 'iva'); a.iva_porcentaje = v }
    if (celda(f, 'servicio')) { const v = aSiNo(celda(f, 'servicio')); if (v == null) return void mal('«es de servicio»', 'servicio'); a.es_servicio = v }
    if (celda(f, 'vigente')) { const v = aSiNo(celda(f, 'vigente')); if (v == null) return void mal('«vigente»', 'vigente'); a.vigente = v }
    if (celda(f, 'familia_codigo')) a.familia_codigo = celda(f, 'familia_codigo')
    if (celda(f, 'familia_nombre')) a.familia_nombre = celda(f, 'familia_nombre')
    if (celda(f, 'grupo_codigo')) a.grupo_codigo = celda(f, 'grupo_codigo')
    if (celda(f, 'grupo_nombre')) a.grupo_nombre = celda(f, 'grupo_nombre')
    if (origen != null && internos) for (const que of ['familia', 'grupo'] as const) { const v = (f[internos[que]] ?? '').trim(); if (/^\d{1,15}$/.test(v)) a[`${que}_id`] = Number(v) }
    if (celda(f, 'unidad')) a.unidad = celda(f, 'unidad')
    if (origen != null && (f[origen] ?? '').trim().toUpperCase() === 'MANUAL') manuales.add(codigo)
    filas.push(a)
  })
  const columnas = CAMPOS_IMPORTACION.map((c) => c.campo).filter((c) => col[c] != null)
  return { filas, errores, columnas, manuales }
}

// ----------------------------------------------------------------------------- coberturas y piezas cambiadas (#545)

/** Código de una cobertura: TOTAL, SELECT (la BÁSICA) o las que cree administración en Datos → Coberturas. */
export type CodigoCobertura = string
// Administración, 24/12/2026: la «SELECT» pasa a llamarse BÁSICA. Es solo el nombre que se ve: el código en la base sigue siendo SELECT.
const NOMBRES_DE_SIEMPRE: Record<string, string> = { TOTAL: 'Cobertura TOTAL', SELECT: 'Cobertura BÁSICA' }
/** Nombre de una cobertura: el de la base si se tiene; si no, el de siempre. */
export const nombreCobertura = (codigo: string, deLaBase?: string | null) => deLaBase || NOMBRES_DE_SIEMPRE[codigo] || codigo

export type CoberturaElegible = { codigo: CodigoCobertura; nombre: string
  /** Sin definir si la base aún no tiene los parámetros (migración 20261224130000 sin aplicar). */
  activa?: boolean; explicacion?: string | null; viajes_ida?: number | null; viajes_vuelta?: number | null; cubre_mal_uso?: boolean }
/** Catálogo de coberturas (R6), también las desactivadas. null si la base aún no lo tiene. */
export async function leerCoberturas(cliente: SupabaseClient): Promise<CoberturaElegible[] | null> {
  const leer = (c: string) => cliente.from('coberturas').select(c).order('orden')
  let { data, error } = await leer('codigo, nombre, orden, activa, explicacion, viajes_ida, viajes_vuelta, cubre_mal_uso')
  if (error?.code === '42703') ({ data, error } = await leer('codigo, nombre, orden'))
  if (error) { if (faltaTabla(error)) return null; throw new Error(error.message) }
  // Sin parámetros en la base, el nombre de SELECT todavía es el antiguo: se enseña el nuevo.
  return ((data ?? []) as unknown as CoberturaElegible[]).map((c) => (c.activa === undefined ? { codigo: c.codigo, nombre: nombreCobertura(c.codigo) } : c))
}

/** Cobertura contratada de un plan. undefined si la base aún no tiene la columna. */
export async function leerCoberturaPlan(cliente: SupabaseClient, planId: string): Promise<CodigoCobertura | null | undefined> {
  const { data, error } = await cliente.from('planes').select('cobertura').eq('id', planId).limit(1)
  if (error) { if (error.code === '42703' || /cobertura/.test(error.message ?? '')) return undefined; throw new Error(error.message) }
  return ((data ?? [])[0] as { cobertura?: CodigoCobertura | null } | undefined)?.cobertura ?? null
}

export const guardarCoberturaPlan = (cliente: SupabaseClient, usuarioId: string, clave: string, planId: string, cobertura: CodigoCobertura | null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_plan_cobertura', { p_clave: clave, p_plan_id: planId, p_cobertura: cobertura })

export type OpcionPieza = {
  articulo_id: number; codigo: string; descripcion: string; cantidad_habitual: number; cobertura: CodigoCobertura | null
  /** true: la cobertura la incluye · false: no (es cargo) · null: las coberturas del modelo están sin revisar (no se sabe). */
  cubierta: boolean | null; anotada_id: number | null; anotada_cantidad: number | null
  cargo: 'SIN_CARGO' | 'POR_REVISAR' | 'PENDIENTE_COBERTURA' | null
  /** false: la pieza está anotada pero ya no forma parte del escandallo del modelo. */
  en_escandallo?: boolean
  // Desde el 24/12/2026 (20261224130000). Sin definir: la base aún no pide la causa y las piezas van en línea, sin cola.
  cobertura_nombre?: string | null
  /** Las causas que se pueden elegir y, de ellas, con cuáles la pieza no está cubierta. */
  causas?: Causa[]; causas_fuera?: Causa[]
  anotada_causa?: Causa | null; anotada_transporte_por?: TransportePor | null
}

/** Piezas del modelo de un equipo del trabajo, con su cobertura y si ya están anotadas. null si la base aún no tiene la
 *  función (la pantalla no enseña nada). */
export async function leerOpcionesPiezas(cliente: SupabaseClient, trabajoEquipoId: number): Promise<OpcionPieza[] | null> {
  const { data, error } = await cliente.rpc('fn_trabajo_piezas_opciones', { p_trabajo_equipo_id: trabajoEquipoId })
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883' || /Could not find the function/i.test(error.message ?? '')) return null
    throw new Error(error.message)
  }
  return (data ?? []) as OpcionPieza[]
}

export const marcarPieza = (cliente: SupabaseClient, usuarioId: string, clave: string, trabajoEquipoId: number, articuloId: number, cantidad: number,
  /** Solo si la base ya la pide (24/12/2026). */
  causa: { causa: Causa; transporte_por?: TransportePor } | null = null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_pieza_marcar',
    { p_clave: clave, p_trabajo_equipo_id: trabajoEquipoId, p_articulo_id: articuloId, p_cantidad: cantidad,
      ...(causa ? { p_causa: causa.causa, p_transporte_por: causa.transporte_por ?? null } : {}) })

export const quitarPieza = (cliente: SupabaseClient, usuarioId: string, clave: string, trabajoPiezaId: number) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_pieza_quitar', { p_clave: clave, p_trabajo_pieza_id: trabajoPiezaId })

/** Cuándo se declararon revisadas las coberturas del modelo. undefined si la base aún no lo admite. */
export async function leerCoberturaDefinida(cliente: SupabaseClient, modeloId: number): Promise<string | null | undefined> {
  const { data, error } = await cliente.from('modelos_equipos').select('cobertura_definida_en').eq('id', modeloId).limit(1)
  if (error) { if (error.code === '42703' || /cobertura_definida/.test(error.message ?? '')) return undefined; throw new Error(error.message) }
  return ((data ?? [])[0] as { cobertura_definida_en?: string | null } | undefined)?.cobertura_definida_en ?? null
}

export const marcarCoberturaDefinida = (cliente: SupabaseClient, usuarioId: string, clave: string, modeloId: number, definida: boolean) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_modelo_cobertura_definida', { p_clave: clave, p_modelo_id: modeloId, p_definida: definida })

export type CargoPorRevisar = {
  id: number; trabajo_id: number; cantidad: number; cargo: 'POR_REVISAR' | 'PENDIENTE_COBERTURA'; cobertura: CodigoCobertura | null
  anotado_en: string; articulo: { codigo: string; descripcion: string; pvp_centimos: number | null } | null
  causa?: Causa; transporte_por?: TransportePor | null; cubierta?: boolean | null; catalogo?: { nombre: string } | null
  /** Estado del trabajo: cerrado = el cargo se pasa a mano en Líder (P1-1 del dictamen, 3.ª vuelta). */
  trabajo?: { estado: string } | null
}

/** Piezas anotadas con cargo, o con la cobertura sin revisar, que la oficina todavía no ha tratado. Las ya revisadas
 *  («ya está en el pedido» o «no se cobra») no salen: así la lista no invita a cobrar dos veces. null si la base aún no lo admite. */
export async function leerCargosPorRevisar(cliente: SupabaseClient): Promise<CargoPorRevisar[] | null> {
  const base = 'id, trabajo_id, cantidad, cargo, cobertura, anotado_en, articulo:articulos(codigo, descripcion, pvp_centimos), trabajo:trabajos(estado)'
  const leer = (c: string) => cliente.from('trabajo_piezas').select(c)
    .is('baja_en', null).is('revision', null).neq('cargo', 'SIN_CARGO').order('anotado_en', { ascending: false }).limit(200)
  let { data, error } = await leer(`${base}, causa, transporte_por, cubierta, catalogo:coberturas(nombre)`)
  if (error?.code === '42703') ({ data, error } = await leer(base))
  if (error) { if (faltaTabla(error)) return null; throw new Error(error.message) }
  return (data ?? []) as unknown as CargoPorRevisar[]
}

/** P1-2 (2.ª vuelta): la oficina deja constancia de lo que hizo con un cargo. No escribe en el pedido. */
export const revisarCargo = (cliente: SupabaseClient, usuarioId: string, clave: string, trabajoPiezaId: number,
  revision: 'EN_PEDIDO' | 'NO_SE_COBRA', nota: string | null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_pieza_revisar', { p_clave: clave, p_trabajo_pieza_id: trabajoPiezaId, p_revision: revision, p_nota: nota })
