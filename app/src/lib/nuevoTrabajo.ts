// «Nuevo trabajo» desde el PC (PC-J y PC-T). Catálogo de 13 tipos (administración 15/12, 10:53). Desde la 190000 (producción,
// 15/12 22:06) se abren TODOS con fn_trabajo_abrir(…, p_centro_id): las reglas de plan y centro se LEEN de trabajo_tipos (no se
// cablean). Lo que la base aún no admite (resultado, cierre y pedido de los tipos nuevos) se dice, sin simular éxito. Sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type CodigoTipo = 'MTO' | 'MTP' | 'INC' | 'DIA' | 'REP' | 'REM' | 'PRE' | 'EST' | 'INS' | 'DES' | 'FAB' | 'ALQ' | 'INT'
export type ReglaPlan = 'OBLIGATORIO' | 'PROHIBIDO' | 'OPCIONAL' | 'NO_REQUERIDO'
export type ReglaCentro = 'OBLIGATORIO' | 'NO_REQUERIDO'
/** Una fila de trabajo_tipos (190000): lo que la pantalla usa para decidir qué se pide. */
export type TipoTrabajo = {
  codigo: CodigoTipo; tipo_valor: string; nombre: string; grupo: string; descripcion: string; orden: number
  plan_regla: ReglaPlan; centro_regla: ReglaCentro; activo: boolean
}

export const GRUPOS_TIPOS = ['Mantenimiento', 'Servicio técnico', 'Presupuestos y estudios', 'Instalaciones', 'Producción y trabajos internos'] as const

/**
 * Copia de las filas iniciales de trabajo_tipos (190000). La pantalla NO la usa para decidir: lee la tabla. Solo sirve a las
 * funciones puras cuando no se les pasa la regla (y a las pruebas) y para dar nombre a un código.
 */
export const CATALOGO_TIPOS: TipoTrabajo[] = ([
  ['MTO', 'MANTENIMIENTO', 'Mantenimiento', 'Mantenimiento', 'Mantenimiento periódico asociado a un plan.', 'OBLIGATORIO', 'OBLIGATORIO'],
  ['MTP', 'MTP', 'Mantenimiento puntual', 'Mantenimiento', 'Mantenimiento solicitado sin plan contratado.', 'PROHIBIDO', 'OBLIGATORIO'],
  ['INC', 'INC', 'Incidencia', 'Servicio técnico', 'Comunicación y resolución de una anomalía técnica.', 'OPCIONAL', 'OBLIGATORIO'],
  ['DIA', 'DIA', 'Diagnóstico', 'Servicio técnico', 'Identificación de averías y valoración técnica.', 'OPCIONAL', 'OBLIGATORIO'],
  ['REP', 'REPARACION', 'Reparación', 'Servicio técnico', 'Reparación de equipos con o sin plan.', 'OPCIONAL', 'OBLIGATORIO'],
  ['REM', 'REM', 'Asistencia remota', 'Servicio técnico', 'Asistencia técnica a distancia, con o sin cargo.', 'NO_REQUERIDO', 'OBLIGATORIO'],
  ['PRE', 'PRE', 'Presupuesto', 'Presupuestos y estudios', 'Valoración técnica y económica de una intervención, incluida la visita para presupuestar.', 'OPCIONAL', 'OBLIGATORIO'],
  ['INS', 'INS', 'Instalación', 'Instalaciones', 'Instalación y puesta en marcha de equipos.', 'OPCIONAL', 'OBLIGATORIO'],
  ['DES', 'DES', 'Desinstalación', 'Instalaciones', 'Desmontaje y retirada de equipos instalados.', 'OPCIONAL', 'OBLIGATORIO'],
  ['EST', 'EST', 'Estudio técnico', 'Presupuestos y estudios', 'Mediciones, dimensionamiento y estudios de soluciones.', 'OPCIONAL', 'OBLIGATORIO'],
  ['FAB', 'FAB', 'Fabricación', 'Producción y trabajos internos', 'Fabricación y montaje de equipos propios.', 'PROHIBIDO', 'NO_REQUERIDO'],
  ['ALQ', 'ALQ', 'Alquiler y cesión', 'Producción y trabajos internos', 'Preparación, revisión y recuperación de equipos de alquiler o préstamo.', 'NO_REQUERIDO', 'NO_REQUERIDO'],
  ['INT', 'INT', 'Trabajo interno', 'Producción y trabajos internos', 'Reparación de stock, mantenimiento interno, prototipos y otros trabajos de taller.', 'PROHIBIDO', 'NO_REQUERIDO'],
] as const).map(([codigo, tipo_valor, nombre, grupo, descripcion, plan_regla, centro_regla], i) =>
  ({ codigo, tipo_valor, nombre, grupo, descripcion, orden: i + 1, plan_regla, centro_regla, activo: true }))

