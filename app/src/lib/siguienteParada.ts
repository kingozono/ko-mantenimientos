// Siguiente parada tras confirmar una recogida o entrega (#301, #297). [C-MÓVIL]
// Lógica pura: no lee ni escribe nada (ni red, ni cola, ni ubicación). Abrir el mapa solo es un enlace.
//  · El salto solo se ofrece si la confirmación fue EFECTIVA (la operación quedó anotada en el móvil o registrada)
//    y la cita de la parada confirmada sigue ACTIVA (ni cancelada por la oficina ni aplazada).
//  · La siguiente es la primera parada PENDIENTE de la ruta que se está viendo, por su orden. No cuentan: la que
//    se acaba de confirmar, las canceladas, las aplazadas, las hechas ni las empezadas (una parcial no está hecha).
//  · Una visita aplazada y su cita vigente (#301) son paradas distintas, enlazadas por `parada_origen_id`: nunca se
//    fusionan por coincidir plan, centro, fecha o técnico.
//  · Sin paradas pendientes: fin de ruta.
import { enlaceTelefono, estadoRegistroParada, trabajoDeParada, type Parada, type ProgresoParada } from './ruta'

export type ParadaSig = Pick<Parada, 'id' | 'orden' | 'accion' | 'confirmacion' | 'trabajo_id' | 'trabajos'> & {
  /** Cancelada por la oficina (#310): no es una visita vigente. Solo existe tras la migración de cambios de ruta. */
  cancelada_en?: string | null
  /** Visita aplazada de la que esta es la cita vigente (#301). */
  parada_origen_id?: number | null
}

export type SituacionSig = 'PENDIENTE' | 'EMPEZADA' | 'HECHA' | 'APLAZADA' | 'CANCELADA'

function progresoDe(p: ParadaSig): ProgresoParada | undefined {
  const r = trabajoDeParada(p)
  return r.tipo === 'uno' ? p.trabajos?.find((t) => t.id === r.id)?.progreso : undefined
}

/** `anotada`: ¿hay una operación de esta parada anotada en el móvil y sin enviar? */
export function situacionSig(p: ParadaSig, anotada: (p: ParadaSig) => boolean = () => false, aplazadaEnMovil: (p: ParadaSig) => boolean = () => false): SituacionSig {
  if (p.cancelada_en) return 'CANCELADA'
  if (p.confirmacion === 'APLAZADA' || aplazadaEnMovil(p)) return 'APLAZADA'
  if (p.accion === 'RECOGIDA' || p.accion === 'ENTREGA') {
    const e = estadoRegistroParada(p.accion, progresoDe(p), anotada(p))
    if (e.tipo === 'registrada') return e.completa ? 'HECHA' : 'EMPEZADA'
    if (e.tipo === 'anotada') return 'EMPEZADA'
    return 'PENDIENTE'
  }
  // Mantenimiento en el centro, reparación y presupuesto: la parada no trae su progreso; solo cuenta lo anotado.
  return anotada(p) ? 'EMPEZADA' : 'PENDIENTE'
}

export type ContextoSalto = {
  /** Parada desde la que se acaba de confirmar (`?parada=` de Recogida y Entrega). */
  confirmadaId: number | null
  /** efectiva: anotada o registrada sin error. fallida: la operación lanzó error. ninguna: aún no se confirmó. */
  confirmacion: 'efectiva' | 'fallida' | 'ninguna'
  anotada?: (p: ParadaSig) => boolean
  /** Parada pospuesta en este móvil y aún sin resolver (anotación `parada_posponer`): cuenta como aplazada, igual que en la Ruta. */
  aplazadaEnMovil?: (p: ParadaSig) => boolean
}

export type Salto =
  | { tipo: 'siguiente'; parada: ParadaSig }
  | { tipo: 'fin'; hechas: number; empezadas: number; aplazadas: number; canceladas: number }
  | { tipo: 'sin_salto'; motivo: 'sin_confirmacion_efectiva' | 'sin_parada' | 'cita_no_activa' }

