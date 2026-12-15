// Movimientos (#Rediseño App PC, 15/12): Recogidos, Recibidos y Entregados juntos en una sola entrada del menú.
// Las direcciones antiguas (/recogidos, /entregados) siguen funcionando y llevan a su pestaña.
import { Navigate, useLocation } from 'react-router-dom'
import { PestanasMovimientos } from '../componentes/PestanasMovimientos'
import { Recogidos } from '../pantallas/Recogidos'
import { Recibidos } from '../pantallas/Recibidos'
import { Entregados } from '../pantallas/Entregados'
import type { RutaPantalla } from './tipos'

/** Lleva a otra dirección conservando los filtros (?desde=…). */
export function A({ ruta }: { ruta: string }) {
  const { search } = useLocation()
  return <Navigate to={`${ruta}${search}`} replace />
}

export const rutas: RutaPantalla[] = [
  { ruta: 'movimientos', elemento: () => <A ruta="/movimientos/recogidos" />,
    menu: { grupo: 'operativa', texto: 'Movimientos', orden: 61, para: 'oficina', icono: 'movimientos',
      ayuda: 'Recogidos, recibidos en el taller y entregados: lo que entra y sale, con su fecha y quién lo anotó' } },
  { ruta: 'movimientos/recogidos', elemento: ({ cliente, perfil }) => <><PestanasMovimientos /><Recogidos cliente={cliente} perfil={perfil} /></> },
  { ruta: 'movimientos/recibidos', elemento: ({ cliente, perfil }) => <><PestanasMovimientos /><Recibidos cliente={cliente} perfil={perfil} /></> },
  { ruta: 'movimientos/entregados', elemento: ({ cliente, perfil }) => <><PestanasMovimientos /><Entregados cliente={cliente} perfil={perfil} /></> },
]
