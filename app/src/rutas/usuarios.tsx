import { SoloOficina } from '../componentes/Guardas'
import { Usuarios } from '../pantallas/Usuarios'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'usuarios', elemento: ({ cliente }) => <SoloOficina><Usuarios cliente={cliente} /></SoloOficina>,
    menu: { grupo: 'configurar', texto: 'Usuarios', orden: 90, para: 'oficina', donde: 'pc', icono: 'equipo', ayuda: 'Las cuentas de acceso: nombre, papel y si están activas' } },
]
