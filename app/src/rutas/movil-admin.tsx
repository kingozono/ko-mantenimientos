import { SoloOficina } from '../componentes/Guardas'
import { BuscarMovil } from '../pantallas/movilAdmin/BuscarMovil'
import { MenuMovil } from '../pantallas/movilAdmin/MenuMovil'
import type { RutaPantalla } from './tipos'

// Móvil de administración (23/12/2026): «Buscar» y «Más», dos pestañas de su barra de abajo que no tenían pantalla. Sin entrada en el
// menú. No abren nada nuevo: enlazan a pantallas que administración ya tiene. En el PC o con otro perfil llevan al inicio.
export const rutas: RutaPantalla[] = [
  { ruta: 'buscar', elemento: ({ cliente, perfil }) => <SoloOficina><BuscarMovil key={perfil.id} cliente={cliente} /></SoloOficina> },
  { ruta: 'menu', elemento: ({ perfil }) => <SoloOficina><MenuMovil perfil={perfil} /></SoloOficina> },
]
