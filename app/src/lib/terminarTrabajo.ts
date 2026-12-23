// Terminar los tipos nuevos (plan de noche del 15/12, punto 4) [C-PC]. La base de datos lo hará con fn_trabajo_terminar
// (BD-14, #487, aún SIN aplicar). Mientras no exista, la pantalla lo dice y no guarda nada: nunca simula éxito.
// Datos por tipo (decisiones del administrador, 15/12 23:12–23:20):
//  · INC, DIA y REM: nota y si está resuelto o pasa a otro trabajo (REM: con o sin cargo, lo marca la oficina);
//  · INS y DES: fecha y equipos (INS: equipos nuevos con modelo y nº de serie; DES: equipos del centro que se retiran);
//  · PRE y EST: fecha de envío y resultado (aceptado, rechazado o pendiente; pendiente deja el trabajo abierto);
//  · FAB, ALQ e INT: nota (FAB: además, los equipos fabricados que se quedan).
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export const TIPOS_TERMINAR = ['INC', 'DIA', 'REM', 'INS', 'DES', 'PRE', 'EST', 'FAB', 'ALQ', 'INT'] as const
export type CodigoTerminar = typeof TIPOS_TERMINAR[number]
export const seTerminaAqui = (tipo: string): tipo is CodigoTerminar => (TIPOS_TERMINAR as readonly string[]).includes(tipo)

export type EquipoNuevo = { modelo: string; numero_serie: string }
export type DatosTerminar = {
  nota: string
  resuelto: 'RESUELTO' | 'PASA_A_OTRO' | ''
  conCargo: 'SI' | 'NO' | ''
  fecha: string
  fechaEnvio: string
  resultado: 'ACEPTADO' | 'RECHAZADO' | 'PENDIENTE' | ''
  equipos: number[]
  nuevos: EquipoNuevo[]
}

/** Contexto de la pantalla para validar: en una DES, si TODOS sus equipos identificados ya están dados de baja con motivo. */
export type ContextoTerminar = { desTodosDeBaja?: boolean }

/** Lo que fn_trabajo_terminar exigiría, comprobado antes de enviar. */
export function validarTerminar(tipo: CodigoTerminar, d: DatosTerminar, ctx: ContextoTerminar = {}): string | null {
  const nuevos = d.nuevos.filter((n) => n.modelo.trim() || n.numero_serie.trim())
  if (nuevos.some((n) => !n.modelo.trim() || !n.numero_serie.trim())) return 'Cada equipo nuevo necesita modelo y número de serie.'
  switch (tipo) {
    case 'INC': case 'DIA': case 'REM':
      if (!d.nota.trim()) return 'Escribe la nota de cierre.'
      if (!d.resuelto) return 'Indica si está resuelto o pasa a otro trabajo.'
      return null
    case 'INS': case 'DES':
      if (!d.fecha) return `Indica la fecha de la ${tipo === 'INS' ? 'instalación' : 'desinstalación'}.`
      // Baja de equipos (21/12): una DES cuyos equipos identificados están TODOS dados de baja con motivo se termina sin marcar
      // ninguno (cuentan como retirados; la base hace la misma comprobación).
      if (d.equipos.length + nuevos.length === 0 && !(tipo === 'DES' && ctx.desTodosDeBaja))
        return tipo === 'INS' ? 'Añade los equipos instalados.' : 'Marca los equipos retirados.'
      return null
    case 'PRE': case 'EST':
      if (!d.fechaEnvio) return 'Indica la fecha de envío.'
      if (!d.resultado) return 'Indica el resultado: aceptado, rechazado o pendiente.'
      return null
    case 'FAB': case 'ALQ': case 'INT':
      if (!d.nota.trim()) return 'Escribe la nota de cierre.'
      return null
  }
}

