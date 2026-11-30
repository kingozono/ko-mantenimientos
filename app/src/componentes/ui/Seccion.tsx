// Título de sección: etiqueta pequeña en mayúsculas, roja, y título con barra roja a la izquierda.
import type { ReactNode } from 'react'

export function TituloSeccion({ etiqueta, titulo, sub, nivel = 1 }: { etiqueta?: string; titulo: ReactNode; sub?: ReactNode; nivel?: 1 | 2 }) {
  const T = nivel === 1 ? 'h1' : 'h2'
  return (
    <header className="seccion-titulo">
      {etiqueta && <span className="seccion-etiqueta">{etiqueta}</span>}
      <T>{titulo}</T>
      {sub && <p className="seccion-sub">{sub}</p>}
    </header>
  )
}
