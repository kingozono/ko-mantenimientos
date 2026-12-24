// Situaciones por las que se filtra la lista de Trabajos en el móvil de administración. Solo cuentan lo que la lista ya ha leído, con
// los criterios que ya usan la lista del PC, el siguiente paso y el Panel (nada nuevo que mantener). Repositorio público: sin datos.
import { diasParado, type TrabajoAbierto } from './paneles'
import { hoyEnEspana } from './fechas'
import { DIAS_QUIETO, TIPO_FABRICACION, diasDesde } from './panelPc'
import { terminadosPorEntregar } from './pasoTrabajo'

export type Situacion = 'urgentes' | 'parados' | 'sin_tecnico' | 'recoger' | 'camino' | 'taller' | 'entregar' | 'listos' | 'antiguos'
export const SITUACIONES: { clave: Situacion; texto: string }[] = [
  { clave: 'urgentes', texto: 'Urgentes' },
  { clave: 'parados', texto: `Parados más de ${DIAS_QUIETO} días` },
  { clave: 'sin_tecnico', texto: 'Sin técnico' },
  { clave: 'recoger', texto: 'Por recoger' },
  { clave: 'camino', texto: 'De camino al taller' },
  { clave: 'taller', texto: 'En el taller' },
  { clave: 'entregar', texto: 'Por entregar' },
  { clave: 'listos', texto: 'Listos para cerrar' },
  // La cuenta de «Se escapa» (desde que se abrió, sin fabricación): se llega desde Hoy.
  { clave: 'antiguos', texto: `Abiertos hace más de ${DIAS_QUIETO} días` },
]
export const esSituacion = (x: string | null): x is Situacion => SITUACIONES.some((s) => s.clave === x)

export function enSituacion(t: TrabajoAbierto, s: Situacion, urgente: (id: number) => boolean, ahora: Date = new Date()): boolean {
  switch (s) {
    case 'urgentes': return urgente(t.id)
    case 'parados': return (diasParado(t, ahora) ?? 0) > DIAS_QUIETO
    case 'sin_tecnico': return t.tecnico_id == null
    case 'recoger': return !!t.equipos && t.donde_se_hace === 'TALLER' && t.equipos.enCliente > 0
    case 'camino': return (t.equipos?.recogidos ?? 0) > 0
    case 'taller': return !!t.equipos && t.equipos.enTaller + t.equipos.aMedias > 0
    case 'entregar': return !!t.equipos && terminadosPorEntregar(t.equipos, t.donde_se_hace) > 0
    case 'listos': return t.se_puede_cerrar === true
    case 'antiguos': return t.tipo as string !== TIPO_FABRICACION && diasDesde(t.abierto_en, hoyEnEspana(ahora)) > DIAS_QUIETO
  }
}
