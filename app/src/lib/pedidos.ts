// Pedidos para el ERP (#118). La pantalla solo llama a funciones de la base de datos (#117, #50, #51):
//   · fn_pedido_lineas_propuesta(p_plan_id)           artículos del último pedido del plan (o, si nunca tuvo,
//     los del cliente sin cantidad) con el último precio de ese artículo para el cliente y de dónde sale
//   · fn_pedido_propuesta(p_plan_id)                  las mismas, con el precio pactado o el de tarifa si lo hay (24/12/2026)
//   · fn_pedidos_preparar(p_clave, p_pedidos, p_fecha) abre un trabajo por plan, guarda sus líneas y
//     genera el fichero en una operación; devuelve fichero_id, nombre_fichero y contenido (bytes cp1252)
//   · fn_pedidos_marcar_importado / fn_pedidos_retirar / fn_pedidos_confirmar_revision
// Cantidades × 100 (centésimas) y precios en céntimos, como el fichero del ERP. Nada se escribe en el ERP.
// Repositorio público: sin datos.
import { paginadaEn } from './salidaCandidatos'
import type { SupabaseClient } from '@supabase/supabase-js'
import { enTrozos } from './enTrozos'
import { rpcComoUsuario } from './cola/envio'
import { faltaEnLaBase } from './coberturas'

/**
 * precioDe: de dónde sale el precio propuesto. 'PEDIDO': último pedido de KO-MTO del cliente con ese
 * artículo (plan y fecha); 'ALBARAN': último albarán del ERP (precio neto; sin plan).
 */
/** Desde el 24/12/2026 también 'PACTADO' (precio pactado del plan) y 'TARIFA' (tarifa SAT en vigor); la fecha es la suya. */
export type PrecioDe = { origen: 'PACTADO' | 'TARIFA' | 'PEDIDO' | 'ALBARAN' | null; plan_id: string | null; fecha: string | null }
export type Linea = { referencia: string; descripcion: string; cantidad: string; precio: string; precioDe?: PrecioDe | null
  /** Por qué hay que revisar la línea antes de usarla (lo dice la base); se quita al escribir el precio. */
  aviso?: string | null }

/** «Último pedido: 9001-01-01 · 02/12/2026» o «Último albarán · 15/10/2026». */
export function textoPrecioDe(d: PrecioDe, fecha: (iso: string) => string): string {
  const f = d.fecha ? ` · ${fecha(d.fecha)}` : ''
  if (d.origen === 'PACTADO') return `Precio pactado${f}`
  if (d.origen === 'TARIFA') return `Tarifa SAT${d.fecha ? ` desde el ${fecha(d.fecha)}` : ''}`
  if (d.origen === 'ALBARAN') return `Último albarán${f}`
  return `Último pedido${d.plan_id ? `: ${d.plan_id}` : ''}${f}`
}
/** propuesta: PLAN = artículos y cantidades del último pedido del plan; CLIENTE = artículos del cliente, sin cantidad. */
export type OrigenPropuesta = 'PLAN' | 'CLIENTE' | null
export type PedidoBorrador = { plan_id: string; titulo: string; equipos: number | null; su_pedido: string; propuesta: OrigenPropuesta; lineas: Linea[] }

export const DESCRIPCION_POR_DEFECTO = 'Mantenimiento equipos de ozono'

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

// ----------------------------------------------------------------------------- números

/** «1», «1,5», «1.50» → número (o null si no es un número). */
function numero(texto: string): number | null {
  const s = texto.trim().replace(/\s/g, '')
  if (!/^\d+([.,]\d+)?$/.test(s)) return null
  return Number(s.replace(',', '.'))
}

/** Cantidad del formulario → centésimas (× 100), mayor que 0; null si no vale. */
export function aCentesimas(texto: string): number | null {
  const n = numero(texto)
  if (n == null) return null
  const c = Math.round(n * 100)
  return c > 0 ? c : null
}