export const tipoPorCodigo = (c: string | null | undefined, catalogo: TipoTrabajo[] = CATALOGO_TIPOS) => catalogo.find((t) => t.codigo === c) ?? null

/** Lee el catálogo (trabajo_tipos, lectura para authenticated desde la 190000), en su orden. Lanza si no se puede leer. */
export async function leerCatalogo(cliente: SupabaseClient): Promise<TipoTrabajo[]> {
  const { data, error } = await cliente.from('trabajo_tipos')
    .select('codigo, tipo_valor, nombre, grupo, descripcion, orden, plan_regla, centro_regla, activo').order('orden')
  if (error) throw new Error(error.message)
  const filas = ((data ?? []) as TipoTrabajo[]).filter((t) => /^[A-Z]{3}$/.test(t.codigo))
  if (filas.length === 0) throw new Error('el catálogo de tipos está vacío')
  return filas
}

/** ¿Admite plan? No si el catálogo lo prohíbe ni si el tipo no lleva cliente ni centro (FAB, INT, ALQ: un plan es de un centro). */
export const admitePlan = (t: TipoTrabajo) => t.plan_regla !== 'PROHIBIDO' && t.centro_regla !== 'NO_REQUERIDO'
export const exigePlan = (t: TipoTrabajo) => t.plan_regla === 'OBLIGATORIO'
/** ¿Se puede elegir entre «con plan» y «sin plan»? */
export const planOpcional = (t: TipoTrabajo) => admitePlan(t) && !exigePlan(t)
/** ¿Sin plan pide cliente y centro? */
export const exigeCentro = (t: TipoTrabajo) => t.centro_regla === 'OBLIGATORIO'
export const sinClienteNiCentro = (t: TipoTrabajo) => t.centro_regla === 'NO_REQUERIDO'
/** Los dos tipos con resultado, cierre y pedido en la base de datos (fn_trabajo_registrar_resultado y fn_pedidos_contenido). */
export const tieneResultado = (t: TipoTrabajo) => t.tipo_valor === 'MANTENIMIENTO' || t.tipo_valor === 'REPARACION'
/** Decisión del administrador (15/12, 22:27): llevarán pedido. La base de datos aún no lo genera. */
export const LLEVARAN_PEDIDO: CodigoTipo[] = ['INS', 'DES', 'PRE', 'EST']

/** Lo que este tipo aún no puede hacer en la base de datos, dicho claro (no bloquea abrirlo). */
export function avisosTipo(t: TipoTrabajo, conPlan: boolean): string[] {
  const a: string[] = []
  if (!tieneResultado(t)) a.push('Se abre y se puede trabajar en él, pero registrar su resultado y cerrarlo aún no están en la base de datos.')
  if (LLEVARAN_PEDIDO.includes(t.codigo)) a.push('Llevará pedido, pero la base de datos aún no lo genera.')
  if (t.tipo_valor === 'REPARACION' && !conPlan) a.push('Una reparación sin plan aún no lleva pedido.')
  if (!conPlan && exigeCentro(t)) a.push('Sin plan, el trabajo queda «en el taller» y no se puede poner en una salida (la ruta lo pide con plan).')
  if (sinClienteNiCentro(t)) a.push('Sin cliente ni centro: no se le pueden identificar equipos de un centro.')
  return a
}

