// Seguimiento de rutas (solo en PC; Administración y Oficina, según lib/seguimientoAcceso.ts). Sin entrada en el menú hasta integrar #375: se llega por la dirección.
import { SeguimientoRuta, SoloAdministracion, SoloPc } from '../pantallas/SeguimientoRuta'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'seguimiento-ruta', elemento: ({ cliente }) => <SoloAdministracion><SoloPc><SeguimientoRuta cliente={cliente} /></SoloPc></SoloAdministracion> },
]
