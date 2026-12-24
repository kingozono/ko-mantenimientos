// Datos → Artículos: buscar, filtrar y ordenar el catálogo ya leído (23/12/2026). Sin red. Pensado para miles de artículos.
import type { Articulo } from './articulos'

export type Filtros = {
  /** '' todos · producto · servicio · sin (Líder no dijo si es producto o servicio) */
  tipo: '' | 'producto' | 'servicio' | 'sin'
  /** Clave de familia (ver claveFamilia); SIN_FAMILIA para los que no tienen; '' todas */
  familia: string
  /** '' solo los vigentes (lo normal) · no: solo los no vigentes · todos */
  estado: '' | 'no' | 'todos'
  /** Solo los dados de alta a mano, pendientes de Líder */
  pendientes: boolean
}
export const SIN_FILTROS: Filtros = { tipo: '', familia: '', estado: '', pendientes: false }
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

export type Indice = { a: Articulo; texto: string; familia: string }[]

/** El catálogo preparado para buscar. La familia se identifica por su código; un alta a mano solo trae el nombre y se junta
 *  con la familia de Líder que se llame igual. */
export function indexar(lista: Articulo[]): Indice {
  const porNombre = nombresFamilia(lista)
  return lista.map((a) => ({
    a, texto: plano(`${a.codigo} ${a.descripcion} ${a.familia_nombre ?? ''} ${a.familia_codigo ?? ''}`),
    familia: a.familia_codigo ?? (a.familia_nombre ? porNombre.get(plano(a.familia_nombre)) ?? a.familia_nombre : SIN_FAMILIA),
  }))
}

/** Todas las palabras, en cualquier orden, en el código, la descripción o la familia. */
export function buscar(indice: Indice, q: string): Indice {
  const palabras = plano(q).split(/\s+/).filter(Boolean)
  return palabras.length ? indice.filter((x) => palabras.every((p) => x.texto.includes(p))) : indice
}

export function filtrar(indice: Indice, f: Filtros): Indice {
  return indice.filter(({ a, familia }) =>
    (f.estado === 'todos' || a.vigente === (f.estado === ''))
    && (!f.tipo || (f.tipo === 'sin' ? a.es_servicio == null : a.es_servicio === (f.tipo === 'servicio')))
    && (!f.familia || familia === f.familia)
    && (!f.pendientes || a.origen === 'MANUAL'))
}

export const hayFiltros = (f: Filtros) => !!(f.tipo || f.familia || f.estado || f.pendientes)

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

export type Familia = { clave: string; nombre: string; cuantos: number }

/** Familias con cuántos artículos se verían al elegirlas (con la búsqueda y los demás filtros puestos). */
export function familias(indice: Indice, encontrados: Indice, f: Filtros): Familia[] {
  const m = new Map<string, Familia>()
  for (const { a, familia } of filtrar(encontrados, { ...f, familia: '' })) {
    const x = m.get(familia) ?? { clave: familia, nombre: '', cuantos: 0 }
    x.nombre ||= a.familia_nombre ?? ''
    x.cuantos++
    m.set(familia, x)
  }
  // La elegida no desaparece de la lista aunque ahora no tenga ninguno.
  if (f.familia && !m.has(f.familia)) m.set(f.familia, { clave: f.familia, nombre: indice.find((x) => x.familia === f.familia)?.a.familia_nombre ?? '', cuantos: 0 })
  return [...m.values()].map((x) => ({ ...x, nombre: x.clave === SIN_FAMILIA ? 'Sin familia' : x.nombre || x.clave }))
    .sort((a, b) => Number(a.clave === SIN_FAMILIA) - Number(b.clave === SIN_FAMILIA) || letras.compare(a.nombre, b.nombre))
}

// ----------------------------------------------------------------------------- en la dirección (URL)

export type Vista = { q: string; filtros: Filtros; por: Orden; sentido: Sentido }

export function leerVista(p: URLSearchParams): Vista {
  const de = <T extends string>(k: string, admitidos: readonly T[], normal: T): T => { const v = p.get(k) as T | null; return v !== null && admitidos.includes(v) ? v : normal }
  return {
    q: p.get('q') ?? '',
    filtros: { tipo: de('tipo', ['producto', 'servicio', 'sin'], '' as Filtros['tipo']), familia: p.get('familia') ?? '',
      estado: de('estado', ['no', 'todos'], '' as Filtros['estado']), pendientes: p.get('pendientes') === '1' },
    por: de('orden', ['codigo', 'descripcion', 'pvp'], 'codigo'), sentido: de('sentido', ['asc', 'desc'], 'asc'),
  }
}

/** Lo que es lo normal no se escribe: la dirección queda limpia. */
export function escribirVista(v: Vista): URLSearchParams {
  const p = new URLSearchParams()
  if (v.q) p.set('q', v.q)
  if (v.filtros.tipo) p.set('tipo', v.filtros.tipo)
  if (v.filtros.familia) p.set('familia', v.filtros.familia)
  if (v.filtros.estado) p.set('estado', v.filtros.estado)
  if (v.filtros.pendientes) p.set('pendientes', '1')
  if (v.por !== 'codigo') p.set('orden', v.por)
  if (v.sentido !== 'asc') p.set('sentido', v.sentido)
  return p
}
