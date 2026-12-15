import { A } from './movimientos'
import type { RutaPantalla } from './tipos'

// Historial de equipos entregados (#261): ahora es una pestaña de «Movimientos». La dirección antigua lleva a ella.
export const rutas: RutaPantalla[] = [
  { ruta: 'entregados', elemento: () => <A ruta="/movimientos/entregados" /> },
]
