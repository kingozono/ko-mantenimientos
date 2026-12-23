import { Navigate } from 'react-router-dom'
import { Inicio } from '../pantallas/Inicio'
import type { RutaPantalla } from './tipos'

// El técnico entra directamente a «Mis trabajos» (23/12/2026, administración: «primero Trabajos»; antes, a su ruta del día).
export const rutas: RutaPantalla[] = [
  { ruta: '', elemento: ({ perfil, cliente }) => (perfil.rol === 'tecnico' ? <Navigate to="/mis-trabajos" replace /> : <Inicio cliente={cliente} />),
    menu: { texto: 'Panel', orden: 10, para: 'no_tecnico', icono: 'panel', ayuda: 'Panel de oficina: las cifras clave de hoy, cada una con su detalle' } },
]