/** Importe de una línea que se está escribiendo, en céntimos; null si aún falta la cantidad o el precio. */
export function importeLinea(l: { cantidad: string; precio: string }): number | null {
  const t = totalPedido([l])
  return t.incompletas ? null : t.centimos
}

/** Precio unitario en euros → céntimos (0 o más); null si no vale. */
export function aCentimos(texto: string): number | null {
  const n = numero(texto)
  return n == null ? null : Math.round(n * 100)
}

const conComa = (n: number, decimales: number) => n.toFixed(decimales).replace('.', ',')
/** Centésimas → «1», «1,5». */
export const textoCantidad = (c: number) => (c % 100 === 0 ? String(c / 100) : conComa(c / 100, 2).replace(/0$/, ''))
/** Céntimos → «12,50». */
export const textoPrecio = (c: number) => conComa(c / 100, 2)

/** Céntimos → «1.234,50 €» (con punto de miles siempre, también en cuatro cifras). */
export function textoEuros(c: number): string {
  const [entero, dec] = (Math.abs(c) / 100).toFixed(2).split('.')
  return `${c < 0 ? '-' : ''}${entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec} €`
}

/**
 * Importe total de un pedido en céntimos: suma de cantidad × precio unitario de cada línea (redondeada por línea).
 * `incompletas` = líneas cuya cantidad o precio aún no es un número (no suman).
 */
export function totalPedido(lineas: { cantidad: string; precio: string }[]): { centimos: number; incompletas: number } {
  let centimos = 0
  let incompletas = 0
  for (const l of lineas) {
    const cant = aCentesimas(l.cantidad)
    const precio = aCentimos(l.precio)
    if (cant == null || precio == null) { incompletas++; continue }
    centimos += Math.round((cant * precio) / 100)
  }
  return { centimos, incompletas }
}

// ----------------------------------------------------------------------------- preparación

type PlanBD = { id: string; cantidad_prevista: number | null; descripcion_equipos: string | null;
  centros: { nombre: string | null; clientes: { nombre: string; codigo_erp: string } | null } | null }
type PropuestaBD = { orden: number; referencia: string; descripcion: string; cantidad_centesimas: number | null; pvp_centimos: number | null
  origen: 'ULTIMO_PEDIDO_PLAN' | 'CLIENTE'; precio_plan_id: string | null; precio_fecha: string | null
  precio_origen?: PrecioDe['origen']; aviso?: string | null }

/** Las líneas propuestas: pactado del plan → tarifa vigente → último precio cobrado. Sin la tarifa en la base, las de siempre. */
async function proponer(cliente: SupabaseClient, planId: string): Promise<PropuestaBD[]> {
  const r = await cliente.rpc('fn_pedido_propuesta', { p_plan_id: planId })
  if (!r.error && Array.isArray(r.data)) return r.data as PropuestaBD[]
  if (r.error && !faltaEnLaBase(r.error)) throw new Error(r.error.message)
  return (comprobar(await cliente.rpc('fn_pedido_lineas_propuesta', { p_plan_id: planId })) ?? []) as PropuestaBD[]
}

/**
 * Planes elegidos con su propuesta: los artículos y cantidades del último pedido del plan o, si nunca
 * tuvo, los artículos del cliente sin cantidad; el precio, el último de ese artículo para el cliente.
 * Sin nada que proponer, una línea vacía.
 */
