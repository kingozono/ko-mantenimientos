import { CerrarTipoNuevo } from '../pantallas/CerrarTipoNuevo'
import type { RutaPantalla } from './tipos'

// Solo del técnico: la propia pantalla lo comprueba. Se llega desde la parada de la ruta del día (trabajos de los tipos nuevos).
export const rutas: RutaPantalla[] = [
  { ruta: 'trabajos/:trabajoId/cerrar', elemento: ({ cliente }) => <CerrarTipoNuevo cliente={cliente} /> },
]
