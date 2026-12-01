import { Navigate } from 'react-router-dom'
import { Inicio } from '../pantallas/Inicio'
import type { RutaPantalla } from './tipos'

// El técnico entra directamente a su ruta del día.
export const rutas: RutaPantalla[] = [
  { ruta: '', elemento: ({ perfil }) => (perfil.rol === 'tecnico' ? <Navigate to="/ruta" replace /> : <Inicio />),
    menu: { texto: 'Inicio', orden: 10, para: 'no_tecnico', icono: 'inicio', ayuda: 'Página de entrada de la oficina' } },
]