export async function cargarPreparacion(cliente: SupabaseClient, planIds: string[]): Promise<PedidoBorrador[]> {
  const planes = (comprobar(await cliente.from('planes')
    .select('id, cantidad_prevista, descripcion_equipos, centros(nombre, clientes(nombre, codigo_erp))')
    .in('id', planIds)) ?? []) as unknown as PlanBD[]
  const porId = new Map(planes.map((p) => [p.id, p]))
  const propuestas = await Promise.all(planIds.map(async (id) =>
    await proponer(cliente, id)))
  return planIds.filter((id) => porId.has(id)).map((id) => {
    const p = porId.get(id)!
    const prop = propuestas[planIds.indexOf(id)]
    const titulo = [p.centros?.clientes?.nombre, p.centros?.nombre].filter(Boolean).join(' · ')
    const lineas: Linea[] = prop.length > 0
      ? [...prop].sort((a, b) => a.orden - b.orden).map((l) => ({
          referencia: l.referencia, descripcion: l.descripcion,
          cantidad: l.cantidad_centesimas == null ? '' : textoCantidad(l.cantidad_centesimas),
          precio: l.pvp_centimos == null ? '' : textoPrecio(l.pvp_centimos),
          precioDe: l.precio_origen || l.precio_plan_id
            ? { origen: l.precio_origen ?? (l.precio_plan_id ? 'PEDIDO' : null), plan_id: l.precio_plan_id, fecha: l.precio_fecha } : null,
          ...(l.aviso ? { aviso: l.aviso } : {}),
        }))
      : [{ referencia: '', descripcion: DESCRIPCION_POR_DEFECTO, cantidad: String(p.cantidad_prevista ?? 1), precio: '' }]
    const propuesta: OrigenPropuesta = prop.length === 0 ? null : prop.some((l) => l.origen === 'ULTIMO_PEDIDO_PLAN') ? 'PLAN' : 'CLIENTE'
    return { plan_id: id, titulo, equipos: p.cantidad_prevista, su_pedido: '', propuesta, lineas }
  })
}

export type PedidoBD = { plan_id: string; su_pedido: string | null
  /** #306: técnico elegido para el trabajo (si no se envía, el automático). */
  tecnico_id?: string
  lineas: { referencia: string; descripcion: string; cantidad_centesimas: number; pvp_centimos: number }[] }

/** Comprueba lo que exige la base de datos y prepara `p_pedidos`. */
export function aPedidos(borradores: PedidoBorrador[]): { pedidos: PedidoBD[] } | { error: string } {
  if (borradores.length === 0) return { error: 'No hay planes elegidos.' }
  const pedidos: PedidoBD[] = []
  for (const b of borradores) {
    if (b.lineas.length === 0) return { error: `El pedido de ${b.plan_id} necesita al menos una línea.` }
    const lineas: PedidoBD['lineas'] = []
    for (const [i, l] of b.lineas.entries()) {
      const donde = `${b.plan_id}, línea ${i + 1}`
      if (!l.referencia.trim()) return { error: `${donde}: falta la referencia del artículo.` }
      const cantidad = aCentesimas(l.cantidad)
      if (cantidad == null) return { error: `${donde}: la cantidad tiene que ser mayor que 0 (p. ej. 2 o 1,5); quita la línea si no va.` }
      const precio = aCentimos(l.precio)
      if (precio == null) return { error: `${donde}: falta el precio unitario (en euros, p. ej. 45,00).` }
      lineas.push({ referencia: l.referencia.trim(), descripcion: l.descripcion.trim(), cantidad_centesimas: cantidad, pvp_centimos: precio })
    }
    pedidos.push({ plan_id: b.plan_id, su_pedido: b.su_pedido.trim() || null, lineas })
  }
  return { pedidos }
}

