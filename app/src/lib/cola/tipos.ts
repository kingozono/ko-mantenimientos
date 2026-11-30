// Cola sin conexión del técnico (#32). Cada anotación se guarda en el móvil con su clave y su hora
// y se envía SOLO por la puerta única `fn_movil_enviar(clave, operacion, args, hecho_en)`.
// Repositorio público: sin datos.

/** Operaciones que acepta `fn_movil_ejecutar` (migración 20261130210000_conflictos.sql). */
export type Operacion =
  | 'trabajo_abrir'
  | 'trabajo_recoger'
  | 'trabajo_identificar'
  | 'trabajo_equipo_terminar'
  | 'trabajo_equipo_situacion'
  | 'trabajo_registrar_resultado'
  | 'trabajo_entregar'
  | 'rectificar'

/**
 * PENDIENTE   guardada en el móvil, sin confirmar por el servidor («pendiente de enviar»).
 * REGISTRADA  el servidor la aplicó (APLICADA).
 * CONFLICTO   el servidor la guardó pero no la aplicó: la oficina rectificó o cerró el trabajo
 *             mientras tanto y decide ella. Cuenta como enviada: no se reintenta.
 * RECHAZADA   el servidor la rechazó (dato no válido, trabajo inexistente…). No se reintenta sola;
 *             queda visible para avisar a la oficina. Nunca se borra sin que se vea.
 */
export type EstadoAnotacion = 'PENDIENTE' | 'REGISTRADA' | 'CONFLICTO' | 'RECHAZADA'

/** Un argumento puede ser el resultado de otra anotación anterior (p. ej. el trabajo que abrió). */
export type Referencia = { $resultado: string }

export type Anotacion = {
  clave: string                       // clave_operacion (uuid): la misma en todos los reintentos
  operacion: Operacion
  args: Record<string, unknown>
  hecho_en: string                    // hora del dispositivo (ISO), cuando el técnico la hizo
  usuario_id: string                  // solo se envía con la sesión de este usuario
  descripcion: string                 // texto para el técnico: «Recogida · 9001-01-01»
  orden: number                       // orden de envío (el de creación)
  estado: EstadoAnotacion
  intentos: number
  duplicados?: number                 // envíos seguidos que chocaron con la misma clave (23505/409)
  ultimo_error?: string
  enviada_en?: string                 // hora del servidor al confirmarla
  resultado?: unknown                 // lo que devolvió la operación (p. ej. id del trabajo)
  conflicto_id?: number | null
}

export type RespuestaMovil = { estado: 'APLICADA' | 'CONFLICTO'; resultado: unknown; conflicto_id: number | null }

/**
 * Por qué se paró un envío: sin red (se reintenta solo), sesión caducada (hay que volver a entrar)
 * o la sesión ya no es de la cuenta que hizo las anotaciones (se mandarán cuando esa cuenta entre).
 */
export type MotivoParada = 'SIN_RED' | 'SESION' | 'CUENTA' | null

export type ResumenEnvio = { enviadas: number; rechazadas: number; pendientes: number; parada: MotivoParada }

export const TEXTO_ESTADO: Record<EstadoAnotacion, string> = {
  PENDIENTE: 'Pendiente de enviar',
  REGISTRADA: 'Registrada',
  CONFLICTO: 'Registrada · la oficina la revisará',
  RECHAZADA: 'No aplicada',
}
