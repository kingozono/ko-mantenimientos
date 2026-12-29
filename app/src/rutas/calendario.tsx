import { SoloOficina } from '../componentes/Guardas'
import { CalendarioLaboral } from '../pantallas/CalendarioLaboral'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'calendario-laboral', elemento: ({ cliente, perfil }) => <SoloOficina><CalendarioLaboral cliente={cliente} perfil={perfil} /></SoloOficina>,
    menu: { grupo: 'configurar', texto: 'Calendario laboral', orden: 91, para: 'oficina', donde: 'pc', icono: 'calendario', ayuda: 'Festivos y días que no trabaja cada persona' } },
]