export const preparar = (cliente: SupabaseClient, usuarioId: string, clave: string, pedidos: PedidoBD[], fecha: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_pedidos_preparar', { p_clave: clave, p_pedidos: pedidos, p_fecha: fecha })

// ----------------------------------------------------------------------------- fichero

/**
 * Bytes de un `bytea` tal como lo devuelve la base de datos (PostgREST: texto «\x3b31…» en
 * hexadecimal). Sin recodificar: el fichero va en cp1252, exactamente como lo generó la base de datos.
 */
export function bytesDeBytea(v: unknown): Uint8Array | null {
  if (typeof v !== 'string' || !/^\\x([0-9a-fA-F]{2})*$/.test(v)) return null
  const hex = v.slice(2)
  const b = new Uint8Array(hex.length / 2)
  for (let i = 0; i < b.length; i++) b[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return b
}

/** Descarga el fichero (cp1252, tal cual). */
export function descargar(nombre: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'text/plain;charset=windows-1252' }))
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export type Fichero = { id: number; nombre_fichero: string; trabajo_ids: number[]; estado: 'GENERADO' | 'IMPORTADO_LIDER' | 'ANULADO'
  generado_en: string; importado_en: string | null
  /** De v_pedidos_ficheros_importables: la regla está en la base de datos, la pantalla no la calcula. */
  importable: boolean
  motivo: MotivoNoImportable | null
  /** Fichero posterior que lleva alguno de sus trabajos (motivo SUSTITUIDO). */
  sustituido_por: string | null
  /** Importe valorado en céntimos, sin los trabajos anulados; null si no se sabe. */
  importe?: number | null
  /** Los planes de sus pedidos, en el orden del fichero. */
  planes?: string[] }

export type MotivoNoImportable = 'RETIRADO' | 'YA_IMPORTADO' | 'SUSTITUIDO' | 'CON_AVISOS'
type Regla = { fichero_id: number; importable: boolean; motivo: MotivoNoImportable | null; sustituido_por: string | null }
const COLUMNAS_REGLA = 'fichero_id, importable, motivo, sustituido_por'

/** Por qué un fichero no vale para importar, en una frase. */
export function textoMotivo(r: Pick<Regla, 'motivo' | 'sustituido_por'>): string {
  switch (r.motivo) {
    case 'RETIRADO': return 'El fichero ya está retirado: no vale para importar.'
    case 'YA_IMPORTADO': return 'El fichero ya está importado en el ERP: no vale para importar.'
    case 'SUSTITUIDO': return `Sustituido por ${r.sustituido_por ?? 'otro más nuevo'}: no lo importes.`
    case 'CON_AVISOS': return 'Tiene avisos de cambios posteriores: no vale para importar.'
    default: return 'No vale para importar.'
  }
}

export type Afectado = { fichero_id: number; nombre_fichero: string; estado_fichero: string; trabajo_id: number; plan_id: string
  cambio: string; cambiado_en: string | null; motivo: string | null; accion: string }

const COLUMNAS_FICHERO = 'id, nombre_fichero, trabajo_ids, estado, generado_en, importado_en'
export const PAGINA_FICHEROS = 100

/** La API devuelve como mucho 1.000 filas de una vez: se pide por páginas hasta `tope` (o hasta el final). */
async function porPaginas(pedir: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, tope = Infinity): Promise<Fichero[]> {
  const todas: Fichero[] = []
  while (todas.length < tope) {
    const n = Math.min(1000, tope - todas.length)
    const lote = (comprobar((await pedir(todas.length, todas.length + n - 1)) as { data: Fichero[] | null; error: { message: string } | null }) ?? []) as Fichero[]
    todas.push(...lote)
    if (lote.length < n) break
  }
  return todas
}

/**
 * Ficheros para la lista: TODOS los pendientes de importar y los afectados por cambios (tengan la
 * antigüedad que tengan: necesitan una acción) y, además, los `limite` más recientes.
 * Devuelve también si hay más antiguos que ver.
 */
