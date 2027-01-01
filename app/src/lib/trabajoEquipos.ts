// Dónde están los equipos de un trabajo abierto (lista «Trabajos abiertos»). [C-PC]
// Se cuenta desde `trabajo_equipos` (situación de cada fila): no se inventa nada. La etiqueta «Se trabaja en el taller»
// del trabajo (`donde_se_hace`) NO dice dónde están los equipos: un trabajo de taller con los equipos aún en el cliente
// necesita que alguien dé entrada al taller (pantalla «Recibir en taller»).
// 2A (21/12): TRASLADADO = el equipo pasó a otro trabajo sin entregarse (la fila de origen de un traslado REP → MTP).
export type SituacionEquipo = 'EN_CLIENTE' | 'RECOGIDO' | 'EN_TALLER' | 'PARCIAL' | 'TERMINADO' | 'ENTREGADO' | 'TRASLADADO'

export type EquiposDelTrabajo = {
  enCliente: number; recogidos: number; enTaller: number; aMedias: number; terminados: number; entregados: number
  total: number
  /** BD-16: terminados que siguen en el taller (con la marca recibido_en), en un trabajo del centro. */
  terminadosEnTaller?: number
  /** 2A: equipos que pasaron a otro trabajo (no cuentan en el total de este). Solo si hay alguno. */
  trasladados?: number
}

export function resumirEquipos(filas: { cantidad: number | null; situacion: string; recibido_en?: string | null; baja_sin_reparar_en?: string | null }[]): EquiposDelTrabajo {
  const r: EquiposDelTrabajo = { enCliente: 0, recogidos: 0, enTaller: 0, aMedias: 0, terminados: 0, entregados: 0, total: 0 }
  // Solo se añade si hay alguno (BD-16): así el resumen de siempre no cambia de forma.
  const enTaller = filas.filter((f) => f.situacion === 'TERMINADO' && f.recibido_en)
    .reduce((n, f) => n + (Number.isFinite(Number(f.cantidad)) && Number(f.cantidad) > 0 ? Number(f.cantidad) : 1), 0)
  if (enTaller > 0) r.terminadosEnTaller = enTaller
  for (const f of filas) {
    if (f.baja_sin_reparar_en) continue   // dado de baja sin reparar: conserva su situación, pero no queda nada por hacer con él
    const n = Number.isFinite(Number(f.cantidad)) && Number(f.cantidad) > 0 ? Number(f.cantidad) : 1
    switch (f.situacion as SituacionEquipo) {
      case 'EN_CLIENTE': r.enCliente += n; break
      case 'RECOGIDO': r.recogidos += n; break
      case 'EN_TALLER': r.enTaller += n; break
      case 'PARCIAL': r.aMedias += n; break
      case 'TERMINADO': r.terminados += n; break
      case 'ENTREGADO': r.entregados += n; break
      case 'TRASLADADO': r.trasladados = (r.trasladados ?? 0) + n; continue
      default: continue
    }
    r.total += n
  }
  return r
}

/** Equipos de un trabajo de TALLER que aún no han entrado al taller: en el cliente o recogidos de camino. */
export function porDarEntrada(e: EquiposDelTrabajo, dondeSeHace: 'TALLER' | 'CENTRO'): number {
  return dondeSeHace === 'TALLER' ? e.enCliente + e.recogidos : 0
}

const uno = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`

/** Una línea por situación con equipos, en el orden del proceso. */
export function lineasDondeEstan(e: EquiposDelTrabajo): string[] {
  const l: string[] = []
  if (e.enCliente) l.push(`${e.enCliente} en el cliente`)
  if (e.recogidos) l.push(`${uno(e.recogidos, 'recogido', 'recogidos')}, de camino al taller`)
  if (e.enTaller) l.push(`${e.enTaller} en el taller`)
  if (e.aMedias) l.push(`${e.aMedias} en el taller, a medias`)
  if (e.terminados) l.push(`${uno(e.terminados, 'terminado', 'terminados')}, por entregar`)
  if (e.entregados) l.push(`${uno(e.entregados, 'entregado', 'entregados')}`)
  if (e.trasladados) l.push(`${uno(e.trasladados, 'pasado', 'pasados')} a otro trabajo`)
  return l
}

export const TEXTO_DONDE_SE_HACE = { TALLER: 'Se trabaja en el taller', CENTRO: 'Se trabaja en el centro del cliente' } as const