/**
 * equipos: los equipos identificados que se marcan al abrir (solo Mantenimiento con plan; decisión del 15/12).
 * centro_id: PC-T, el centro de un trabajo sin plan (p_centro_id). Los dos son opcionales: un envío sin confirmar guardado
 * antes de estos cambios se repite igual.
 */
export type DatosNuevoTrabajo = { codigo: CodigoTipo; plan_id: string | null; cantidad: number; descripcion: string; equipos?: number[]; centro_id?: number | null }

/** Lo que la base de datos exigiría, comprobado antes de enviar, con las reglas del catálogo leído. */
export function validarNuevoTrabajo(d: Partial<DatosNuevoTrabajo>, regla?: TipoTrabajo | null): string | null {
  const t = regla ?? tipoPorCodigo(d.codigo)
  if (!t || t.codigo !== d.codigo) return 'Elige el tipo de trabajo.'
  if (!t.activo) return `${t.nombre} no está habilitado.`
  if (d.plan_id && !admitePlan(t)) return `${t.nombre} no lleva plan.`
  if (!d.plan_id && exigePlan(t)) return 'Elige el plan.'
  if (!d.plan_id && exigeCentro(t) && d.centro_id == null) return planOpcional(t) ? 'Elige el plan o, sin plan, el cliente y el centro.' : 'Elige el cliente y el centro.'
  if (!Number.isInteger(d.cantidad) || (d.cantidad ?? 0) < 1) return 'Indica cuántos equipos se esperan (1 o más).'
  const n = d.equipos?.length ?? 0
  if (n > 0 && t.codigo !== 'MTO') return 'Solo se marcan equipos al abrir un mantenimiento.'
  // fn_trabajo_abrir rechaza más identificados que la cantidad prevista.
  if (n > (d.cantidad ?? 0)) return `Has marcado ${n} equipos: los equipos que se esperan no pueden ser menos (${n} o más).`
  return null
}

/**
 * Nivel de detalle del alcance (CHECK de trabajo_alcance y fn_trabajo_abrir): sin marcados, CANTIDAD; todos los
 * esperados marcados, IDENTIFICADOS; marcados y además equipos sin identificar, MIXTO.
 */
export function nivelDetalle(cantidad: number, marcados: number): 'CANTIDAD' | 'IDENTIFICADOS' | 'MIXTO' {
  if (marcados === 0) return 'CANTIDAD'
  return cantidad > marcados ? 'MIXTO' : 'IDENTIFICADOS'
}

/**
 * Huella del envío para la clave de reintento: un reintento sin confirmar repite exactamente lo mismo, equipos y centro incluidos.
 * Con plan y sin equipos se mantiene la huella de antes (un envío pendiente anterior a estos cambios sigue reconociéndose).
 */
export function huellaNuevoTrabajo(d: DatosNuevoTrabajo): string {
  const base: unknown[] = [d.codigo, d.plan_id, d.cantidad, d.descripcion.trim()]
  const eq = [...(d.equipos ?? [])].sort((a, b) => a - b)
  if (eq.length) base.push(eq)
  if (!d.plan_id) base.push({ centro: d.centro_id ?? null })
  return JSON.stringify(base)
}

/**
 * Argumentos de fn_trabajo_abrir (190000). Sin equipos marcados, alcance por cantidad; con equipos marcados (Mantenimiento),
 * IDENTIFICADOS o MIXTO. p_tipo: el valor guardado del catálogo (MANTENIMIENTO, REPARACION o el código). Sin plan, p_centro_id.
 */