export async function leerFicheros(cliente: SupabaseClient, afectados: number[] = [], limite = PAGINA_FICHEROS):
  Promise<{ ficheros: Fichero[]; hayMas: boolean }> {
  const [recientes, pendientes, conAviso] = await Promise.all([
    porPaginas((d, h) => cliente.from('pedidos_ficheros').select(COLUMNAS_FICHERO).order('generado_en', { ascending: false }).order('id', { ascending: false }).range(d, h), limite + 1),
    porPaginas((d, h) => cliente.from('pedidos_ficheros').select(COLUMNAS_FICHERO).eq('estado', 'GENERADO').order('generado_en', { ascending: false }).order('id', { ascending: false }).range(d, h)),
    afectados.length === 0 ? Promise.resolve([])
      : cliente.from('pedidos_ficheros').select(COLUMNAS_FICHERO).in('id', afectados).then(comprobar),
  ]) as [Fichero[] | null, Fichero[] | null, Fichero[] | null]
  const r = recientes ?? []
  const todos = new Map<number, Fichero>()
  for (const f of [...r.slice(0, limite), ...(pendientes ?? []), ...(conAviso ?? [])]) todos.set(f.id, f)
  const ficheros = [...todos.values()].sort((a, b) => (a.generado_en < b.generado_en ? 1 : a.generado_en > b.generado_en ? -1 : b.id - a.id))
  // Si se puede importar (y por qué no), de la vista. Un fichero sin fila en la vista no se importa.
  const reglas = await enTrozos<Regla, number>(ficheros.map((f) => f.id), (t) => cliente.from('v_pedidos_ficheros_importables').select(COLUMNAS_REGLA).in('fichero_id', t))
  const porId = new Map(reglas.map((x) => [Number(x.fichero_id), x]))
  for (const f of ficheros) {
    const x = porId.get(f.id)
    f.importable = x?.importable === true
    f.motivo = x?.motivo ?? null
    f.sustituido_por = x?.sustituido_por ?? null
  }
  await ponerImportes(cliente, ficheros)
  return { ficheros, hayMas: r.length > limite }
}

/**
 * Importe de cada fichero, en céntimos (28/12/2026: «que salga el importe valorado»): sus líneas vigentes, sin los trabajos anulados.
 * Es informativo: si no se puede leer, la lista sale igual, sin importe.
 */
async function ponerImportes(cliente: SupabaseClient, ficheros: Fichero[]): Promise<void> {
  const ids = [...new Set(ficheros.flatMap((f) => f.trabajo_ids ?? []).map(Number))]
  if (ids.length === 0) return
  try {
    // Por páginas y en trozos: con más de 1.000 líneas, una sola lectura daría un total corto sin avisar.
    const [trabajos, lineas] = await Promise.all([
      paginadaEn<{ id: number; plan_id: string | null; estado: string }, number>(ids, (t) => cliente.from('trabajos').select('id, plan_id, estado').in('id', t)),
      paginadaEn<LineaPedido & { id: number; trabajo_id: number }, number>(ids, (t) => cliente.from('pedido_lineas')
        .select('id, trabajo_id, cantidad_centesimas, pvp_centimos').in('trabajo_id', t).eq('anulada', false)),
    ])
    const trabajo = new Map(trabajos.map((t) => [Number(t.id), t]))
    const lineasDe = new Map<number, LineaPedido[]>()
    for (const l of lineas) lineasDe.set(Number(l.trabajo_id), [...(lineasDe.get(Number(l.trabajo_id)) ?? []), l])
    for (const f of ficheros) {
      const suyos = (f.trabajo_ids ?? []).map(Number)
      f.planes = suyos.flatMap((x) => trabajo.get(x)?.plan_id ?? [])
      const vivos = suyos.filter((x) => trabajo.get(x)?.estado !== 'ANULADO')
      // Un pedido sin líneas a la vista: no se da un total incompleto.
      f.importe = vivos.length > 0 && vivos.every((x) => lineasDe.has(x)) ? vivos.reduce((n, x) => n + importeLineas(lineasDe.get(x)!), 0) : null
    }
  } catch { /* sin importe */ }
}

