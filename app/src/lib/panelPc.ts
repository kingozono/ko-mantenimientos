// Panel del PC (encargo 2, bloque 3; maqueta del 20/12): tres zonas —Hoy, Me toca decidir, Se escapa— con
// mantenimiento arriba y, debajo, lo comercial (presupuestos) o la fabricación. Solo lee lo que la base ya da (sin vistas ni columnas nuevas) y cada
// lectura va por separado: si una falla, sus cifras dicen que no se han podido leer (nunca un cero) y las demás salen.
// Aquí solo se cuenta; adónde lleva cada cifra lo decide la pantalla (pantallas/Inicio.tsx). Repositorio público: sin datos.
import { faltaTabla } from './tablaNueva'
import type { SupabaseClient } from '@supabase/supabase-js'
import { hoyEnEspana, sumarDias } from './fechas'
import { CATALOGO_TIPOS, tipoPorCodigo } from './nuevoTrabajo'
import { cargarSeguimiento } from './seguimientoRuta'
import { esPlanActivo, type OtrasSituaciones } from './mapaSat'
import { contarSinEntrega, leerTerminadosSinEntrega } from './sinEntrega'
import { todas } from './vencimientos'

/** Días que un trabajo puede llevar abierto antes de salir en «Se escapa» (maqueta del 20/12). */
export const DIAS_QUIETO = 10
/** Días desde el envío de un presupuesto sin respuesta (maqueta del 20/12). */
export const DIAS_PRESUPUESTO = 7

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as T
}

/** Días naturales de España entre una fecha (AAAA-MM-DD o ISO con hora) y hoy; nunca negativos. */
export function diasDesde(fecha: string, hoy: string): number {
  const dia = fecha.length > 10 ? hoyEnEspana(new Date(fecha)) : fecha
  const ms = (x: string) => { const [a, m, d] = x.split('-').map(Number); return Date.UTC(a, m - 1, d) }
  return Math.max(0, Math.round((ms(hoy) - ms(dia)) / 86_400_000))
}

/** «Lunes 14 de diciembre» (para la cabecera). */
export function fechaLarga(hoy: string): string {
  const [a, m, d] = hoy.split('-').map(Number)
  const t = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(a, m - 1, d)))
  return (t.charAt(0).toUpperCase() + t.slice(1)).replace(',', '')
}

// ----------------------------------------------------------------------------- planes vencidos

/** Planes vencidos: los ACTIVO, y aparte cuántos hay de cada otra situación (A RECUPERAR, DUDOSO…). */
export type Vencidos = { activos: number; otros: OtrasSituaciones }

/** Los vencidos de v_vencimientos (los mismos que Planes SAT), separados como en el Mapa SAT: los activos y el resto. */
export async function leerVencidos(cliente: SupabaseClient): Promise<Vencidos> {
  const filas = (await todas<{ situacion: string; estado: string }>(cliente, 'v_vencimientos', 'plan_id, situacion, estado', 'plan_id'))
    .filter((p) => p.estado === 'VENCIDO')
  const r: Vencidos = { activos: 0, otros: {} }
  for (const p of filas) {
    if (esPlanActivo(p)) r.activos++
    else r.otros[p.situacion] = (r.otros[p.situacion] ?? 0) + 1
  }
  return r
}

// ----------------------------------------------------------------------------- rutas de hoy

export type RutasHoy = { enMarcha: number; paradas: number; hechas: number; terminadas: number; salidas: number }

/** Rutas de hoy, de la misma lectura que «Seguimiento de hoy» (una por técnico). En marcha: con visitas pendientes. */
export async function leerRutasHoy(cliente: SupabaseClient): Promise<RutasHoy> {
  const { grupos } = await cargarSeguimiento(cliente)
  const vivas = grupos.filter((g) => !g.terminado && g.total > 0)
  return {
    enMarcha: vivas.length,
    paradas: vivas.reduce((s, g) => s + g.total, 0),
    hechas: vivas.reduce((s, g) => s + g.hechas, 0),
    terminadas: grupos.filter((g) => g.terminado && g.total > 0).length,
    salidas: grupos.length,
  }
}

// ----------------------------------------------------------------------------- salidas: entregas de hoy y visitas por confirmar

type ParadaLeida = { id: number; salida_id: number; trabajo_id: number | null; accion: string; confirmacion: string | null; cancelada_en?: string | null }
export type Salidas = {
  /** Entregas de hoy (vigentes: ni aplazadas ni canceladas) y cuántas con la cita confirmada. */
  entregasHoy: number; entregasConfirmadas: number
  /** Visitas de mañana sin confirmar (pendientes de llamar o sin respuesta). */
  porConfirmar: number; sinRespuesta: number
}

const vigente = (p: ParadaLeida) => p.confirmacion !== 'APLAZADA' && !p.cancelada_en

