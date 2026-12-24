// Familias y grupos/modelos de artículos (administración, 24/12/2026). Cada artículo tiene como mucho una familia (familia_id) y como
// mucho un grupo (grupo_id), independientes. Las dos cosas se manejan igual y aquí se llaman «apartados»: las familias van en
// árbol y los grupos no, aunque un grupo puede decir de qué familia es. NO son los modelos de equipos (modelos_equipos).
// Se leen de v_familias_articulos y v_grupos_articulos y se escriben SOLO con fn_familia_articulos_guardar y
// fn_grupo_articulos_guardar (Oficina y Administración). Sin la migración aplicada, leerApartados devuelve null: la familia sigue
// siendo un texto, igual que antes, y no hay grupos. Lo que no existe no se crea nunca solo: aquí solo se mira y se propone.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type Que = 'familia' | 'grupo'

/** Cómo se dice cada cosa. */
export const TEXTO = {
  familia: { uno: 'familia', varios: 'familias', Uno: 'Familia', nuevo: 'nueva', un: 'una', el: 'la', El: 'La', Ya: 'Ya hay una familia', activo: 'activa', Activo: 'Activa', desactivado: 'desactivada', Desactivado: 'Desactivada',
    mismo: 'la misma', sin: 'Sin familia', pestana: 'Familias de artículos', ruta: 'familias-articulos', de: 'Cuelga de', ninguno: 'Ninguna: es de las principales', ninguna: 'Ninguna' },
  grupo: { uno: 'grupo/modelo', varios: 'grupos/modelos', Uno: 'Grupo/modelo', nuevo: 'nuevo', un: 'un', el: 'el', El: 'El', Ya: 'Ya hay un grupo/modelo', activo: 'activo', Activo: 'Activo', desactivado: 'desactivado', Desactivado: 'Desactivado',
    mismo: 'el mismo', sin: 'Sin grupo', pestana: 'Grupos/modelos de artículos', ruta: 'grupos-articulos', de: 'Familia', ninguno: 'Sin familia', ninguna: 'Ninguno' },
} as const

export type Apartado = {
  id: number; codigo: string | null; nombre: string; activo: boolean
  /** Solo las familias: de cuál cuelga. En un grupo, siempre vacío. */
  familia_padre_id: number | null
  /** Solo los grupos: de qué familia es, si se ha dicho. */
  familia_id?: number | null
  /** Cuántos artículos tiene directamente, vigentes o no. */
  articulos: number
}
/** Lo que hay en la base. null: aún no está la migración. */
export type Apartados = Record<Que, Apartado[]> | null

async function leerUnos(cliente: SupabaseClient, que: Que): Promise<Apartado[] | null> {
  const todos: Apartado[] = []
  for (;;) {
    const { data, error } = await cliente.from(que === 'familia' ? 'v_familias_articulos' : 'v_grupos_articulos')
      .select(`id, codigo, nombre, ${que === 'familia' ? 'familia_padre_id' : 'familia_id'}, activo, articulos`).order('id').range(todos.length, todos.length + 999)
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') return null
      throw new Error(error.message)
    }
    const pagina = (data ?? []) as unknown as Apartado[]
    todos.push(...pagina.map((x) => (que === 'grupo' ? { ...x, familia_padre_id: null } : x)))
    if (pagina.length < 1000) return todos
  }
}
/** Todas las familias y todos los grupos, también los desactivados. null si la base aún no los tiene. */
export async function leerApartados(cliente: SupabaseClient): Promise<Apartados> {
  const [familia, grupo] = await Promise.all([leerUnos(cliente, 'familia'), leerUnos(cliente, 'grupo')])
  return familia && grupo ? { familia, grupo } : null
}

export type ArticuloDeApartado = { id: number; codigo: string; descripcion: string; vigente: boolean }
/** Los primeros artículos de una familia o de un grupo, por código. */
export async function leerArticulosDe(cliente: SupabaseClient, que: Que, id: number, cuantos: number): Promise<ArticuloDeApartado[]> {
  const { data, error } = await cliente.from('articulos').select('id, codigo, descripcion, vigente').eq(`${que}_id`, id).order('codigo').limit(cuantos)
  if (error) throw new Error(error.message)
  return (data ?? []) as ArticuloDeApartado[]
}

