import { Equipos } from '../pantallas/Equipos'
import type { RutaPantalla } from './tipos'

// Las tres preguntas (#36): oficina y técnico (cada uno ve lo que le dejan los permisos de fila).
export const rutas: RutaPantalla[] = [
  { ruta: 'equipos', elemento: ({ cliente, perfil }) => <Equipos cliente={cliente} perfil={perfil} />,
    menu: { grupo: 'operativa', texto: 'Equipos', orden: 60, para: 'todos', icono: 'paquete',
      ayuda: 'Dónde está cada equipo, qué le queda a su trabajo y cuándo vence su plan' } },
]
