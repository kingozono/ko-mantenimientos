import { SoloOficina } from '../componentes/Guardas'
import { Vencimientos } from '../pantallas/Vencimientos'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'vencimientos', elemento: ({ cliente }) => <SoloOficina><Vencimientos cliente={cliente} /></SoloOficina>,
    menu: { texto: 'Vencimientos', orden: 30, para: 'oficina', icono: 'calendario', ayuda: 'Planes de mantenimiento por prioridad y fecha de vencimiento' } },
]
