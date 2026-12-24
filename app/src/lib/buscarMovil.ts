// Buscador único del móvil de administración: cliente, centro, plan, trabajo (T-nnnnn) y equipo (nº de serie o pegatina).
//  · Clientes, centros, planes y trabajos abiertos se leen UNA vez al entrar (las mismas lecturas que Datos) y se busca en el propio
//    móvil: sin acentos, al momento y sin preguntar a la base con cada letra.
//  · Los equipos son muchos: se piden a la base solo los que coinciden, al dejar de escribir y con 3 letras o más.
//  · Un T-nnnnn se busca también entre los cerrados, por su número.
// Lo que cada cuenta puede ver lo decide la base. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { normal } from './arbolDatos'
import { patron } from './bajaEquipos'
import { contactoDe, leerCorrecciones, type CentroLeido } from './contactosCentro'
import { anidado, listar, type Fila } from './datosMaestros'
import { pegatinaBuscada, textoSerie } from './pegatina'
import { codigoTrabajo } from './trabajoCodigo'

export type ClaseResultado = 'trabajos' | 'clientes' | 'centros' | 'planes' | 'equipos'
export const TITULO_CLASE: Record<ClaseResultado, string> = { trabajos: 'Trabajos', clientes: 'Clientes', centros: 'Centros', planes: 'Planes', equipos: 'Equipos' }
export type Resultado = { clave: string; clase: ClaseResultado; titulo: string; detalle: string; a: string; telefono: string | null
  /** «Cerrado», «De baja»… Vacío si no hay nada que decir. */
  nota?: string; tipo?: string }
type Indexado = Resultado & { busca: string }
export type Indice = { filas: Indexado[]; telefonoCentro: Map<number, string | null> }

type FilaTrabajo = { id: number; tipo: string; estado: string; plan_id: string | null; centro_id: number | null }
const PAGINA = 1000
const COLUMNAS_TRABAJO = 'id, tipo, estado, plan_id, centro_id'
const unir = (...x: unknown[]) => x.map((v) => (v == null ? '' : String(v).trim())).filter(Boolean).join(' · ')
const seg = (v: unknown) => encodeURIComponent(String(v))

export async function cargarIndice(cliente: SupabaseClient): Promise<Indice> {
  const [clientes, centros, planes, trabajos, correcciones] = await Promise.all([
    listar(cliente, 'clientes'), listar(cliente, 'centros'), listar(cliente, 'planes'),
    leerAbiertos(cliente), leerCorrecciones(cliente),
  ])
  return construirIndice(clientes, centros, planes, trabajos, correcciones)
}

async function leerAbiertos(cliente: SupabaseClient): Promise<FilaTrabajo[]> {
  const filas: FilaTrabajo[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const r = await cliente.from('trabajos').select(COLUMNAS_TRABAJO).eq('estado', 'ABIERTO').order('id').range(desde, desde + PAGINA - 1)
    if (r.error) throw new Error(r.error.message)
    filas.push(...((r.data ?? []) as unknown as FilaTrabajo[]))
    if ((r.data ?? []).length < PAGINA) return filas
  }
}

export function construirIndice(clientes: Fila[], centros: Fila[], planes: Fila[], trabajos: FilaTrabajo[], correcciones: Awaited<ReturnType<typeof leerCorrecciones>>): Indice {
  const centro = new Map(centros.map((c) => [Number(c.id), c]))
  const telefonoCentro = new Map(centros.map((c) => [Number(c.id), contactoDe(c as unknown as CentroLeido, correcciones).telefono]))
  const planDe = new Map(planes.map((p) => [String(p.id), p]))
  const nombreCliente = (c: Fila | undefined) => (c ? String(anidado(c, 'clientes', 'nombre') ?? '') : '')
  const codigoCentro = (c: Fila) => [anidado(c, 'clientes', 'codigo_erp'), c.numero].filter(Boolean).join('-')
  const baja = (f: Fila) => (f.activo === false ? 'De baja' : undefined)
  const filas: Indexado[] = []
  for (const t of trabajos) filas.push(deTrabajo(t, centro.get(Number(t.centro_id ?? planDe.get(t.plan_id ?? '')?.centro_id)), telefonoCentro))
  for (const c of clientes) {
    // El teléfono es de cada centro: solo se ofrece llamar al cliente si no hay duda de a cuál.
    const suyos = centros.filter((x) => Number(x.cliente_id) === Number(c.id) && x.activo !== false && telefonoCentro.get(Number(x.id)))
    filas.push({ clave: `c${c.id}`, clase: 'clientes', titulo: String(c.nombre ?? ''), detalle: unir(c.codigo_erp, c.nombre_comercial), nota: baja(c),
      a: `/datos/clientes/${seg(c.id)}`, telefono: suyos.length === 1 ? telefonoCentro.get(Number(suyos[0].id)) ?? null : null,
      busca: normal(unir(c.codigo_erp, c.nombre, c.nombre_comercial)) })
  }
  for (const c of centros) {
    filas.push({ clave: `s${c.id}`, clase: 'centros', titulo: String(c.nombre || nombreCliente(c)), detalle: unir(codigoCentro(c), nombreCliente(c), c.poblacion), nota: baja(c),
      a: `/datos/centros/${seg(c.id)}`, telefono: telefonoCentro.get(Number(c.id)) ?? null,
      busca: normal(unir(codigoCentro(c), c.nombre, nombreCliente(c), c.poblacion)) })
  }
  for (const p of planes) {
    const c = centro.get(Number(p.centro_id))
    filas.push({ clave: `p${p.id}`, clase: 'planes', titulo: String(p.id), detalle: unir(nombreCliente(c), c?.nombre, c?.poblacion), nota: baja(p),
      a: `/planes/${seg(p.id)}`, telefono: telefonoCentro.get(Number(p.centro_id)) ?? null,
      busca: normal(unir(p.id, nombreCliente(c), c?.nombre, c?.poblacion)) })
  }
  return { filas, telefonoCentro }
}

