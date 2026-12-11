import { SoloOficina } from '../componentes/Guardas'
import { Vencimientos } from '../pantallas/Vencimientos'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'vencimientos', elemento: ({ cliente }) => <SoloOficina><Vencimientos cliente={cliente} /></SoloOficina>,
    menu: { texto: 'Planes Mto', orden: 20, para: 'oficina', icono: 'calendario', ayuda: 'Vencimientos: los planes por prioridad y fecha de vencimiento; de aquí salen los pedidos' } },
]
