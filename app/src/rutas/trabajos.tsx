import { SoloOficina } from '../componentes/Guardas'
import { Trabajos } from '../pantallas/Trabajos'
import type { RutaPantalla } from './tipos'

// Trabajos abiertos (#49): detalle de las cifras de trabajos del panel. Sin enlace en el menú.
export const rutas: RutaPantalla[] = [
  { ruta: 'trabajos', elemento: ({ cliente }) => <SoloOficina><Trabajos cliente={cliente} /></SoloOficina> },
]
