// Datos → Zonas en árbol (#136): provincia (nivel 1) → zona (nivel 2) → subzona (nivel 3, con sus CP).
// Se cargan todas las zonas de una vez (son pocas) y el árbol se monta aquí, en el navegador.
// No cambia nada en la base de datos.
import type { Fila } from './datosMaestros'

export type NodoZona = {
  codigo: string
  nombre: string
  nivel: number
  activo: boolean
  cps: string[]
  padre: string | null
  hijos: NodoZona[]
}

const porCodigo = (a: NodoZona, b: NodoZona) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true })

/**
 * Árbol a partir de las filas de `zonas`. El padre es `codigo_padre`; una zona cuyo padre no está en la
 * lista sale en la raíz (para no perder ninguna). Ordenado por código en cada nivel.
 */
export function arbolZonas(filas: Fila[]): NodoZona[] {
  const nodos = new Map<string, NodoZona>()
  for (const f of filas) {
    const codigo = String(f.codigo ?? '')
    if (!codigo) continue
    nodos.set(codigo, {
      codigo, nombre: String(f.nombre ?? ''), nivel: Number(f.nivel ?? codigo.split('.').length),
      activo: f.activo !== false, cps: Array.isArray(f.codigos_postales) ? f.codigos_postales.map(String) : [],
      padre: f.codigo_padre ? String(f.codigo_padre) : null, hijos: [],
    })
  }
  const raices: NodoZona[] = []
  for (const n of nodos.values()) {
    const p = n.padre ? nodos.get(n.padre) : undefined
    if (p && p !== n) p.hijos.push(n)
    else raices.push(n)
  }
  const ordenar = (l: NodoZona[]) => { l.sort(porCodigo); l.forEach((n) => ordenar(n.hijos)) }
  ordenar(raices)
  return raices
}

/** Todas las zonas del árbol, en orden (para contar y recorrer). */
export function recorrer(raices: NodoZona[]): NodoZona[] {
  const out: NodoZona[] = []
  const ir = (l: NodoZona[]) => l.forEach((n) => { out.push(n); ir(n.hijos) })
  ir(raices)
  return out
}

const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

export type Coincidencia = { codigo: boolean; nombre: boolean; cps: string[] }

/** Si la zona coincide con la búsqueda: por código (empieza por), nombre (contiene) o CP (empieza por). */
export function coincide(n: NodoZona, q: string): Coincidencia | null {
  const b = normal(q)
  if (!b) return null
  const c: Coincidencia = {
    codigo: n.codigo.startsWith(b),
    nombre: normal(n.nombre).includes(b),
    cps: /^\d+$/.test(b) ? n.cps.filter((cp) => cp.startsWith(b)) : [],
  }
  return c.codigo || c.nombre || c.cps.length ? c : null
}

export type ResultadoBusqueda = {
  /** Zonas que coinciden (se resaltan). */
  coinciden: Map<string, Coincidencia>
  /** Zonas que se ven: las que coinciden y sus antepasados. */
  visibles: Set<string>
  /** Ramas que se abren: los antepasados de las que coinciden. */
  abiertas: Set<string>
}

export function buscar(raices: NodoZona[], q: string): ResultadoBusqueda {
  const coinciden = new Map<string, Coincidencia>()
  const visibles = new Set<string>()
  const abiertas = new Set<string>()
  const ir = (n: NodoZona, antepasados: string[]): boolean => {
    let alguno = false
    for (const h of n.hijos) if (ir(h, [...antepasados, n.codigo])) alguno = true
    const c = coincide(n, q)
    if (c) coinciden.set(n.codigo, c)
    if (c || alguno) {
      visibles.add(n.codigo)
      if (alguno) abiertas.add(n.codigo)
    }
    return Boolean(c) || alguno
  }
  raices.forEach((r) => ir(r, []))
  return { coinciden, visibles, abiertas }
}

/** Para «Nueva zona»: el código propuesto empieza por el del padre («99.01.»). */
export const codigoPropuesto = (padre: string | null) => (padre ? `${padre}.` : '')

/** Un código válido de zona hija de `padre` (NN, NN.NN o NN.NN.NN): solo hasta el nivel 3. */
export const admiteHijos = (n: Pick<NodoZona, 'codigo'>) => n.codigo.split('.').length < 3
