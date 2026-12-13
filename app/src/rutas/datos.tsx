import { SoloOficina } from '../componentes/Guardas'
import { Correcciones, DatosLista } from '../pantallas/Datos'
import { DatoAlta, DatoFicha } from '../pantallas/DatoFicha'
import type { RutaPantalla } from './tipos'

// Datos maestros (#109): oficina y administración los ven; solo administración da de alta, cambia y
// decide las correcciones (la base de datos lo exige igualmente).
export const rutas: RutaPantalla[] = [
  { ruta: 'datos', elemento: ({ cliente, perfil }) => <SoloOficina><DatosLista cliente={cliente} perfil={perfil} /></SoloOficina>,
    menu: { grupo: 'administracion', texto: 'Datos', orden: 75, para: 'oficina', icono: 'documento', ayuda: 'Clientes, centros, planes, equipos y zonas, y las correcciones de dirección' } },
  { ruta: 'datos/correcciones', elemento: ({ cliente, perfil }) => <SoloOficina><Correcciones cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'datos/:tabla/nuevo', elemento: ({ cliente, perfil }) => <SoloOficina><DatoAlta cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'datos/:tabla/:registro', elemento: ({ cliente, perfil }) => <SoloOficina><DatoFicha cliente={cliente} perfil={perfil} /></SoloOficina> },
]
