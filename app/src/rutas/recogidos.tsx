import { Recogidos } from '../pantallas/Recogidos'
import type { RutaPantalla } from './tipos'

// Historial de recogidas (#324): pantalla aparte de «Equipos» y «Entregados», solo lectura.
export const rutas: RutaPantalla[] = [
  { ruta: 'recogidos', elemento: ({ cliente, perfil }) => <Recogidos cliente={cliente} perfil={perfil} />,
    menu: { grupo: 'operativa', texto: 'Recogidos', orden: 61, para: 'oficina', icono: 'equipo',
      ayuda: 'Historial de recogidas con su hora, aunque los equipos ya estén en el taller o entregados' } },
]
