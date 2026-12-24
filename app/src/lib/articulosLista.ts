// Datos → Artículos: buscar, filtrar y ordenar el catálogo ya leído (23/12/2026). Sin red. Pensado para miles de artículos.
import type { Articulo } from './articulos'
import { TEXTO, arbolApartados, type Apartado, type Que } from './clasificacionArticulos'

/** sin: Líder no dijo si es producto o servicio. */
export type Tipo = 'servicio' | 'producto' | 'sin'
export const TIPOS: readonly Tipo[] = ['servicio', 'producto', 'sin']
const tipoDe = (a: Articulo): Tipo => (a.es_servicio == null ? 'sin' : a.es_servicio ? 'servicio' : 'producto')

export type Filtros = {
  /** Las casillas marcadas (administración, 24/12/2026). Todas marcadas es lo normal. */
  tipo: readonly Tipo[]
  /** Clave de familia (ver claveFamilia); SIN_FAMILIA para los que no tienen; '' todas */
  familia: string
  /** Lo mismo con el grupo/modelo */
  grupo: string
  /** '' solo los vigentes (lo normal) · no: solo los no vigentes · todos */
  estado: '' | 'no' | 'todos'
  /** Solo los dados de alta a mano, pendientes de Líder */
  pendientes: boolean
}
export const SIN_FILTROS: Filtros = { tipo: TIPOS, familia: '', grupo: '', estado: '', pendientes: false }
/** Los que no tienen familia, o no tienen grupo. */
export const SIN_FAMILIA = '-'

export type Orden = 'codigo' | 'descripcion' | 'pvp'
export type Sentido = 'asc' | 'desc'

/** Sin acentos ni mayúsculas. */
export const plano = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

const nombresFamilia = (lista: Articulo[]) => {
  const m = new Map<string, string>()
  for (const a of lista) if (a.familia_codigo && a.familia_nombre && !m.has(plano(a.familia_nombre))) m.set(plano(a.familia_nombre), a.familia_codigo)
  return m
}

export type Indice = { a: Articulo; texto: string; familia: string; grupo: string }[]

/** El catálogo preparado para buscar. La familia es la suya (familia_id). Sin las familias en la base, se identifica
 *  por su código, y un alta a mano, que solo trae el nombre, se junta con la que se llame igual. */
export function indexar(lista: Articulo[]): Indice {
  const porNombre = nombresFamilia(lista)
  return lista.map((a) => ({
    a, texto: plano(`${a.codigo} ${a.descripcion} ${a.familia_nombre ?? ''} ${a.familia_codigo ?? ''} ${a.grupo_nombre ?? ''} ${a.grupo_codigo ?? ''}`),
    grupo: a.grupo_id != null ? `g${a.grupo_id}` : SIN_FAMILIA,
    familia: a.familia_id != null ? `f${a.familia_id}` : a.familia_codigo ?? (a.familia_nombre ? porNombre.get(plano(a.familia_nombre)) ?? a.familia_nombre : SIN_FAMILIA),
  }))
}

/** Todas las palabras, en cualquier orden, en el código, la descripción, la familia o el grupo. */
export function buscar(indice: Indice, q: string): Indice {
  const palabras = plano(q).split(/\s+/).filter(Boolean)
  return palabras.length ? indice.filter((x) => palabras.every((p) => x.texto.includes(p))) : indice
}

export function filtrar(indice: Indice, f: Filtros): Indice {
  return indice.filter(({ a, familia, grupo }) =>
    (f.estado === 'todos' || a.vigente === (f.estado === ''))
    && f.tipo.includes(tipoDe(a))
    && (!f.familia || familia === f.familia)
    && (!f.grupo || grupo === f.grupo)
    && (!f.pendientes || a.origen === 'MANUAL'))
}

export const hayFiltros = (f: Filtros) => !!(f.tipo.length < TIPOS.length || f.familia || f.grupo || f.estado || f.pendientes)

const letras = new Intl.Collator('es')
/** Ordena; los que no tienen precio, siempre al final; y el código que coincide exactamente con lo buscado, el primero. */
export function ordenar(indice: Indice, por: Orden, sentido: Sentido, q = ''): Articulo[] {
  const s = sentido === 'asc' ? 1 : -1
  const exacto = plano(q.trim())
  return indice.map((x) => x.a).sort((a, b) => {
    if (exacto) { const d = Number(plano(b.codigo) === exacto) - Number(plano(a.codigo) === exacto); if (d) return d }
    if (por === 'pvp') {
      if (a.pvp_centimos == null || b.pvp_centimos == null) { const d = Number(a.pvp_centimos == null) - Number(b.pvp_centimos == null); if (d) return d }
      else if (a.pvp_centimos !== b.pvp_centimos) return (a.pvp_centimos - b.pvp_centimos) * s
    }
    if (por === 'descripcion') { const d = letras.compare(a.descripcion, b.descripcion); if (d) return d * s }
    return letras.compare(a.codigo, b.codigo) * (por === 'codigo' ? s : 1)
  })
}

export type Opcion = { clave: string; nombre: string; cuantos: number }

/** Las familias (o los grupos) con cuántos artículos se verían al elegirlos (con la búsqueda y los demás filtros puestos).
 *  `rutas`: el nombre entero, con de quién cuelga, para distinguir dos que se llamen igual. */
