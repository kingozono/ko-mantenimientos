import { SoloOficina } from '../componentes/Guardas'
import { FichaPlan } from '../pantallas/FichaPlan'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'planes/:planId', elemento: ({ cliente, perfil }) => <SoloOficina><FichaPlan cliente={cliente} perfil={perfil} /></SoloOficina> },
]
