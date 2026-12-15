// «Nuevo trabajo» desde el PC (PC-J). Catálogo de 13 tipos aprobado por el administrador (15/12 10:53, V1.2):
// todos visibles; hoy solo se pueden abrir MTO (= MANTENIMIENTO) y REP (= REPARACION) con plan, con fn_trabajo_abrir.
// El resto se ve sin simular éxito: «pendiente de la base de datos» (la rehace Auditoría, #464). Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type CodigoTipo = 'MTO' | 'MTP' | 'INC' | 'DIA' | 'REP' | 'REM' | 'PRE' | 'EST' | 'INS' | 'DES' | 'FAB' | 'ALQ' | 'INT'
export type ReglaPlan = 'Obligatorio' | 'Prohibido' | 'Opcional' | 'No requerido'
export type ReglaClienteCentro = 'Obligatorio' | 'No requerido' | 'Según actuación'
export type TipoTrabajo = {
  codigo: CodigoTipo; nombre: string; grupo: string; descripcion: string
  plan: ReglaPlan; clienteCentro: ReglaClienteCentro
  /** Tipo en la base de datos de hoy (trabajos.tipo); null si aún no existe. */
  tipoBD: 'MANTENIMIENTO' | 'REPARACION' | null
}

export const GRUPOS_TIPOS = ['Mantenimiento', 'Servicio técnico', 'Presupuestos y estudios', 'Instalaciones', 'Producción y trabajos internos'] as const

/** En el orden de la maqueta V1.2 (grupos y, dentro, el orden del catálogo). */
export const CATALOGO_TIPOS: TipoTrabajo[] = [
  { codigo: 'MTO', nombre: 'Mantenimiento', grupo: 'Mantenimiento', descripcion: 'Mantenimiento periódico asociado a un plan.', plan: 'Obligatorio', clienteCentro: 'Obligatorio', tipoBD: 'MANTENIMIENTO' },
  { codigo: 'MTP', nombre: 'Mantenimiento puntual', grupo: 'Mantenimiento', descripcion: 'Mantenimiento solicitado sin plan contratado.', plan: 'Prohibido', clienteCentro: 'Obligatorio', tipoBD: null },
  { codigo: 'INC', nombre: 'Incidencia', grupo: 'Servicio técnico', descripcion: 'Comunicación y resolución de una anomalía técnica.', plan: 'Opcional', clienteCentro: 'Obligatorio', tipoBD: null },
  { codigo: 'DIA', nombre: 'Diagnóstico', grupo: 'Servicio técnico', descripcion: 'Identificación de averías y valoración técnica.', plan: 'Opcional', clienteCentro: 'Obligatorio', tipoBD: null },
  { codigo: 'REP', nombre: 'Reparación', grupo: 'Servicio técnico', descripcion: 'Reparación de equipos con o sin plan.', plan: 'Opcional', clienteCentro: 'Obligatorio', tipoBD: 'REPARACION' },
  { codigo: 'REM', nombre: 'Asistencia remota', grupo: 'Servicio técnico', descripcion: 'Asistencia técnica a distancia, con o sin cargo.', plan: 'No requerido', clienteCentro: 'Obligatorio', tipoBD: null },
  { codigo: 'PRE', nombre: 'Presupuesto', grupo: 'Presupuestos y estudios', descripcion: 'Valoración técnica y económica de una intervención, incluida la visita para presupuestar.', plan: 'Opcional', clienteCentro: 'Obligatorio', tipoBD: null },
  { codigo: 'EST', nombre: 'Estudio técnico', grupo: 'Presupuestos y estudios', descripcion: 'Mediciones, dimensionamiento y estudios de soluciones.', plan: 'Opcional', clienteCentro: 'Obligatorio', tipoBD: null },
  { codigo: 'INS', nombre: 'Instalación', grupo: 'Instalaciones', descripcion: 'Instalación y puesta en marcha de equipos.', plan: 'Opcional', clienteCentro: 'Obligatorio', tipoBD: null },
  { codigo: 'DES', nombre: 'Desinstalación', grupo: 'Instalaciones', descripcion: 'Desmontaje y retirada de equipos instalados.', plan: 'Opcional', clienteCentro: 'Obligatorio', tipoBD: null },
  { codigo: 'FAB', nombre: 'Fabricación', grupo: 'Producción y trabajos internos', descripcion: 'Fabricación y montaje de equipos propios.', plan: 'Prohibido', clienteCentro: 'No requerido', tipoBD: null },
  { codigo: 'ALQ', nombre: 'Alquiler y cesión', grupo: 'Producción y trabajos internos', descripcion: 'Preparación, revisión y recuperación de equipos de alquiler o préstamo.', plan: 'No requerido', clienteCentro: 'Según actuación', tipoBD: null },
  { codigo: 'INT', nombre: 'Trabajo interno', grupo: 'Producción y trabajos internos', descripcion: 'Reparación de stock, mantenimiento interno, prototipos y otros trabajos de taller.', plan: 'Prohibido', clienteCentro: 'No requerido', tipoBD: null },
]
export const TEXTO_PENDIENTE_BD = 'pendiente de la base de datos'
export const tipoPorCodigo = (c: string | null | undefined) => CATALOGO_TIPOS.find((t) => t.codigo === c) ?? null
/** Hoy solo se abre lo que la base ya admite: MTO y REP, y siempre con plan (fn_trabajo_abrir lo exige). */
export const tipoDisponible = (c: string | null | undefined) => tipoPorCodigo(c)?.tipoBD != null
/** ¿Se muestra el campo plan? Oculto donde el catálogo lo prohíbe (MTP, FAB, INT). */
export const muestraPlan = (t: TipoTrabajo) => t.plan !== 'Prohibido'
/** ¿Se muestran cliente y centro? Ocultos en FAB e INT. */
export const muestraClienteCentro = (t: TipoTrabajo) => t.clienteCentro !== 'No requerido'

