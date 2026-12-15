import { Anotaciones } from '../pantallas/Anotaciones'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'anotaciones', elemento: () => <Anotaciones />, menu: { grupo: 'operativa', texto: 'Enviado', orden: 80, para: 'campo', icono: 'enviado', ayuda: 'Lo anotado en este móvil y si ya llegó a la oficina' } },
]
