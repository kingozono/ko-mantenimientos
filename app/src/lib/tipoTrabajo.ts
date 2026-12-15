// Etiqueta del tipo de trabajo para el móvil (catálogo de 13 tipos, 15/12/2026). [C-MÓVIL]
// En la base, `trabajos.tipo` guarda MANTENIMIENTO y REPARACION (= MTO y REP) y el código de tres letras en el resto.
// Un tipo que esta app aún no conoce se enseña tal cual: nunca se esconde un trabajo por no saber su nombre.
import { CATALOGO_TIPOS } from './nuevoTrabajo'

const DE_BASE: Record<string, string> = { MANTENIMIENTO: 'MTO', REPARACION: 'REP' }

/** Código de tres letras de lo que hay en `trabajos.tipo` (MANTENIMIENTO → MTO). */
export const codigoDeTipo = (tipoBase: string | null | undefined): string => DE_BASE[tipoBase ?? ''] ?? (tipoBase ?? '')

/** Nombre para el técnico: «Mantenimiento», «Incidencia»… Si no se conoce, el propio código; vacío, vacío. */
export function nombreDeTipo(tipoBase: string | null | undefined): string {
  const codigo = codigoDeTipo(tipoBase)
  return CATALOGO_TIPOS.find((t) => t.codigo === codigo)?.nombre ?? codigo
}
