// F3 · Ordenar las paradas pendientes del día (#297). [C-MÓVIL] Lógica pura: no lee ni escribe nada.
// El servidor (`fn_salida_reordenar`) solo mueve las paradas «movibles» de una salida en curso (ni aplazadas, ni canceladas, ni
// empezadas) y deja que ocupen los mismos puestos que tenían; exige que `antes` sea el orden actual de esas movibles.
// La app lee las movibles con la ruta (`Ruta.movibles`) y descuenta lo que ESTE móvil ya ha anotado y la cola enviará antes
// (posponer, empezar a registrar): así `antes` coincide con lo que verá el servidor al llegar la anotación.
import type { Anotacion } from './cola/tipos'
import type { Parada, Ruta } from './ruta'

/** Operaciones que dejan una parada «empezada» (las mismas que mira `fn_parada_iniciada`). */
const EMPEZAR = ['trabajo_recoger', 'trabajo_identificar', 'trabajo_entregar', 'trabajo_equipo_terminar', 'trabajo_registrar_resultado',
  'trabajo_no_realizado', 'trabajo_recibir', 'trabajo_equipo_intercambiar', 'trabajo_equipo_sustituir']

/** ¿La anotación aún no está reflejada en la ruta leída? Sin enviar, o enviada después de leerla. Rechazada o en conflicto, no cuenta. */
function noLeida(a: Anotacion, leidaEn: string): boolean {
  if (a.estado === 'PENDIENTE') return true
  return a.estado === 'REGISTRADA' && (a.enviada_en ?? '') > leidaEn
}

/** Paradas que este móvil ya ha dejado de poder mover con lo anotado y aún no reflejado en la ruta leída. */
export function fijadasEnMovil(paradas: readonly Parada[], anotaciones: readonly Anotacion[], leidaEn: string): Set<number> {
  const fijas = new Set<number>()
  for (const a of anotaciones) {
    if (!noLeida(a, leidaEn)) continue
    const parada = Number(a.args.parada_id)
    if (a.operacion === 'parada_posponer' && Number.isFinite(parada)) fijas.add(parada)
    if (!EMPEZAR.includes(a.operacion)) continue
    for (const p of paradas) {
      if (p.id === parada || (p.trabajo_id != null && p.trabajo_id === Number(a.args.trabajo_id))) fijas.add(p.id)
    }
  }
  return fijas
}

/** Aplica un nuevo orden a la lista actual, como hace el servidor: las paradas que vienen en `nuevo` ocupan, en ese orden, los
 *  puestos que ya tenían en `actual`; lo que no viene en `nuevo` (una parada empezada o pospuesta después) se queda en su sitio.
 *  Lo desconocido y lo repetido se ignoran. */
function aplicarNuevo(actual: number[], nuevo: number[]): number[] {
  const hay = new Set(actual)
  const dentro = nuevo.filter((id, i) => hay.has(id) && nuevo.indexOf(id) === i)
  const mueven = new Set(dentro)
  let k = 0
  return actual.map((id) => (mueven.has(id) ? dentro[k++] : id))
}

/** Órdenes de esta salida anotados en el móvil y aún no reflejados en la ruta leída, en el orden en que se enviarán. */
export function reordenesPendientes(ruta: Pick<Ruta, 'leida_en'>, salidaId: number, anotaciones: readonly Anotacion[]): Anotacion[] {
  return anotaciones.filter((a) => a.operacion === 'salida_reordenar' && Number(a.args.salida_id) === salidaId && noLeida(a, ruta.leida_en))
    .sort((a, b) => a.orden - b.orden)
}

/** El orden de las movibles de la salida tal como lo ve el técnico: el leído, con sus órdenes pendientes ya aplicados. */
export function ordenVisto(ruta: Pick<Ruta, 'movibles' | 'leida_en'>, salidaId: number, anotaciones: readonly Anotacion[]): number[] | null {
  const base = ruta.movibles?.[salidaId]
  if (!base) return null
  return reordenesPendientes(ruta, salidaId, anotaciones).reduce((orden, a) => aplicarNuevo(orden, (a.args.nuevo as unknown[] | undefined ?? []).map(Number)), [...base])
}

/** Lo que se envía como `antes`: el orden visto sin las paradas que la cola dejará fijas antes de llegar el reorden. */
export function ordenParaOrdenar(ruta: Pick<Ruta, 'movibles' | 'leida_en' | 'paradas'>, salidaId: number, anotaciones: readonly Anotacion[]): number[] | null {
  const visto = ordenVisto(ruta, salidaId, anotaciones)
  if (!visto) return null
  const fijas = fijadasEnMovil(ruta.paradas, anotaciones, ruta.leida_en)
  return visto.filter((id) => !fijas.has(id))
}

/** Pone en cada salida sus movibles en el orden dado, ocupando los mismos puestos que tenían las movibles; lo demás no se mueve. */
export function colocar(paradas: readonly Parada[], movibles: readonly number[], orden: readonly number[]): Parada[] {
  const porId = new Map(paradas.map((p) => [p.id, p]))
  const hay = new Set(movibles)
  const mover = orden.filter((id) => hay.has(id)).map((id) => porId.get(id)).filter((p): p is Parada => p != null)
  let k = 0
  // La parada que llega a un puesto hereda también su `orden`: quien ordena las paradas por `orden` (p. ej. «Siguiente parada»)
  // ve el mismo orden que la lista.
  return paradas.map((p) => {
    if (!hay.has(p.id)) return p
    const q = mover[k++] ?? p
    return q.orden === p.orden ? q : { ...q, orden: p.orden }
  })
}

/** La ruta con el orden pendiente de cada salida ya aplicado (solo para mostrar; no cambia lo leído). */
export function paradasConOrdenPendiente(ruta: Ruta, anotaciones: readonly Anotacion[]): Parada[] {
  const resultado: Parada[] = []
  for (const s of ruta.salidas) {
    const suyas = ruta.paradas.filter((p) => p.salida_id === s.id)
    const visto = ordenVisto(ruta, s.id, anotaciones)
    resultado.push(...(visto ? colocar(suyas, ruta.movibles![s.id], visto) : suyas))
  }
  // Paradas de salidas que no vienen en la lista (no debería pasar) se conservan al final.
  const ya = new Set(resultado.map((p) => p.id))
  return [...resultado, ...ruta.paradas.filter((p) => !ya.has(p.id))]
}

/** Sube (−1) o baja (+1) la parada `id` un puesto dentro de las movibles; en los extremos no hace nada. */
export function mover(orden: readonly number[], id: number, sentido: -1 | 1): number[] {
  const i = orden.indexOf(id), j = i + sentido
  if (i < 0 || j < 0 || j >= orden.length) return [...orden]
  const r = [...orden]
  ;[r[i], r[j]] = [r[j], r[i]]
  return r
}

export const igual = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** Texto para el técnico cuando el servidor rechazó el orden. «La ruta ha cambiado…» es el rechazo normal si la oficina tocó la ruta. */
export function textoOrdenRechazado(motivo: string | undefined): string {
  if (motivo && /la ruta ha cambiado/i.test(motivo)) return 'No se aplicó el orden que anotaste: la ruta había cambiado. Pulsa «Actualizar» y vuelve a ordenar.'
  return `No se aplicó el orden que anotaste${motivo ? `: ${motivo.replace(/[.\s]+$/, '')}` : ''}. Pulsa «Actualizar» y, si sigue igual, avisa a la oficina.`
}
