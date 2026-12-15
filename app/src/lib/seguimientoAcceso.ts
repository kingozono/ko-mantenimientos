// Quién ve el seguimiento de las rutas de hoy (pestaña «Seguimiento de hoy» de Ruta del día y resumen «Rutas de hoy»
// del Panel). ÚNICO punto que decide. Desde el 15/12 (decisión del administrador): Administración y Oficina, en el PC.
// La entrada «Ruta del día» del menú se ve en el PC de la oficina (para: 'campo_o_oficina_pc', rutas/ruta-dia.tsx). [C-PC]
import type { Rol } from './sesion'

export const ROLES_SEGUIMIENTO: readonly Rol[] = ['administracion', 'oficina']   // Oficina: decisión del administrador 15/12 09:19

export const puedeVerSeguimiento = (rol: Rol | null | undefined): boolean => !!rol && ROLES_SEGUIMIENTO.includes(rol)
