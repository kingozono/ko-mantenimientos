// Móvil de administración (encargo del 23/12/2026): cuándo se enseña, qué lleva su barra de abajo y qué queda en «Más».
// Solo presentación: ni da ni quita permisos (los ponen las rutas y la base). Repositorio público: sin datos.
import { useSyncExternalStore } from 'react'
import { useSesion } from './sesion'
import { GRUPOS_MENU, MENU, veEnlace, type EnlaceMenu } from '../rutas/registro'
import type { NombreIconoBarra } from '../componentes/IconoBarra'

/** Lo contrario de CONSULTA_PC (lib/pantalla.ts, el corte del Marco). Se pregunta en positivo: sin matchMedia no se sabe el ancho y
 *  se queda la presentación de siempre. */
export const CONSULTA_ESTRECHA = '(max-width: 1023.98px)'
const lista = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(CONSULTA_ESTRECHA) : null)
function suscribir(aviso: () => void) {
  const m = lista()
  if (typeof m?.addEventListener !== 'function') return () => {}
  m.addEventListener('change', aviso)
  return () => m.removeEventListener('change', aviso)
}
export const usePantallaEstrecha = (): boolean => useSyncExternalStore(suscribir, () => lista()?.matches ?? false, () => false)

/** ¿Administración en el móvil? Con «Ver como» manda la vista elegida: oficina y técnico ven su móvil de siempre. */
export function useMovilAdmin(): boolean {
  const estrecha = usePantallaEstrecha()
  const { estado } = useSesion()
  return estrecha && estado.tipo === 'dentro' && estado.perfil.rol === 'administracion'
}

export const RUTA_BUSCAR = '/buscar'
export const RUTA_MENU = '/menu'
/** La ruta de un técnico para hacerla (la pantalla que antes era «Ruta del día» en este móvil). */
export const RUTA_HACER = '/ruta?vista=mi-ruta'

type Pestana = { texto: string; a: string; icono: NombreIconoBarra; /** Otras direcciones en las que sale marcada. */ tambien?: string[] }
export const BARRA_ADMIN: Pestana[] = [
  { texto: 'Hoy', a: '/', icono: 'casa' },
  { texto: 'Rutas', a: '/ruta', icono: 'chincheta', tambien: ['/salidas'] },
  { texto: 'Trabajos', a: '/trabajos', icono: 'portapapeles' },
  { texto: 'Buscar', a: RUTA_BUSCAR, icono: 'lupa' },
  { texto: 'Más', a: RUTA_MENU, icono: 'rayas' },
]
const dentro = (pathname: string, a: string) => pathname === a || (a !== '/' && pathname.startsWith(`${a}/`))
/** La pestaña de la pantalla en la que se está; lo que no es de ninguna cuelga de «Más». */
export function pestanaActual(pathname: string): string {
  return BARRA_ADMIN.find((p) => dentro(pathname, p.a) || p.tambien?.some((t) => dentro(pathname, t)))?.a ?? RUTA_MENU
}

export type EntradaMas = Pick<EnlaceMenu, 'a' | 'icono' | 'ayuda'> & { texto: string }
export type GrupoMasAdmin = { clave: string; titulo: string; items: EntradaMas[] }

/** /enviados es la misma pantalla que /anotaciones, con otra dirección para el PC. */
const REPETIDAS = ['/enviados']
const DE_CAMPO = ['/taller', '/anotaciones']

/**
 * «Más»: todo el menú de administración, el del móvil y el del PC, menos lo que ya está en la barra. Sale del registro de rutas: una
 * pantalla nueva entra aquí sola. Lo del trabajo de campo va aparte, para encontrarlo cuando administración hace de técnico.
 */
export function gruposMasAdmin(): GrupoMasAdmin[] {
  const rol = { oficina: true, tecnico: false, campo: true, pc: true }
  const enBarra = BARRA_ADMIN.map((p) => p.a)
  const todas = MENU.filter((m) => m.donde !== 'barra' && veEnlace(m.para, rol) && !enBarra.includes(m.a) && !REPETIDAS.includes(m.a))
  const entrada = (m: EnlaceMenu): EntradaMas => ({ a: m.a, icono: m.icono, ayuda: m.ayuda, texto: m.textoPc ?? m.texto })
  const suelta = todas.filter((m) => !m.grupo).map(entrada)
  const campo: EntradaMas[] = [
    { a: RUTA_HACER, icono: 'ruta-dia', texto: 'Hacer una ruta', ayuda: 'Las paradas de un técnico, para registrar tú la recogida o la entrega' },
    { a: '/trabajos?situacion=recoger', icono: 'furgoneta', texto: 'Recoger equipos', ayuda: 'Trabajos con equipos todavía en el cliente' },
    { a: '/trabajos?situacion=entregar', icono: 'paquete', texto: 'Entregar equipos', ayuda: 'Trabajos con equipos terminados por entregar' },
    ...todas.filter((m) => DE_CAMPO.includes(m.a)).map(entrada),
  ]
  return [
    ...(suelta.length ? [{ clave: 'mi-dia', titulo: 'Mi día', items: suelta }] : []),
    ...GRUPOS_MENU.map((g) => ({ clave: g.clave, titulo: g.titulo, items: todas.filter((m) => m.grupo === g.clave && !DE_CAMPO.includes(m.a)).map(entrada) })),
    { clave: 'campo', titulo: 'Hacer trabajo de técnico', items: campo },
  ].filter((g) => g.items.length > 0)
}
