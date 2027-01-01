import { SoloOficina } from '../componentes/Guardas'
import { Trabajos } from '../pantallas/Trabajos'
import type { RutaPantalla } from './tipos'

// Trabajos abiertos (#49): detalle de las cifras de trabajos del panel. #374 (PC B-2): también en el menú del PC,
// en «Operativa», para oficina y administración (los mismos que ya podían abrirla).
export const rutas: RutaPantalla[] = [
  { ruta: 'trabajos', elemento: ({ cliente }) => <SoloOficina><Trabajos cliente={cliente} /></SoloOficina>,
    menu: { grupo: 'seguir', texto: 'Trabajos', orden: 50, para: 'oficina', icono: 'maletin', vistaPc: '?estado=tablero',
      ayuda: 'Los trabajos en marcha, los abiertos y cerrados, y lo que está en el taller' } },
]
