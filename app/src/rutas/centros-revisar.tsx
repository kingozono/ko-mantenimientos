import { SoloOficina } from '../componentes/Guardas'
import { CentrosRevisar } from '../pantallas/CentrosRevisar'
import { EquiposRevisar } from '../pantallas/EquiposRevisar'
import type { RutaPantalla } from './tipos'

// Oficina y administración (SoloOficina = esOficina: los dos roles).
export const rutas: RutaPantalla[] = [
  { ruta: 'centros-revisar', elemento: ({ cliente }) => <SoloOficina><CentrosRevisar cliente={cliente} /></SoloOficina>,
    menu: { grupo: 'administracion', texto: 'Revisar', orden: 70, para: 'oficina', icono: 'revision', ayuda: 'Centros con la dirección o la zona por revisar, y equipos por revisar' } },
  // Equipos por revisar (#152): pestaña de «Revisar», sin entrada propia en el menú.
  { ruta: 'equipos-revisar', elemento: ({ cliente, perfil }) => <SoloOficina><EquiposRevisar cliente={cliente} perfil={perfil} /></SoloOficina> },
]
