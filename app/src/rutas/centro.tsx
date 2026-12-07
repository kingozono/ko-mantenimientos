import { MantenimientoCentro } from '../pantallas/MantenimientoCentro'
import type { RutaPantalla } from './tipos'

// Mantenimiento en el centro (#245): técnico y administración; se llega desde la parada de la ruta.
export const rutas: RutaPantalla[] = [
  { ruta: 'trabajos/:trabajoId/centro', elemento: ({ cliente }) => <MantenimientoCentro cliente={cliente} /> },
]
