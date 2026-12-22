// Parada que ya no hay que hacer (22/12/2026, aprobado por administración). [C-MÓVIL]
// Separa los tres casos que antes mezclaba el aviso «El trabajo de esta parada ya no está abierto o no es tuyo»:
//  · HECHA: su acción ya se hizo (la oficina registró la entrega o la recogida, o el trabajo se cerró con ella hecha).
//  · YA NO HACE FALTA: el trabajo se cerró o se anuló sin esa acción.
//  · DE OTRO TÉCNICO: el trabajo está asignado a otro técnico (este usuario no lo puede leer).
// Lo dice la base de datos si ya tiene la migración 20261222170000 (`resuelta_*`); si no, se deduce de la situación de los
// equipos y del estado del trabajo leídos con la ruta. Lógica pura: no lee ni escribe nada.
import { estadoRegistroParada, trabajoDeParada, type Parada, type ProgresoParada } from './ruta'
import { codigoTrabajo } from './trabajoCodigo'

export type ResolucionParada =
  /** `porOficina`: lo registró alguien distinto del técnico de la ruta. `hora`: ISO o null si no consta. */
  | { tipo: 'hecha'; accion: Parada['accion']; porOficina: boolean; hora: string | null; trabajoId: number | null; trabajoCerrado: boolean }
  /** `quitada`: la parada ya está fuera de la ruta (la base la canceló con su motivo). */
  | { tipo: 'no_hace_falta'; trabajoId: number; como: 'cerró' | 'anuló'; quitada: boolean }
  | { tipo: 'otro_tecnico'; trabajoId: number }

const hechoPorOtro = (accion: Parada['accion'], pr: ProgresoParada | undefined) =>
  accion === 'ENTREGA' ? { otro: !!pr?.entregado_por_otro, hora: pr?.entregado_en ?? null }
    : { otro: !!pr?.recogido_por_otro, hora: pr?.recogido_en ?? null }

/** `tecnicoId`: el técnico de la ruta que se está viendo. null = la parada se ve como siempre. */
export function resolucionParada(p: Parada, tecnicoId: string): ResolucionParada | null {
  // 1. Lo que dice la base (migración 20261222170000).
  if (p.resuelta_como === 'HECHA') {
    const porOficina = p.resuelta_por !== tecnicoId
    // Hecha por el propio técnico con su trabajo aún abierto: se ve como siempre («Entrega registrada · Ver o corregir»).
    if (!porOficina && trabajoDeParada(p).tipo === 'uno') return null
    const cerrado = p.trabajo_enlazado != null && p.trabajo_enlazado.estado !== 'ABIERTO'
    return { tipo: 'hecha', accion: p.accion, porOficina, hora: p.resuelta_en ?? null, trabajoId: p.trabajo_id, trabajoCerrado: cerrado }
  }
  if (p.resuelta_como === 'NO_HACE_FALTA') {
    if (p.trabajo_id == null) return null
    return { tipo: 'no_hace_falta', trabajoId: p.trabajo_id, como: /anul/i.test(p.cancelada_motivo ?? '') ? 'anuló' : 'cerró', quitada: true }
  }
  // 2. Sin la migración: se deduce. Una cancelada por la oficina o una aplazada siguen como siempre.
  if (p.cancelada_en != null || p.confirmacion === 'APLAZADA' || p.trabajo_id == null) return null
  const entregaORecogida = p.accion === 'ENTREGA' || p.accion === 'RECOGIDA'
  const r = trabajoDeParada(p)
  if (r.tipo === 'uno' && entregaORecogida) {
    // Trabajo abierto con la acción completa y registrada por otra persona (la oficina).
    const pr = p.trabajos?.find((t) => t.id === r.id)?.progreso
    const e = estadoRegistroParada(p.accion as 'ENTREGA' | 'RECOGIDA', pr, false)
    const h = hechoPorOtro(p.accion, pr)
    if (e.tipo === 'registrada' && e.completa && h.otro) {
      return { tipo: 'hecha', accion: p.accion, porOficina: true, hora: h.hora, trabajoId: r.id, trabajoCerrado: false }
    }
    return null
  }
  if (r.tipo !== 'enlazado_no_valido' && entregaORecogida) return null
  const t = p.trabajo_enlazado
  if (t === undefined) return null                        // no se sabe (copia antigua o lectura fallida): como antes
  if (t === null) return { tipo: 'otro_tecnico', trabajoId: p.trabajo_id }
  if (t.estado === 'ABIERTO') {
    return t.tecnico_id != null && t.tecnico_id !== tecnicoId ? { tipo: 'otro_tecnico', trabajoId: p.trabajo_id } : null
  }
  if (t.estado !== 'CERRADO' && t.estado !== 'ANULADO') return null
  const hecha = p.accion === 'ENTREGA' ? (t.progreso?.entregados ?? 0) > 0
    : p.accion === 'RECOGIDA' ? (t.progreso?.recogidos ?? 0) > 0
    : t.estado === 'CERRADO'
  if (hecha) {
    const h = entregaORecogida ? hechoPorOtro(p.accion, t.progreso) : { otro: true, hora: null }
    // Sin saber quién (la fila no lo dice), con el trabajo cerrado por la oficina: se da como registrado desde la oficina.
    const porOficina = entregaORecogida ? h.otro || !(p.accion === 'ENTREGA' ? t.progreso?.entregado_en : t.progreso?.recogido_en) : true
    return { tipo: 'hecha', accion: p.accion, porOficina, hora: h.hora ?? t.cerrado_en, trabajoId: p.trabajo_id, trabajoCerrado: true }
  }
  return { tipo: 'no_hace_falta', trabajoId: p.trabajo_id, como: t.estado === 'ANULADO' ? 'anuló' : 'cerró', quitada: false }
}

/** Hora y minutos en España («12:56»). */
export function horaCorta(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
}

export function textoResolucion(r: ResolucionParada): string {
  switch (r.tipo) {
    case 'hecha': {
      const hora = horaCorta(r.hora)
      if (r.accion === 'ENTREGA' || r.accion === 'RECOGIDA') {
        const que = r.accion === 'ENTREGA' ? 'Entregado' : 'Recogido'
        return `✓ ${que}${r.porOficina ? ' · registrado por oficina' : ''}${hora ? ` ${hora}` : ''}`
      }
      return `✓ Hecho · trabajo cerrado${hora ? ` ${hora}` : ''}`
    }
    case 'no_hace_falta':
      return `Ya no hace falta esta parada: el trabajo ${codigoTrabajo(r.trabajoId)} se ${r.como}`
    case 'otro_tecnico':
      return 'Este trabajo está asignado a otro técnico'
  }
}

/** Mensaje si «Quitar de mi ruta» falla. Base sin la función (migración sin aplicar): se dice claro y se manda a la oficina. */
export function textoErrorQuitar(error: { code?: string; message?: string } | null | undefined): string {
  const m = error?.message ?? ''
  if (error?.code === 'PGRST202' || error?.code === '42883' || /fn_parada_quitar_de_ruta/.test(m)) {
    return 'Todavía no se puede quitar desde el móvil: avisa a la oficina.'
  }
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Sin conexión: vuelve a intentarlo cuando tengas cobertura.'
  return m ? `No se ha podido quitar: ${m}` : 'No se ha podido quitar: vuelve a intentarlo.'
}