/** `equipos`: PC-N, equipos identificados (hoy solo en MTO). Opcional: los envíos guardados antes no lo llevan. */
export type DatosNuevoTrabajo = { codigo: CodigoTipo; plan_id: string; cantidad: number; descripcion: string; equipos?: number[] }

/** Huella de la clave: igual que antes de PC-N cuando no hay equipos (un envío pendiente de antes sigue valiendo). */
export function huellaNuevoTrabajo(d: DatosNuevoTrabajo): string {
  const eq = [...(d.equipos ?? [])].sort((a, b) => a - b)
  return JSON.stringify([d.codigo, d.plan_id, d.cantidad, d.descripcion.trim(), ...(eq.length ? [eq] : [])])
}

/** Lo que la base de datos exigiría, comprobado antes de enviar. */
export function validarNuevoTrabajo(d: Partial<DatosNuevoTrabajo>): string | null {
  const t = tipoPorCodigo(d.codigo)
  if (!t) return 'Elige el tipo de trabajo.'
  if (!tipoDisponible(t.codigo)) return `${t.nombre} aún no se puede abrir (${TEXTO_PENDIENTE_BD}).`
  if (!d.plan_id) return 'Elige el plan.'
  if (!Number.isInteger(d.cantidad) || (d.cantidad ?? 0) < 1) return 'Indica cuántos equipos se esperan (1 o más).'
  const n = d.equipos?.length ?? 0
  if (n > (d.cantidad ?? 0)) return `Hay ${n} equipos marcados: «Equipos que se esperan» no puede ser menos de ${n}.`
  return null
}

/**
 * Argumentos de fn_trabajo_abrir. Sin equipos marcados: alcance por cantidad (se identifican después, al recoger o en el
 * taller). PC-N: con equipos marcados, IDENTIFICADOS si son todos los que se esperan y MIXTO si se esperan más
 * (fn_trabajo_abrir añade una fila sin identificar con la diferencia).
 */
export function argsAbrir(clave: string, usuarioId: string, d: DatosNuevoTrabajo) {
  const equipos = [...(d.equipos ?? [])]
  const n = equipos.length
  return {
    p_clave: clave, p_plan_id: d.plan_id, p_tipo: tipoPorCodigo(d.codigo)!.tipoBD,
    p_nivel_detalle: n === 0 ? 'CANTIDAD' : d.cantidad > n ? 'MIXTO' : 'IDENTIFICADOS', p_cantidad: d.cantidad,
    p_descripcion: d.descripcion.trim() || null, p_equipos: equipos, p_autor: usuarioId, p_origen: 'OFICINA',
  }
}

