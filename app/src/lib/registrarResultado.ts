// Registrar el resultado de un trabajo desde el PC (lista de Trabajos y ficha), con la MISMA función y los mismos datos que el bloque
// «Resultado del trabajo» de Entrega: fn_trabajo_registrar_resultado. El sistema calcula si es completo o parcial con los equipos
// terminados; sin cantidad prevista lo indica quien registra. Periodicidad (solo mantenimiento) y notas, opcionales.
// Aquí va directo (con cobertura, desde la oficina), no por la cola del móvil. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type DatosResultado = { completo: 'si' | 'no' | ''; periodicidad: string; notas: string }

/** Comprueba lo mismo que Entrega antes de enviar. Devuelve el error o null. */
export function validarResultado(sinCantidad: boolean, tipo: string, d: DatosResultado): string | null {
  if (sinCantidad && !d.completo) return 'Indica si está completo: el trabajo no tiene cantidad prevista.'
  const p = tipo === 'MANTENIMIENTO' ? d.periodicidad.trim() : ''
  if (p) {
    const meses = Number(p)
    if (!Number.isInteger(meses) || meses < 1 || meses > 60) return 'La periodicidad va en meses, de 1 a 60.'
  }
  return null
}

/** Argumentos de fn_trabajo_registrar_resultado. Con cantidad, `p_completo` va vacío: lo calcula la base con los equipos. */
export function argsResultado(clave: string, usuarioId: string, trabajoId: number, fecha: string, sinCantidad: boolean, tipo: string, d: DatosResultado) {
  // #360 (P1-01): una reparación no confirma periodicidad; solo un mantenimiento.
  const p = tipo === 'MANTENIMIENTO' ? d.periodicidad.trim() : ''
  return {
    p_clave: clave, p_trabajo_id: trabajoId, p_fecha: fecha,
    p_completo: sinCantidad ? d.completo === 'si' : null,
    p_periodicidad_confirmada: p ? Number(p) : null,
    p_notas: d.notas.trim() || null,
    p_autor: usuarioId, p_origen: 'OFICINA',
  }
}

export const registrarResultado = (cliente: SupabaseClient, usuarioId: string, args: ReturnType<typeof argsResultado>) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_registrar_resultado', args)
