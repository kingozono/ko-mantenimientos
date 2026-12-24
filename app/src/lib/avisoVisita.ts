// Avisos dados al cliente de una visita (23/12/2026). Dos datos separados:
//   · AVISO: v_avisos_visita (migración 20261223200000) dice si la visita está avisada de la fecha y hora que tiene ahora, si hay
//     que avisar de un cambio, y el historial. Se anota con fn_visita_avisar, y solo cuando la persona dice que lo ha enviado.
//   · RESPUESTA: la confirmación de siempre (paradas.confirmacion). Avisar no la cambia.
// Sin la migración la pantalla sirve igual (llamar, abrir WhatsApp y el correo, confirmar): solo no queda anotado el aviso.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'
import type { Confirmacion, ParadaLlamada, SalidaLlamadas } from './llamadas'
import type { Cita, DatosPlantilla, TipoAviso } from './plantillasAviso'

export type Medio = 'TELEFONO' | 'WHATSAPP' | 'CORREO'
export const TEXTO_MEDIO: Record<Medio, string> = { TELEFONO: 'teléfono', WHATSAPP: 'WhatsApp', CORREO: 'correo' }

export type AvisoDado = {
  id: number; parada_id: number; medio: Medio; tipo: TipoAviso; destinatario: string
  fecha: string; hora: string | null; autor: string | null; avisado_en: string
}
export type SituacionAviso = {
  estado: 'SIN_AVISAR' | 'AVISADA' | 'CAMBIO' | 'EN_LA_NUEVA'
  cambio: 'FECHA' | 'APLAZADA' | 'CANCELADA' | null
  avisos: AvisoDado[]
}
export const SIN_AVISOS: SituacionAviso = { estado: 'SIN_AVISAR', cambio: null, avisos: [] }

/** Una visita con lo que hace falta para avisar. */
export type VisitaAviso = ParadaLlamada & { fecha: string; tecnico_id: string | null; aviso: SituacionAviso }

/** La base aún no tiene la migración de los avisos (o PostgREST aún no la conoce). Solo eso: otro error se enseña. */
export function faltanAvisos(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === '42P01' || error?.code === 'PGRST205' || error?.code === 'PGRST202' || error?.code === '42883'
}

const TROZO = 150
/** Situación del aviso de esas visitas. null: la base aún no lo tiene. */
export async function leerSituacionAvisos(cliente: SupabaseClient, paradas: number[]): Promise<Map<number, SituacionAviso> | null> {
  const m = new Map<number, SituacionAviso>()
  for (let i = 0; i < Math.max(paradas.length, 1); i += TROZO) {
    const r = await cliente.from('v_avisos_visita').select('parada_id, estado, cambio, avisos').in('parada_id', paradas.length ? paradas.slice(i, i + TROZO) : [0])
    if (faltanAvisos(r.error)) return null
    if (r.error) throw new Error(r.error.message)
    for (const f of (r.data ?? []) as ({ parada_id: number } & SituacionAviso)[]) {
      m.set(Number(f.parada_id), { estado: f.estado, cambio: f.cambio ?? null, avisos: f.avisos ?? [] })
    }
  }
  return m
}

export type DatosAviso = { paradaId: number; medio: Medio; tipo: TipoAviso; destinatario: string; cita: Cita; confirma?: boolean }

export const anotarAviso = (cliente: SupabaseClient, usuarioId: string, clave: string, a: DatosAviso) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_visita_avisar', {
    p_clave: clave, p_parada_id: a.paradaId, p_medio: a.medio, p_tipo: a.tipo, p_destinatario: a.destinatario,
    p_fecha: a.cita.fecha, p_hora: a.cita.hora, p_confirma: a.confirma ?? false,
  })

export type SalidaConAvisos = Omit<SalidaLlamadas, 'paradas'> & { paradas: VisitaAviso[] }
export type VisitasLeidas = { salidas: SalidaConAvisos[]; canceladas: VisitaAviso[]; disponible: boolean }

