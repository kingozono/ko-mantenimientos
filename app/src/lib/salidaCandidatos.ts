// Preparar salida (21/12/2026, petición de administración): más fuentes de paradas y avisos. Solo LEE: nada se escribe
// aquí; las paradas se añaden en la pantalla y se guardan con «Guardar borrador», como siempre.
//  · Pospuestos: paradas aplazadas en una salida anterior que no han vuelto a entrar en ninguna salida posterior.
//  · Trabajos de mantenimiento abiertos que no están en ninguna salida pendiente.
//  · Trabajos de los planes de las paradas, para avisar de una recogida o entrega sin trabajo abierto.
// La pantalla es solo de oficina y administración (SoloOficina); la base de datos (RLS) decide igualmente qué se lee.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Accion, ParadaEdicion } from './salidas'

function filas<T>(r: { data: unknown; error: { message: string } | null }): T[] {
  if (r.error) throw new Error(r.error.message)
  return (Array.isArray(r.data) ? r.data : []) as T[]
}

// PostgREST devuelve como mucho una página (1.000 filas): cada lectura se pagina por `id` hasta el final, y las listas
// largas de `in(...)` se parten en trozos (la URL tiene un límite). Así ninguna decisión se toma con el historial a medias.
const PAGINA = 1000
const TROZO = 150
type Consulta = { order: (c: string) => { range: (d: number, h: number) => PromiseLike<{ data: unknown; error: { message: string } | null }> } }

/** Todas las filas de una consulta (ya filtrada), página a página por `id`. */
async function paginada<T>(construir: () => Consulta): Promise<T[]> {
  const todas: T[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const lote = filas<T>(await construir().order('id').range(desde, desde + PAGINA - 1))
    todas.push(...lote)
    if (lote.length < PAGINA) return todas
  }
}

/** Igual que `paginada`, con la lista de `in(...)` partida en trozos. */
export async function paginadaEn<T, V>(valores: V[], construir: (trozo: V[]) => Consulta): Promise<T[]> {
  const todas: T[] = []
  for (let i = 0; i < valores.length; i += TROZO) todas.push(...await paginada<T>(() => construir(valores.slice(i, i + TROZO))))
  return todas
}

/** Salidas que aún no han terminado: lo que está en ellas «ya va». */
export const SALIDAS_PENDIENTES = ['PREPARADA', 'CONFIRMADA', 'EN_CURSO'] as const

// ── Pospuestos ───────────────────────────────────────────────────────────────────────────────────────────────────────
export type Pospuesto = {
  parada_id: number
  salida_id: number
  fecha: string                 // fecha de la salida en que se aplazó
  plan_id: string
  trabajo_id: number | null     // el de la parada, solo si sigue ABIERTO
  accion: Accion
  notas: string | null
  /** Parada aplazada de la que viene (se guarda como `parada_origen_id`, como al aplazar desde Llamadas), o null si
   *  ya tiene alguna parada enlazada (p. ej. en una salida anulada): la base solo admite una por origen. */
  origen: number | null
}

type FilaParadaP = {
  id: number; salida_id: number; plan_id: string; trabajo_id: number | null; accion: Accion; notas: string | null
  confirmacion?: string | null; parada_origen_id?: number | null; cancelada_en?: string | null
}
type FilaSalidaP = { id: number; fecha: string; estado: string }

/** ¿La salida `b` va después de la salida `a`? Por fecha y, el mismo día, por número. */
const posterior = (a: FilaSalidaP, b: FilaSalidaP) => b.fecha > a.fecha || (b.fecha === a.fecha && b.id > a.id)

/**
 * Lógica pura de «Pospuestos». Una parada aplazada (de una salida no anulada, y no cancelada) es pospuesta si su plan
 * no tiene ninguna otra parada vigente (no cancelada) en una salida POSTERIOR no anulada (la visita nueva del
 * aplazamiento cuenta: entonces ya está reprogramada). Su trabajo se conserva solo si sigue abierto. Al añadirla se
 * enlaza a la aplazada (`origen`) salvo que esta ya tenga alguna parada enlazada. De la más antigua a la más reciente.
 */
