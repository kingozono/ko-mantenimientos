// Terminar desde el móvil un trabajo de los tipos nuevos (decisiones del administrador, 15/12/2026 22:45 y 23:12). [C-MÓVIL]
//  · INC, DIA y REM: nota de cierre y si quedó resuelto o pasa a otro trabajo.
//  · FAB, ALQ e INT: cerrar con nota.
// Va por la cola del móvil (operación `trabajo_terminar` → fn_movil_enviar → fn_trabajo_terminar, BD-14, #487). Mientras esa función no
// esté aplicada en la base, la pantalla lo dice y NO anota nada: nunca simula éxito. INS, DES, PRE y EST llevan fechas y equipos: no se
// cierran desde aquí todavía. REM «con cargo» lo marca solo la oficina: el móvil nunca lo manda. Repositorio público: sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'
import { codigoDeTipo } from './tiposTrabajo'

export const CIERRE_CON_RESUELTO = ['INC', 'DIA', 'REM'] as const
export const CIERRE_SOLO_NOTA = ['FAB', 'ALQ', 'INT'] as const
export const TIPOS_CIERRE_MOVIL: readonly string[] = [...CIERRE_CON_RESUELTO, ...CIERRE_SOLO_NOTA]

/** ¿Este `trabajos.tipo` se puede cerrar desde el móvil? */
export const seCierraEnMovil = (tipoBase: string | null | undefined) => TIPOS_CIERRE_MOVIL.includes(codigoDeTipo(tipoBase))
const llevaResuelto = (tipoBase: string | null | undefined) => (CIERRE_CON_RESUELTO as readonly string[]).includes(codigoDeTipo(tipoBase))

export type Resuelto = 'RESUELTO' | 'PASA_A_OTRO'
export type DatosCierre = { nota: string; resuelto: Resuelto | '' }

/** Lo que fn_trabajo_terminar exigiría, comprobado antes de anotar. */
export function validarCierre(tipoBase: string, d: DatosCierre): string | null {
  if (!d.nota.trim()) return 'Escribe la nota de cierre.'
  if (llevaResuelto(tipoBase) && !d.resuelto) return 'Indica si está resuelto o pasa a otro trabajo.'
  return null
}

/** Argumentos de la operación: solo lo que este tipo guarda (la oficina marca el cargo de REM; el móvil no lo manda). */
export function argsCierre(trabajoId: number, tipoBase: string, d: DatosCierre): Record<string, unknown> {
  return { trabajo_id: trabajoId, nota: d.nota.trim(), ...(llevaResuelto(tipoBase) ? { resuelto: d.resuelto } : {}) }
}

export type TrabajoACerrar = { id: number; tipo: string; estado: string; cliente: string; centro: string; plan_id: string | null
  /** Mis trabajos: el trabajo no tiene técnico asignado (se puede terminar igual). */
  sinTecnico?: boolean }

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

/** El trabajo (con lo que ve este usuario por RLS) y su cliente y centro. null si no existe o no se ve. */
export async function cargarTrabajoACerrar(cliente: SupabaseClient, trabajoId: number): Promise<TrabajoACerrar | null> {
  const t = comprobar(await cliente.from('trabajos').select('id, tipo, estado, plan_id, centro_id').eq('id', trabajoId).maybeSingle()) as
    { id: number; tipo: string; estado: string; plan_id: string | null; centro_id: number | null } | null
  if (!t) return null
  let nombreCentro = ''; let nombreCliente = ''
  if (t.centro_id != null) {
    try {
      const c = await cliente.from('centros').select('nombre, clientes(nombre)').eq('id', t.centro_id).maybeSingle()
      const fila = c.data as { nombre?: string | null; clientes?: { nombre?: string | null } | null } | null
      nombreCentro = fila?.nombre ?? ''; nombreCliente = fila?.clientes?.nombre ?? ''
    } catch { /* sin cliente ni centro: el trabajo se ve igual */ }
  }
  return { id: Number(t.id), tipo: t.tipo, estado: t.estado, cliente: nombreCliente, centro: nombreCentro, plan_id: t.plan_id }
}