/** Sin `id`, lo crea. Con `id`, cambia solo lo que se manda. Devuelve su número. */
export type ApartadoEntrada = { id?: number; codigo?: string | null; nombre?: string; familia_padre_id?: number | null; familia_id?: number | null; activo?: boolean }
export const guardarApartado = (cliente: SupabaseClient, usuarioId: string, que: Que, clave: string, datos: ApartadoEntrada) =>
  rpcComoUsuario(cliente, usuarioId, `fn_${que}_articulos_guardar`, { p_clave: clave, [`p_${que}`]: datos })

/** El mismo criterio que fn_catalogo_normalizar: sin mayúsculas, tildes ni espacios sobrantes. */
export const normalizarNombre = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
/** Como se guarda: sin espacios sobrantes. */
export const limpiarNombre = (s: string) => s.replace(/\s+/g, ' ').trim()

// ----------------------------------------------------------------------------- el árbol

export type ArbolApartados = {
  porId: Map<number, Apartado>
  /** De la primera a ella: «Repuestos › Lámparas». */
  ruta: (f: Apartado) => string
  /** Solo de quién cuelga: «Repuestos». Vacío si no cuelga de ninguna. */
  encima: (f: Apartado) => string
  /** Las que cuelgan de ella, a cualquier nivel. */
  debajo: (id: number) => Set<number>
  /** Cada una debajo de la que cuelga; dentro de cada sitio, por código y nombre. */
  enOrden: { f: Apartado; nivel: number }[]
}

const letras = new Intl.Collator('es', { numeric: true })
const orden = (a: Apartado, b: Apartado) => Number(a.codigo == null) - Number(b.codigo == null)
  || letras.compare(a.codigo ?? '', b.codigo ?? '') || letras.compare(a.nombre, b.nombre)

export function arbolApartados(lista: Apartado[]): ArbolApartados {
  const porId = new Map(lista.map((f) => [f.id, f]))
  const hijas = new Map<number | null, Apartado[]>()
  for (const f of lista) {
    const p = f.familia_padre_id != null && porId.has(f.familia_padre_id) ? f.familia_padre_id : null
    hijas.set(p, [...(hijas.get(p) ?? []), f])
  }
  const nombres = (f: Apartado | undefined): string[] => (f ? [...nombres(porId.get(f.familia_padre_id ?? -1)), f.nombre] : [])
  const enOrden: ArbolApartados['enOrden'] = []
  const bajar = (p: number | null, nivel: number) => { for (const f of (hijas.get(p) ?? []).sort(orden)) { enOrden.push({ f, nivel }); bajar(f.id, nivel + 1) } }
  bajar(null, 0)
  const debajo = (id: number): Set<number> => new Set((hijas.get(id) ?? []).flatMap((h) => [h.id, ...debajo(h.id)]))
  return { porId, enOrden, debajo, ruta: (f) => nombres(f).join(' › '), encima: (f) => nombres(f).slice(0, -1).join(' › ') }
}

// ----------------------------------------------------------------------------- ¿se parece a otra?

function distancia(a: string, b: string): number {
  let fila = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const nueva = [i]
    for (let j = 1; j <= b.length; j++) nueva[j] = Math.min(nueva[j - 1] + 1, fila[j] + 1, fila[j - 1] + Number(a[i - 1] !== b[j - 1]))
    fila = nueva
  }
  return fila[b.length]
}
const singular = (s: string) => s.split(' ').map((p) => p.replace(/(?<=[^aeiou\s])es$|s$/, '')).join(' ')

/** Las que se llaman igual o casi igual (singular y plural, o una o dos letras distintas), las más parecidas primero. */
export function parecidas(nombre: string, lista: Apartado[]): Apartado[] {
  const n = normalizarNombre(nombre)
  if (n.length < 2) return []
  const tolera = n.length >= 8 ? 2 : n.length >= 5 ? 1 : 0
  return lista.map((f) => {
    const m = normalizarNombre(f.nombre)
    const d = m === n ? 0 : singular(m) === singular(n) ? 0.5 : Math.abs(m.length - n.length) <= tolera ? distancia(m, n) : 99
    return { f, d }
  }).filter((x) => x.d <= Math.max(tolera, 0.5)).sort((a, b) => a.d - b.d).slice(0, 5).map((x) => x.f)
}

