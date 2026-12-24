// Cómo se enseñan los equipos en la ficha del trabajo: uno a uno si se han podido leer, y el resumen por situación.
// Solo presentación: lo que decide acciones (dar entrada, entregar, terminar) sigue saliendo del resumen de siempre.
import type { TonoInsignia } from '../componentes/ui/Piezas'
import { lineasEquiposTrabajo, type TrabajoFicha } from './fichaTrabajo'
import type { FilaParaTerminar } from './terminarTrabajo'
import { resumirEquipos, type EquiposDelTrabajo } from './trabajoEquipos'

export type FilaEquipo = { clave: string; equipoId: number | null; titulo: string; detalle: string; situacion: string; tono: TonoInsignia }
export type SituacionEquipos = { total: number; lineas: string[]; filas: FilaEquipo[] }

type T = Pick<TrabajoFicha, 'tipo' | 'estado' | 'donde_se_hace'>

/**
 * En una desinstalación, terminarla o dar de baja el equipo en su ficha NO cambia su línea del trabajo: se queda en «en el
 * taller» para siempre (visto el 23/12 en un trabajo cerrado). Lo que manda es la ficha del equipo: si está de baja, se dice.
 * Con el trabajo aún abierto hace falta además el motivo, como en la base: sin él, el equipo sigue pendiente de resolver.
 */
export function contadoComoBaja(f: FilaParaTerminar, t: T): boolean {
  return t.tipo === 'DES' && f.situacion !== 'ENTREGADO' && f.equipo?.activo === false && (t.estado !== 'ABIERTO' || !!f.equipo.baja_motivo)
}

const cuantos = (f: FilaParaTerminar) => (Number(f.cantidad) > 0 ? Number(f.cantidad) : 1)

export function situacionEquipos(equipos: EquiposDelTrabajo | undefined, filas: FilaParaTerminar[] | null, t: T): SituacionEquipos | null {
  if (!equipos) return null
  const vigentes = (filas ?? []).filter((f) => !f.anulado)
  const bajas = vigentes.filter((f) => contadoComoBaja(f, t)).reduce((n, f) => n + cuantos(f), 0)
  const resto = bajas === 0 ? equipos
    : resumirEquipos(vigentes.filter((f) => !contadoComoBaja(f, t)).map((f) => ({ ...f, situacion: f.situacion ?? '' })))
  const lineas = lineasEquiposTrabajo(resto, t.donde_se_hace)
  if (bajas > 0) lineas.push(`${bajas} ${bajas === 1 ? 'dado de baja' : 'dados de baja'}`)
  return { total: equipos.total, lineas, filas: vigentes.map((f, i) => filaEquipo(f, i, t)) }
}

const SITUACION: Record<string, { taller: string; centro: string; tono: TonoInsignia }> = {
  EN_CLIENTE: { taller: 'En el cliente', centro: 'En el cliente, por mantener', tono: 'neutra' },
  RECOGIDO: { taller: 'De camino al taller', centro: 'Recogido', tono: 'info' },
  EN_TALLER: { taller: 'En el taller', centro: 'En el taller', tono: 'info' },
  PARCIAL: { taller: 'A medias', centro: 'A medias', tono: 'aviso' },
  TERMINADO: { taller: 'Terminado, sin entregar', centro: 'Mantenido', tono: 'ok' },
  ENTREGADO: { taller: 'Entregado', centro: 'Terminado', tono: 'ok' },
  // 2A: la fila de origen de un traslado (el equipo sigue en otro trabajo).
  TRASLADADO: { taller: 'Pasó a otro trabajo', centro: 'Pasó a otro trabajo', tono: 'neutra' },
}

function filaEquipo(f: FilaParaTerminar, i: number, t: T): FilaEquipo {
  const n = cuantos(f)
  const s = SITUACION[f.situacion ?? '']
  const baja = contadoComoBaja(f, t)
  const comun = {
    clave: `${f.equipo_id ?? 'sin'}-${i}`, equipoId: f.equipo_id,
    situacion: baja ? 'Dado de baja' : s ? (t.donde_se_hace === 'TALLER' ? s.taller : s.centro) : 'Sin situación',
    tono: (baja ? 'neutra' : s?.tono ?? 'neutra') as TonoInsignia,
  }
  if (f.equipo_id == null) return { ...comun, titulo: n === 1 ? '1 equipo' : `${n} equipos`, detalle: 'Sin identificar todavía' }
  const partes = [f.equipo?.numero_serie ? `Nº de serie ${f.equipo.numero_serie}` : f.equipo ? 'Sin nº de serie' : 'Ver su ficha']
  if (n > 1) partes.push(`${n} unidades`)
  if (!baja && f.equipo?.activo === false) partes.push('su ficha está de baja')
  return { ...comun, titulo: f.equipo ? f.equipo.modelo ?? 'Sin modelo' : `Equipo ${f.equipo_id}`, detalle: partes.join(' · ') }
}