/** Error de red (sin cobertura, corte, DNS…), no una respuesta del servidor. */
export const esErrorDeRed = (m: string) => /failed to fetch|networkerror|network request failed|load failed/i.test(m) || (typeof navigator !== 'undefined' && !navigator.onLine)

// ── Capacidad: ¿la base admite terminar este tipo de trabajo desde el móvil? ──────────────────────────────────────────────────────────
// Tres estados, no dos (P1-1 de R-0xx sobre #508):
//  · CONFIRMADA   la base reconoció la operación `trabajo_terminar` en `fn_movil_enviar` y la función la rechazó por su propio motivo
//                 (el trabajo 0 no existe): hay función Y la cola la admite. Solo esto habilita el formulario.
//  · AUSENTE      la base dice expresamente que no la tiene («Operación del móvil desconocida», PGRST202, 404, 42883).
//  · INDETERMINADA cualquier otra cosa (fallo de autorización, 503, respuesta rara, sin red sin confirmación previa): no se sabe. No se
//                 habilita ni se guarda nada.
// Que exista `fn_trabajo_terminar` no demuestra que `fn_movil_enviar` la despache: por eso se pregunta POR la cola, no a la función suelta.
//  · DENEGADA     la función respondió, pero dice que ESTE perfil no termina trabajos (P1-2 del dictamen del 20/12): existe, pero no
//                 autoriza. No habilita el formulario y borra cualquier confirmación guardada.
export type Capacidad = 'CONFIRMADA' | 'AUSENTE' | 'INDETERMINADA' | 'DENEGADA'

/** Vigencia de una confirmación guardada para usarla sin cobertura (P1-2 del dictamen del 20/12): pasado este tiempo no se presenta
 *  como comprobada. La decisión final la toma siempre la base al enviar. */
export const VIGENCIA_CONFIRMACION_MS = 7 * 24 * 3600 * 1000

/** Entorno de la base (el host de Supabase): una confirmación de otro entorno no vale. */
const entornoActual = () => { try { return new URL(String(import.meta.env.VITE_SUPABASE_URL ?? '')).host } catch { return '' } }
const CLAVE_CAPACIDAD = 'komto:capacidad:trabajo-terminar:v2'

type Confirmacion = { usuario: string; entorno: string; confirmada_en: string }
function confirmacionPrevia(usuarioId: string): boolean {
  try {
    const c = JSON.parse(localStorage.getItem(CLAVE_CAPACIDAD) ?? 'null') as Confirmacion | null
    if (!c || c.usuario !== usuarioId || c.entorno !== entornoActual()) return false
    const t = Date.parse(c.confirmada_en)
    return Number.isFinite(t) && t <= Date.now() && Date.now() - t <= VIGENCIA_CONFIRMACION_MS
  } catch { return false }
}
function guardarConfirmacion(usuarioId: string) {
  try { localStorage.setItem(CLAVE_CAPACIDAD, JSON.stringify({ usuario: usuarioId, entorno: entornoActual(), confirmada_en: new Date().toISOString() } satisfies Confirmacion)) } catch { /* sin almacenamiento */ }
}
function borrarConfirmacion() { try { localStorage.removeItem(CLAVE_CAPACIDAD) } catch { /* sin almacenamiento */ } }

/** Cómo contesta la base a la sonda: lo que prueba que la operación existe, lo que prueba que no, y el resto (nada). */
export function clasificarSonda(error: { code?: string; message?: string } | null | undefined, status?: number): Capacidad {
  const m = error?.message ?? ''
  if (!error) return 'INDETERMINADA' // con trabajo 0 la base siempre rechaza; un «éxito» no es normal: no se da por bueno
  if (/Operación del móvil desconocida/i.test(m) || error.code === 'PGRST202' || error.code === '42883' || status === 404 || /Could not find the function/i.test(m)) return 'AUSENTE'
  // Mensajes propios de fn_trabajo_terminar (BD-14): solo se llega a ellos si fn_movil_enviar ya despachó la operación.
  if (/Tu perfil no termina trabajos/i.test(m)) return 'DENEGADA'
  if (/El trabajo (0|\?) no existe/i.test(m)) return 'CONFIRMADA'
  return 'INDETERMINADA'
}

