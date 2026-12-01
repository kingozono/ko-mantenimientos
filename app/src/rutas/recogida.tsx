import { Recogida } from '../pantallas/Recogida'
import type { RutaPantalla } from './tipos'

// Solo del técnico: la propia pantalla lo comprueba (y se monta de nuevo por usuario y trabajo).
export const rutas: RutaPantalla[] = [
  { ruta: 'trabajos/:trabajoId/recogida', elemento: ({ cliente }) => <Recogida cliente={cliente} /> },
]
