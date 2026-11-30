// Fechas en hora de España. Única copia: lib/salidas.ts la reexporta (y lib/ruta.ts del #28 la usará
// al ponerse al día sobre main).

/** Hoy en España (AAAA-MM-DD), aunque el equipo esté en otra zona horaria. */
export function hoyEnEspana(ahora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora)
}

/** Suma días a una fecha AAAA-MM-DD (sin horas: no le afecta el cambio de hora). */
export function sumarDias(fecha: string, dias: number): string {
  const [a, m, d] = fecha.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10)
}
