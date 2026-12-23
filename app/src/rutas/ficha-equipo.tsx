import { FichaEquipo } from '../pantallas/FichaEquipo'
import type { RutaPantalla } from './tipos'

// Ficha del equipo con su historial (Encargo 2, 2.3): se llega desde la lista de Equipos. Lo que cada perfil ve lo deciden
// los permisos de fila de la base (la oficina ve todos los eventos; el técnico, los suyos).
// 23/12/2026 (ficha única del equipo): es la única ficha del equipo. Oficina y administración la consultan, dan de baja y
// abren «Datos y configuración» (solo administración cambia los datos, como en Datos); el técnico la consulta en el móvil,
// sin editar ni dar de baja ni los enlaces a pantallas de la oficina. /datos/equipos/:id redirige aquí (rutas/datos.tsx).
export const rutas: RutaPantalla[] = [
  { ruta: 'equipos/:equipoId', elemento: ({ cliente, perfil }) => <FichaEquipo cliente={cliente} perfil={perfil} /> },
]
