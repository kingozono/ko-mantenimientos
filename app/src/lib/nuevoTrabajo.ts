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

export type DatosNuevoTrabajo = { codigo: CodigoTipo; plan_id: string; cantidad: number; descripcion: string }

/** Lo que la base de datos exigiría, comprobado antes de enviar. */
export function validarNuevoTrabajo(d: Partial<DatosNuevoTrabajo>): string | null {
  const t = tipoPorCodigo(d.codigo)
  if (!t) return 'Elige el tipo de trabajo.'
  if (!tipoDisponible(t.codigo)) return `${t.nombre} aún no se puede abrir (${TEXTO_PENDIENTE_BD}).`
  if (!d.plan_id) return 'Elige el plan.'
  if (!Number.isInteger(d.cantidad) || (d.cantidad ?? 0) < 1) return 'Indica cuántos equipos se esperan (1 o más).'
  return null
}

/** Argumentos de fn_trabajo_abrir: alcance por cantidad (los equipos se identifican después, al recoger o en el taller). */
export function argsAbrir(clave: string, usuarioId: string, d: DatosNuevoTrabajo) {
  return {
    p_clave: clave, p_plan_id: d.plan_id, p_tipo: tipoPorCodigo(d.codigo)!.tipoBD, p_nivel_detalle: 'CANTIDAD', p_cantidad: d.cantidad,
    p_descripcion: d.descripcion.trim() || null, p_equipos: [] as number[], p_autor: usuarioId, p_origen: 'OFICINA',
  }
}

export const abrirTrabajo = (cliente: SupabaseClient, usuarioId: string, clave: string, d: DatosNuevoTrabajo) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_abrir', argsAbrir(clave, usuarioId, d))