function deTrabajo(t: FilaTrabajo, c: Fila | undefined, telefonos: Map<number, string | null>): Indexado {
  const cliente = c ? String(anidado(c, 'clientes', 'nombre') ?? '') : ''
  return { clave: `t${t.id}`, clase: 'trabajos', titulo: codigoTrabajo(Number(t.id)), detalle: unir(cliente, c?.nombre) || 'Sin cliente ni centro', tipo: t.tipo,
    nota: t.estado === 'CERRADO' ? 'Cerrado' : t.estado === 'ANULADO' ? 'Anulado' : undefined,
    a: `/trabajos/${t.id}`, telefono: c ? telefonos.get(Number(c.id)) ?? null : null,
    busca: normal(unir(codigoTrabajo(Number(t.id)), t.plan_id, cliente, c?.nombre, c?.poblacion)) }
}

/** «T-9», «t00009» o «9» → 9; si no puede ser un trabajo, null. */
export function numeroDeTrabajo(texto: string): number | null {
  const m = /^t?-?(\d{1,9})$/i.exec(texto.trim())
  const n = m ? Number(m[1]) : 0
  return n > 0 ? n : null
}

/** Coincide si están todas las palabras. Lo que empieza por lo escrito, primero; luego lo que lo lleva seguido; lo de baja, al final. */
export function buscarEnIndice(indice: Indice, texto: string): Resultado[] {
  const q = normal(texto.trim())
  if (q.length < 2) return []
  const palabras = q.split(/\s+/)
  const codigo = /^t-?\d/i.test(q) ? numeroDeTrabajo(q) : null
  const peso = (f: Indexado) => (f.nota === 'De baja' ? 2 : 0) + (normal(f.titulo).startsWith(q) || f.busca.startsWith(q) ? 0 : f.busca.includes(q) ? 0.5 : 1)
  return indice.filas
    .filter((f) => (codigo != null ? f.clave === `t${codigo}` : palabras.every((p) => f.busca.includes(p))))
    .sort((a, b) => peso(a) - peso(b) || a.titulo.localeCompare(b.titulo, 'es', { numeric: true }))
}

export const MAX_EQUIPOS = 20

/** Lo que se pregunta a la base al dejar de escribir: el trabajo de ese número (esté abierto o no) y los equipos por nº de serie o pegatina. */
export async function buscarEnBase(cliente: SupabaseClient, texto: string, telefonos: Map<number, string | null>): Promise<Resultado[]> {
  const t = texto.trim()
  const numero = numeroDeTrabajo(t)
  const pegatina = pegatinaBuscada(t)
  const conEquipos = pegatina != null || (t.length >= 3 && !/^t-?\d+$/i.test(t))
  const trabajo = numero == null ? [] : await (async () => {
    const r = await cliente.from('trabajos').select(`${COLUMNAS_TRABAJO}, centros(id, nombre, clientes(nombre)), planes(centros(id, nombre, clientes(nombre)))`).eq('id', numero).limit(1)
    if (r.error) throw new Error(r.error.message)
    return ((r.data ?? []) as unknown as (FilaTrabajo & { centros?: Fila | null; planes?: { centros?: Fila | null } | null })[])
      .map((x) => deTrabajo(x, x.centros ?? x.planes?.centros ?? undefined, telefonos))
  })()
  if (!conEquipos) return trabajo
  const base = cliente.from('equipos').select('id, centro_id, modelo, numero_serie, activo, centros(nombre, clientes(nombre))')
  const r = await (pegatina ? base.eq('numero_serie', pegatina) : base.ilike('numero_serie', patron(t))).order('id').limit(MAX_EQUIPOS)
  if (r.error) throw new Error(r.error.message)
  return [...trabajo, ...((r.data ?? []) as unknown as Fila[]).map((e): Resultado => ({
    clave: `e${e.id}`, clase: 'equipos', titulo: String(e.modelo ?? 'Equipo'), a: `/equipos/${seg(e.id)}`, nota: e.activo === false ? 'De baja' : undefined,
    detalle: unir(e.numero_serie ? (textoSerie(String(e.numero_serie)).startsWith('pegatina') ? textoSerie(String(e.numero_serie)) : `nº ${e.numero_serie}`) : '',
      anidado(e, 'centros', 'clientes', 'nombre'), anidado(e, 'centros', 'nombre')),
    telefono: telefonos.get(Number(e.centro_id)) ?? null,
  }))]
}

const ORDEN: ClaseResultado[] = ['trabajos', 'equipos', 'clientes', 'centros', 'planes']
/** Agrupa por clase, sin repetir (el trabajo abierto puede venir de los dos sitios). */
export function agrupar(resultados: Resultado[]): { clase: ClaseResultado; filas: Resultado[] }[] {
  const vistos = new Set<string>()
  const unicos = resultados.filter((r) => !vistos.has(r.clave) && vistos.add(r.clave))
  return ORDEN.map((clase) => ({ clase, filas: unicos.filter((r) => r.clase === clase) })).filter((g) => g.filas.length > 0)
}
