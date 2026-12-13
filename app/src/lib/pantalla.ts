// ¿Pantalla de PC? El mismo corte que el menú lateral (≥1024 px, Marco.tsx). Se actualiza al cambiar el ancho.
// Sin matchMedia (pruebas, navegadores antiguos) se toma como móvil: la presentación de siempre. Repositorio público: sin datos.
import { useSyncExternalStore } from 'react'

export const CONSULTA_PC = '(min-width: 1024px)'
const lista = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(CONSULTA_PC) : null)

function suscribir(aviso: () => void) {
  const m = lista()
  if (!m) return () => {}
  if (typeof m.addEventListener === 'function') { m.addEventListener('change', aviso); return () => m.removeEventListener('change', aviso) }
  m.addListener?.(aviso); return () => m.removeListener?.(aviso)
}

export const usePc = (): boolean => useSyncExternalStore(suscribir, () => lista()?.matches ?? false, () => false)
