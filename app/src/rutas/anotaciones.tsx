import { Anotaciones } from '../pantallas/Anotaciones'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  // En el móvil, «Enviado» en la barra; en el PC deja de ser entrada propia: indicador en la cabecera (IndicadorCola)
  // y «Configurar → Enviados», que es la misma pantalla con otra dirección (/enviados). /anotaciones sigue respondiendo.
  // Móvil V1.2 · 1D: /anotaciones sabe si es el técnico para pintar el diseño del móvil (solo fuera del PC); /enviados, como siempre.
  { ruta: 'anotaciones', elemento: ({ perfil }) => <Anotaciones tecnico={perfil.rol === 'tecnico'} />, menu: { grupo: 'seguir', texto: 'Enviado', orden: 66, para: 'campo', donde: 'movil', mas: 'mi-dia', icono: 'enviado', ayuda: 'Lo anotado en este móvil y si ya llegó a la oficina' } },
  { ruta: 'enviados', elemento: () => <Anotaciones />, menu: { grupo: 'configurar', texto: 'Enviados', orden: 95, para: 'campo', donde: 'pc', icono: 'enviado', ayuda: 'Lo anotado en este equipo y si ya llegó a la oficina' } },
]
