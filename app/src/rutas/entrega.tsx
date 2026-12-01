import { Entrega } from '../pantallas/Entrega'
import type { RutaPantalla } from './tipos'

// Solo del técnico: la propia pantalla lo comprueba (y se monta de nuevo por usuario y trabajo).
// Se llega desde las paradas de entrega de la ruta.
export const rutas: RutaPantalla[] = [
  { ruta: 'trabajos/:trabajoId/entrega', elemento: ({ cliente }) => <Entrega cliente={cliente} /> },
]