/**
 * Pregunta a la base por `fn_movil_enviar('trabajo_terminar')` con un trabajo que no existe (id 0): rechaza sin guardar nada (la excepción
 * deshace la operación). Solo se guarda una confirmación POSITIVA reconocida, para este usuario y este entorno; se borra si la base dice
 * que no la tiene; ante cualquier otro error no se toca. Sin cobertura vale la confirmación previa (del mismo usuario y entorno), si existe.
 */
export async function terminarDisponible(cliente: SupabaseClient, usuarioId: string): Promise<Capacidad> {
  try {
    const r = await cliente.rpc('fn_movil_enviar', {
      p_clave: crypto.randomUUID(), p_operacion: 'trabajo_terminar',
      p_args: { trabajo_id: 0, nota: 'comprobación de disponibilidad' }, p_hecho_en: new Date().toISOString(),
    }) as { error: { code?: string; message?: string } | null; status?: number }
    if (r.error && esErrorDeRed(r.error.message ?? '')) return confirmacionPrevia(usuarioId) ? 'CONFIRMADA' : 'INDETERMINADA'
    const c = clasificarSonda(r.error, r.status)
    if (c === 'CONFIRMADA') guardarConfirmacion(usuarioId)
    else if (c === 'AUSENTE' || c === 'DENEGADA') borrarConfirmacion()
    return c
  } catch (e) {
    return esErrorDeRed(String(e)) && confirmacionPrevia(usuarioId) ? 'CONFIRMADA' : 'INDETERMINADA'
  }
}

// ── Abrir el cierre sin red (P1-2) ───────────────────────────────────────────────────────────────────────────────────────────────────
// Las pantallas desde las que se llega (ruta, Taller, Mis trabajos) ya leyeron el trabajo con cobertura: guardan aquí lo mínimo para poder
// abrir el formulario sin red o tras recargar en modo avión. Es una copia de LECTURA para pintar el formulario; la anotación sigue yendo por
// la cola y la base decide al enviar (si el trabajo ya no está abierto, queda RECHAZADA y visible, nunca se pierde).
// La clave lleva el entorno (host de Supabase): el trabajo 31 de pruebas no es el trabajo 31 de producción.
const claveInstantanea = (usuarioId: string, trabajoId: number) => `komto:cierre:${entornoActual()}:${usuarioId}:${trabajoId}`
const claveLista = (usuarioId: string) => `komto:mis-trabajos:${entornoActual()}:${usuarioId}`
export function guardarListaMisTrabajos(usuarioId: string, lista: TrabajoACerrar[]) {
  try { localStorage.setItem(claveLista(usuarioId), JSON.stringify(lista)) } catch { /* sin almacenamiento */ }
}
export function leerListaMisTrabajos(usuarioId: string): TrabajoACerrar[] | null {
  try {
    const l = JSON.parse(localStorage.getItem(claveLista(usuarioId)) ?? 'null') as TrabajoACerrar[] | null
    return Array.isArray(l) ? l.filter((t) => t && typeof t.id === 'number' && typeof t.tipo === 'string') : null
  } catch { return null }
}
export function guardarInstantaneaCierre(usuarioId: string, t: TrabajoACerrar) {
  try { localStorage.setItem(claveInstantanea(usuarioId, t.id), JSON.stringify({ ...t, guardada_en: new Date().toISOString() })) } catch { /* sin almacenamiento */ }
}
export function leerInstantaneaCierre(usuarioId: string, trabajoId: number): TrabajoACerrar | null {
  try {
    const t = JSON.parse(localStorage.getItem(claveInstantanea(usuarioId, trabajoId)) ?? 'null') as (TrabajoACerrar & { guardada_en?: string }) | null
    return t && Number(t.id) === trabajoId && typeof t.tipo === 'string' ? { id: Number(t.id), tipo: t.tipo, estado: t.estado, cliente: t.cliente ?? '', centro: t.centro ?? '', plan_id: t.plan_id ?? null } : null
  } catch { return null }
}
