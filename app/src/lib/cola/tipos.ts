// Cola sin conexión del técnico (#32). Cada anotación se guarda en el móvil con su clave y su hora
// y se envía por la puerta única `fn_movil_enviar(clave, operacion, args, hecho_en)`. Excepción: las
// fotos (#41), que se suben al depósito privado `fotos` y se registran con `fn_foto_registrar`.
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
  | 'trabajo_equipo_intercambiar'     // visita de mantenimiento: se retira uno y se deja otro (#177)
  | 'trabajo_equipo_sustituir'         // incidencia: el averiado va a reparación y se deja otro (#177)
  | 'trabajo_entregar_otro'           // con el original terminado en el taller, se deja otro: se queda o préstamo (01/01/2027)
  | 'prestamo_recoger'                // recoger el equipo prestado: {trabajo_id, prestamo_id, fecha} (01/01/2027)
  | 'aviso_responder'                 // qué ha pasado con lo que avisó el cliente: {aviso_id, trabajo_id, respuesta, nota} (01/01/2027)
  | 'rectificar'
  | 'trabajo_no_realizado'            // mantenimiento en el centro que no se pudo hacer (#245)
  | 'parada_posponer'                 // posponer una parada con motivo y notas (#235)
  | 'salida_reordenar'                // el técnico cambia el orden de sus paradas pendientes: {salida_id, antes, nuevo} (#297, F3)
  | 'trabajo_terminar'                // cerrar un trabajo de los tipos nuevos (INC, DIA, REM, FAB, ALQ, INT): {trabajo_id, nota, resuelto?} (BD-14, #487)
  | 'trabajo_recibir'                 // recibir en el taller con origen y, en bloques, una parte (#238)
  | 'trabajo_equipo_diagnosticar'     // diagnóstico de un equipo de REP o DIA: {trabajo_equipo_id, averia, causa?, necesita?, horas_estimadas?} (23/12)
  | 'trabajo_pieza_marcar'            // pieza cambiada en un equipo: {trabajo_equipo_id, articulo_id, cantidad, causa, transporte_por?} (24/12)
  | 'trabajo_pieza_quitar'            // quitar esa anotación: {trabajo_equipo_id, articulo_id} (24/12)
  | 'foto_registrar'                  // foto (#41): subida a Storage + fn_foto_registrar, no fn_movil_enviar
  | 'justificante_registrar'          // firma del cliente o «Sin firma» de una recogida o entrega (#320): depósito «firmas» + fn_justificante_registrar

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
  miniatura?: string                  // fotos: vista pequeña (data URL) para verla en el móvil
}

/** Tablas a las que se puede asociar una foto (las de `fn_foto_permitida`). */
export type TablaFoto = 'trabajo_equipos' | 'servicios' | 'paradas' | 'equipos'

/** La foto en sí, guardada en el móvil hasta que el servidor la registra. */
export type FotoGuardada = { datos: ArrayBuffer; tipo: string }

/** Estado de una foto para el técnico: pendiente o enviada (o no enviada, si el servidor la rechazó). */
export const TEXTO_ESTADO_FOTO: Record<EstadoAnotacion, string> = {
  PENDIENTE: 'Pendiente de enviar',
  REGISTRADA: 'Enviada',
  CONFLICTO: 'Enviada',
  RECHAZADA: 'No enviada',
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

/**
 * Justificante de una recogida o entrega (#320), anotado justo después de esa operación.
 * `operacion` es la CLAVE de la anotación de recogida o entrega; `filas`, las filas que vio el cliente
 * (en una entrega, las entregadas); `cantidad`, las unidades que vio; `motivo`, solo en «Sin firma».
 */
export type DatosJustificante = {
  operacion: string
  trabajo_id: number
  tipo: 'RECOGIDA' | 'ENTREGA'
  filas: number[]
  cantidad: number
  motivo?: string | null
  /** Lo que vio el cliente al firmar (texto y cantidad de cada línea), tal cual: el servidor lo guarda sin recalcularlo. */
  vistos?: { texto: string; cantidad: number; equipo_id?: number | null }[]
  /** #322: el texto exacto que se enseñó al cliente y aceptó (lo guarda el servidor). */
  texto?: string
}
