// Barra de abajo del móvil de administración: Hoy · Rutas · Trabajos · Buscar · Más (encargo del 23/12/2026). Qué lleva cada pestaña y
// cuál sale marcada, en lib/movilAdmin.ts; el aspecto, en estilos/movil-admin.css. Repositorio público: sin datos.
import { forwardRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BARRA_ADMIN, pestanaActual } from '../../lib/movilAdmin'
import { IconoBarra } from '../IconoBarra'

export const BarraAdmin = forwardRef<HTMLElement>(function BarraAdmin(_p, ref) {
  const actual = pestanaActual(useLocation().pathname)
  return (
    <nav ref={ref} aria-label="Principal" className="ma-barra">
      {BARRA_ADMIN.map((p) => (
        <Link key={p.a} to={p.a} className={p.a === actual ? 'active' : undefined} aria-current={p.a === actual ? 'page' : undefined}>
          <IconoBarra nombre={p.icono} />{p.texto}
        </Link>
      ))}
    </nav>
  )
})
