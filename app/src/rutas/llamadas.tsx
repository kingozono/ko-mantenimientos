import { SoloOficina } from '../componentes/Guardas'
import { Llamadas } from '../pantallas/Llamadas'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'llamadas', elemento: ({ cliente }) => <SoloOficina><Llamadas cliente={cliente} /></SoloOficina>,
    menu: { texto: 'Llamadas', orden: 50, para: 'oficina', icono: 'telefono', ayuda: 'Llamadas que hacemos al cliente para confirmar o aplazar una visita' } },
]
