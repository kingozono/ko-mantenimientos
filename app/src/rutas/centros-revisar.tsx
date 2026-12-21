import { SoloOficina } from '../componentes/Guardas'
import { CentrosRevisar } from '../pantallas/CentrosRevisar'
import { EquiposRevisar } from '../pantallas/EquiposRevisar'
import type { RutaPantalla } from './tipos'

// Oficina y administración (SoloOficina = esOficina: los dos roles).
export const rutas: RutaPantalla[] = [
  { ruta: 'centros-revisar', elemento: ({ cliente }) => <SoloOficina><CentrosRevisar cliente={cliente} /></SoloOficina>,
    // 21/12 (administración): en el menú lateral del PC va a «Configurar», junto a «Datos», como «Revisar datos».
    // El orden 79 lo deja justo antes de «Datos» (80) en los dos menús, así que fuera del PC no cambia nada.
    menu: { grupo: 'configurar', texto: 'Revisar', textoPc: 'Revisar datos', orden: 79, para: 'oficina', icono: 'revision', ayuda: 'Centros con la dirección o la zona por revisar, y equipos por revisar' } },
  // Equipos por revisar (#152): pestaña de «Revisar», sin entrada propia en el menú.
  { ruta: 'equipos-revisar', elemento: ({ cliente, perfil }) => <SoloOficina><EquiposRevisar cliente={cliente} perfil={perfil} /></SoloOficina> },
]