/** Los trabajos de un fichero, para enseñar su desglose recién generado. */
export async function trabajosDelFichero(cliente: SupabaseClient, id: number): Promise<number[]> {
  const f = comprobar(await cliente.from('pedidos_ficheros').select('trabajo_ids').eq('id', id).maybeSingle()) as { trabajo_ids: number[] | null } | null
  return (f?.trabajo_ids ?? []).map(Number)
}

// ----------------------------------------------------------------------------- desglose de un fichero

export type LineaPedido = { referencia: string; descripcion: string; cantidad_centesimas: number; pvp_centimos: number }
export type Progreso = { alcance_vigente: number | null; terminados: number; entregados: number; pendientes_entrega: number; completo: boolean }
export type PedidoDelFichero = {
  trabajo_id: number; plan_id: string; titulo: string; su_pedido: string | null
  estado: 'ABIERTO' | 'CERRADO' | 'ANULADO'; abierto_en: string; cerrado_en: string | null
  lineas: LineaPedido[]; progreso: Progreso | null
}

/**
 * Pedidos de un fichero: un trabajo por pedido, con su plan, «Su pedido», sus líneas vigentes y en qué
 * situación está el trabajo (v_trabajos_progreso). Solo lectura; en el orden en que van en el fichero.
 */
export async function leerDesglose(cliente: SupabaseClient, trabajoIds: number[]): Promise<PedidoDelFichero[]> {
  if (trabajoIds.length === 0) return []
  const [trabajos, lineas, progreso] = await Promise.all([
    cliente.from('trabajos').select('id, plan_id, estado, su_pedido, abierto_en, cerrado_en').in('id', trabajoIds).then(comprobar),
    cliente.from('pedido_lineas').select('trabajo_id, orden, referencia, descripcion, cantidad_centesimas, pvp_centimos')
      .in('trabajo_id', trabajoIds).eq('anulada', false).order('orden').then(comprobar),
    cliente.from('v_trabajos_progreso').select('trabajo_id, alcance_vigente, terminados, entregados, pendientes_entrega, completo')
      .in('trabajo_id', trabajoIds).then(comprobar),
  ]) as [
    { id: number; plan_id: string; estado: PedidoDelFichero['estado']; su_pedido: string | null; abierto_en: string; cerrado_en: string | null }[] | null,
    (LineaPedido & { trabajo_id: number; orden: number })[] | null,
    (Progreso & { trabajo_id: number })[] | null,
  ]
  const ts = trabajos ?? []
  const planIds = [...new Set(ts.map((t) => t.plan_id))]
  const planes = planIds.length === 0 ? [] : (comprobar(await cliente.from('planes')
    .select('id, centros(nombre, clientes(nombre))').in('id', planIds)) ?? []) as unknown as
    { id: string; centros: { nombre: string | null; clientes: { nombre: string | null } | null } | null }[]
  const titulo = new Map(planes.map((p) => [p.id, [p.centros?.clientes?.nombre, p.centros?.nombre].filter(Boolean).join(' · ')]))
  const porTrabajo = new Map(ts.map((t) => [Number(t.id), t]))
  return trabajoIds.filter((id) => porTrabajo.has(id)).map((id) => {
    const t = porTrabajo.get(id)!
    const pr = (progreso ?? []).find((x) => Number(x.trabajo_id) === id)
    return {
      trabajo_id: id, plan_id: t.plan_id, titulo: titulo.get(t.plan_id) ?? '', su_pedido: t.su_pedido,
      estado: t.estado, abierto_en: t.abierto_en, cerrado_en: t.cerrado_en,
      lineas: (lineas ?? []).filter((l) => Number(l.trabajo_id) === id).sort((a, b) => a.orden - b.orden)
        .map(({ referencia, descripcion, cantidad_centesimas, pvp_centimos }) => ({ referencia, descripcion, cantidad_centesimas, pvp_centimos })),
      progreso: pr ? { alcance_vigente: pr.alcance_vigente, terminados: pr.terminados, entregados: pr.entregados,
        pendientes_entrega: pr.pendientes_entrega, completo: pr.completo } : null,
    }
  })
}

