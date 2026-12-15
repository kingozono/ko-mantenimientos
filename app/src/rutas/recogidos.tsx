import { A } from './movimientos'
import type { RutaPantalla } from './tipos'

// Historial de recogidas (#324): ahora es una pestaña de «Movimientos». La dirección antigua lleva a ella.
export const rutas: RutaPantalla[] = [
  { ruta: 'recogidos', elemento: () => <A ruta="/movimientos/recogidos" /> },
]
