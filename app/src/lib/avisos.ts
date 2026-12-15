// Avisos (#114): llamadas recibidas de clientes. Se leen de la vista v_avisos y se escriben SOLO con
// las funciones de la base de datos (#113), cada una con su clave de operación:
//   · fn_aviso_registrar(p_clave, p_tipo, p_plan_id, p_centro_id, p_quien_llama, p_telefono, p_descripcion)
//   · fn_aviso_presupuesto_enviado(p_clave, p_aviso_id, p_fecha)
//   · fn_aviso_cerrar(p_clave, p_aviso_id, p_resolucion)
//   · fn_aviso_editar(p_clave, p_aviso_id, p_cambios) (#299): solo lo que cambia
// Efectos (los pone la base de datos): una incidencia abierta hace que el plan reclame y quede en P1;
// un pedido de mantenimiento abierto, P1; una reparación abre un trabajo de reparación.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'
import { todas } from './vencimientos'

export type TipoAviso = 'INCIDENCIA' | 'PEDIDO_MANTENIMIENTO' | 'REPARACION' | 'PRESUPUESTO'
export const TIPOS_AVISO: TipoAviso[] = ['INCIDENCIA', 'PEDIDO_MANTENIMIENTO', 'REPARACION', 'PRESUPUESTO']
export const TEXTO_TIPO: Record<TipoAviso, string> = {
  INCIDENCIA: 'Incidencia', PEDIDO_MANTENIMIENTO: 'Pedido de mantenimiento', REPARACION: 'Reparación', PRESUPUESTO: 'Presupuesto',
}
/** Lo que pasa al registrarlo (para que oficina lo sepa antes de guardar). */
/** Tipos que necesitan el plan (la base de datos los rechaza sobre un centro sin plan). */
export const NECESITA_PLAN: TipoAviso[] = ['INCIDENCIA', 'PEDIDO_MANTENIMIENTO', 'REPARACION']

export const EFECTO_TIPO: Record<TipoAviso, string> = {
  INCIDENCIA: 'El plan pasa a «reclama» y a P1 mientras el aviso siga abierto. El plan es obligatorio.',
  PEDIDO_MANTENIMIENTO: 'El plan pasa a P1 mientras el aviso siga abierto, aunque no esté vencido. El plan es obligatorio.',
  REPARACION: 'Se abre un trabajo de reparación en el plan. El plan es obligatorio.',
  PRESUPUESTO: 'Sin efecto en el plan. El presupuesto se hace en el ERP; aquí se apunta cuándo se envió.',
}

export type Aviso = {
  id: number
  tipo: TipoAviso
  estado: 'ABIERTO' | 'CERRADO'
  recibido_en: string
  plan_id: string | null
  centro_id: number
  cliente_codigo: string
  cliente: string
  centro_numero: string
  centro: string | null
  poblacion: string | null
  quien_llama: string | null
  telefono: string | null
  descripcion: string
  trabajo_id: number | null
  presupuesto_enviado_en: string | null
  resolucion: string | null
  cerrado_en: string | null
  dias_abierto: number
}

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

/** Avisos abiertos (o cerrados), los más antiguos primero en los abiertos y los últimos primero en los cerrados. */
export async function leerAvisos(cliente: SupabaseClient, estado: 'ABIERTO' | 'CERRADO'): Promise<Aviso[]> {
  const q = cliente.from('v_avisos').select('*').eq('estado', estado)
  const r = estado === 'ABIERTO' ? await q.order('recibido_en') : await q.order('recibido_en', { ascending: false }).limit(200)
  return (comprobar(r) ?? []) as Aviso[]
}

export async function leerAvisosPlan(cliente: SupabaseClient, planId: string): Promise<Aviso[]> {
  return (comprobar(await cliente.from('v_avisos').select('*').eq('plan_id', planId)
    .order('recibido_en', { ascending: false })) ?? []) as Aviso[]
}

/** Dónde va el aviso: un plan (y su centro) o, si aún no hay plan, el centro. */
export type Destino = { plan_id: string | null; centro_id: number; texto: string; busqueda: string
  /** Solo en los planes: baja efectiva (plan, centro y cliente activos), como activo_efectivo de Vencimientos. */
  activo?: boolean }

type CentroBD = { id: number; numero: string; nombre: string | null; poblacion: string | null; activo: boolean;
  clientes: { codigo_erp: string; nombre: string; activo?: boolean } | null }
type PlanBD = { id: string; centro_id: number; situacion: string; activo: boolean }

