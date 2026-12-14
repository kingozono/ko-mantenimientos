// Justificante pendiente (#322): si la recogida o la entrega se anota pero falla el guardado LOCAL de su justificante
// (firma o «Sin firma»), queda constancia en el móvil de que falta el de esa operación (su clave) y lo que vio el
// cliente. Así el técnico puede volver a firmar y se anota SOLO el justificante, enlazado a la operación ya anotada:
// la recogida o entrega no se repite. Se borra cuando el justificante queda en la cola.
// No es la pérdida de cobertura: sin red, operación y justificante ya están en la cola y se envían solos.
// Repositorio público: sin datos.
import type { Anotacion, DatosJustificante } from './tipos'
import type { LineaJustificante } from '../../componentes/FirmaCliente'

export type JustificantePendiente = {
  datos: DatosJustificante
  lineas: LineaJustificante[]
  etiqueta: string
  /**
   * Texto exacto que vio el cliente al firmar, si no era el general (P1 de «Revisión Firma 322» sobre 7654c85). Al volver
   * a firmar se enseña ese mismo, sin recalcularlo. Los pendientes anteriores no lo llevan: se usa el general y no se
   * supone ninguna aceptación.
   */
  soloMotivo?: boolean
  sinIntercambio?: boolean
  texto?: string
}

const PREFIJO = 'ko-mto-justificante-pendiente:'

function leer(clave: string): JustificantePendiente | null {
  try {
    const v = localStorage.getItem(PREFIJO + clave)
    if (!v) return null
    const p = JSON.parse(v) as JustificantePendiente
    if (p.texto !== undefined && typeof p.texto !== 'string') delete p.texto
    return p
  } catch { return null }
}

/** Antes de anotar el justificante: si después falla, queda la constancia. */
export function marcarPendiente(p: JustificantePendiente) {
  try { localStorage.setItem(PREFIJO + p.datos.operacion, JSON.stringify(p)) } catch { /* sin almacenamiento: no hay más que hacer */ }
}

/** El justificante ya está en la cola (o la operación ya no existe). */
export function quitarPendiente(operacion: string) {
  try { localStorage.removeItem(PREFIJO + operacion) } catch { /* nada */ }
}

/**
 * Justificantes que faltan en este trabajo: operaciones de la cola de este móvil (recogida o entrega, no
 * rechazadas) con constancia de pendiente y sin ningún justificante anotado que apunte a ellas.
 */
export function pendientesDelTrabajo(anotaciones: Anotacion[], trabajoId: number): JustificantePendiente[] {
  const conJustificante = new Set(anotaciones.filter((a) => a.operacion === 'justificante_registrar').map((a) => String(a.args.operacion)))
  return anotaciones
    .filter((a) => (a.operacion === 'trabajo_recoger' || a.operacion === 'trabajo_entregar' || a.operacion === 'trabajo_equipo_intercambiar')
      && Number(a.args.trabajo_id) === trabajoId && a.estado !== 'RECHAZADA' && a.estado !== 'CONFLICTO'
      && !conJustificante.has(a.clave))
    .map((a) => leer(a.clave))
    .filter((p): p is JustificantePendiente => p != null)
}

/** Mensaje claro cuando la operación quedó anotada pero su justificante no. */
export function textoFalloJustificante(tipo: 'RECOGIDA' | 'ENTREGA' | 'INTERCAMBIO', e: unknown) {
  const que = tipo === 'INTERCAMBIO' ? 'El intercambio' : tipo === 'ENTREGA' ? 'La entrega' : 'La recogida'
  return `${que} ha quedado anotada, pero no se ha podido guardar el justificante en el móvil (${(e as Error)?.message ?? 'error desconocido'}). `
    + `Abajo, en «Falta el justificante», vuelve a firmar o usa «Sin firma»: ${que.toLowerCase()} no se repite.`
}
