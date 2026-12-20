import { SoloOficina } from '../componentes/Guardas'
import { Series } from '../pantallas/Series'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'series', elemento: () => <SoloOficina><Series /></SoloOficina>,
    menu: { grupo: 'configurar', texto: 'Series', orden: 85, para: 'oficina', donde: 'pc', icono: 'documento', ayuda: 'Series de numeración (pendiente de definir)' } },
]