/** Importe de las líneas guardadas, en céntimos (cantidad en centésimas × precio en céntimos). */
export const importeLineas = (ls: LineaPedido[]) => ls.reduce((s, l) => s + Math.round((l.cantidad_centesimas * l.pvp_centimos) / 100), 0)

/** En qué está el trabajo del pedido, en pocas palabras. */
export function situacionTrabajo(p: Pick<PedidoDelFichero, 'estado' | 'progreso'>): string {
  if (p.estado === 'ANULADO') return 'Trabajo anulado'
  if (p.estado === 'CERRADO') return 'Hecho: trabajo cerrado'
  const pr = p.progreso
  const total = pr?.alcance_vigente ?? null
  if (!pr || (pr.terminados === 0 && pr.entregados === 0)) return 'Abierto: sin equipos terminados todavía'
  const de = total != null ? ` de ${total}` : ''
  if (pr.completo && pr.pendientes_entrega === 0) return `Abierto: ${pr.entregados}${de} entregados, falta cerrar`
  if (pr.pendientes_entrega > 0) return `Abierto: ${pr.terminados}${de} terminados, ${pr.pendientes_entrega} por entregar`
  return `Abierto: ${pr.terminados}${de} terminados`
}

export async function leerAfectados(cliente: SupabaseClient): Promise<Afectado[]> {
  return (comprobar(await cliente.from('v_pedidos_afectados').select('*').order('fichero_id')) ?? []) as Afectado[]
}

export async function contenidoFichero(cliente: SupabaseClient, id: number): Promise<Uint8Array | null> {
  const f = comprobar(await cliente.from('pedidos_ficheros').select('contenido').eq('id', id).maybeSingle()) as { contenido: unknown } | null
  return bytesDeBytea(f?.contenido)
}

/**
 * Contenido para IMPORTAR en el ERP: al pedir la descarga se vuelve a leer la vista
 * v_pedidos_ficheros_importables, sin fiarse de lo que muestre la pantalla (otra sesión puede haberlo
 * retirado, importado o sustituido, o un trabajo puede haberse anulado después).
 */
export async function contenidoParaImportar(cliente: SupabaseClient, id: number):
  Promise<{ bytes: Uint8Array } | { motivo: string }> {
  const regla = comprobar(await cliente.from('v_pedidos_ficheros_importables').select(COLUMNAS_REGLA)
    .eq('fichero_id', id).maybeSingle()) as Regla | null
  if (!regla) return { motivo: 'El fichero ya no existe.' }
  if (regla.importable !== true) return { motivo: textoMotivo(regla) }
  const bytes = await contenidoFichero(cliente, id)
  return bytes ? { bytes } : { motivo: 'El fichero no tiene contenido guardado.' }
}

/** Nombre de una copia que NO vale para importar (para que no se confunda con el bueno). */
export const nombreCopia = (nombre: string) => `NO-IMPORTAR_${nombre}`

export const marcarImportado = (cliente: SupabaseClient, usuarioId: string, clave: string, ficheroId: number) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_pedidos_marcar_importado', { p_clave: clave, p_fichero_id: ficheroId })

export const retirar = (cliente: SupabaseClient, usuarioId: string, clave: string, ficheroId: number, motivo: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_pedidos_retirar', { p_clave: clave, p_fichero_id: ficheroId, p_motivo: motivo })

export const confirmarRevision = (cliente: SupabaseClient, usuarioId: string, clave: string, ficheroId: number, nota: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_pedidos_confirmar_revision', { p_clave: clave, p_fichero_id: ficheroId, p_nota: nota })

export const TEXTO_ESTADO_FICHERO: Record<Fichero['estado'], string> = {
  GENERADO: 'Pendiente de importar', IMPORTADO_LIDER: 'Importado en el ERP', ANULADO: 'Retirado',
}