/** La activa que ya se llama así en ese mismo sitio: la base no admite dos. */
export const repetidaEn = (lista: Apartado[], nombre: string, padre: number | null, menos?: number) =>
  lista.find((f) => f.activo && f.id !== menos && f.familia_padre_id === padre && normalizarNombre(f.nombre) === normalizarNombre(nombre))

// ----------------------------------------------------------------------------- las familias y los grupos de un fichero

/** id: existe · completar: existe sin código y el fichero trae el que le falta · nueva: no existe · varias: hay más de una y no se adivina. */
export type Encontrada = { id: number; completar?: boolean } | { nueva: string } | { varias: number }
export type Buscador = (codigo: string | null | undefined, nombre: string | null | undefined, actual?: number | null, interno?: number | null) => Encontrada | null

/** Qué familia o qué grupo dice una fila, con la misma regla que fn_familia_buscar y fn_grupo_buscar: manda el código; sin código, el nombre.
 *  `interno`: el número que trae un respaldo (ya comprobado por conInternos); distingue dos que se llaman igual y no tienen código. */
export function buscadorApartados(lista: Apartado[]): Buscador {
  const porCodigo = new Map(lista.flatMap((f) => (f.codigo ? [[f.codigo, f] as const] : [])))
  const porNombre = new Map<string, Apartado[]>()
  for (const f of lista) { const n = normalizarNombre(f.nombre); porNombre.set(n, [...(porNombre.get(n) ?? []), f]) }
  return (codigo, nombre, actual, interno) => {
    if (interno != null) return { id: interno }
    const n = nombre ? normalizarNombre(nombre) : ''
    const iguales = porNombre.get(n) ?? []
    if (codigo) {
      const f = porCodigo.get(codigo)
      if (f) return { id: f.id }
      const sinCodigo = iguales.filter((x) => x.activo && !x.codigo)
      return sinCodigo.length === 1 ? { id: sinCodigo[0].id, completar: true } : { nueva: `c:${codigo}` }
    }
    if (!n) return null
    if (actual != null && iguales.some((f) => f.id === actual)) return { id: actual }
    const activas = iguales.filter((f) => f.activo), valen = activas.length ? activas : iguales
    return valen.length > 1 ? { varias: valen.length } : valen.length ? { id: valen[0].id } : { nueva: `n:${n}` }
  }
}

/** Deja en cada fila el número interno solo si hace falta y es de fiar: sin código, y si esa familia (o ese grupo) se sigue llamando
 *  igual. En otra base, o si se le ha cambiado el nombre, se vuelve al nombre del fichero. */
export function conInternos<T extends FilaDeFichero>(filas: T[], apartados: Apartados): T[] {
  const nombres = { familia: new Map(apartados?.familia.map((x) => [x.id, normalizarNombre(x.nombre)])), grupo: new Map(apartados?.grupo.map((x) => [x.id, normalizarNombre(x.nombre)])) }
  return filas.map((f) => {
    const n = { ...f }
    for (const que of ['familia', 'grupo'] as const) {
      const id = f[`${que}_id`], nombre = f[`${que}_nombre`]
      if (id === undefined) continue
      if (id === null || f[`${que}_codigo`] || !nombre || nombres[que].get(id) !== normalizarNombre(nombre)) delete n[`${que}_id`]
    }
    return n
  })
}

export type ApartadoNuevo = {
  clave: string; codigo: string | null; nombre: string
  /** Cuántos artículos del fichero la llevan. */
  cuantos: number
  /** No se crea: ya existe sin código y se le pone este. */
  completa: Apartado | null
  /** El nombre no se cambia aquí: hay filas que la buscan por él. */
  fijo: boolean
  /** Familia: de quién cuelga; '' de ninguna, el número de una que existe o la clave de otra nueva que va antes. Grupo: de qué
   *  familia es; '' o el número de una que existe. */
  padre: string
}

export type FilaDeFichero = { codigo: string; familia_codigo?: string | null; familia_nombre?: string | null; grupo_codigo?: string | null; grupo_nombre?: string | null; familia_id?: number | null; grupo_id?: number | null }

