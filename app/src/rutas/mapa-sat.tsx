import { SoloOficina } from '../componentes/Guardas'
import { MapaSat } from '../pantallas/MapaSat'
import type { RutaPantalla } from './tipos'

// Mapa de Planes SAT (encargo de administración del 22/12/2026): app de PC, oficina y administración.
export const rutas: RutaPantalla[] = [
  { ruta: 'mapa-sat', elemento: ({ cliente }) => <SoloOficina><MapaSat cliente={cliente} /></SoloOficina>,
    menu: { grupo: 'planificar', texto: 'Mapa de Planes SAT', orden: 22, para: 'oficina', donde: 'pc', icono: 'mapa',
      ayuda: 'Cartera de planes: clientes, centros, equipos, facturación estimada y cumplido del año, con el mapa de provincias' } },
]