/** Argumentos de fn_trabajo_terminar: solo los de este tipo (el resto, vacíos). */
export function argsTerminar(clave: string, usuarioId: string, trabajoId: number, tipo: CodigoTerminar, d: DatosTerminar) {
  const nuevos = d.nuevos.filter((n) => n.modelo.trim() && n.numero_serie.trim()).map((n) => ({ modelo: n.modelo.trim(), numero_serie: n.numero_serie.trim() }))
  const conNota = ['INC', 'DIA', 'REM', 'FAB', 'ALQ', 'INT'].includes(tipo)
  return {
    p_clave: clave, p_trabajo_id: trabajoId,
    p_nota: conNota ? d.nota.trim() || null : null,
    p_resuelto: ['INC', 'DIA', 'REM'].includes(tipo) ? d.resuelto || null : null,
    p_con_cargo: tipo === 'REM' && d.conCargo ? d.conCargo === 'SI' : null,
    p_fecha: tipo === 'INS' || tipo === 'DES' ? d.fecha || null : null,
    p_fecha_envio: tipo === 'PRE' || tipo === 'EST' ? d.fechaEnvio || null : null,
    p_resultado: tipo === 'PRE' || tipo === 'EST' ? d.resultado || null : null,
    p_equipos: tipo === 'DES' ? [...d.equipos].sort((a, b) => a - b) : [],
    p_equipos_nuevos: (tipo === 'INS' || tipo === 'FAB') && nuevos.length ? nuevos : null,
    p_autor: usuarioId, p_origen: 'OFICINA',
  }
}

export const huellaTerminar = (trabajoId: number, tipo: string, d: DatosTerminar) =>
  JSON.stringify([trabajoId, tipo, argsTerminar('', '', trabajoId, tipo as CodigoTerminar, d)])

/** ¿La base de datos aún no tiene fn_trabajo_terminar? (PostgREST: PGRST202 / 404). */
export const faltaFuncion = (r: { error: { code?: string; message?: string } | null; status?: number }) =>
  !!r.error && (r.error.code === 'PGRST202' || r.status === 404 || /Could not find the function/i.test(r.error.message ?? ''))

export const terminarTrabajo = (cliente: SupabaseClient, usuarioId: string, clave: string, trabajoId: number, tipo: CodigoTerminar, d: DatosTerminar) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_terminar', argsTerminar(clave, usuarioId, trabajoId, tipo, d))

/** Equipos activos del centro (para marcar los que se retiran en una desinstalación). null si no se pueden leer. */
export async function equiposDelCentro(cliente: SupabaseClient, centroId: number): Promise<{ id: number; texto: string }[] | null> {
  try {
    const r = await cliente.from('equipos').select('id, modelo, numero_serie').eq('centro_id', centroId).eq('activo', true).order('id')
    if (r.error || !Array.isArray(r.data)) return null
    return (r.data as { id: number; modelo: string | null; numero_serie: string | null }[])
      .map((e) => ({ id: Number(e.id), texto: `${e.modelo ?? 'Sin modelo'} · ${e.numero_serie ? `nº ${e.numero_serie}` : 'sin nº de serie'}` }))
  } catch { return null }
}

/**
 * Lectura de los equipos de una DES: los de baja con motivo (resueltos), los de baja SIN motivo (P2 del dictamen sobre 9292904:
 * no cuentan como resueltos y la base rechaza el cierre sin selección mientras los haya) y los activos.
 */
export type DesLeida = { deBaja: RetiradoDeBaja[]; sinMotivo: { id: number; texto: string }[]; activos: number; activosDelTrabajo: { id: number; texto: string }[] }

/** ¿Se puede terminar la DES sin marcar ninguno? Solo si hay equipos de baja con motivo y ninguno activo ni de baja sin motivo. */
export const desTodosResueltos = (x: DesLeida | null) => !!x && x.deBaja.length > 0 && x.activos === 0 && x.sinMotivo.length === 0

/** Equipo identificado de una DES que ya está dado de baja con motivo: cuenta como retirado (21/12). */
export type RetiradoDeBaja = { id: number; texto: string; motivo: string }

/**
 * Equipos identificados de la desinstalación: los que ya están dados de baja con motivo (resueltos) y cuántos siguen activos.
 * null si no se pueden leer: la pantalla NO deja terminar la DES a ciegas y ofrece «Reintentar» (P1 del dictamen sobre bd0625d).
 */