/** Los que habría que crear (o completar con su código) para esas filas. En las familias, con códigos como «01-01-02» propone
 *  colgarla de «01-01». */
export function apartadosNuevos(que: Que, filas: FilaDeFichero[], lista: Apartado[], actualDe: (codigo: string) => number | null | undefined): ApartadoNuevo[] {
  const buscar = buscadorApartados(lista), porId = new Map(lista.map((f) => [f.id, f]))
  const m = new Map<string, ApartadoNuevo>()
  for (const a of filas) {
    const codigo = a[`${que}_codigo`], nombre = a[`${que}_nombre`]
    const r = buscar(codigo, nombre, actualDe(a.codigo), a[`${que}_id`])
    if (!r || 'varias' in r || ('id' in r && !r.completar)) continue
    const clave = 'nueva' in r ? r.nueva : `c:${codigo}`
    const x = m.get(clave) ?? { clave, codigo: codigo || null, nombre: '', cuantos: 0, completa: 'id' in r ? porId.get(r.id)! : null, fijo: !codigo, padre: '' }
    x.nombre ||= limpiarNombre(nombre ?? '')
    x.cuantos++
    m.set(clave, x)
  }
  // La que viene sin código y se llama como otra nueva que sí lo trae es la misma: al crear esa, ya la encuentra.
  const conCodigo = new Map([...m.values()].filter((x) => x.codigo && x.nombre).map((x) => [normalizarNombre(x.nombre), x]))
  for (const x of [...m.values()]) {
    const otra = x.codigo ? undefined : conCodigo.get(normalizarNombre(x.nombre))
    if (otra) { otra.cuantos += x.cuantos; otra.fijo = true; m.delete(x.clave) }
  }
  const l = [...m.values()].sort((a, b) => Number(!a.codigo) - Number(!b.codigo) || letras.compare(a.codigo ?? '', b.codigo ?? '') || letras.compare(a.nombre, b.nombre))
  const activas = new Map(lista.flatMap((f) => (f.activo && f.codigo ? [[f.codigo, String(f.id)] as const] : [])))
  return l.map((x, i) => {
    let padre = ''
    for (let c = que === 'familia' ? x.codigo ?? '' : '', k = Math.max(c.lastIndexOf('-'), c.lastIndexOf('.')); !x.completa && !padre && k > 0; k = Math.max(c.lastIndexOf('-'), c.lastIndexOf('.'))) {
      c = c.slice(0, k)
      const antes = l.slice(0, i).find((y) => y.codigo === c)
      padre = activas.get(c) ?? (antes ? (antes.completa ? String(antes.completa.id) : antes.clave) : '')
    }
    return { ...x, padre }
  })
}

/** Qué impide crearlos tal como están puestas: sin nombre, o dos iguales en el mismo sitio. */
export function problemasApartados(que: Que, nuevas: ApartadoNuevo[], lista: Apartado[]): Map<string, string> {
  const m = new Map<string, string>()
  const arreglo = (x: ApartadoNuevo) => (que === 'grupo' ? (x.fijo ? 'Corrige el fichero.' : 'Cambia el nombre.') : x.fijo ? 'Elige otra de la que cuelgue.' : 'Cambia el nombre o de quién cuelga.')
  nuevas.forEach((x, i) => {
    if (x.completa) return
    const n = normalizarNombre(x.nombre)
    if (!n) { m.set(x.clave, 'Escribe cómo se llama.'); return }
    const otra = lista.find((f) => f.activo && (que === 'grupo' || String(f.familia_padre_id ?? '') === x.padre) && normalizarNombre(f.nombre) === n)
    if (otra) m.set(x.clave, `${TEXTO[que].Ya} «${otra.nombre}»${otra.codigo ? `, con el código ${otra.codigo}` : ''}${que === 'familia' ? ', en ese mismo sitio' : ''}. ${arreglo(x)}`)
    else if (nuevas.slice(0, i).some((y) => !y.completa && (que === 'grupo' || y.padre === x.padre) && normalizarNombre(y.nombre) === n)) {
      m.set(x.clave, `El fichero trae ${TEXTO[que].un === 'una' ? 'otra' : 'otro'} que se llama igual${que === 'familia' ? ' en ese mismo sitio' : ''}. ${arreglo(x)}`)
    }
  })
  return m
}