export function opciones(que: Que, indice: Indice, encontrados: Indice, f: Filtros, rutas?: Map<string, string>): Opcion[] {
  const m = new Map<string, Opcion>()
  for (const x of filtrar(encontrados, { ...f, [que]: '' })) {
    const o = m.get(x[que]) ?? { clave: x[que], nombre: '', cuantos: 0 }
    o.nombre ||= x.a[`${que}_nombre`] ?? ''
    o.cuantos++
    m.set(o.clave, o)
  }
  // La elegida no desaparece de la lista aunque ahora no tenga ninguno.
  const elegida = f[que]
  if (elegida && !m.has(elegida)) m.set(elegida, { clave: elegida, nombre: indice.find((x) => x[que] === elegida)?.a[`${que}_nombre`] ?? '', cuantos: 0 })
  const veces = new Map<string, number>()
  for (const x of m.values()) veces.set(x.nombre, (veces.get(x.nombre) ?? 0) + 1)
  const nombre = (x: Opcion) => (x.clave === SIN_FAMILIA ? TEXTO[que].sin : ((veces.get(x.nombre)! > 1 || !x.nombre) && rutas?.get(x.clave)) || x.nombre || x.clave)
  return [...m.values()].map((x) => ({ ...x, nombre: nombre(x) }))
    .sort((a, b) => Number(a.clave === SIN_FAMILIA) - Number(b.clave === SIN_FAMILIA) || letras.compare(a.nombre, b.nombre))
}

export type Bloque = { clave: string; nombre: string; codigo: string | null; encima: string; lista: Articulo[] }

/** La lista, ya filtrada y ordenada, repartida en bloques sin cambiar el orden de dentro. Las familias, en el orden de su árbol; los
 *  grupos, por nombre; los que no tienen, al final. */
export function agrupar(que: Que, lista: Articulo[], indice: Indice, apartados: Apartado[] | null): Bloque[] {
  const de = new Map(indice.map((x) => [x.a.id, x[que]]))
  const m = new Map<string, Bloque>()
  for (const a of lista) {
    const clave = de.get(a.id)!
    const b = m.get(clave) ?? { clave, nombre: '', codigo: null, encima: '', lista: [] }
    b.nombre ||= a[`${que}_nombre`] ?? ''
    b.codigo ??= a[`${que}_codigo`] ?? null
    b.lista.push(a)
    m.set(clave, b)
  }
  const arbol = arbolApartados(apartados ?? []), letra = que === 'familia' ? 'f' : 'g'
  const puesto = new Map(que === 'familia' ? arbol.enOrden.map(({ f }, i) => [`${letra}${f.id}`, i]) : [])
  for (const { f } of arbol.enOrden) { const b = m.get(`${letra}${f.id}`); if (b) b.encima = arbol.encima(f) }
  return [...m.values()].map((b) => ({ ...b, nombre: b.clave === SIN_FAMILIA ? TEXTO[que].sin : b.nombre || b.clave }))
    .sort((a, b) => Number(a.clave === SIN_FAMILIA) - Number(b.clave === SIN_FAMILIA) || (puesto.get(a.clave) ?? 0) - (puesto.get(b.clave) ?? 0) || letras.compare(a.nombre, b.nombre))
}

// ----------------------------------------------------------------------------- en la dirección (URL)

export type Vista = { q: string; filtros: Filtros; por: Orden; sentido: Sentido; agrupar: '' | Que }

/** Las marcadas, separadas por puntos; «ninguno» si no hay ninguna. Las direcciones guardadas con el filtro anterior («tipo=servicio»,
 *  solo servicios) dicen lo mismo. Lo que no se entiende, como si no viniera. */
function leerTipos(t: string | null): readonly Tipo[] {
  if (t === 'ninguno') return []
  const l = TIPOS.filter((x) => (t ?? '').split('.').includes(x))
  return l.length ? l : TIPOS
}

export function leerVista(p: URLSearchParams): Vista {
  const de = <T extends string>(k: string, admitidos: readonly T[], normal: T): T => { const v = p.get(k) as T | null; return v !== null && admitidos.includes(v) ? v : normal }
  return {
    q: p.get('q') ?? '',
    filtros: { tipo: leerTipos(p.get('tipo')), familia: p.get('familia') ?? '', grupo: p.get('grupo') ?? '',
      estado: de('estado', ['no', 'todos'], '' as Filtros['estado']), pendientes: p.get('pendientes') === '1' },
    por: de('orden', ['codigo', 'descripcion', 'pvp'], 'codigo'), sentido: de('sentido', ['asc', 'desc'], 'asc'),
    agrupar: de('agrupar', ['familia', 'grupo'], '' as Vista['agrupar']),
  }
}

/** Lo que es lo normal no se escribe: la dirección queda limpia. */
export function escribirVista(v: Vista): URLSearchParams {
  const p = new URLSearchParams()
  if (v.q) p.set('q', v.q)
  if (v.filtros.tipo.length < TIPOS.length) p.set('tipo', TIPOS.filter((t) => v.filtros.tipo.includes(t)).join('.') || 'ninguno')
  if (v.filtros.familia) p.set('familia', v.filtros.familia)
  if (v.filtros.grupo) p.set('grupo', v.filtros.grupo)
  if (v.filtros.estado) p.set('estado', v.filtros.estado)
  if (v.filtros.pendientes) p.set('pendientes', '1')
  if (v.por !== 'codigo') p.set('orden', v.por)
  if (v.sentido !== 'asc') p.set('sentido', v.sentido)
  if (v.agrupar) p.set('agrupar', v.agrupar)
  return p
}
