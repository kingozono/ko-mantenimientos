// Cambios en una ruta en marcha (#297). Lógica pura del móvil y de la oficina; las escrituras van por las
// funciones del servidor (fn_salida_reordenar por la cola del móvil; fn_parada_cambiar_hora y fn_parada_cancelar
// desde el PC). Repositorio público: sin datos.
import { estadoRegistroParada, type Parada, type ProgresoParada, type Ruta } from './ruta'

/** Una parada «cuenta como hecha» solo si su registro está completo. Cancelada o aplazada NO es hecha. */
export type SituacionParada = 'HECHA' | 'EMPEZADA' | 'CANCELADA' | 'APLAZADA' | 'PENDIENTE'

type ParadaRuta = Pick<Parada, 'id' | 'accion' | 'confirmacion' | 'trabajo_id' | 'trabajos'> & { cancelada_en?: string | null }

export function situacionParada(p: ParadaRuta): SituacionParada {
  if (p.cancelada_en) return 'CANCELADA'
  if (p.confirmacion === 'APLAZADA') return 'APLAZADA'
  if (p.accion !== 'RECOGIDA' && p.accion !== 'ENTREGA') return 'PENDIENTE'
  const t = p.trabajos?.find((x) => x.id === p.trabajo_id) ?? (p.trabajos?.length === 1 ? p.trabajos[0] : undefined)
  const e = estadoRegistroParada(p.accion, t?.progreso as ProgresoParada | undefined, false)
  if (e.tipo === 'registrada') return e.completa ? 'HECHA' : 'EMPEZADA'
  return 'PENDIENTE'
}

/** «Siguiente»: la primera parada pendiente (ni hecha, ni empezada, ni cancelada, ni aplazada) en el orden vigente. */
export function siguienteParada<P extends ParadaRuta & { orden: number }>(paradas: P[]): P | null {
  return [...paradas].sort((a, b) => a.orden - b.orden).find((p) => situacionParada(p) === 'PENDIENTE') ?? null
}

/** Se pueden mover las pendientes (lo empezado, hecho, aplazado o cancelado se queda en su puesto). */
export function movibles<P extends ParadaRuta & { orden: number }>(paradas: P[]): number[] {
  return [...paradas].sort((a, b) => a.orden - b.orden).filter((p) => situacionParada(p) === 'PENDIENTE').map((p) => p.id)
}

/** Sube (−1) o baja (+1) una parada dentro de la lista de movibles. Fuera de rango, la deja igual. */
export function mover(ids: number[], id: number, paso: -1 | 1): number[] {
  const i = ids.indexOf(id), j = i + paso
  if (i < 0 || j < 0 || j >= ids.length) return ids
  const n = [...ids]; [n[i], n[j]] = [n[j], n[i]]
  return n
}

/** Qué cambió entre la ruta que el técnico tenía y la que acaba de leer (para avisarle). */
export type CambioRuta =
  | { tipo: 'HORA'; parada_id: number; antes: string | null; despues: string | null }
  | { tipo: 'CANCELADA'; parada_id: number; motivo: string | null }
  | { tipo: 'NUEVA'; parada_id: number }
  | { tipo: 'QUITADA'; parada_id: number }
  | { tipo: 'ORDEN' }

type ConCancelacion = Parada & { cancelada_en?: string | null; cancelada_motivo?: string | null }

export function cambiosEntreRutas(anterior: Pick<Ruta, 'paradas'>, nueva: Pick<Ruta, 'paradas'>): CambioRuta[] {
  const a = new Map((anterior.paradas as ConCancelacion[]).map((p) => [p.id, p]))
  const n = new Map((nueva.paradas as ConCancelacion[]).map((p) => [p.id, p]))
  const cambios: CambioRuta[] = []
  for (const p of n.values()) {
    const v = a.get(p.id)
    if (!v) { cambios.push({ tipo: 'NUEVA', parada_id: p.id }); continue }
    if (p.cancelada_en && !v.cancelada_en) cambios.push({ tipo: 'CANCELADA', parada_id: p.id, motivo: p.cancelada_motivo ?? null })
    if ((v.cita_hora ?? null) !== (p.cita_hora ?? null)) cambios.push({ tipo: 'HORA', parada_id: p.id, antes: v.cita_hora ?? null, despues: p.cita_hora ?? null })
  }
  for (const v of a.values()) if (!n.has(v.id)) cambios.push({ tipo: 'QUITADA', parada_id: v.id })
  const orden = (m: Map<number, ConCancelacion>) => [...m.values()].filter((p) => a.has(p.id) && n.has(p.id))
    .sort((x, y) => x.salida_id - y.salida_id || x.orden - y.orden).map((p) => p.id).join(',')
  if (orden(a) !== orden(n)) cambios.push({ tipo: 'ORDEN' })
  return cambios
}

/** Cabecera de la ruta: hora de la última lectura y si es la copia del móvil (sin cobertura). Nunca afirma
 *  que se recibió una actualización de la oficina si no se ha podido leer. */
export function lineaActualizacion(leidaEn: string, copia: boolean, pendientes: number): string {
  const h = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(new Date(leidaEn))
  const base = copia ? `Sin conexión: es la ruta guardada a las ${h}, no la de la oficina ahora` : `Actualizada a las ${h}`
  return pendientes > 0 ? `${base} · ${pendientes === 1 ? '1 cambio tuyo pendiente de enviar' : `${pendientes} cambios tuyos pendientes de enviar`}` : base
}

/** Coloca las paradas movibles en el orden `nuevo`, ocupando los puestos que tenían (las fijas no se mueven).
 *  Si `nuevo` no es una permutación de las movibles presentes, devuelve la lista tal cual (lo decide el servidor). */
export function aplicarOrden<P extends { id: number; orden: number }>(paradas: P[], nuevo: number[]): P[] {
  const lista = [...paradas].sort((a, b) => a.orden - b.orden)
  const set = new Set(nuevo)
  const huecos = lista.map((p, i) => (set.has(p.id) ? i : -1)).filter((i) => i >= 0)
  if (huecos.length !== nuevo.length || new Set(nuevo).size !== nuevo.length) return lista
  const porId = new Map(lista.map((p) => [p.id, p]))
  const r = [...lista]
  huecos.forEach((h, k) => { r[h] = porId.get(nuevo[k])! })
  return r
}

/** Texto de un cambio para el aviso al técnico. `nombre` da «Parada 3 · Cliente» de una parada. */
export function textoCambio(c: CambioRuta, nombre: (id: number) => string): string {
  const hora = (x: string | null) => (x ? x.slice(0, 5) : 'sin hora')
  switch (c.tipo) {
    case 'HORA': return `${nombre(c.parada_id)}: hora ${hora(c.antes)} → ${hora(c.despues)}`
    case 'CANCELADA': return `${nombre(c.parada_id)}: cancelada${c.motivo ? ` (${c.motivo})` : ''}`
    case 'NUEVA': return `${nombre(c.parada_id)}: parada nueva`
    case 'QUITADA': return 'Se ha quitado una parada de tu ruta'
    case 'ORDEN': return 'Ha cambiado el orden de las paradas'
  }
}
