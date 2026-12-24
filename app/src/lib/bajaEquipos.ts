// Baja de equipos con motivo (petición de administración del 21/12/2026). Se lee directamente (catálogo de motivos y
// datos de la baja del equipo) y se escribe SOLO con las funciones de la base:
//   · fn_equipo_baja_comprobar(p_equipo_id)               de qué planes sale y qué trabajo pendiente lo impide
//   · fn_equipo_baja(p_clave, p_equipo_id, p_motivo, p_nota)  Oficina y Administración
//   · fn_equipo_alta_de_nuevo(p_clave, p_equipo_id, p_motivo) solo Administración
// No va por la cola del móvil: `fn_movil_enviar` no conoce estas operaciones y la baja se confirma con la persona delante
// (llamada directa, como las demás pantallas de datos). Sin la migración aplicada, las lecturas devuelven null y la
// pantalla no enseña el botón (AUD-06): nada se rompe. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type MotivoBaja = { codigo: string; nombre: string; exige_nota: boolean }

export type BajaDelEquipo = {
  activo: boolean
  baja_en: string | null
  baja_motivo: string | null
  baja_nota: string | null
  /** Nombre de quien lo dio de baja, si se puede leer. */
  baja_por: string | null
}

export type Bloqueo = { trabajo_id: number; tipo: string | null; codigo_tipo: string | null; situacion: string }
export type Comprobacion = { activo: boolean; baja_motivo: string | null; planes: { plan_id: string; alta_en: string }[]; bloqueos: Bloqueo[] }

type ErrorPg = { code?: string; message?: string } | null
// AUD-06: SOLO un error de «esto no existe en la base» (migración sin aplicar) esconde el módulo. Cualquier otro (red,
// permiso, servidor) se lanza: la pantalla lo dice y ofrece reintentar.
const faltaTabla = (e: ErrorPg) => !!e && (e.code === '42P01' || e.code === 'PGRST205'
  || (!e.code && /relation .*motivos_baja_equipo.* does not exist|Could not find the table/i.test(e.message ?? '')))
const faltaColumna = (e: ErrorPg) => !!e && (e.code === '42703' || e.code === 'PGRST204'
  || (!e.code && /baja_(motivo|nota|por)/.test(e.message ?? '') && /does not exist|Could not find/i.test(e.message ?? '')))
const faltaFuncion = (e: ErrorPg) =>
  !!e && (e.code === 'PGRST202' || e.code === '42883' || (!e.code && /Could not find the function/i.test(e.message ?? '')))

/** Motivos de baja (R6: salen de la base). null si la base aún no tiene la migración. */
export async function leerMotivosBaja(cliente: SupabaseClient): Promise<MotivoBaja[] | null> {
  const { data, error } = await cliente.from('motivos_baja_equipo').select('codigo, nombre, exige_nota, orden, activo').order('orden')
  if (error) { if (faltaTabla(error)) return null; throw new Error(error.message) }
  return ((data ?? []) as (MotivoBaja & { activo?: boolean })[]).filter((m) => m.activo !== false)
    .map((m) => ({ codigo: m.codigo, nombre: m.nombre, exige_nota: !!m.exige_nota }))
}

/** Datos de la baja del equipo. undefined si la base aún no tiene las columnas; null si el equipo no se ve. */
export async function leerBajaEquipo(cliente: SupabaseClient, equipoId: number): Promise<BajaDelEquipo | null | undefined> {
  const r = await cliente.from('equipos').select('id, activo, baja_en, baja_motivo, baja_nota, baja_por').eq('id', equipoId).limit(1)
  if (r.error) { if (faltaColumna(r.error)) return undefined; throw new Error(r.error.message) }
  const q = ((r.data ?? []) as { activo: boolean | null; baja_en: string | null; baja_motivo: string | null; baja_nota: string | null; baja_por: string | null }[])[0]
  if (!q) return null
  let nombre: string | null = null
  if (q.baja_por) {
    const u = await cliente.from('usuarios').select('id, nombre').eq('id', q.baja_por).limit(1)
    nombre = u.error ? null : ((u.data ?? []) as { nombre: string }[])[0]?.nombre ?? null
  }
  return { activo: q.activo !== false, baja_en: q.baja_en ?? null, baja_motivo: q.baja_motivo ?? null, baja_nota: q.baja_nota ?? null, baja_por: nombre }
}

