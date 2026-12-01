import { Anotaciones } from '../pantallas/Anotaciones'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'anotaciones', elemento: () => <Anotaciones />, menu: { texto: 'Anotaciones', orden: 60, para: 'tecnico', icono: 'nube', ayuda: 'Lo anotado en este móvil y si ya llegó a la oficina' } },
]
