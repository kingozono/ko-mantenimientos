import { SoloOficina } from '../componentes/Guardas'
import { Llamadas } from '../pantallas/Llamadas'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'llamadas', elemento: ({ cliente }) => <SoloOficina><Llamadas cliente={cliente} /></SoloOficina>,
    menu: { grupo: 'planificar', texto: 'Confirmar visitas', orden: 30, para: 'oficina', icono: 'telefono', ayuda: 'Llamar al cliente el día antes para confirmar o aplazar la visita' } },
]