/**
 * Añade a cada visita su aviso y deja las que cuentan: ni canceladas ni resueltas. Aparte, `canceladas`: las que ya se habían
 * avisado, aún no han pasado y falta decir al cliente que no se harán.
 */
export async function conAvisos(cliente: SupabaseClient, salidas: SalidaLlamadas[], hoy: string): Promise<VisitasLeidas> {
  const m = await leerSituacionAvisos(cliente, salidas.flatMap((s) => s.paradas.map((p) => p.id)))
  const con = salidas.map((s): SalidaConAvisos => ({
    ...s, paradas: s.paradas.map((p) => ({ ...p, fecha: s.fecha, tecnico_id: s.tecnico_id, aviso: m?.get(p.id) ?? SIN_AVISOS })),
  }))
  return {
    disponible: m !== null,
    canceladas: con.flatMap((s) => s.paradas).filter((p) => p.cancelada && p.aviso.cambio === 'CANCELADA' && p.fecha >= hoy),
    salidas: con.filter((s) => s.estado !== 'ANULADA').map((s) => ({ ...s, paradas: s.paradas.filter((p) => !p.cancelada && !p.resuelta_como) })),
  }
}

// ----------------------------------------------------------------------------- qué hay que decir

/** Lo último que se dijo al cliente de esta visita. */
export const ultimoAviso = (s: SituacionAviso): AvisoDado | null => s.avisos[0] ?? null

const TIPO_CAMBIO: Record<NonNullable<SituacionAviso['cambio']>, TipoAviso> = { FECHA: 'CAMBIO', APLAZADA: 'APLAZAMIENTO', CANCELADA: 'CANCELACION' }

/** Qué mensaje toca ahora, con la cita de ahora y la que se había dicho. */
export function datosMensaje(v: VisitaAviso): DatosPlantilla {
  const u = ultimoAviso(v.aviso)
  const tipo: TipoAviso = v.aviso.cambio ? TIPO_CAMBIO[v.aviso.cambio]
    : v.cancelada ? 'CANCELACION' : v.confirmacion === 'APLAZADA' ? 'APLAZAMIENTO' : 'VISITA'
  const cita = { fecha: v.fecha, hora: v.cita_hora?.slice(0, 5) ?? null }
  const anterior = tipo === 'VISITA' ? null : u ? { fecha: u.fecha, hora: u.hora } : tipo === 'CAMBIO' ? null : cita
  return { tipo, accion: v.accion, centro: v.centro, otroTrabajo: v.otroTrabajo, cita, anterior }
}

// ----------------------------------------------------------------------------- recuentos

export type Grupo = 'SIN_AVISAR' | 'AVISADAS' | 'CONFIRMADAS' | 'SIN_RESPUESTA' | 'APLAZADAS'
export const GRUPOS: { valor: Grupo; texto: string }[] = [
  { valor: 'SIN_AVISAR', texto: 'Sin avisar' },
  { valor: 'AVISADAS', texto: 'Avisadas sin respuesta' },
  { valor: 'CONFIRMADAS', texto: 'Confirmadas' },
  { valor: 'SIN_RESPUESTA', texto: 'Sin respuesta' },
  { valor: 'APLAZADAS', texto: 'Aplazadas' },
]

/** Cada visita cuenta en un solo grupo. Si hay que avisar de un cambio, es «Sin avisar» aunque estuviera confirmada. */
export function grupoDe(v: { confirmacion: Confirmacion; aviso: SituacionAviso }): Grupo {
  if (v.confirmacion === 'APLAZADA') return 'APLAZADAS'
  if (v.aviso.estado === 'CAMBIO') return 'SIN_AVISAR'
  if (v.confirmacion === 'CONFIRMADA') return 'CONFIRMADAS'
  if (v.confirmacion === 'SIN_RESPUESTA') return 'SIN_RESPUESTA'
  return v.aviso.estado === 'AVISADA' ? 'AVISADAS' : 'SIN_AVISAR'
}
