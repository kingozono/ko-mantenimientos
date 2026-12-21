import { SoloOficina } from '../componentes/Guardas'
import { FichaEquipo } from '../pantallas/FichaEquipo'
import type { RutaPantalla } from './tipos'

// Ficha del equipo con su historial (Encargo 2, 2.3): se llega desde la lista de Equipos del PC. Solo lectura; lo que cada
// perfil ve lo deciden los permisos de fila de la base (la oficina ve todos los eventos).
export const rutas: RutaPantalla[] = [
  { ruta: 'equipos/:equipoId', elemento: ({ cliente }) => <SoloOficina><FichaEquipo cliente={cliente} /></SoloOficina> },
]
