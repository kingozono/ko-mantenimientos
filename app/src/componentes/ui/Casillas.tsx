// Listas con casillas: Mayús + clic marca o desmarca todo el rango entre la última casilla pulsada y
// esta (como en el correo), y una casilla en la cabecera para marcar todo lo visible (solo lo que dejan
// los filtros activos; lo elegido que está oculto no se toca).
import { useEffect, useRef, type ChangeEvent, type MouseEvent } from 'react'

/** Las claves entre `desde` y `hasta` (incluidas), en el orden de `lista`. Si `desde` no está, solo `hasta`. */
export function rangoEntre<K>(lista: readonly K[], desde: K | null, hasta: K): K[] {
  const j = lista.indexOf(hasta)
  const i = desde == null ? -1 : lista.indexOf(desde)
  if (i < 0 || j < 0) return [hasta]
  return lista.slice(Math.min(i, j), Math.max(i, j) + 1)
}

/** Nueva selección tras pulsar `clave` (con Mayús: todo el rango desde la última pulsada). */
export function pulsarConRango<K>(visibles: readonly K[], elegidos: ReadonlySet<K>, ultima: { current: K | null },
  clave: K, marcar: boolean, mayus: boolean): Set<K> {
  const s = new Set(elegidos)
  const rango = mayus ? rangoEntre(visibles, ultima.current, clave) : [clave]
  for (const k of rango) { if (marcar) s.add(k); else s.delete(k) }
  ultima.current = clave
  return s
}

/** Todas las visibles marcadas o desmarcadas (lo oculto por los filtros no se toca). */
export function marcarTodas<K>(visibles: readonly K[], elegidos: ReadonlySet<K>, marcar: boolean): Set<K> {
  const s = new Set(elegidos)
  for (const k of visibles) { if (marcar) s.add(k); else s.delete(k) }
  return s
}

/** Cuántas de las visibles están marcadas: todas, algunas (a medias) o ninguna. */
export function estadoTodas<K>(visibles: readonly K[], elegidos: ReadonlySet<K>) {
  const n = visibles.filter((k) => elegidos.has(k)).length
  return { todas: visibles.length > 0 && n === visibles.length, algunas: n > 0 && n < visibles.length }
}

/**
 * Selección con rango sobre las claves visibles (en el orden en que se ven).
 * `pulsar` se usa en el onChange de cada casilla; `marcarVisibles`, en la casilla de la cabecera.
 */
export function useSeleccionConRango<K>(visibles: readonly K[], elegidos: ReadonlySet<K>, poner: (s: Set<K>) => void) {
  const ultima = useRef<K | null>(null)
  return {
    pulsar: (clave: K, marcar: boolean, mayus: boolean) => poner(pulsarConRango(visibles, elegidos, ultima, clave, marcar, mayus)),
    marcarVisibles: (marcar: boolean) => { ultima.current = null; poner(marcarTodas(visibles, elegidos, marcar)) },
    ...estadoTodas(visibles, elegidos),
  }
}

/** ¿Se pulsó con Mayús? (el cambio de una casilla llega desde el clic). */
export const conMayus = (e: ChangeEvent<HTMLInputElement>) => Boolean((e.nativeEvent as unknown as { shiftKey?: boolean }).shiftKey)

/** Evita que Mayús + clic seleccione el texto de las filas. */
export const sinSeleccionarTexto = (e: MouseEvent<HTMLInputElement>) => { if (e.shiftKey) e.preventDefault() }

/** Casilla «Marcar todo lo visible», a medias si solo hay algunas marcadas. */
export function CasillaTodo({ todas, algunas, alCambiar, etiqueta = 'Marcar todo lo visible', disabled }: {
  todas: boolean; algunas: boolean; alCambiar: (marcar: boolean) => void; etiqueta?: string; disabled?: boolean
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = algunas }, [algunas])
  return (
    <input ref={ref} type="checkbox" aria-label={etiqueta} title={etiqueta} checked={todas} disabled={disabled}
      aria-checked={algunas ? 'mixed' : todas} onChange={(e) => alCambiar(e.target.checked)} />
  )
}
