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

/**
 * equipos: los equipos identificados que se marcan al abrir (solo Mantenimiento con plan; decisión del 15/12).
 * Opcional para que un envío sin confirmar guardado antes de este cambio se repita igual (sin equipos).
 */
export type DatosNuevoTrabajo = { codigo: CodigoTipo; plan_id: string; cantidad: number; descripcion: string; equipos?: number[] }

/** Lo que la base de datos exigiría, comprobado antes de enviar. */
export function validarNuevoTrabajo(d: Partial<DatosNuevoTrabajo>): string | null {
  const t = tipoPorCodigo(d.codigo)
  if (!t) return 'Elige el tipo de trabajo.'
  if (!tipoDisponible(t.codigo)) return `${t.nombre} aún no se puede abrir (${TEXTO_PENDIENTE_BD}).`
  if (!d.plan_id) return 'Elige el plan.'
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
 * Huella del envío para la clave de reintento: un reintento sin confirmar repite exactamente lo mismo, equipos incluidos.
 * Sin equipos se mantiene la huella de antes (un envío pendiente anterior a este cambio sigue reconociéndose).
 */
export function huellaNuevoTrabajo(d: DatosNuevoTrabajo): string {
  const base: unknown[] = [d.codigo, d.plan_id, d.cantidad, d.descripcion.trim()]
  const eq = [...(d.equipos ?? [])].sort((a, b) => a - b)
  return JSON.stringify(eq.length ? [...base, eq] : base)
}

/**
 * Argumentos de fn_trabajo_abrir. Sin equipos marcados, alcance por cantidad (se identifican después, al recoger o en el
 * taller); con equipos marcados (Mantenimiento), IDENTIFICADOS o MIXTO según la cantidad.
 */
export function argsAbrir(clave: string, usuarioId: string, d: DatosNuevoTrabajo) {
  const equipos = [...(d.equipos ?? [])].sort((a, b) => a - b)
  return {
    p_clave: clave, p_plan_id: d.plan_id, p_tipo: tipoPorCodigo(d.codigo)!.tipoBD, p_nivel_detalle: nivelDetalle(d.cantidad, equipos.length),
    p_cantidad: d.cantidad, p_descripcion: d.descripcion.trim() || null, p_equipos: equipos, p_autor: usuarioId, p_origen: 'OFICINA',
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

export const abrirTrabajo = (cliente: SupabaseClient, usuarioId: string, clave: string, d: DatosNuevoTrabajo) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_abrir', argsAbrir(clave, usuarioId, d))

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
