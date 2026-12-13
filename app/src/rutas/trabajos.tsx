import { SoloOficina } from '../componentes/Guardas'
import { Trabajos } from '../pantallas/Trabajos'
import type { RutaPantalla } from './tipos'

// Trabajos abiertos (#49): detalle de las cifras de trabajos del panel. #374 (PC B-2): también en el menú del PC,
// en «Operativa», para oficina y administración (los mismos que ya podían abrirla).
export const rutas: RutaPantalla[] = [
  { ruta: 'trabajos', elemento: ({ cliente }) => <SoloOficina><Trabajos cliente={cliente} /></SoloOficina>,
    menu: { grupo: 'operativa', texto: 'Trabajos abiertos', orden: 52, para: 'oficina', icono: 'maletin',
      ayuda: 'Trabajos abiertos de mantenimiento y reparación: técnico, cómo van y su plan' } },
]