export function saltoTrasConfirmar(paradas: readonly ParadaSig[], ctx: ContextoSalto): Salto {
  if (ctx.confirmacion !== 'efectiva') return { tipo: 'sin_salto', motivo: 'sin_confirmacion_efectiva' }
  const anotada = ctx.anotada ?? (() => false)
  const aplazadaEnMovil = ctx.aplazadaEnMovil ?? (() => false)
  const actual = ctx.confirmadaId == null ? undefined : paradas.find((p) => p.id === ctx.confirmadaId)
  if (!actual) return { tipo: 'sin_salto', motivo: 'sin_parada' }
  const s = situacionSig(actual, anotada, aplazadaEnMovil)
  if (s === 'CANCELADA' || s === 'APLAZADA') return { tipo: 'sin_salto', motivo: 'cita_no_activa' }
  const resto = paradas.filter((p) => p.id !== actual.id)
  const sit = resto.map((p) => ({ p, s: situacionSig(p, anotada, aplazadaEnMovil) }))
  const sig = sit.filter((x) => x.s === 'PENDIENTE').sort((a, b) => a.p.orden - b.p.orden || a.p.id - b.p.id)[0]
  if (sig) return { tipo: 'siguiente', parada: sig.p }
  const n = (x: SituacionSig) => sit.filter((y) => y.s === x).length
  // Recuento del RESTO de la ruta: la recién confirmada no se cuenta (la copia local puede ir un paso por detrás
  // y no se sabe si quedó completa o parcial).
  return { tipo: 'fin', hechas: n('HECHA'), empezadas: n('EMPEZADA'), aplazadas: n('APLAZADA'), canceladas: n('CANCELADA') }
}

/** Consultar la ubicación (no es navegar): búsqueda del punto en Google Maps. Solo enlace; no escribe nada. */
export function enlaceConsulta(direccion: string): string | null {
  const d = direccion.trim()
  return d ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d)}` : null
}
export { enlaceTelefono }

/** Operación de la cola que corresponde a cada acción: una recogida solo se anota con `trabajo_recoger` y una entrega solo
 *  con `trabajo_entregar`. Una entrega pendiente del mismo trabajo NO es una recogida anotada (P2-1 de la revisión de #416). */
const OPERACION_DE_ACCION: Partial<Record<string, string>> = { RECOGIDA: 'trabajo_recoger', ENTREGA: 'trabajo_entregar' }

type AnotacionMinima = { operacion: string; estado: string; args: Record<string, unknown> }

/** ¿Hay una operación de ESTA parada (acción y trabajo) anotada en el móvil y aún sin enviar? Solo recogida y entrega. */
export function anotadaEnCola(anotaciones: readonly AnotacionMinima[]): (p: { accion: string; trabajo_id: number | null }) => boolean {
  return (p) => {
    const operacion = OPERACION_DE_ACCION[p.accion]
    return operacion !== undefined && p.trabajo_id != null
      && anotaciones.some((x) => x.operacion === operacion && x.estado === 'PENDIENTE' && Number(x.args.trabajo_id) === p.trabajo_id)
  }
}

type AnotacionPosponer = { operacion: string; estado: string; args: Record<string, unknown> }

/** Mismo criterio que la Ruta (`RutaDia.aplazadaEfectiva`): una parada con una anotación `parada_posponer` en la cola cuenta como
 *  aplazada mientras esa anotación no esté RECHAZADA (pendiente, registrada o en conflicto). */
export function aplazadaEnCola(anotaciones: readonly AnotacionPosponer[]): (p: { id: number }) => boolean {
  return (p) => {
    const a = anotaciones.find((x) => x.operacion === 'parada_posponer' && Number(x.args.parada_id) === p.id)
    return a != null && a.estado !== 'RECHAZADA'
  }
}
