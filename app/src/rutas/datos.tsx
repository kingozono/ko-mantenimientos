import { Navigate, useParams } from 'react-router-dom'
import { SoloOficina } from '../componentes/Guardas'
import { Correcciones, DatosLista } from '../pantallas/Datos'
import { DatoAlta, DatoFicha } from '../pantallas/DatoFicha'
import { Articulos } from '../pantallas/Articulos'
import { TiposServicio } from '../pantallas/TiposServicio'
import { Coberturas } from '../pantallas/Coberturas'
import { TarifaSat } from '../pantallas/TarifaSat'
import { ApartadosArticulos } from '../pantallas/ApartadosArticulos'
import type { ContextoRuta, RutaPantalla } from './tipos'

// 23/12/2026 (ficha única del equipo): la ficha de un equipo en Datos lleva a la de Seguir → Equipos, donde están sus datos,
// su configuración, sus fotos, su historial y la baja. Así ningún enlace antiguo se rompe. El alta («nuevo») sigue aquí.
function FichaEquipoEnDatos({ cliente, perfil }: ContextoRuta) {
  const { registro } = useParams()
  if (registro === 'nuevo') return <SoloOficina><DatoAlta cliente={cliente} perfil={perfil} /></SoloOficina>
  return <Navigate to={`/equipos/${encodeURIComponent(registro ?? '')}`} replace />
}

// Datos maestros (#109): oficina y administración los ven; solo administración da de alta, cambia y
// decide las correcciones (la base de datos lo exige igualmente). Artículos (#545): oficina y administración
// importan y dan de alta; el técnico no entra aquí. Familias y grupos/modelos de artículos (24/12/2026): los mismos permisos que los artículos.
// Tipos de servicio, coberturas y tarifa SAT (24/12/2026): los ve la oficina, los cambia administración.
export const rutas: RutaPantalla[] = [
  { ruta: 'datos', elemento: ({ cliente, perfil }) => <SoloOficina><DatosLista cliente={cliente} perfil={perfil} /></SoloOficina>,
    menu: { grupo: 'configurar', texto: 'Datos', orden: 80, para: 'oficina', icono: 'datos', ayuda: 'Clientes, centros, planes, equipos, zonas, artículos, tipos de servicio, coberturas y tarifa SAT, y las correcciones de dirección' } },
  { ruta: 'datos/articulos', elemento: ({ cliente, perfil }) => <SoloOficina><Articulos cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'datos/tipos-servicio', elemento: ({ cliente, perfil }) => <SoloOficina><TiposServicio cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'datos/coberturas', elemento: ({ cliente, perfil }) => <SoloOficina><Coberturas cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'datos/tarifa-sat', elemento: ({ cliente, perfil }) => <SoloOficina><TarifaSat cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'datos/familias-articulos', elemento: ({ cliente, perfil }) => <SoloOficina><ApartadosArticulos key="familia" que="familia" cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'datos/grupos-articulos', elemento: ({ cliente, perfil }) => <SoloOficina><ApartadosArticulos key="grupo" que="grupo" cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'datos/correcciones', elemento: ({ cliente, perfil }) => <SoloOficina><Correcciones cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'datos/:tabla/nuevo', elemento: ({ cliente, perfil }) => <SoloOficina><DatoAlta cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'datos/equipos/:registro', elemento: (c) => <FichaEquipoEnDatos {...c} /> },
  { ruta: 'datos/:tabla/:registro', elemento: ({ cliente, perfil }) => <SoloOficina><DatoFicha cliente={cliente} perfil={perfil} /></SoloOficina> },
]
