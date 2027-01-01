// Avisos (#114): llamadas recibidas de clientes. Se leen de la vista v_avisos y se escriben SOLO con
// las funciones de la base de datos (#113), cada una con su clave de operación:
//   · fn_aviso_registrar(p_clave, p_tipo, p_plan_id, p_centro_id, p_quien_llama, p_telefono, p_descripcion[, p_tecnico_id][, p_tipo_trabajo])
//   · fn_aviso_presupuesto_enviado(p_clave, p_aviso_id, p_fecha)
//   · fn_aviso_cerrar(p_clave, p_aviso_id, p_resolucion)
//   · fn_aviso_editar(p_clave, p_aviso_id, p_cambios) (#299): solo lo que cambia
// Efectos (los pone la base de datos): una incidencia abierta hace que el plan reclame y quede en P1;
// un pedido de mantenimiento abierto, P1; una reparación abre un trabajo de reparación. H5 (migración 20261215220000): al registrar
// se puede elegir el tipo de trabajo que se abre (p_tipo_trabajo) y el aviso queda enlazado a él (avisos.trabajo_id).
// Repositorio público: sin datos.
import type { RespuestaAviso } from './avisosTrabajo'
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'
import { todas } from './vencimientos'
import { CATALOGO_TIPOS, esYaAbierto, textoYaAbierto, type CodigoTipo, type TipoTrabajo } from './nuevoTrabajo'

export type TipoAviso = 'INCIDENCIA' | 'PEDIDO_MANTENIMIENTO' | 'REPARACION' | 'PRESUPUESTO'
export const TIPOS_AVISO: TipoAviso[] = ['INCIDENCIA', 'PEDIDO_MANTENIMIENTO', 'REPARACION', 'PRESUPUESTO']
export const TEXTO_TIPO: Record<TipoAviso, string> = {
  INCIDENCIA: 'Incidencia', PEDIDO_MANTENIMIENTO: 'Pedido de mantenimiento', REPARACION: 'Reparación', PRESUPUESTO: 'Presupuesto',
}
/** Lo que pasa al registrarlo (para que oficina lo sepa antes de guardar). */
/** Tipos que necesitan el plan (la base de datos los rechaza sobre un centro sin plan). Incidencia y reparación, desde el 01/01/2027, no. */
export const NECESITA_PLAN: TipoAviso[] = ['PEDIDO_MANTENIMIENTO']

export const EFECTO_TIPO: Record<TipoAviso, string> = {
  INCIDENCIA: 'El cliente avisa de un problema. Su plan, si lo tiene, pasa a «reclama» y a P1 mientras el aviso siga abierto. Se cierra solo al entregar, cuando el técnico dice que está resuelto.',
  PEDIDO_MANTENIMIENTO: 'El plan pasa a P1 mientras el aviso siga abierto, aunque no esté vencido. El plan es obligatorio. Se cierra solo al entregar el mantenimiento.',
  REPARACION: 'Se abre un trabajo de reparación, con plan o sin plan. Se cierra solo al entregar, cuando el técnico dice que está resuelto.',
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
  /** Desde la migración 20270101170000 (sin aplicar, no vienen). */
  enganchado?: boolean; respuesta?: RespuestaAviso | null; respuesta_nota?: string | null; por_decidir_desde?: string | null
}

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

/** Lo que se pide de una vez a la API (devuelve como mucho 1.000 filas). */
const PAGINA = 1000
/** Avisos cerrados que se enseñan de una vez; «Ver más antiguos» trae los siguientes. */
export const PAGINA_CERRADOS = 200

/** Todos los avisos abiertos, los más antiguos primero. */
export async function leerAvisosAbiertos(cliente: SupabaseClient): Promise<Aviso[]> {
  const todos: Aviso[] = []
  for (let i = 0; ; i += PAGINA) {
    const lote = (comprobar(await cliente.from('v_avisos').select('*').eq('estado', 'ABIERTO').order('recibido_en').order('id').range(i, i + PAGINA - 1)) ?? []) as Aviso[]
    todos.push(...lote)
    if (lote.length < PAGINA) return todos
  }
}

/** Avisos cerrados, los últimos primero, a partir de `desde`. El tipo se filtra en la base: filtrar después de cortar dejaría fuera los más
 *  antiguos de ese tipo (auditoría I06). `hayMas`: quedan más antiguos. */
export async function leerAvisosCerrados(cliente: SupabaseClient, tipo: TipoAviso | null, desde = 0): Promise<{ avisos: Aviso[]; hayMas: boolean }> {
  let q = cliente.from('v_avisos').select('*').eq('estado', 'CERRADO')
  if (tipo) q = q.eq('tipo', tipo)
  const l = (comprobar(await q.order('recibido_en', { ascending: false }).order('id', { ascending: false }).range(desde, desde + PAGINA_CERRADOS)) ?? []) as Aviso[]
  return { avisos: l.slice(0, PAGINA_CERRADOS), hayMas: l.length > PAGINA_CERRADOS }
}

