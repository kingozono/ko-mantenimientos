// Diagnóstico por equipo (encargo 3 del móvil V1.2, 23/12/2026). Decisión de administración: el presupuesto se hace en la
// oficina; en el móvil el técnico solo diagnostica (qué le pasa, causa, qué haría falta y horas estimadas) y la oficina, con
// ese detalle, prepara el presupuesto valorado. Aquí solo se LEE (`trabajo_diagnosticos`) y se preparan los datos de la
// anotación: la escritura va por la cola del móvil (operación `trabajo_equipo_diagnosticar` de fn_movil_enviar) o, en el PC,
// no se ofrece (la oficina solo consulta). Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'

/** Tipos de trabajo (valor de `trabajos.tipo`) en los que se diagnostica: Reparación y Diagnóstico. La base lo comprueba igual. */
export const TIPOS_CON_DIAGNOSTICO = ['REPARACION', 'DIA'] as const
export const seDiagnostica = (tipo: string | null | undefined) => (TIPOS_CON_DIAGNOSTICO as readonly string[]).includes(tipo ?? '')

/** Estado visible de un equipo con diagnóstico (decisión del 23/12). */
export const TEXTO_DIAGNOSTICADO = 'Diagnosticado · presupuesto en oficina'
/** Aviso fijo de la pantalla (maqueta V1.2). */
export const TEXTO_SOLO_DIAGNOSTICO = 'En el móvil solo se diagnostica. Con este detalle, la oficina prepara el presupuesto valorado y lo envía al cliente.'
/** Mientras la base no tenga el diagnóstico (migración sin aplicar), no se encola nada que el servidor no conoce. */
export const TEXTO_NO_DISPONIBLE = 'El diagnóstico todavía no está disponible: falta ponerlo en marcha en la oficina. No se ha guardado nada.'

export const MAX_TEXTO = 4000

export type Diagnostico = {
  id: number; trabajo_id: number; trabajo_equipo_id: number
  averia: string; causa: string | null; necesita: string | null; horas_estimadas: number | null
  autor: string; diagnosticado_en: string; origen: 'MOVIL' | 'OFICINA'
}

const COLS = 'id, trabajo_id, trabajo_equipo_id, averia, causa, necesita, horas_estimadas, autor, diagnosticado_en, origen'
type ErrorPg = { code?: string; message?: string } | null

/** La tabla aún no existe en esta base (migración 20261223100000 sin aplicar). */
export const faltaDiagnostico = (e: ErrorPg) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || (/trabajo_diagnosticos/.test(e.message ?? '') && /does not exist|Could not find the table/i.test(e.message ?? '')))

const normalizar = (d: Record<string, unknown>): Diagnostico => ({
  id: Number(d.id), trabajo_id: Number(d.trabajo_id), trabajo_equipo_id: Number(d.trabajo_equipo_id),
  averia: String(d.averia ?? ''), causa: (d.causa as string | null) ?? null, necesita: (d.necesita as string | null) ?? null,
  horas_estimadas: d.horas_estimadas == null ? null : Number(d.horas_estimadas),
  autor: String(d.autor ?? ''), diagnosticado_en: String(d.diagnosticado_en ?? ''), origen: d.origen === 'MOVIL' ? 'MOVIL' : 'OFICINA',
})

/** Resultado de leer: `null` si la base todavía no tiene diagnósticos (no es un error: aún no está en marcha). */
export type Lectura = Map<number, Diagnostico> | null

/** Diagnósticos VIGENTES (no sustituidos) de unas filas, por fila. Por RLS, el técnico solo ve los de sus trabajos. */
export async function leerDiagnosticosFilas(cliente: SupabaseClient, filas: number[]): Promise<Lectura> {
  if (filas.length === 0) return new Map()
  const r = await cliente.from('trabajo_diagnosticos').select(COLS).in('trabajo_equipo_id', filas).is('sustituido_en', null)
  if (r.error) { if (faltaDiagnostico(r.error)) return null; throw new Error(r.error.message) }
  return new Map(((r.data ?? []) as Record<string, unknown>[]).map(normalizar).map((d) => [d.trabajo_equipo_id, d]))
}

/** Diagnósticos vigentes de un trabajo (ficha del trabajo en la oficina). */
export async function leerDiagnosticosTrabajo(cliente: SupabaseClient, trabajoId: number): Promise<Diagnostico[] | null> {
  const r = await cliente.from('trabajo_diagnosticos').select(COLS).eq('trabajo_id', trabajoId).is('sustituido_en', null).order('id')
  if (r.error) { if (faltaDiagnostico(r.error)) return null; throw new Error(r.error.message) }
  return ((r.data ?? []) as Record<string, unknown>[]).map(normalizar)
}

export type Borrador = { averia: string; causa: string; necesita: string; horas: string }

/** Horas escritas por el técnico («1», «1,5», «0.25») → número con dos decimales como mucho, o null si está vacío. */
export function leerHoras(texto: string): number | null | 'mal' {
  const t = texto.trim().replace(',', '.')
  if (!t) return null
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return 'mal'
  const n = Number(t)
  return n >= 0 && n <= 999 ? n : 'mal'
}

/** Comprueba el borrador y devuelve los datos de la anotación (los mismos nombres que lee fn_movil_ejecutar), o el error. */
export function argsDiagnostico(filaId: number, b: Borrador): { args: Record<string, unknown> } | { error: string } {
  const averia = b.averia.trim()
  if (!averia) return { error: 'Escribe qué le pasa al equipo.' }
  if ([b.averia, b.causa, b.necesita].some((x) => x.trim().length > MAX_TEXTO)) return { error: `Cada apartado admite ${MAX_TEXTO} caracteres como máximo.` }
  const horas = leerHoras(b.horas)
  if (horas === 'mal') return { error: 'Las horas estimadas tienen que ser un número entre 0 y 999 (por ejemplo, 1,5).' }
  const args: Record<string, unknown> = { trabajo_equipo_id: filaId, averia }
  if (b.causa.trim()) args.causa = b.causa.trim()
  if (b.necesita.trim()) args.necesita = b.necesita.trim()
  if (horas !== null) args.horas_estimadas = horas
  return { args }
}

/** «1,5 h» / «Sin estimar». */
export const textoHoras = (h: number | null) =>
  h == null ? 'Sin estimar' : `${h.toLocaleString('es-ES', { maximumFractionDigits: 2 })} h`

// Capacidad confirmada (para poder diagnosticar sin cobertura después de haberla comprobado una vez con red).
const claveCapacidad = (usuarioId: string) => `komto:capacidad:diagnostico:${usuarioId}`
export function capacidadConfirmada(usuarioId: string): boolean {
  try { return localStorage.getItem(claveCapacidad(usuarioId)) === '1' } catch { return false }
}
export function recordarCapacidad(usuarioId: string, disponible: boolean) {
  try { if (disponible) localStorage.setItem(claveCapacidad(usuarioId), '1'); else localStorage.removeItem(claveCapacidad(usuarioId)) } catch { /* sin almacenamiento */ }
}
