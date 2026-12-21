import { Equipos } from '../pantallas/Equipos'
import type { RutaPantalla } from './tipos'

// Las tres preguntas (#36): oficina y técnico (cada uno ve lo que le dejan los permisos de fila). 21/12 (encargo 3A): en el
// móvil del técnico, tercera pestaña de la barra (Ruta · Trabajos · Equipos · Más); por eso ya no sale en «Más».
export const rutas: RutaPantalla[] = [
  { ruta: 'equipos', elemento: ({ cliente, perfil }) => <Equipos cliente={cliente} perfil={perfil} />,
    menu: { grupo: 'seguir', texto: 'Equipos', orden: 55, para: 'todos', icono: 'paquete', barra: { orden: 30, icono: 'cubos' },
      ayuda: 'Dónde está cada equipo, qué le queda a su trabajo y cuándo vence su plan' } },
]
