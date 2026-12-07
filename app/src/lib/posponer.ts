// Posponer una parada con motivo y notas (#235, decisión de administración 07/12/2026). El técnico (móvil,
// también sin conexión, por la cola: operación `parada_posponer`) o la oficina (PC, `fn_parada_posponer`)
// marcan la parada como aplazada; la nueva fecha la pone la oficina con el aplazamiento de siempre.
// Repositorio público: sin datos.

export type MotivoAplazamiento = 'CENTRO_CERRADO' | 'CLIENTE_SOLICITA' | 'OTRO'

export const MOTIVOS: { valor: MotivoAplazamiento; texto: string }[] = [
  { valor: 'CENTRO_CERRADO', texto: 'Centro cerrado' },
  { valor: 'CLIENTE_SOLICITA', texto: 'El cliente pide posponer' },
  { valor: 'OTRO', texto: 'Otro motivo' },
]

export const textoMotivo = (m: string | null | undefined): string => MOTIVOS.find((x) => x.valor === m)?.texto ?? ''

/** «Otro» exige nota (la base de datos también lo exige). Devuelve el fallo o null. */
export function faltaEnPosponer(motivo: MotivoAplazamiento | '', notas: string): string | null {
  if (!motivo) return 'Elige el motivo.'
  if (motivo === 'OTRO' && !notas.trim()) return 'Con «Otro motivo» hay que escribir una nota.'
  return null
}

/** Línea para mostrar el aplazamiento: «Pospuesta: Centro cerrado · nota». */
export function lineaAplazamiento(p: { aplazada_motivo?: string | null; aplazada_notas?: string | null }): string | null {
  if (!p.aplazada_motivo) return null
  return `Pospuesta: ${textoMotivo(p.aplazada_motivo)}${p.aplazada_notas ? ` · ${p.aplazada_notas}` : ''}`
}

/** Solo la ausencia de las columnas de #235 indica la versión anterior; no oculta otros errores. */
export function faltanColumnasPosponer(error: { code?: string; message: string } | null): boolean {
  return error?.code === '42703' && /\baplazada_(motivo|notas)\b/.test(error.message)
}