export async function equiposDeBajaEnDes(cliente: SupabaseClient, trabajoId: number):
  Promise<DesLeida | null> {
  try {
    const leer = (columnas: string) => cliente.from('trabajo_equipos').select(`equipo_id, anulado, equipos!trabajo_equipos_equipo_id_fkey(${columnas})`)
      .eq('trabajo_id', trabajoId).eq('anulado', false)
    let r = await leer('id, modelo, numero_serie, activo, baja_motivo')
    // Base anterior a la migración de la baja (sin columna baja_motivo): se leen los equipos sin ella (ninguno cuenta como «de baja con motivo»).
    if (r.error && (r.error.code === '42703' || /baja_motivo/.test(r.error.message ?? ''))) r = await leer('id, modelo, numero_serie, activo')
    if (r.error || !Array.isArray(r.data)) return null
    type Eq = { id: number; modelo: string | null; numero_serie: string | null; activo: boolean | null; baja_motivo?: string | null }
    const filas = (r.data as unknown as { equipo_id: number | null; equipos: Eq | Eq[] | null }[])
      .map((f) => ({ equipo_id: f.equipo_id, e: Array.isArray(f.equipos) ? f.equipos[0] : f.equipos }))
      .filter((f) => f.equipo_id != null && f.e)
    const m = await cliente.from('motivos_baja_equipo').select('codigo, nombre')
    const nombres = new Map(((!m.error && Array.isArray(m.data) ? m.data : []) as { codigo: string; nombre: string }[]).map((x) => [x.codigo, x.nombre]))
    const vistos = new Set<number>()
    const deBaja: RetiradoDeBaja[] = []
    const activosDelTrabajo: { id: number; texto: string }[] = []
    const sinMotivo: { id: number; texto: string }[] = []
    let activos = 0
    for (const { e } of filas) {
      if (!e || vistos.has(Number(e.id))) continue
      vistos.add(Number(e.id))
      if (e.activo === false && e.baja_motivo) {
        deBaja.push({ id: Number(e.id), motivo: nombres.get(e.baja_motivo) ?? e.baja_motivo,
          texto: `${e.modelo ?? 'Sin modelo'} · ${e.numero_serie ? `nº ${e.numero_serie}` : 'sin nº de serie'}` })
      } else if (e.activo !== false) {
        activos++
        activosDelTrabajo.push({ id: Number(e.id), texto: `${e.modelo ?? 'Sin modelo'} · ${e.numero_serie ? `nº ${e.numero_serie}` : 'sin nº de serie'}` })
      } else {
        sinMotivo.push({ id: Number(e.id), texto: `${e.modelo ?? 'Sin modelo'} · ${e.numero_serie ? `nº ${e.numero_serie}` : 'sin nº de serie'}` })
      }
    }
    return { deBaja, sinMotivo, activos, activosDelTrabajo }
  } catch { return null }
}

// ---------------------------------------------------------------------------------------------------------------------
// Equipos que impiden terminar (problema real del 23/12: «Quedan 1 equipos por entregar» y no se entendía qué hacer).
// Réplica EXACTA, solo para avisar, de la comprobación de fn_trabajo_terminar (supabase/migrations/20261221120000_baja_equipos.sql,
// sección «R-067 P1-1»): bloquea toda fila vigente (no anulada) de trabajo_equipos del trabajo que esté
//   · RECOGIDO o EN_TALLER (siempre), o
//   · PARCIAL o TERMINADO si el trabajo es del taller (donde_se_hace = 'TALLER') o el equipo llegó a entrar en el taller (recibido_en),
// salvo, en una desinstalación (DES), las filas cuyo equipo identificado ya está dado de baja CON MOTIVO (activo = false y
// baja_motivo): esas están resueltas. Marcar la casilla «retirado» no da de baja nada antes de la comprobación.
// La base es quien manda: esto solo explica, no impide pulsar «Terminar».
// ---------------------------------------------------------------------------------------------------------------------

/** Una fila de trabajo_equipos con lo que hace falta para la regla. */
export type FilaParaTerminar = {
  equipo_id: number | null; cantidad: number | null; situacion: string | null; recibido_en: string | null; anulado: boolean | null
  equipo: { id: number; modelo: string | null; numero_serie: string | null; activo: boolean | null; baja_motivo?: string | null } | null
}

/** Equipo (o grupo de equipos sin identificar) que impide terminar, con lo que hay que hacer. */
export type EquipoQueBloquea = {
  /** null: fila por cantidad, sin equipo identificado. */
  equipoId: number | null
  cantidad: number
  situacion: string
  texto: string
  /** El equipo está de baja pero SIN motivo: en una DES hay que indicar el motivo para que cuente como resuelto. */
  bajaSinMotivo: boolean
}

const textoEquipo = (e: { modelo: string | null; numero_serie: string | null }) =>
  `${e.modelo ?? 'Sin modelo'} · ${e.numero_serie ? `nº ${e.numero_serie}` : 'sin nº de serie'}`