/** Planes y centros para buscar a quién corresponde la llamada (por código, cliente, centro o población). */
export async function cargarDestinos(cliente: SupabaseClient): Promise<Destino[]> {
  const [centros, planes] = await Promise.all([
    todas<CentroBD>(cliente, 'centros', 'id, numero, nombre, poblacion, activo, clientes(codigo_erp, nombre, activo)', 'id'),
    todas<PlanBD>(cliente, 'planes', 'id, centro_id, situacion, activo', 'id'),
  ])
  const porCentro = new Map<number, PlanBD[]>()
  for (const p of planes) porCentro.set(p.centro_id, [...(porCentro.get(p.centro_id) ?? []), p])
  const destinos: Destino[] = []
  for (const c of centros) {
    const nombre = [c.clientes?.nombre, c.nombre, c.poblacion].filter(Boolean).join(' · ')
    const codigo = `${c.clientes?.codigo_erp ?? '????'}-${c.numero}`
    const base = `${codigo} ${nombre}`.toLowerCase()
    for (const p of porCentro.get(c.id) ?? []) {
      destinos.push({ plan_id: p.id, centro_id: c.id, texto: `${p.id} · ${nombre}${p.activo ? '' : ' (de baja)'}`,
        activo: p.activo && c.activo !== false && c.clientes?.activo !== false,
        busqueda: `${p.id} ${base}` })
    }
    destinos.push({ plan_id: null, centro_id: c.id, texto: `Centro ${codigo} sin plan · ${nombre}`, busqueda: base })
  }
  return destinos
}

export function buscarDestinos(destinos: Destino[], texto: string, max = 20): Destino[] {
  const palabras = texto.toLowerCase().split(/\s+/).filter(Boolean)
  if (palabras.length === 0) return []
  return destinos.filter((d) => palabras.every((p) => d.busqueda.includes(p))).slice(0, max)
}

export type NuevoAviso = { tipo: TipoAviso; destino: Destino; quien_llama: string; telefono: string; descripcion: string
  /** #306: técnico elegido para el trabajo de una reparación (si no, el automático). */
  tecnico_id?: string | null
  /** BD-15 (#493): tipo de trabajo que se abre con el aviso (código del catálogo). Vacío: como siempre. */
  tipo_trabajo?: string | null }

/** Comprueba lo que exige la base de datos antes de enviar. */
export function validarAviso(a: Partial<NuevoAviso>): string | null {
  if (!a.destino) return 'Elige el plan o el centro.'
  if (!a.tipo) return 'Elige el tipo de aviso.'
  if (a.tipo === 'REPARACION' && !a.destino.plan_id) return 'Una reparación necesita el plan: elige un plan, no el centro.'
  if (NECESITA_PLAN.includes(a.tipo) && !a.destino.plan_id) {
    return 'Una incidencia o un pedido de mantenimiento necesitan el plan: elige un plan, no el centro.'
  }
  if (!a.descripcion?.trim()) return 'Falta la descripción.'
  return null
}

export function argsRegistrar(clave: string, a: NuevoAviso) {
  return {
    p_clave: clave, p_tipo: a.tipo, p_plan_id: a.destino.plan_id, p_centro_id: a.destino.centro_id,
    p_quien_llama: a.quien_llama.trim() || null, p_telefono: a.telefono.trim() || null, p_descripcion: a.descripcion.trim(),
    // Solo si se elige: así las bases sin #306 siguen recibiendo la llamada de siempre.
    ...((a.tipo === 'REPARACION' || a.tipo_trabajo) && a.tecnico_id ? { p_tecnico_id: a.tecnico_id } : {}),
    // BD-15: solo si se elige el tipo de trabajo (sin elegir, la llamada de siempre: vale con y sin BD-15).
    ...(a.tipo_trabajo ? { p_tipo_trabajo: a.tipo_trabajo } : {}),
  }
}

/** Una fila del catálogo de tipos (trabajo_tipos, 190000) para elegir qué trabajo abre el aviso. */
export type TipoTrabajoAviso = { codigo: string; nombre: string; plan_regla: string; centro_regla: string; activo: boolean }

/** Catálogo de tipos para el aviso, en su orden. null si no se puede leer (entonces no se ofrece elegir). */
export async function leerTiposTrabajo(cliente: SupabaseClient): Promise<TipoTrabajoAviso[] | null> {
  try {
    const r = await cliente.from('trabajo_tipos').select('codigo, nombre, plan_regla, centro_regla, activo, orden').order('orden')
    if (r.error || !Array.isArray(r.data) || r.data.length === 0) return null
    return r.data as TipoTrabajoAviso[]
  } catch { return null }
}

/**
 * Tipos que puede abrir un aviso hacia este destino (reglas del catálogo): un aviso es de un cliente con centro, así que se
 * quedan fuera los tipos sin cliente ni centro (FAB, ALQ, INT); con plan, fuera los que prohíben plan (MTP); sin plan, fuera
 * los que lo exigen (MTO). Los desactivados, tampoco. La base de datos lo vuelve a comprobar (fn_trabajo_abrir).
 */
