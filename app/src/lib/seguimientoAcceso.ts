// Quién ve el seguimiento de las rutas de hoy (pestaña «Seguimiento de hoy» de Ruta del día y resumen «Rutas de hoy»
// del Panel). ÚNICO punto que decide: hoy solo Administración. Abrirlo a Oficina, cuando administración lo decida,
// es añadir 'oficina' aquí (y nada más en la app). [C-PC]
import type { Rol } from './sesion'

export const ROLES_SEGUIMIENTO: readonly Rol[] = ['administracion']

export const puedeVerSeguimiento = (rol: Rol | null | undefined): boolean => !!rol && ROLES_SEGUIMIENTO.includes(rol)
