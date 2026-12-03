// Registro de rutas: recoge solo todos los ficheros app/src/rutas/*.tsx (ver tipos.ts).
import type { RutaPantalla, ParaQuien } from './tipos'
import type { NombreIcono } from '../componentes/ui/Icono'

const modulos = import.meta.glob<{ rutas: RutaPantalla[] }>(['./*.tsx', '!./*.test.tsx'], { eager: true })

/** Todas las rutas declaradas, en orden estable (por ruta). */
export const RUTAS: RutaPantalla[] = Object.entries(modulos)
  .sort(([a], [b]) => a.localeCompare(b))
  .flatMap(([fichero, m]) => {
    if (!Array.isArray(m.rutas)) throw new Error(`${fichero} no exporta «rutas»`)
    return m.rutas
  })

export type EnlaceMenu = { texto: string; a: string; exacto: boolean; para: ParaQuien; icono?: NombreIcono; ayuda?: string }

/** Enlaces de la cabecera, en su orden. */
export const MENU: EnlaceMenu[] = RUTAS
  .filter((r) => r.menu)
  .sort((x, y) => x.menu!.orden - y.menu!.orden)
  .map((r) => ({ texto: r.menu!.texto, a: `/${r.ruta}`, exacto: r.ruta === '', para: r.menu!.para, icono: r.menu!.icono, ayuda: r.menu!.ayuda }))

export function veEnlace(para: ParaQuien, rol: { oficina: boolean; tecnico: boolean; campo?: boolean }): boolean {
  if (para === 'campo') return rol.campo ?? rol.tecnico
  if (para === 'oficina') return rol.oficina
  if (para === 'tecnico') return rol.tecnico
  if (para === 'todos') return true
  return !rol.tecnico
}
