// Piezas de «Revisar datos» (centros y equipos) con el diseño nuevo de las fichas (administración, 23/12/2026). [C-PC]
// Solo apariencia: ni leen ni escriben datos. Estilos en estilos/revisar-v2.css (prefijo `rv-`), dentro de <FichaV2>.
import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'

/** Pestañas de «Revisar»: centros (dirección y zona) y equipos (#152). */
export function PestanasRevisar() {
  return (
    <nav className="rv-pestanas" aria-label="Qué revisar">
      <NavLink to="/centros-revisar">Centros</NavLink>
      <NavLink to="/equipos-revisar">Equipos</NavLink>
    </nav>
  )
}

/** Cabecera con degradado: pestañas y acción arriba, título, explicación y, debajo, las tarjetas con el recuento. */
export function CabeceraRevisar({ etiqueta, titulo, sub, accion, children }: {
  etiqueta: string; titulo: string; sub: string; accion?: ReactNode; children?: ReactNode
}) {
  return (
    <header className="fv-cabecera rv-cabecera">
      <div className="rv-arriba">
        <PestanasRevisar />
        {accion}
      </div>
      <p className="fv-etiqueta">{etiqueta}</p>
      <h1>{titulo}</h1>
      <p className="rv-sub">{sub}</p>
      {children}
    </header>
  )
}

/** Tarjeta blanca con un recuento que, al pulsarla, filtra la lista. `activa`: es el filtro puesto. */
export function TarjetaFiltro({ texto, cuantos, activa, alPulsar }: { texto: string; cuantos: number; activa: boolean; alPulsar: () => void }) {
  return (
    <button type="button" className="rv-motivo" aria-pressed={activa} onClick={alPulsar}>
      <span className="rv-motivo-texto">{texto}</span>{' '}
      <span className="rv-motivo-cifra">{cuantos}</span>
    </button>
  )
}

/** Texto en una línea: si no cabe se recorta a la vista, pero está entero para el lector de pantalla y al pasar el ratón. */
export function Recorte({ texto, clase }: { texto: string; clase?: string }) {
  return <span className={`rv-recorte${clase ? ` ${clase}` : ''}`} title={texto}>{texto}</span>
}