/** PC-N: ¿el tipo arrastra los equipos del plan? Hoy, solo el mantenimiento con plan (MTO). */
export const arrastraEquipos = (c: CodigoTipo | null | undefined) => c === 'MTO'

export type EquipoOpcion = { id: number; texto: string }
type EquipoBD = { id: number; modelo: string | null; numero_serie: string | null; activo: boolean | null }
const textoEquipo = (e: EquipoBD) => [e.modelo || 'Equipo', e.numero_serie ? `nº ${e.numero_serie}` : `id ${e.id}`].join(' · ')

/**
 * PC-N: equipos del plan (plan_equipos vigentes; vienen marcados) y el resto de equipos activos de su centro (para añadir).
 * Solo lectura de tablas que la oficina ya lee; sin cambios en la base de datos. Lanza si una lectura falla.
 */
export async function equiposParaTrabajo(cliente: SupabaseClient, planId: string, centroId: number): Promise<{ delPlan: EquipoOpcion[]; delCentro: EquipoOpcion[] }> {
  const pe = await cliente.from('plan_equipos').select('equipo_id').eq('plan_id', planId).is('baja_en', null)
  if (pe.error) throw new Error(pe.error.message)
  const ids = [...new Set(((pe.data ?? []) as { equipo_id: number }[]).map((x) => Number(x.equipo_id)))]
  const [delPlan, delCentro] = await Promise.all([
    ids.length ? cliente.from('equipos').select('id, modelo, numero_serie, activo').in('id', ids).order('id') : Promise.resolve({ data: [], error: null }),
    cliente.from('equipos').select('id, modelo, numero_serie, activo').eq('centro_id', centroId).order('id'),
  ])
  if (delPlan.error) throw new Error(delPlan.error.message)
  if (delCentro.error) throw new Error(delCentro.error.message)
  const activos = (f: unknown) => ((f ?? []) as EquipoBD[]).filter((e) => e.activo !== false)
  const plan = activos(delPlan.data).map((e) => ({ id: Number(e.id), texto: textoEquipo(e) }))
  const enPlan = new Set(plan.map((e) => e.id))
  return { delPlan: plan, delCentro: activos(delCentro.data).filter((e) => !enPlan.has(Number(e.id))).map((e) => ({ id: Number(e.id), texto: textoEquipo(e) })) }
}

export const abrirTrabajo = (cliente: SupabaseClient, usuarioId: string, clave: string, d: DatosNuevoTrabajo) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_abrir', argsAbrir(clave, usuarioId, d))

/**
 * PC-M (P1 de R-039): «ya hay uno abierto». La base tiene un solo trabajo abierto por plan y tipo
 * (índice único trabajos_uno_abierto_idx): un segundo MTO o REP del mismo plan responde 23505 (PostgREST: HTTP 409).
 * En esta pantalla es un rechazo definitivo (no se aplicó nada): se olvida la clave y se dice qué trabajo estorba.
 * No se cambia esRechazoDefinitivo para todas las pantallas.
 */
export function esYaAbierto(r: { error: { message?: string; code?: string } | null; status?: number }): boolean {
  if (!r.error) return false
  const duplicado = r.error.code === '23505' || r.status === 409
  return duplicado && (r.error.message ?? '').includes('trabajos_uno_abierto_idx')
}

export const textoYaAbierto = (c: CodigoTipo) =>
  `Este plan ya tiene ${tipoPorCodigo(c)?.tipoBD === 'REPARACION' ? 'abierta una reparación' : 'abierto un mantenimiento'}: no se ha abierto otro.`

/** El trabajo abierto de ese plan y tipo (para enlazarlo), o null si no se puede leer. */
export async function trabajoAbiertoDe(cliente: SupabaseClient, planId: string, c: CodigoTipo): Promise<number | null> {
  const tipo = tipoPorCodigo(c)?.tipoBD
  if (!tipo) return null
  try {
    const { data, error } = await cliente.from('trabajos').select('id').eq('plan_id', planId).eq('tipo', tipo).eq('estado', 'ABIERTO').limit(1)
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
