// Avisos (#114): llamadas recibidas de clientes. Se leen de la vista v_avisos y se escriben SOLO con
// las funciones de la base de datos (#113), cada una con su clave de operación:
//   · fn_aviso_registrar(p_clave, p_tipo, p_plan_id, p_centro_id, p_quien_llama, p_telefono, p_descripcion)
//   · fn_aviso_presupuesto_enviado(p_clave, p_aviso_id, p_fecha)
//   · fn_aviso_cerrar(p_clave, p_aviso_id, p_resolucion)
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
export type Destino = { plan_id: string | null; centro_id: number; texto: string; busqueda: string }

type CentroBD = { id: number; numero: string; nombre: string | null; poblacion: string | null; activo: boolean;
  clientes: { codigo_erp: string; nombre: string } | null }
type PlanBD = { id: string; centro_id: number; situacion: string; activo: boolean }

/** Planes y centros para buscar a quién corresponde la llamada (por código, cliente, centro o población). */
export async function cargarDestinos(cliente: SupabaseClient): Promise<Destino[]> {
  const [centros, planes] = await Promise.all([
    todas<CentroBD>(cliente, 'centros', 'id, numero, nombre, poblacion, activo, clientes(codigo_erp, nombre)', 'id'),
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

export type NuevoAviso = { tipo: TipoAviso; destino: Destino; quien_llama: string; telefono: string; descripcion: string }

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
  }
}

export const registrar = (cliente: SupabaseClient, usuarioId: string, clave: string, a: NuevoAviso) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_aviso_registrar', argsRegistrar(clave, a))

export const presupuestoEnviado = (cliente: SupabaseClient, usuarioId: string, clave: string, avisoId: number, fecha: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_aviso_presupuesto_enviado', { p_clave: clave, p_aviso_id: avisoId, p_fecha: fecha })

export const cerrar = (cliente: SupabaseClient, usuarioId: string, clave: string, avisoId: number, resolucion: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_aviso_cerrar', { p_clave: clave, p_aviso_id: avisoId, p_resolucion: resolucion })

/** «hoy», «ayer», «hace N días». */
export function antiguedad(dias: number): string {
  if (dias <= 0) return 'hoy'
  if (dias === 1) return 'ayer'
  return `hace ${dias} días`
}
