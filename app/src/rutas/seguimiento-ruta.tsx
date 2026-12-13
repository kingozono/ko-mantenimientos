// Seguimiento de rutas (PC, solo Administración). Sin entrada en el menú hasta integrar #375: se llega por la dirección.
import { SeguimientoRuta, SoloAdministracion } from '../pantallas/SeguimientoRuta'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'seguimiento-ruta', elemento: ({ cliente }) => <SoloAdministracion><SeguimientoRuta cliente={cliente} /></SoloAdministracion> },
]
