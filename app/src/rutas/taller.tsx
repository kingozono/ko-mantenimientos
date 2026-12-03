import { Taller } from '../pantallas/Taller'
import type { RutaPantalla } from './tipos'

// Solo del técnico: la propia pantalla lo comprueba (y se monta de nuevo por usuario).
export const rutas: RutaPantalla[] = [
  { ruta: 'taller', elemento: ({ cliente }) => <Taller cliente={cliente} />,
    menu: { texto: 'Taller', orden: 55, para: 'campo', icono: 'llave', ayuda: 'Equipos en el taller: terminar, dejar pendiente o rectificar' } },
]
