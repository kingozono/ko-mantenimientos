import { SoloOficina } from '../componentes/Guardas'
import { CentrosRevisar } from '../pantallas/CentrosRevisar'
import type { RutaPantalla } from './tipos'

// Oficina y administración (SoloOficina = esOficina: los dos roles).
export const rutas: RutaPantalla[] = [
  { ruta: 'centros-revisar', elemento: ({ cliente }) => <SoloOficina><CentrosRevisar cliente={cliente} /></SoloOficina>,
    menu: { texto: 'Revisar', orden: 55, para: 'oficina', icono: 'aviso', ayuda: 'Centros con la dirección o la zona por revisar' } },
]