export function argsAbrir(clave: string, usuarioId: string, d: DatosNuevoTrabajo, regla?: TipoTrabajo | null) {
  const equipos = [...(d.equipos ?? [])].sort((a, b) => a - b)
  const t = regla ?? tipoPorCodigo(d.codigo)!
  return {
    p_clave: clave, p_plan_id: d.plan_id || null, p_tipo: t.tipo_valor, p_nivel_detalle: nivelDetalle(d.cantidad, equipos.length),
    p_cantidad: d.cantidad, p_descripcion: d.descripcion.trim() || null, p_equipos: equipos, p_autor: usuarioId, p_origen: 'OFICINA',
    p_centro_id: d.plan_id ? null : (d.centro_id ?? null),
  }
}

/** Lo que el plan tiene previsto (cantidad y descripción de sus equipos), o null si no se puede leer o no consta. */
export type PrevistoPlan = { cantidad: number | null; descripcion: string | null }
export async function leerPrevistoPlan(cliente: SupabaseClient, planId: string): Promise<PrevistoPlan | null> {
  try {
    const { data, error } = await cliente.from('planes').select('cantidad_prevista, descripcion_equipos').eq('id', planId).limit(1)
    if (error || !data?.length) return null
    const f = data[0] as { cantidad_prevista?: number | null; descripcion_equipos?: string | null }
    const n = Number(f.cantidad_prevista)
    return { cantidad: Number.isInteger(n) && n >= 1 ? n : null, descripcion: (f.descripcion_equipos ?? '').trim() || null }
  } catch { return null }
}

/** Un equipo para marcar al abrir un mantenimiento. */
export type EquipoNuevo = { id: number; modelo: string | null; numero_serie: string | null }
export const textoEquipoNuevo = (e: EquipoNuevo) => `${e.modelo ?? 'Sin modelo'} · ${e.numero_serie ? `nº ${e.numero_serie}` : 'sin nº de serie'}`
/** Equipos del plan (vigentes en el plan y activos) y los demás equipos activos del centro del plan. */
export type EquiposPlan = { delPlan: EquipoNuevo[]; otros: EquipoNuevo[] }

/**
 * Decisión del 15/12: al abrir un mantenimiento se marcan los equipos del plan y los demás del centro salen aparte.
 * Equipos del plan: plan_equipos sin baja, unidos a equipos activos. Otros: equipos activos del centro que no están en
 * el plan. null si no se puede leer (la pantalla sigue como sin equipos: alcance por cantidad).
 */
export async function leerEquiposPlan(cliente: SupabaseClient, planId: string, centroId: number): Promise<EquiposPlan | null> {
  try {
    const pe = await cliente.from('plan_equipos').select('equipo_id').eq('plan_id', planId).is('baja_en', null)
    if (pe.error || !Array.isArray(pe.data)) return null
    const ids = [...new Set((pe.data as { equipo_id: number }[]).map((f) => Number(f.equipo_id)).filter((n) => Number.isInteger(n) && n > 0))]
    const [plan, centro] = await Promise.all([
      ids.length ? cliente.from('equipos').select('id, modelo, numero_serie').in('id', ids).eq('activo', true).order('id')
        : Promise.resolve({ data: [], error: null }),
      cliente.from('equipos').select('id, modelo, numero_serie').eq('centro_id', centroId).eq('activo', true).order('id'),
    ])
    if (plan.error || centro.error || !Array.isArray(plan.data) || !Array.isArray(centro.data)) return null
    const limpio = (l: unknown[]) => (l as EquipoNuevo[]).map((e) => ({ id: Number(e.id), modelo: e.modelo ?? null, numero_serie: e.numero_serie ?? null }))
    const delPlan = limpio(plan.data)
    const enPlan = new Set(delPlan.map((e) => e.id))
    return { delPlan, otros: limpio(centro.data).filter((e) => !enPlan.has(e.id)) }
  } catch { return null }
}

/** Canales de la asistencia remota (decisión de Administración del 15/12/2026): el correo no es un canal. */
export const CANALES_REMOTO = ['Teléfono', 'WhatsApp', 'Videollamada'] as const

