import { SoloOficina } from '../componentes/Guardas'
import { Llamadas } from '../pantallas/Llamadas'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'llamadas', elemento: ({ cliente }) => <SoloOficina><Llamadas cliente={cliente} /></SoloOficina>,
    menu: { grupo: 'planificar', texto: 'Avisar y confirmar visitas', orden: 30, para: 'oficina', icono: 'telefono', ayuda: 'Avisar al cliente de la visita por teléfono, WhatsApp o correo y anotar si la confirma o la aplaza' } },
]
