import { SoloTecnico } from '../componentes/Guardas'
import { NuevoTrabajoMovil } from '../pantallas/NuevoTrabajoMovil'
import type { RutaPantalla } from './tipos'

// «Nuevo trabajo» del técnico en el móvil (encargo 3A, 21/12/2026): solo elegir el tipo; aún no crea nada. Se llega desde el botón
// «Nuevo trabajo» de «Mis trabajos». Solo del técnico, como «Mis trabajos». Ruta nueva y aparte: NO es `trabajos/nuevo` (oficina),
// cuyos permisos y guarda no cambian. Sin entrada propia en el menú (en la barra sale marcada «Trabajos», por estar bajo /mis-trabajos).
export const rutas: RutaPantalla[] = [
  { ruta: 'mis-trabajos/nuevo', elemento: ({ cliente }) => <SoloTecnico>{() => <NuevoTrabajoMovil cliente={cliente} />}</SoloTecnico> },
]
