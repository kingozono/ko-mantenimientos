// Siguiente paso de un trabajo abierto, a la izquierda de «Cerrar trabajo» (queja del administrador del 23/12: «no dar tantas
// vueltas»). [C-PC] Solo lectura: decide QUÉ BOTÓN enseñar con lo que ya da la base, sin reglas nuevas.
//  · Por qué no se puede cerrar: `se_puede_cerrar` / `motivo_no_cerrable` de v_trabajos_progreso (fn_trabajo_cerrar).
//  · Equipos por dar entrada y por entregar: la situación de cada fila de `trabajo_equipos` (los mismos criterios que la vista:
//    `por_entregar` cuenta lo TERMINADO de un trabajo del taller o recibido en el taller, `recibido_en`).
//  · Qué tipos registran resultado: los que admite fn_trabajo_registrar_resultado (MANTENIMIENTO, MTP y REPARACION).
//  · Qué tipos se terminan aparte: los de fn_trabajo_terminar (TIPOS_TERMINAR), que cierran el trabajo al terminarlo.
// Repositorio público: sin datos.
import { porDarEntrada, type EquiposDelTrabajo } from './trabajoEquipos'
import { seTerminaAqui, type CodigoTerminar } from './terminarTrabajo'

/** Tipos cuyo resultado se registra con fn_trabajo_registrar_resultado (migración 20261215200000: «if v_trabajo.tipo not in …»). */
export const TIPOS_CON_RESULTADO = ['MANTENIMIENTO', 'MTP', 'REPARACION'] as const
export const llevaResultado = (tipo: string) => (TIPOS_CON_RESULTADO as readonly string[]).includes(tipo)

/** El motivo que da v_trabajos_progreso cuando falta el servicio REALIZADO (el texto es el de la base). */
export const faltaResultado = (motivo: string | null | undefined) => /resultado REALIZADO/i.test(motivo ?? '')

/** Texto del botón de terminar, por tipo (los títulos largos están en el formulario de TerminarTrabajo). */
export const TEXTO_TERMINAR: Record<CodigoTerminar, string> = {
  INC: 'Terminar incidencia', DIA: 'Terminar diagnóstico', REM: 'Terminar asistencia remota', INS: 'Terminar instalación',
  DES: 'Terminar desinstalación', PRE: 'Registrar presupuesto enviado', EST: 'Registrar estudio enviado', FAB: 'Terminar fabricación',
  ALQ: 'Terminar alquiler o cesión', INT: 'Terminar trabajo interno',
}

/** Ancla del formulario de terminar en la ficha del trabajo. */
export const ANCLA_TERMINAR = 'terminar'

/** Equipos terminados que aún hay que entregar: los del taller y, en un trabajo del centro, los que entraron en el taller (BD-16). */
export function terminadosPorEntregar(e: EquiposDelTrabajo, dondeSeHace: 'TALLER' | 'CENTRO'): number {
  return dondeSeHace === 'TALLER' ? e.terminados : e.terminadosEnTaller ?? 0
}

export type DatosPaso = {
  id: number; tipo: string; estado: string; donde_se_hace: 'TALLER' | 'CENTRO'
  equipos?: EquiposDelTrabajo
  se_puede_cerrar?: boolean | null; motivo_no_cerrable?: string | null
}

export type Paso =
  | { tipo: 'entrada'; n: number; a: string; texto: string }
  | { tipo: 'entregar'; n: number; a: string; texto: string }
  /** `puede`: false para la oficina (decisión 02/12/2026: el resultado lo registran el técnico y administración). */
  | { tipo: 'resultado'; texto: string; puede: boolean }
  | { tipo: 'terminar'; a: string; texto: string }

/**
 * El siguiente paso, en este orden: dar entrada al taller → entregar → registrar el resultado (mantenimiento y reparación)
 * → terminar (tipos de fn_trabajo_terminar). Ninguno si ya se puede cerrar o si el trabajo no está abierto.
 */
export function siguientePaso(t: DatosPaso, rol: string): Paso | null {
  if (t.estado !== 'ABIERTO' || t.se_puede_cerrar === true) return null
  if (t.equipos) {
    const n = porDarEntrada(t.equipos, t.donde_se_hace)
    if (n > 0) return { tipo: 'entrada', n, a: `/trabajos/${t.id}/recogida`, texto: `Dar entrada al taller (${n})` }
    const m = terminadosPorEntregar(t.equipos, t.donde_se_hace)
    if (m > 0) return { tipo: 'entregar', n: m, a: `/trabajos/${t.id}/entrega`, texto: `Entregar (${m})` }
  }
  if (seTerminaAqui(t.tipo)) return { tipo: 'terminar', a: `/trabajos/${t.id}#${ANCLA_TERMINAR}`, texto: TEXTO_TERMINAR[t.tipo] }
  if (llevaResultado(t.tipo) && faltaResultado(t.motivo_no_cerrable)) {
    return { tipo: 'resultado', texto: 'Registrar resultado', puede: rol === 'administracion' }
  }
  return null
}