/** ¿Cerrará el trabajo al terminar? Un presupuesto o estudio «pendiente» no lo cierra, y entonces la base no comprueba nada. */
export const terminarCierra = (tipo: CodigoTerminar, d: Pick<DatosTerminar, 'resultado'>) =>
  !((tipo === 'PRE' || tipo === 'EST') && d.resultado === 'PENDIENTE')

/** Qué filas del trabajo bloquearían el cierre en fn_trabajo_terminar (misma regla que la base). */
export function equiposQueBloquean(filas: FilaParaTerminar[], tipo: CodigoTerminar, dondeSeHace: string | null): EquipoQueBloquea[] {
  const deBaja = new Set<number>()
  if (tipo === 'DES') {
    for (const f of filas) if (!f.anulado && f.equipo_id != null && f.equipo && f.equipo.activo === false && f.equipo.baja_motivo) deBaja.add(Number(f.equipo_id))
  }
  const fuera: EquipoQueBloquea[] = []
  const vistos = new Map<number, EquipoQueBloquea>()
  for (const f of filas) {
    if (f.anulado) continue
    const s = f.situacion ?? ''
    const bloquea = s === 'RECOGIDO' || s === 'EN_TALLER' || ((s === 'PARCIAL' || s === 'TERMINADO') && (dondeSeHace === 'TALLER' || f.recibido_en != null))
    if (!bloquea) continue
    if (f.equipo_id != null && deBaja.has(Number(f.equipo_id))) continue
    const cantidad = Math.max(1, Number(f.cantidad ?? 1))
    if (f.equipo_id != null) {
      const ya = vistos.get(Number(f.equipo_id))
      if (ya) { ya.cantidad += cantidad; continue }
      const x: EquipoQueBloquea = { equipoId: Number(f.equipo_id), cantidad, situacion: s,
        texto: f.equipo ? textoEquipo(f.equipo) : `Equipo ${f.equipo_id}`, bajaSinMotivo: !!f.equipo && f.equipo.activo === false && !f.equipo.baja_motivo }
      vistos.set(x.equipoId as number, x)
      fuera.push(x)
    } else {
      fuera.push({ equipoId: null, cantidad, situacion: s, texto: cantidad === 1 ? '1 equipo sin identificar' : `${cantidad} equipos sin identificar`, bajaSinMotivo: false })
    }
  }
  return fuera
}

/** Dónde está, dicho en llano. */
export function dondeEsta(situacion: string): string {
  switch (situacion) {
    case 'RECOGIDO': return 'está recogido (ya salió del cliente)'
    case 'EN_TALLER': return 'sigue en el taller'
    case 'PARCIAL': return 'está en el taller a medias, sin entregar'
    case 'TERMINADO': return 'está terminado en el taller, sin entregar'
    default: return 'no está entregado'
  }
}

/** Lectura de solo lectura de las filas del trabajo para la regla. null si no se pueden leer (entonces no se avisa de antemano). */
export async function leerFilasParaTerminar(cliente: SupabaseClient, trabajoId: number): Promise<FilaParaTerminar[] | null> {
  try {
    const leer = (columnas: string) => cliente.from('trabajo_equipos')
      .select(`equipo_id, cantidad, situacion, recibido_en, anulado, equipos!trabajo_equipos_equipo_id_fkey(${columnas})`)
      .eq('trabajo_id', trabajoId).eq('anulado', false)
    let r = await leer('id, modelo, numero_serie, activo, baja_motivo')
    if (r.error && (r.error.code === '42703' || /baja_motivo/.test(r.error.message ?? ''))) r = await leer('id, modelo, numero_serie, activo')
    if (r.error || !Array.isArray(r.data)) return null
    type Eq = NonNullable<FilaParaTerminar['equipo']>
    return (r.data as unknown as (Omit<FilaParaTerminar, 'equipo'> & { equipos: Eq | Eq[] | null })[]).map((f) => ({
      equipo_id: f.equipo_id == null ? null : Number(f.equipo_id), cantidad: f.cantidad ?? null, situacion: f.situacion ?? null,
      recibido_en: f.recibido_en ?? null, anulado: f.anulado ?? false,
      equipo: (Array.isArray(f.equipos) ? f.equipos[0] : f.equipos) ?? null,
    }))
  } catch { return null }
}

/** «Quedan N equipos por entregar» de fn_trabajo_terminar → N; null si el error es otro. */
export function quedanPorEntregar(mensaje: string | null | undefined): number | null {
  const m = /Quedan (\d+) equipos? por entregar/.exec(mensaje ?? '')
  return m ? Number(m[1]) : null
}