export function calcularPospuestos(aplazadas: FilaParadaP[], otras: FilaParadaP[], salidas: FilaSalidaP[], trabajosAbiertos: Set<number>): Pospuesto[] {
  const porId = new Map(salidas.map((s) => [s.id, s]))
  const resultado: Pospuesto[] = []
  for (const p of aplazadas) {
    const s = porId.get(p.salida_id)
    if (!s || s.estado === 'ANULADA' || p.cancelada_en) continue
    const yaVuelve = otras.some((o) => {
      if (o.id === p.id || o.plan_id !== p.plan_id || o.cancelada_en) return false
      const so = porId.get(o.salida_id)
      return !!so && so.estado !== 'ANULADA' && posterior(s, so)
    })
    if (yaVuelve) continue
    resultado.push({
      parada_id: p.id, salida_id: s.id, fecha: s.fecha, plan_id: p.plan_id,
      trabajo_id: p.trabajo_id != null && trabajosAbiertos.has(Number(p.trabajo_id)) ? Number(p.trabajo_id) : null,
      accion: p.accion, notas: p.notas,
      origen: otras.some((o) => o.parada_origen_id != null && Number(o.parada_origen_id) === p.id) ? null : p.id,
    })
  }
  return resultado.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.parada_id - b.parada_id)
}

/** Lee los pospuestos. Si algo no se puede leer, lanza (la pantalla sigue sin el bloque). */
export async function leerPospuestos(cliente: SupabaseClient): Promise<Pospuesto[]> {
  const aplazadas = await paginada<FilaParadaP>(() => cliente.from('paradas')
    .select('id, salida_id, plan_id, trabajo_id, accion, notas, cancelada_en').eq('confirmacion', 'APLAZADA'))
  if (aplazadas.length === 0) return []
  const planes = [...new Set(aplazadas.map((p) => p.plan_id))]
  // Todas las paradas de esos planes: las posteriores y las enlazadas a cada aplazada (misma visita, mismo plan).
  const otras = await paginadaEn<FilaParadaP, string>(planes, (t) => cliente.from('paradas')
    .select('id, salida_id, plan_id, trabajo_id, accion, notas, parada_origen_id, cancelada_en').in('plan_id', t))
  const idsSalidas = [...new Set([...aplazadas, ...otras].map((p) => p.salida_id))]
  const idsTrabajos = [...new Set(aplazadas.map((p) => p.trabajo_id).filter((x): x is number => x != null))]
  const [sa, tr] = await Promise.all([
    paginadaEn<FilaSalidaP, number>(idsSalidas, (t) => cliente.from('salidas').select('id, fecha, estado').in('id', t)),
    paginadaEn<{ id: number; estado: string }, number>(idsTrabajos, (t) => cliente.from('trabajos').select('id, estado').in('id', t)),
  ])
  const abiertos = new Set(tr.filter((t) => t.estado === 'ABIERTO').map((t) => Number(t.id)))
  return calcularPospuestos(aplazadas, otras, sa, abiertos)
}

// ── Trabajos de mantenimiento abiertos ───────────────────────────────────────────────────────────────────────────────
export type TrabajoAbierto = { trabajo_id: number; plan_id: string; donde: 'TALLER' | 'CENTRO'; accion: Accion; motivo: string }

type FilaTrabajo = { id: number; plan_id: string; donde_se_hace: string | null }
type FilaEquipo = { trabajo_id: number; situacion: string; cantidad?: number | null; anulado?: boolean }
type FilaParadaPend = { salida_id: number; plan_id: string; trabajo_id: number | null; confirmacion?: string | null; cancelada_en?: string | null }

/**
 * Lógica pura de «Trabajos de mantenimiento abiertos». Por cada trabajo de mantenimiento abierto:
 *  · en el centro: «Mantenimiento en el centro»;
 *  · de taller: «Recogida» si sus equipos siguen en el cliente (o aún no hay ninguno anotado). Si ya no queda
 *    ninguno en el cliente no hace falta ir (los terminados salen en «Equipos por entregar»): no se lista.
 * Se quitan los que ya están en una salida pendiente (salvo `salidaActual`, que la pantalla mira en vivo): por su
 * trabajo, o por su plan en una parada sin trabajo. Una parada aplazada o cancelada no cuenta (esa visita no se hace).
 */
export function calcularTrabajosAbiertos(trabajos: FilaTrabajo[], equipos: FilaEquipo[], enSalidas: FilaParadaPend[], salidaActual: number | null): TrabajoAbierto[] {
  const vivas = enSalidas.filter((p) => p.salida_id !== salidaActual && p.confirmacion !== 'APLAZADA' && !p.cancelada_en)
  const conTrabajo = new Set(vivas.map((p) => p.trabajo_id).filter((x) => x != null).map(Number))
  const planSinTrabajo = new Set(vivas.filter((p) => p.trabajo_id == null).map((p) => p.plan_id))
  const resultado: TrabajoAbierto[] = []
  for (const t of trabajos) {
    const id = Number(t.id)
    if (conTrabajo.has(id) || planSinTrabajo.has(t.plan_id)) continue
    if (t.donde_se_hace === 'CENTRO') {
      resultado.push({ trabajo_id: id, plan_id: t.plan_id, donde: 'CENTRO', accion: 'MANTENIMIENTO_CENTRO', motivo: 'en el centro' })
      continue
    }
    const suyos = equipos.filter((e) => Number(e.trabajo_id) === id && !e.anulado)
    const enCliente = suyos.filter((e) => e.situacion === 'EN_CLIENTE').reduce((n, e) => n + (e.cantidad ?? 1), 0)
    if (suyos.length > 0 && enCliente === 0) continue
    resultado.push({
      trabajo_id: id, plan_id: t.plan_id, donde: 'TALLER', accion: 'RECOGIDA',
      motivo: suyos.length === 0 ? 'de taller, equipos aún en el cliente' : `de taller, ${enCliente === 1 ? '1 equipo sigue' : `${enCliente} equipos siguen`} en el cliente`,
    })
  }
  return resultado.sort((a, b) => a.trabajo_id - b.trabajo_id)
}

