import { Entregados } from '../pantallas/Entregados'
import type { RutaPantalla } from './tipos'

// Historial de equipos entregados (#261): pantalla aparte de «Equipos», solo lectura.
export const rutas: RutaPantalla[] = [
  { ruta: 'entregados', elemento: ({ cliente, perfil }) => <Entregados cliente={cliente} perfil={perfil} />,
    menu: { grupo: 'operativa', texto: 'Entregados', orden: 62, para: 'oficina', icono: 'equipo',
      ayuda: 'Historial de equipos entregados, aunque su trabajo ya esté cerrado' } },
]