export function tiposParaAviso(tipos: TipoTrabajoAviso[], conPlan: boolean): TipoTrabajoAviso[] {
  return tipos.filter((t) => t.activo && t.centro_regla === 'OBLIGATORIO'
    && (conPlan ? t.plan_regla !== 'PROHIBIDO' : t.plan_regla !== 'OBLIGATORIO'))
}

/** ¿La base aún no tiene fn_aviso_registrar con p_tipo_trabajo (BD-15 sin aplicar)? PostgREST: PGRST202 / 404. */
export const faltaTipoTrabajo = (r: { error: { code?: string; message?: string } | null; status?: number }) =>
  !!r.error && (r.error.code === 'PGRST202' || r.status === 404 || /Could not find the function/i.test(r.error.message ?? ''))

export const registrar = (cliente: SupabaseClient, usuarioId: string, clave: string, a: NuevoAviso) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_aviso_registrar', argsRegistrar(clave, a))

export const presupuestoEnviado = (cliente: SupabaseClient, usuarioId: string, clave: string, avisoId: number, fecha: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_aviso_presupuesto_enviado', { p_clave: clave, p_aviso_id: avisoId, p_fecha: fecha })

export const cerrar = (cliente: SupabaseClient, usuarioId: string, clave: string, avisoId: number, resolucion: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_aviso_cerrar', { p_clave: clave, p_aviso_id: avisoId, p_resolucion: resolucion })

// ----------------------------------------------------------------- #299: editar un aviso (oficina y administración)

/** Tipos a los que puede pasar un aviso abierto (una reparación no cambia de tipo: ya abrió un trabajo). */
export const TIPOS_EDITABLES: TipoAviso[] = ['INCIDENCIA', 'PEDIDO_MANTENIMIENTO', 'PRESUPUESTO']

export type BorradorEdicion = {
  tipo: TipoAviso; destino: { plan_id: string | null; centro_id: number }; quien_llama: string; telefono: string
  descripcion: string; resolucion: string
}
export type CambiosAviso = Partial<{
  tipo: TipoAviso; plan_id: string | null; centro_id: number; quien_llama: string | null; telefono: string | null
  descripcion: string; resolucion: string
}>

/** ¿Se puede cambiar el tipo y el plan? Solo abierto y nunca una reparación (decisión del 10/12/2026). */
export const tipoYPlanEditables = (a: Pick<Aviso, 'estado' | 'tipo'>) => a.estado === 'ABIERTO' && a.tipo !== 'REPARACION'

/** Solo lo que cambia (recortado); vacío si no cambia nada. */
export function cambiosAviso(a: Aviso, b: BorradorEdicion): CambiosAviso {
  const c: CambiosAviso = {}
  const t = (x: string) => x.trim() || null
  if (t(b.quien_llama) !== (a.quien_llama ?? null)) c.quien_llama = t(b.quien_llama)
  if (t(b.telefono) !== (a.telefono ?? null)) c.telefono = t(b.telefono)
  if (b.descripcion.trim() !== a.descripcion) c.descripcion = b.descripcion.trim()
  if (a.estado === 'CERRADO' && b.resolucion.trim() !== (a.resolucion ?? '')) c.resolucion = b.resolucion.trim()
  if (tipoYPlanEditables(a)) {
    if (b.tipo !== a.tipo) c.tipo = b.tipo
    if (b.destino.plan_id !== a.plan_id) c.plan_id = b.destino.plan_id
    if (b.destino.plan_id === null && b.destino.centro_id !== a.centro_id) c.centro_id = b.destino.centro_id
  }
  return c
}

/** Lo que exige la base de datos, antes de enviar. */
export function validarEdicion(a: Aviso, b: BorradorEdicion): string | null {
  if (!b.descripcion.trim()) return 'Falta la descripción.'
  if (a.estado === 'CERRADO' && !b.resolucion.trim()) return 'Falta la resolución.'
  if (tipoYPlanEditables(a) && NECESITA_PLAN.includes(b.tipo) && !b.destino.plan_id) {
    return 'Una incidencia o un pedido de mantenimiento necesitan el plan: elige un plan, no el centro.'
  }
  if (tipoYPlanEditables(a) && b.tipo !== 'PRESUPUESTO' && a.presupuesto_enviado_en) return 'El presupuesto ya consta como enviado: no cambia de tipo.'
  if (Object.keys(cambiosAviso(a, b)).length === 0) return 'No has cambiado nada.'
  return null
}

export const editar = (cliente: SupabaseClient, usuarioId: string, clave: string, avisoId: number, cambios: CambiosAviso) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_aviso_editar', { p_clave: clave, p_aviso_id: avisoId, p_cambios: cambios })

/** «hoy», «ayer», «hace N días». */
export function antiguedad(dias: number): string {
  if (dias <= 0) return 'hoy'
  if (dias === 1) return 'ayer'
  return `hace ${dias} días`
}