export async function leerAvisosPlan(cliente: SupabaseClient, planId: string): Promise<Aviso[]> {
  return (comprobar(await cliente.from('v_avisos').select('*').eq('plan_id', planId)
    .order('recibido_en', { ascending: false })) ?? []) as Aviso[]
}

/** Dónde va el aviso: un plan (y su centro) o, si aún no hay plan, el centro. */
export type Destino = { plan_id: string | null; centro_id: number; texto: string; busqueda: string
  /** Solo en los planes: baja efectiva (plan, centro y cliente activos), como activo_efectivo de Vencimientos. */
  activo?: boolean
  /** PC-T: centro y cliente activos (en planes y en centros); en los centros sin plan es lo que dice si se puede elegir. */
  centroActivo?: boolean }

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
        centroActivo: c.activo !== false && c.clientes?.activo !== false,
        busqueda: `${p.id} ${base}` })
    }
    destinos.push({ plan_id: null, centro_id: c.id, texto: `Centro ${codigo} sin plan · ${nombre}`, busqueda: base,
      centroActivo: c.activo !== false && c.clientes?.activo !== false })
  }
  return destinos
}

export function buscarDestinos(destinos: Destino[], texto: string, max = 20): Destino[] {
  const palabras = texto.toLowerCase().split(/\s+/).filter(Boolean)
  if (palabras.length === 0) return []
  return destinos.filter((d) => palabras.every((p) => d.busqueda.includes(p))).slice(0, max)
}

export type NuevoAviso = { tipo: TipoAviso; destino: Destino; quien_llama: string; telefono: string; descripcion: string
  /** #306: técnico elegido para el trabajo que se abre (si no, el automático). */
  tecnico_id?: string | null
  /** H5 (migración 20261215220000_aviso_tipo_trabajo): tipo de trabajo que se abre con el aviso (código del catálogo).
   *  null o ausente: sin elegir (una reparación abre REP como siempre; los demás avisos no abren trabajo). Opcional: un
   *  borrador pendiente guardado por una versión anterior se recupera igual. */
  tipo_trabajo?: CodigoTipo | null
  /** 01/01/2027: resuelto en la propia llamada; cómo. El aviso se registra y se cierra seguido. null: no. */
  resuelto?: string | null }

/** H5 · Tipo de trabajo que se propone al abrir uno desde cada tipo de aviso. La «incidencia» del aviso es una reclamación del plan:
 *  se propone «Incidencia» (INC), que es la resolución de una anomalía técnica. */
export const TIPO_TRABAJO_PROPUESTO: Record<TipoAviso, CodigoTipo> = {
  INCIDENCIA: 'INC', PEDIDO_MANTENIMIENTO: 'MTO', REPARACION: 'REP', PRESUPUESTO: 'PRE',
}

/**
 * H5 · Tipos de trabajo que fn_aviso_registrar puede abrir sobre ese destino: los activos del catálogo que llevan cliente y centro
 * (un aviso siempre es de un centro: fuera FAB, ALQ e INT) y cuya regla de plan encaja (con plan, no los que prohíben plan, como
 * MTP; sin plan, no los que lo exigen, como MTO). Las reglas se leen del catálogo, no se cablean.
 */
export function tiposTrabajoAviso(catalogo: TipoTrabajo[], conPlan: boolean): TipoTrabajo[] {
  return catalogo.filter((t) => t.activo !== false && t.centro_regla === 'OBLIGATORIO'
    && (conPlan ? t.plan_regla !== 'PROHIBIDO' : t.plan_regla !== 'OBLIGATORIO'))
}

/** ¿El aviso abre un trabajo? Una reparación siempre (REP si no se elige otro); los demás, solo si se elige el tipo. */
export const abreTrabajo = (a: Pick<NuevoAviso, 'tipo' | 'tipo_trabajo'>) => a.tipo === 'REPARACION' || !!a.tipo_trabajo

/** Tipo de trabajo que se envía (p_tipo_trabajo): el elegido, salvo REP en una reparación, que es lo que la base hace sin elegir. */
export function tipoTrabajoEnviado(a: Pick<NuevoAviso, 'tipo' | 'tipo_trabajo'>): CodigoTipo | null {
  if (!a.tipo_trabajo) return null
  if (a.tipo === 'REPARACION' && a.tipo_trabajo === 'REP') return null
  return a.tipo_trabajo
}