/** Antes de confirmar: planes de los que sale y trabajos pendientes que lo impiden (la regla vive en la base). */
export async function comprobarBaja(cliente: SupabaseClient, equipoId: number): Promise<Comprobacion | null> {
  const { data, error } = await cliente.rpc('fn_equipo_baja_comprobar', { p_equipo_id: equipoId })
  if (error) { if (faltaFuncion(error)) return null; throw new Error((error as { message?: string }).message ?? 'No se ha podido comprobar') }
  const d = (data ?? {}) as Partial<Comprobacion>
  return { activo: d.activo !== false, baja_motivo: d.baja_motivo ?? null, planes: d.planes ?? [], bloqueos: d.bloqueos ?? [] }
}

export const darDeBaja = (cliente: SupabaseClient, usuarioId: string, clave: string, equipoId: number, motivo: string, nota: string | null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_equipo_baja', { p_clave: clave, p_equipo_id: equipoId, p_motivo: motivo, p_nota: nota })

export const darDeAltaDeNuevo = (cliente: SupabaseClient, usuarioId: string, clave: string, equipoId: number, motivo: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_equipo_alta_de_nuevo', { p_clave: clave, p_equipo_id: equipoId, p_motivo: motivo })

// ----------------------------------------------------------------------------- lista de Equipos

export type EquipoDeBaja = {
  id: number; modelo: string | null; numero_serie: string | null; baja_en: string | null; baja_motivo: string | null
  cliente: string | null; centro: string | null
}

/** De estos equipos, cuáles están de baja (y por qué, si la base ya lo guarda). Un fallo no rompe la lista: vacío. */
export async function leerMarcasBaja(cliente: SupabaseClient, ids: number[]): Promise<Map<number, { baja_motivo: string | null; baja_en: string | null }>> {
  const marcas = new Map<number, { baja_motivo: string | null; baja_en: string | null }>()
  if (ids.length === 0) return marcas
  const leer = (cols: string) => cliente.from('equipos').select(cols).in('id', ids).eq('activo', false)
  let r = await leer('id, baja_en, baja_motivo')
  if (r.error && faltaColumna(r.error)) r = await leer('id, baja_en')
  if (r.error) throw new Error(r.error.message)
  for (const x of (r.data ?? []) as unknown as { id: number; baja_en?: string | null; baja_motivo?: string | null }[]) {
    marcas.set(x.id, { baja_motivo: x.baja_motivo ?? null, baja_en: x.baja_en ?? null })
  }
  return marcas
}

/** Patrón ilike con el texto tal cual (los comodines que escriba la persona no cuentan como comodines). */
export const patron = (t: string) => `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`

/**
 * Equipos de baja que coinciden con lo que se busca (nº de serie o modelo): ya no salen en la lista de situación (no
 * tienen plan ni trabajo abierto), pero se buscan para ir a su ficha. Como mucho `max`.
 */
export async function buscarEquiposDeBaja(cliente: SupabaseClient, texto: string, max = 20): Promise<EquipoDeBaja[]> {
  const t = texto.trim()
  if (t.length < 3) return []
  const base = (cols: string, campo: string) => cliente.from('equipos').select(cols).eq('activo', false).ilike(campo, patron(t)).order('id').limit(max)
  const conCentro = 'id, modelo, numero_serie, baja_en, baja_motivo, centros(numero, nombre, clientes(codigo_erp, nombre))'
  const sinMotivo = 'id, modelo, numero_serie, baja_en, centros(numero, nombre, clientes(codigo_erp, nombre))'
  const leer = async (campo: string) => {
    let r = await base(conCentro, campo)
    if (r.error && faltaColumna(r.error)) r = await base(sinMotivo, campo)
    if (r.error) throw new Error(r.error.message)
    return (r.data ?? []) as unknown as { id: number; modelo: string | null; numero_serie: string | null; baja_en: string | null; baja_motivo?: string | null
      centros?: { numero: string | null; nombre: string | null; clientes: { codigo_erp: string | null; nombre: string | null } | null } | null }[]
  }
  const [a, b] = await Promise.all([leer('numero_serie'), leer('modelo')])
  const vistos = new Map<number, EquipoDeBaja>()
  for (const x of [...a, ...b]) {
    if (vistos.has(x.id)) continue
    const c = x.centros ?? null
    vistos.set(x.id, { id: x.id, modelo: x.modelo, numero_serie: x.numero_serie, baja_en: x.baja_en ?? null, baja_motivo: x.baja_motivo ?? null,
      cliente: c?.clientes ? [c.clientes.codigo_erp, c.clientes.nombre].filter(Boolean).join(' ') : null,
      centro: c ? [c.numero ? `centro ${c.numero}` : null, c.nombre].filter(Boolean).join(' · ') : null })
  }
  return [...vistos.values()].slice(0, max)
}
