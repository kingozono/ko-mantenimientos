// Escrituras directas por funciones de la base de datos (fuera de la cola del móvil): clave de
// operación por guardado y criterio de reintento, el mismo que la cola (lib/cola/envio.ts).
// Lo usan los datos maestros (#109) y los avisos (#114). Repositorio público: sin datos.
import { clasificar } from './cola/envio'

/**
 * Una clave nueva por cada guardado y la MISMA en los reintentos de ese guardado (mismos datos):
 * si la respuesta se perdió, el reintento no repite el cambio. Se olvida al terminar (bien o mal).
 */
export class ClaveGuardado {
  private actual: { clave: string; huella: string } | null = null
  para(huella: string): string {
    if (this.actual?.huella !== huella) this.actual = { clave: crypto.randomUUID(), huella }
    return this.actual.clave
  }
  olvidar() { this.actual = null }
}

type Respuesta = { data?: unknown; error: { message?: string; code?: string } | null; status?: number }

/**
 * La base de datos rechazó la operación con seguridad (400: la función la rechazó; 403: sin
 * permiso): no se aplicó y se puede olvidar su clave. En cualquier otro caso (sin respuesta, conexión
 * cortada, 5xx como 502 o 504, tiempo agotado, sesión caducada, otra cuenta) no se sabe si se
 * aplicó: se conserva la clave y volver a pulsar con los mismos datos recupera el resultado en vez
 * de repetirlo. Con otros datos, la clave es otra (ClaveGuardado compara la huella).
 */
export function esRechazoDefinitivo(r: Respuesta): boolean {
  return !!r.error && (r.status === 400 || r.status === 403)
}

/** Texto para la persona según la respuesta de una función de escritura. */
export function textoError(r: Respuesta): string {
  switch (clasificar({ data: r.data ?? null, error: r.error, status: r.status })) {
    case 'CUENTA': return 'La sesión de este navegador es de otra cuenta: no se ha guardado nada.'
    case 'SIN_RED': return 'Sin conexión o sin respuesta segura del servidor: puede que no se haya guardado. Vuelve a pulsar (no se duplicará).'
    case 'SESION': return 'La sesión ha caducado: vuelve a entrar y repite (no se duplicará).'
    default: return r.error?.message ?? 'No se ha podido guardar.'
  }
}
