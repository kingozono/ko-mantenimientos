import type { IconoDeMenu } from '../componentes/ui/IconoMenu'
// Registro de rutas: recoge solo todos los ficheros app/src/rutas/*.tsx (ver tipos.ts).
import type { RutaPantalla, ParaQuien, GrupoMenu } from './tipos'

const modulos = import.meta.glob<{ rutas: RutaPantalla[] }>(['./*.tsx', '!./*.test.tsx'], { eager: true })

/** Todas las rutas declaradas, en orden estable (por ruta). */
export const RUTAS: RutaPantalla[] = Object.entries(modulos)
  .sort(([a], [b]) => a.localeCompare(b))
  .flatMap(([fichero, m]) => {
    if (!Array.isArray(m.rutas)) throw new Error(`${fichero} no exporta «rutas»`)
    return m.rutas
  })

export type EnlaceMenu = { texto: string; a: string; exacto: boolean; para: ParaQuien; icono?: IconoDeMenu; ayuda?: string; grupo?: GrupoMenu }

/** #374 (PC B-2): apartados del menú lateral del PC, en su orden, con su título. */
export const GRUPOS_MENU: { clave: GrupoMenu; titulo: string }[] = [
  { clave: 'planificacion', titulo: 'Planificación' },
  { clave: 'operativa', titulo: 'Operativa' },
  { clave: 'administracion', titulo: 'Administración' },
]
const pesoGrupo = (g?: GrupoMenu) => (g ? GRUPOS_MENU.findIndex((x) => x.clave === g) + 1 : 0)

/** Enlaces de la cabecera, en su orden: primero sin apartado (Inicio) y luego por apartado y orden. */
export const MENU: EnlaceMenu[] = RUTAS
  .filter((r) => r.menu)
  .sort((x, y) => pesoGrupo(x.menu!.grupo) - pesoGrupo(y.menu!.grupo) || x.menu!.orden - y.menu!.orden)
  .map((r) => ({ texto: r.menu!.texto, a: `/${r.ruta}`, exacto: r.ruta === '', para: r.menu!.para, icono: r.menu!.icono, ayuda: r.menu!.ayuda,
    grupo: r.menu!.grupo }))

export function veEnlace(para: ParaQuien, rol: { oficina: boolean; tecnico: boolean; campo?: boolean; pc?: boolean }): boolean {
  if (para === 'campo_o_oficina_pc') return (rol.campo ?? rol.tecnico) || (rol.oficina && !!rol.pc)
  if (para === 'campo') return rol.campo ?? rol.tecnico
  if (para === 'oficina') return rol.oficina
  if (para === 'tecnico') return rol.tecnico
  if (para === 'todos') return true
  return !rol.tecnico
}
