// Pegatina del taller (#282, decisión de administración 10/12/2026): para equipos sin número de serie legible,
// el técnico pega una pegatina preimpresa de 5 cifras (00001…) y marca «Es la pegatina del taller». Se guarda
// como «KO-00001» para no confundirla con un número de fábrica; la base de datos exige el formato y que sea única.
// Repositorio público: sin datos.

export const PREFIJO_PEGATINA = 'KO-'

/** Número que se envía: con la casilla marcada, «KO-» + las 5 cifras; si no, lo escrito tal cual. */
export function serieAEnviar(texto: string, pegatina: boolean): { valor: string } | { error: string } {
  const t = texto.trim()
  if (!pegatina) return { valor: t }
  const cifras = t.toUpperCase().replace(/^KO-?/, '').replace(/\s/g, '')
  if (!/^\d{5}$/.test(cifras)) return { error: 'La pegatina del taller tiene 5 cifras, por ejemplo 00001.' }
  return { valor: `${PREFIJO_PEGATINA}${cifras}` }
}

export function esPegatina(serie: string | null | undefined): boolean {
  return /^KO-\d{5}$/.test(serie ?? '')
}

/** Para mostrar: «pegatina 00001» o el número de fábrica. */
export function textoSerie(serie: string | null | undefined): string {
  if (!serie) return ''
  return esPegatina(serie) ? `pegatina ${serie.slice(PREFIJO_PEGATINA.length)}` : serie
}
