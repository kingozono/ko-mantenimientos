// Escrituras directas por funciones de la base de datos (fuera de la cola del móvil): clave de
// operación por guardado y criterio de reintento, el mismo que la cola (lib/cola/envio.ts).
// Lo usan los datos maestros (#109), los avisos (#114) y los pedidos (#118). Repositorio público: sin datos.
import { clasificar } from './cola/envio'

/**
 * Una clave nueva por cada guardado y la MISMA en los reintentos de ese guardado (mismos datos):
 * si la respuesta se perdió, el reintento no repite el cambio. Se olvida al terminar (bien o con un
 * rechazo claro).
 *
 * Con `persistir` (una clave de localStorage que incluya la cuenta), la clave pendiente y su borrador
 * sobreviven a recargar o cerrar la pestaña: si la respuesta se perdió y la persona vuelve a abrir el
 * formulario, se recupera el borrador y el reintento lleva la misma clave (no se duplica un alta).
 *
 * Con `bloquear` (para lo que CREA algo: altas, avisos, propuestas, pedidos), mientras un guardado
 * siga sin confirmar no se puede enviar otro con datos distintos: `para` lanza GuardadoPendiente. Si
 * no, cambiar una errata tras perderse la respuesta crearía un segundo registro con otra clave. Hay
 * que repetir primero el pendiente con los mismos datos (o recibir un rechazo claro).
 */
export class GuardadoPendiente extends Error {
  constructor() {
    super('Hay un guardado anterior sin confirmar: vuelve a pulsar con los mismos datos para saber si se hizo antes de cambiar nada.')
  }
}

export class ClaveGuardado<B = unknown> {
  private actual: { clave: string; huella: string; borrador?: B } | null = null
  private readonly bloquear: boolean
  constructor(private readonly persistir?: string, opciones: { bloquear?: boolean } = {}) {
    this.bloquear = opciones.bloquear ?? false
    if (!persistir) return
    try {
      const x = JSON.parse(localStorage.getItem(persistir) ?? 'null') as { clave?: unknown; huella?: unknown; borrador?: B } | null
      if (x && typeof x.clave === 'string' && typeof x.huella === 'string') this.actual = { clave: x.clave, huella: x.huella, borrador: x.borrador }
    } catch { /* sin almacenamiento: solo en memoria */ }
  }
  para(huella: string, borrador?: B): string {
    if (this.actual && this.actual.huella !== huella && this.bloquear) throw new GuardadoPendiente()
    if (this.actual?.huella !== huella) this.actual = { clave: crypto.randomUUID(), huella, borrador }
    if (this.persistir) {
      try { localStorage.setItem(this.persistir, JSON.stringify(this.actual)) } catch { /* solo en memoria */ }
    }
    return this.actual.clave
  }
  /** Borrador de un guardado que quedó sin confirmar (para volver a mostrarlo), o null. */
  pendiente(): B | null {
    return this.actual?.borrador ?? null
  }
  /** Hay un guardado enviado cuyo resultado aún no se conoce. */
  hayPendiente(): boolean {
    return this.actual != null
  }
  olvidar() {
    this.actual = null
    if (this.persistir) {
      try { localStorage.removeItem(this.persistir) } catch { /* nada */ }
    }
  }
}

type Respuesta = { data?: unknown; error: { message?: string; code?: string } | null; status?: number }

/**
 * La base de datos rechazó la operación con seguridad (400: la función la rechazó; 403: sin
 * permiso): no se aplicó y se puede olvidar su clave. En cualquier otro caso (sin respuesta, conexión
 * cortada, 5xx como 502 o 504, tiempo agotado, sesión caducada, otra cuenta) no se sabe si se
 * aplicó: se conserva la clave y volver a pulsar con los mismos datos recupera el resultado en vez
 * de repetirlo. Con otros datos, la clave es otra (ClaveGuardado compara la huella), salvo que esté
 * en modo `bloquear`: entonces hay que resolver antes el pendiente.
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