/** Salidas de hoy en adelante (no anuladas) y sus paradas: una sola lectura para dos cifras. */
export async function leerSalidas(cliente: SupabaseClient, hoy: string = hoyEnEspana()): Promise<Salidas> {
  const manana = sumarDias(hoy, 1)
  const salidas = comprobar(await cliente.from('salidas').select('id, fecha, estado').gte('fecha', hoy).neq('estado', 'ANULADA')) as
    { id: number; fecha: string }[]
  const vacio: Salidas = { entregasHoy: 0, entregasConfirmadas: 0, porConfirmar: 0, sinRespuesta: 0 }
  if (salidas.length === 0) return vacio
  const fecha = new Map(salidas.map((s) => [Number(s.id), s.fecha]))
  const paradas = (comprobar(await cliente.from('paradas').select('id, salida_id, trabajo_id, accion, confirmacion, cancelada_en')
    .in('salida_id', salidas.map((s) => s.id))) as ParadaLeida[]).filter(vigente)
  const de = (dia: string) => paradas.filter((p) => fecha.get(Number(p.salida_id)) === dia)
  const entregas = de(hoy).filter((p) => p.accion === 'ENTREGA')
  const manan = de(manana).filter((p) => p.confirmacion === 'PENDIENTE' || p.confirmacion === 'SIN_RESPUESTA' || p.confirmacion == null)
  return {
    entregasHoy: entregas.length,
    entregasConfirmadas: entregas.filter((p) => p.confirmacion === 'CONFIRMADA').length,
    porConfirmar: manan.length,
    sinRespuesta: manan.filter((p) => p.confirmacion === 'SIN_RESPUESTA').length,
  }
}

export type SinEntrega = { trabajos: number; equipos: number }

/**
 * Trabajos con todo terminado y algo por entregar que aún no tienen entrega asignada (ni en una salida abierta ni con un envío
 * previsto). La misma lectura que la pantalla /trabajos/sin-entrega (lib/sinEntrega.ts): el número y la lista coinciden.
 */
export async function leerSinEntrega(cliente: SupabaseClient): Promise<SinEntrega> {
  return contarSinEntrega(await leerTerminadosSinEntrega(cliente))
}

// ----------------------------------------------------------------------------- trabajos abiertos

export type Contada = { n: number; dias: number | null }
export type Trabajos = { sinTecnico: Contada; quietos: Contada; fabricacion: Contada }

/** Valor de `trabajos.tipo` de la fabricación, del catálogo (no escrito a mano). */
const TIPO_FABRICACION = tipoPorCodigo('FAB', CATALOGO_TIPOS)?.tipo_valor ?? null

/**
 * Trabajos abiertos (los que este perfil puede ver), con la misma cuenta de días de la lista de Trabajos (desde que se
 * abrió). `dias`: el más antiguo de cada grupo. La fabricación va aparte, en su grupo.
 */
export async function leerTrabajos(cliente: SupabaseClient, hoy: string = hoyEnEspana()): Promise<Trabajos> {
  const filas = comprobar(await cliente.from('trabajos').select('id, tipo, tecnico_id, abierto_en').eq('estado', 'ABIERTO')) as
    { id: number; tipo: string; tecnico_id: string | null; abierto_en: string }[]
  const contar = (l: typeof filas): Contada =>
    ({ n: l.length, dias: l.length ? Math.max(...l.map((t) => diasDesde(t.abierto_en, hoy))) : null })
  const viejos = filas.filter((t) => diasDesde(t.abierto_en, hoy) > DIAS_QUIETO)
  return {
    sinTecnico: contar(filas.filter((t) => t.tecnico_id == null)),
    quietos: contar(viejos.filter((t) => t.tipo !== TIPO_FABRICACION)),
    fabricacion: contar(viejos.filter((t) => t.tipo === TIPO_FABRICACION)),
  }
}

export { TIPO_FABRICACION }

// ----------------------------------------------------------------------------- equipos recogidos sin entrar al taller

/** Unidades recogidas que llevan al menos un día sin entrar al taller (v_equipos_situacion), y el mayor número de días. */
export async function leerRecogidos(cliente: SupabaseClient, hoy: string = hoyEnEspana()): Promise<Contada> {
  const filas = comprobar(await cliente.from('v_equipos_situacion').select('cantidad, situacion_desde, dias_en_situacion').eq('situacion', 'RECOGIDO')) as
    { cantidad: number | null; situacion_desde: string | null; dias_en_situacion: number | null }[]
  const dias = (f: (typeof filas)[number]) => (f.situacion_desde ? diasDesde(f.situacion_desde, hoy) : f.dias_en_situacion)
  const quietos = filas.filter((f) => (dias(f) ?? 0) >= 1)
  return {
    n: quietos.reduce((s, f) => s + Number(f.cantidad ?? 1), 0),
    dias: quietos.length ? Math.max(...quietos.map((f) => dias(f) ?? 0)) : null,
  }
}

// ----------------------------------------------------------------------------- presupuestos (avisos)

/** 01/01/2027: avisos cuyo trabajo ya está entregado y no se han podido cerrar solos. false: la base aún no lo lleva. */
export async function leerAvisosPorDecidir(cliente: SupabaseClient): Promise<number | false> {
  const r = await cliente.from('v_avisos').select('id, por_decidir_desde').eq('estado', 'ABIERTO')
  if (r.error && faltaTabla(r.error)) return false
  return ((comprobar(r) ?? []) as { por_decidir_desde?: string | null }[]).filter((a) => a.por_decidir_desde).length
}

/** Avisos de presupuesto abiertos con el presupuesto enviado hace más de DIAS_PRESUPUESTO días (sin resolver). */
export async function leerPresupuestos(cliente: SupabaseClient, hoy: string = hoyEnEspana()): Promise<Contada> {
  const filas = comprobar(await cliente.from('v_avisos').select('id, presupuesto_enviado_en').eq('estado', 'ABIERTO').eq('tipo', 'PRESUPUESTO')) as
    { id: number; presupuesto_enviado_en: string | null }[]
  const viejos = filas.filter((a) => a.presupuesto_enviado_en && diasDesde(a.presupuesto_enviado_en, hoy) > DIAS_PRESUPUESTO)
  return { n: viejos.length, dias: viejos.length ? Math.max(...viejos.map((a) => diasDesde(a.presupuesto_enviado_en!, hoy))) : null }
}
