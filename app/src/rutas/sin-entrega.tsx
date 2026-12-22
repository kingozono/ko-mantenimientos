import { SoloOficina } from '../componentes/Guardas'
import { TerminadosSinEntrega } from '../pantallas/TerminadosSinEntrega'
import type { RutaPantalla } from './tipos'

// Panel › Me toca decidir › «Terminados sin entrega asignada» (propuesta aprobada por administración el 22/12/2026):
// la lista detrás de la cifra. Para los mismos que ya ven el Panel y Trabajos (oficina y administración). Sin menú propio:
// se llega desde la cifra del Panel.
export const rutas: RutaPantalla[] = [
  { ruta: 'trabajos/sin-entrega', elemento: ({ cliente }) => <SoloOficina><TerminadosSinEntrega cliente={cliente} /></SoloOficina> },
]
