import type { IconoDeMenu } from '../componentes/ui/IconoMenu'
// Registro de rutas: recoge solo todos los ficheros app/src/rutas/*.tsx (ver tipos.ts).
import type { RutaPantalla, ParaQuien, GrupoMenu, DondeMenu, GrupoMas, BarraMenu } from './tipos'

const modulos = import.meta.glob<{ rutas: RutaPantalla[] }>(['./*.tsx', '!./*.test.tsx'], { eager: true })

/** Todas las rutas declaradas, en orden estable (por ruta). */
export const RUTAS: RutaPantalla[] = Object.entries(modulos)
  .sort(([a], [b]) => a.localeCompare(b))
  .flatMap(([fichero, m]) => {
    if (!Array.isArray(m.rutas)) throw new Error(`${fichero} no exporta «rutas»`)
    return m.rutas
  })

export type EnlaceMenu = { texto: string; a: string; exacto: boolean; para: ParaQuien; icono?: IconoDeMenu; ayuda?: string; grupo?: GrupoMenu
  donde?: DondeMenu; textoPc?: string; vistaPc?: string; activaTambien?: string[]; barra?: BarraMenu; mas?: GrupoMas }

/** Apartados del menú lateral del PC, en su orden, con su título (encargo 1 de la estructura). */
export const GRUPOS_MENU: { clave: GrupoMenu; titulo: string }[] = [
  { clave: 'planificar', titulo: 'Planificar' },
  { clave: 'seguir', titulo: 'Seguir' },
  { clave: 'facturar', titulo: 'Facturar' },
  { clave: 'configurar', titulo: 'Configurar' },
]
const pesoGrupo = (g?: GrupoMenu) => (g ? GRUPOS_MENU.findIndex((x) => x.clave === g) + 1 : 0)

/** Enlaces de la cabecera, en su orden: primero sin apartado (Inicio) y luego por apartado y orden. */
export const MENU: EnlaceMenu[] = RUTAS
  .filter((r) => r.menu)
  .sort((x, y) => pesoGrupo(x.menu!.grupo) - pesoGrupo(y.menu!.grupo) || x.menu!.orden - y.menu!.orden)
  .map((r) => ({ texto: r.menu!.texto, a: `/${r.ruta}`, exacto: r.ruta === '', para: r.menu!.para, icono: r.menu!.icono, ayuda: r.menu!.ayuda,
    grupo: r.menu!.grupo, donde: r.menu!.donde, textoPc: r.menu!.textoPc, vistaPc: r.menu!.vistaPc, activaTambien: r.menu!.activaTambien,
    barra: r.menu!.barra, mas: r.menu!.mas }))

/** ¿Sale este enlace en este menú? `menuPc`: el menú lateral de la oficina en el PC. Solo decide qué se ve:
 *  la ruta sigue existiendo y quien manda sobre los datos es la base de datos. */
export function veEnMenu(m: Pick<EnlaceMenu, 'donde'>, menuPc: boolean): boolean {
  if (m.donde === 'barra') return false
  return !m.donde || (m.donde === 'pc') === menuPc
}

type Rol = { oficina: boolean; tecnico: boolean; campo?: boolean; pc?: boolean }

/** Barra inferior del técnico en el móvil (decisión del 21/12/2026: Ruta · Trabajos · Equipos · Más), en su orden y con su texto corto. */
export function enlacesBarra(rol: Rol): EnlaceMenu[] {
  return MENU.filter((m) => m.barra && veEnlace(m.para, rol))
    .sort((a, b) => a.barra!.orden - b.barra!.orden)
    .map((m) => ({ ...m, texto: m.barra!.texto ?? m.texto }))
}

/** Apartados de la pantalla «Más» del técnico, en su orden, con su título (maqueta MovilMas, 20/12/2026). */
export const GRUPOS_MAS: { clave: GrupoMas; titulo: string }[] = [
  { clave: 'mi-dia', titulo: 'Mi día' },
  { clave: 'trabajo', titulo: 'Trabajo' },
  { clave: 'consultar', titulo: 'Consultar' },
]

/** Pantalla «Más» del técnico: TODO lo que tiene en su menú del móvil y no va en la barra (nada desaparece), por apartados. */
export function enlacesMas(rol: Rol): { clave: GrupoMas; titulo: string; items: EnlaceMenu[] }[] {
  const resto = MENU.filter((m) => !m.barra && m.donde !== 'barra' && veEnlace(m.para, rol) && veEnMenu(m, false))
  return GRUPOS_MAS.map((g) => ({ ...g, items: resto.filter((m) => (m.mas ?? 'consultar') === g.clave) })).filter((g) => g.items.length > 0)
}

export function veEnlace(para: ParaQuien, rol: Rol): boolean {
  if (para === 'campo_o_oficina_pc') return (rol.campo ?? rol.tecnico) || (rol.oficina && !!rol.pc)
  if (para === 'campo') return rol.campo ?? rol.tecnico
  if (para === 'oficina') return rol.oficina
  if (para === 'tecnico') return rol.tecnico
  if (para === 'todos') return true
  return !rol.tecnico
}
