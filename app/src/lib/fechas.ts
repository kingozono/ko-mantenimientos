// Fechas en hora de España. (Las mismas funciones están en lib/ruta.ts del #28 y lib/salidas.ts del
// #26; cuando estén todos en main quedará solo este fichero.)

/** Hoy en España (AAAA-MM-DD), aunque el equipo esté en otra zona horaria. */
export function hoyEnEspana(ahora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora)
}

/** Suma días a una fecha AAAA-MM-DD (sin horas: no le afecta el cambio de hora). */
export function sumarDias(fecha: string, dias: number): string {
  const [a, m, d] = fecha.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10)
}
