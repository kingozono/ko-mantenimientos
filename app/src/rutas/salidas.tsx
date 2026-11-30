import { SoloOficina } from '../componentes/Guardas'
import { Salidas } from '../pantallas/Salidas'
import { EditarSalida } from '../pantallas/EditarSalida'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'salidas', elemento: ({ cliente }) => <SoloOficina><Salidas cliente={cliente} /></SoloOficina>,
    menu: { texto: 'Salidas', orden: 40, para: 'oficina', icono: 'furgoneta' } },
  { ruta: 'salidas/nueva', elemento: ({ cliente }) => <SoloOficina><EditarSalida cliente={cliente} /></SoloOficina> },
  { ruta: 'salidas/:salidaId', elemento: ({ cliente }) => <SoloOficina><EditarSalida cliente={cliente} /></SoloOficina> },
]