export const abrirTrabajo = (cliente: SupabaseClient, usuarioId: string, clave: string, d: DatosNuevoTrabajo, regla?: TipoTrabajo | null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_abrir', argsAbrir(clave, usuarioId, d, regla))

/**
 * PC-M (P1 de R-039): «ya hay uno abierto». La base tiene un solo mantenimiento abierto por plan
 * (índice único trabajos_uno_abierto_idx, solo MTO desde la 190000): un segundo MTO del mismo plan responde 23505 (PostgREST: HTTP 409).
 * En esta pantalla es un rechazo definitivo (no se aplicó nada): se olvida la clave y se dice qué trabajo estorba.
 * No se cambia esRechazoDefinitivo para todas las pantallas.
 */
export function esYaAbierto(r: { error: { message?: string; code?: string } | null; status?: number }): boolean {
  if (!r.error) return false
  const duplicado = r.error.code === '23505' || r.status === 409
  return duplicado && (r.error.message ?? '').includes('trabajos_uno_abierto_idx')
}

// Desde la migración 20261215190000_tipos_trabajo el índice solo limita el MANTENIMIENTO (un MTO abierto por plan); de una reparación puede haber varias.
// Por eso el aviso habla siempre de un mantenimiento, sea cual sea el tipo que se intentaba abrir.
export const textoYaAbierto = () => 'Este plan ya tiene abierto un mantenimiento: no se ha abierto otro.'

/** El mantenimiento abierto de ese plan (el que estorba, para enlazarlo), o null si no se puede leer. */
export async function trabajoAbiertoDe(cliente: SupabaseClient, planId: string): Promise<number | null> {
  try {
    const { data, error } = await cliente.from('trabajos').select('id').eq('plan_id', planId).eq('tipo', 'MANTENIMIENTO').eq('estado', 'ABIERTO').limit(1)
    if (error || !data?.length) return null
    const id = Number((data[0] as { id: number }).id)
    return Number.isFinite(id) ? id : null
  } catch { return null }
}

/** Resultado de buscar el trabajo que abrió una clave (R-045 P1-2): solo ENCONTRADO o NO_EXISTE permiten olvidar la clave. */
export type TrabajoDeClave =
  | { estado: 'ENCONTRADO'; id: number }
  | { estado: 'NO_EXISTE' }
  | { estado: 'INDETERMINADO' }

/**
 * P1-3 de R-044: dos peticiones con la MISMA clave a la vez pueden chocar también con trabajos_uno_abierto_idx si falta
 * la migración 20261215130000_cerrojo_por_clave (aplicada en producción el 15/12 a las 09:31). Antes de decir «ya hay
 * uno abierto» se mira si el trabajo lo creó esta misma clave (eventos.clave_operacion): entonces es nuestro y se abrió bien.
 * R-045 P2-1: el evento cuenta solo si es un `trabajo_abrir` de la tabla `trabajos`, de este autor y con un id válido.
 * R-045 P1-2: un error de la consulta o una excepción NO es «no existe»: es INDETERMINADO (la clave se conserva).
 */
export async function trabajoDeClave(cliente: SupabaseClient, clave: string, autor: string): Promise<TrabajoDeClave> {
  try {
    const { data, error } = await cliente.from('eventos').select('registro_id, tabla, tipo, autor').eq('clave_operacion', clave).limit(1)
    if (error || !Array.isArray(data)) return { estado: 'INDETERMINADO' }
    if (!data.length) return { estado: 'NO_EXISTE' }
    const e = data[0] as { registro_id: string | null; tabla: string | null; tipo: string | null; autor: string | null }
    const id = Number(e.registro_id)
    const nuestro = e.tipo === 'trabajo_abrir' && e.tabla === 'trabajos' && e.autor === autor && Number.isInteger(id) && id > 0
    // clave_operacion es única: si su evento no es un trabajo_abrir nuestro, esta clave no abrió ningún trabajo.
    return nuestro ? { estado: 'ENCONTRADO', id } : { estado: 'NO_EXISTE' }
  } catch { return { estado: 'INDETERMINADO' } }
}
