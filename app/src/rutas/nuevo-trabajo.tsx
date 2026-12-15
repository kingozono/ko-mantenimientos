import { SoloOficina } from '../componentes/Guardas'
import { NuevoTrabajo } from '../pantallas/NuevoTrabajo'
import type { RutaPantalla } from './tipos'

// «Nuevo trabajo» (PC-J, 15/12): Administración y Oficina. Se llega desde el Panel, Trabajos abiertos y la ficha del plan
// (con ?plan=…). Sin entrada propia en el menú.
export const rutas: RutaPantalla[] = [
  { ruta: 'trabajos/nuevo', elemento: ({ cliente, perfil }) => <SoloOficina><NuevoTrabajo cliente={cliente} perfil={perfil} /></SoloOficina> },
]
