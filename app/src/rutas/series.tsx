import { Navigate } from 'react-router-dom'
import { SoloOficina } from '../componentes/Guardas'
import { Series } from '../pantallas/Series'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  // 01/01/2027: dentro de Datos, sin entrada en el menú. La dirección de antes lleva allí.
  { ruta: 'datos/series', elemento: () => <SoloOficina><Series /></SoloOficina> },
  { ruta: 'series', elemento: () => <Navigate to="/datos/series" replace /> },
]