/** Lee los trabajos de mantenimiento abiertos que pueden ir en la salida. Si algo no se puede leer, lanza. */
export async function leerTrabajosAbiertos(cliente: SupabaseClient, salidaActual: number | null): Promise<TrabajoAbierto[]> {
  const trabajos = await paginada<FilaTrabajo>(() => cliente.from('trabajos').select('id, plan_id, donde_se_hace')
    .eq('tipo', 'MANTENIMIENTO').eq('estado', 'ABIERTO'))
  if (trabajos.length === 0) return []
  const ids = trabajos.map((t) => t.id)
  const [eq, sa] = await Promise.all([
    paginadaEn<FilaEquipo, number>(ids, (t) => cliente.from('trabajo_equipos').select('id, trabajo_id, situacion, cantidad, anulado').in('trabajo_id', t)),
    paginada<{ id: number }>(() => cliente.from('salidas').select('id').in('estado', [...SALIDAS_PENDIENTES])),
  ])
  const enSalidas = await paginadaEn<FilaParadaPend, number>(sa.map((s) => s.id), (t) => cliente.from('paradas')
    .select('id, salida_id, plan_id, trabajo_id, confirmacion, cancelada_en').in('salida_id', t))
  return calcularTrabajosAbiertos(trabajos, eq, enSalidas, salidaActual)
}

/** ¿El trabajo (o el plan sin trabajo) ya está en esta salida? Para quitarlo del bloque al momento. */
export function trabajoEnSalida(t: Pick<TrabajoAbierto, 'trabajo_id' | 'plan_id'>, paradas: Pick<ParadaEdicion, 'plan_id' | 'trabajo_id'>[]): boolean {
  return paradas.some((p) => (p.trabajo_id != null && Number(p.trabajo_id) === t.trabajo_id) || (p.trabajo_id == null && p.plan_id === t.plan_id))
}

// ── Aviso: recogida o entrega sin trabajo abierto ────────────────────────────────────────────────────────────────────
export type TrabajoDePlan = { id: number; plan_id: string; estado: string }

/** Trabajos de los planes de las paradas (todos los estados), para el aviso. Si no se puede leer, lanza. */
export async function leerTrabajosDePlanes(cliente: SupabaseClient, planes: string[]): Promise<TrabajoDePlan[]> {
  if (planes.length === 0) return []
  return paginadaEn<TrabajoDePlan, string>(planes, (t) => cliente.from('trabajos').select('id, plan_id, estado').in('plan_id', t))
}

/**
 * ¿La parada se queda sin trabajo abierto con el que registrar? Solo recogida y entrega (las que el técnico registra
 * contra un trabajo). Enlazada: si su trabajo ya no está abierto. Sin enlazar: si su plan no tiene ningún trabajo
 * abierto (el móvil usa el abierto del plan). `null` (sin datos): no se avisa. Aplazadas, sin aviso.
 */
export function sinTrabajoAbierto(p: Pick<ParadaEdicion, 'plan_id' | 'trabajo_id' | 'accion' | 'confirmacion'>, trabajos: TrabajoDePlan[] | null): boolean {
  if (trabajos === null || p.confirmacion === 'APLAZADA') return false
  if (p.accion !== 'RECOGIDA' && p.accion !== 'ENTREGA') return false
  if (p.trabajo_id != null) {
    const t = trabajos.find((x) => Number(x.id) === Number(p.trabajo_id))
    return t !== undefined && t.estado !== 'ABIERTO'
  }
  return !trabajos.some((x) => x.plan_id === p.plan_id && x.estado === 'ABIERTO')
}

/** Texto del aviso de una parada sin trabajo abierto. */
export const textoSinTrabajo = (accion: Accion) =>
  `Sin trabajo abierto: el técnico no podrá registrar la ${accion === 'ENTREGA' ? 'entrega' : 'recogida'}`
