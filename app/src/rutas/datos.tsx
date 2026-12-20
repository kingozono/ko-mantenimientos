import { SoloOficina } from '../componentes/Guardas'
import { Correcciones, DatosLista } from '../pantallas/Datos'
import { DatoAlta, DatoFicha } from '../pantallas/DatoFicha'
import { Articulos } from '../pantallas/Articulos'
import type { RutaPantalla } from './tipos'

// Datos maestros (#109): oficina y administración los ven; solo administración da de alta, cambia y
// decide las correcciones (la base de datos lo exige igualmente). Artículos (#545): oficina y administración
// importan y dan de alta; el técnico no entra aquí.
export const rutas: RutaPantalla[] = [
  { ruta: 'datos', elemento: ({ cliente, perfil }) => <SoloOficina><DatosLista cliente={cliente} perfil={perfil} /></SoloOficina>,
    menu: { grupo: 'configurar', texto: 'Datos', orden: 80, para: 'oficina', icono: 'datos', ayuda: 'Clientes, centros, planes, equipos, zonas y artículos, y las correcciones de dirección' } },
  { ruta: 'datos/articulos', elemento: ({ cliente, perfil }) => <SoloOficina><Articulos cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'datos/correcciones', elemento: ({ cliente, perfil }) => <SoloOficina><Correcciones cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'datos/:tabla/nuevo', elemento: ({ cliente, perfil }) => <SoloOficina><DatoAlta cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'datos/:tabla/:registro', elemento: ({ cliente, perfil }) => <SoloOficina><DatoFicha cliente={cliente} perfil={perfil} /></SoloOficina> },
]