/** El servidor no tiene la función con p_tipo_trabajo (falta la migración 20261215220000): PostgREST responde PGRST202 / 404. */
export function sinTipoTrabajoEnServidor(r: { error: { message?: string; code?: string } | null; status?: number }): boolean {
  if (!r.error) return false
  return r.error.code === 'PGRST202' || r.error.code === '42883' || r.status === 404
}
export const TEXTO_SIN_TIPO_TRABAJO = 'Este servidor aún no permite elegir el tipo de trabajo al registrar un aviso: no se ha registrado nada. '
  + 'Registra el aviso sin abrir trabajo (o como reparación) y abre el trabajo desde «Trabajos → Nuevo trabajo».'

/**
 * Rechazos seguros de fn_aviso_registrar (no se aplicó nada: la función es una sola transacción): los de siempre (400/403), el
 * servidor sin la función nueva y un segundo mantenimiento abierto en el plan (índice único; con la misma clave la base devuelve el
 * aviso ya registrado antes de llegar ahí). Con ellos se olvida la clave y el formulario se puede corregir.
 */
export function rechazoRegistrar(r: { error: { message?: string; code?: string } | null; status?: number }): string | null {
  if (!r.error) return null
  if (sinTipoTrabajoEnServidor(r)) return TEXTO_SIN_TIPO_TRABAJO
  if (esYaAbierto(r)) return `${textoYaAbierto()} Elige otro tipo de trabajo o registra el aviso sin abrir trabajo.`
  return null
}

/** Comprueba lo que exige la base de datos antes de enviar. */
export function validarAviso(a: Partial<NuevoAviso>): string | null {
  if (!a.destino) return 'Elige el plan o el centro.'
  if (!a.tipo) return 'Elige el tipo de aviso.'
  if (NECESITA_PLAN.includes(a.tipo) && !a.destino.plan_id) {
    return 'Un pedido de mantenimiento necesita el plan: elige un plan, no el centro.'
  }
  if (a.resuelto !== undefined && a.resuelto !== null && !a.resuelto.trim()) return 'Escribe cómo se ha resuelto.'
  if (!a.descripcion?.trim()) return 'Falta la descripción.'
  if (a.tipo_trabajo) {
    const t = CATALOGO_TIPOS.find((x) => x.codigo === a.tipo_trabajo)
    if (!t) return 'Ese tipo de trabajo no existe.'
    if (!tiposTrabajoAviso([t], !!a.destino.plan_id).length) {
      return a.destino.plan_id ? `«${t.nombre}» no se abre sobre un plan: elige otro tipo de trabajo.`
        : `«${t.nombre}» necesita un plan: elige un plan o otro tipo de trabajo.`
    }
  }
  return null
}

export function argsRegistrar(clave: string, a: NuevoAviso) {
  return {
    p_clave: clave, p_tipo: a.tipo, p_plan_id: a.destino.plan_id, p_centro_id: a.destino.centro_id,
    p_quien_llama: a.quien_llama.trim() || null, p_telefono: a.telefono.trim() || null, p_descripcion: a.descripcion.trim(),
    // Solo si se elige: así las bases sin #306 (técnico) o sin la 20261215220000 (tipo de trabajo) siguen recibiendo la llamada de siempre.
    ...(abreTrabajo(a) && a.tecnico_id ? { p_tecnico_id: a.tecnico_id } : {}),
    ...(tipoTrabajoEnviado(a) ? { p_tipo_trabajo: tipoTrabajoEnviado(a) } : {}),
  }
}

export const registrar = (cliente: SupabaseClient, usuarioId: string, clave: string, a: NuevoAviso) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_aviso_registrar', argsRegistrar(clave, a))

/** H5 · El trabajo que abrió un aviso recién registrado (para enlazarlo como T-nnnnn), o null si no abrió ninguno o no se puede leer. */
export async function trabajoDelAviso(cliente: SupabaseClient, avisoId: number): Promise<number | null> {
  try {
    const { data, error } = await cliente.from('v_avisos').select('trabajo_id').eq('id', avisoId).limit(1)
    if (error || !Array.isArray(data) || !data.length) return null
    const id = Number((data[0] as { trabajo_id: unknown }).trabajo_id)
    return Number.isInteger(id) && id > 0 ? id : null
  } catch { return null }
}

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

/** ¿Se puede cambiar el tipo y el plan? Solo abierto, nunca una reparación (decisión del 10/12/2026) y, desde la 20261215220000,
 *  nunca un aviso que ya abrió un trabajo de cualquier tipo (fn_aviso_editar lo rechaza). Sin trabajo_id leído, como antes. */
export const tipoYPlanEditables = (a: Pick<Aviso, 'estado' | 'tipo'> & { trabajo_id?: number | null; enganchado?: boolean }) =>
  a.estado === 'ABIERTO' && a.tipo !== 'REPARACION' && (a.trabajo_id == null || a.enganchado === true)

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
    return 'Un pedido de mantenimiento necesita el plan: elige un plan, no el centro.'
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
