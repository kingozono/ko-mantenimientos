// Movimientos (PC de oficina): una entrada de menú con las pestañas de lo que entra y sale. [Rediseño App PC]
import { NavLink } from 'react-router-dom'

export const PESTANAS_MOVIMIENTOS = [
  { a: '/movimientos/recogidos', texto: 'Recogidos', ayuda: 'Lo que recoge el técnico en las salidas' },
  { a: '/movimientos/recibidos', texto: 'Recibidos', ayuda: 'Lo que llega al taller sin salida: cliente, mensajería o agencia' },
  { a: '/movimientos/entregados', texto: 'Entregados', ayuda: 'Lo que se devuelve al cliente' },
] as const

export function PestanasMovimientos() {
  return (
    <nav className="pestanas-movimientos segmentado" aria-label="Movimientos">
      {PESTANAS_MOVIMIENTOS.map((p) => (
        <NavLink key={p.a} to={p.a} title={p.ayuda} className={({ isActive }) => `boton${isActive ? '' : ' secundario'}`}
          aria-current={undefined}>{p.texto}</NavLink>
      ))}
    </nav>
  )
}
