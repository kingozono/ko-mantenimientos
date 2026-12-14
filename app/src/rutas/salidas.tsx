import { SoloOficina } from '../componentes/Guardas'
import { Salidas } from '../pantallas/Salidas'
import { EditarSalida } from '../pantallas/EditarSalida'
import { RutaSalida } from '../pantallas/RutaSalida'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'salidas', elemento: ({ cliente }) => <SoloOficina><Salidas cliente={cliente} /></SoloOficina>,
    menu: { grupo: 'planificacion', texto: 'Salidas', orden: 40, para: 'oficina', icono: 'furgoneta', ayuda: 'Preparar la salida del técnico: paradas, citas y equipos' } },
  { ruta: 'salidas/nueva', elemento: ({ cliente }) => <SoloOficina><EditarSalida cliente={cliente} /></SoloOficina> },
  { ruta: 'salidas/:salidaId', elemento: ({ cliente }) => <SoloOficina><EditarSalida cliente={cliente} /></SoloOficina> },
  // Ruta con Google (#47): solo oficina y administración.
  { ruta: 'salidas/:salidaId/ruta', elemento: ({ cliente }) => <SoloOficina><RutaSalida cliente={cliente} /></SoloOficina> },
]
