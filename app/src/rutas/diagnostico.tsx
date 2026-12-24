import { Diagnostico } from '../pantallas/Diagnostico'
import type { RutaPantalla } from './tipos'

// Diagnóstico de un equipo (encargo 3 del móvil V1.2, 23/12/2026): técnico y administración, desde el Taller, en los trabajos
// de Reparación y de Diagnóstico. Sin enlace en el menú. La oficina lo consulta en la ficha del trabajo (solo lectura).
export const rutas: RutaPantalla[] = [
  { ruta: 'trabajos/:trabajoId/diagnostico/:filaId', elemento: ({ cliente }) => <Diagnostico cliente={cliente} /> },
]
