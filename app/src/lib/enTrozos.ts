// Lecturas por lista de identificadores (AUD-11, #560). Una lista larga no cabe en la dirección de la consulta y la API devuelve como mucho
// 1.000 filas: se pide en trozos y se juntan. Si un trozo falla, falla la lectura entera: nunca se enseña una lista a medias.
// Para tablas con una fila por identificador. Si puede haber muchas por cada uno, usar `paginadaEn` (lib/salidaCandidatos.ts).
export const TROZO = 150

export async function enTrozos<T, V>(valores: V[], leer: (trozo: V[]) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<T[]> {
  const trozos: V[][] = []
  for (let i = 0; i < valores.length; i += TROZO) trozos.push(valores.slice(i, i + TROZO))
  const partes = await Promise.all(trozos.map(async (t) => {
    const r = await leer(t)
    if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code })
    return (Array.isArray(r.data) ? r.data : []) as T[]
  }))
  return partes.flat()
}
