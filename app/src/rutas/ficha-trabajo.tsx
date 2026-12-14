import { SoloOficina } from '../componentes/Guardas'
import { FichaTrabajo } from '../pantallas/FichaTrabajo'
import type { RutaPantalla } from './tipos'

// #408: ficha de consulta del trabajo (T-xxxxx), solo lectura. Oficina y administración, como «Trabajos abiertos».
export const rutas: RutaPantalla[] = [
  { ruta: 'trabajos/:trabajoId', elemento: ({ cliente }) => <SoloOficina><FichaTrabajo cliente={cliente} /></SoloOficina> },
]
