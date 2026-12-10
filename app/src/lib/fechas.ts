// Fechas en hora de España. Única copia: lib/salidas.ts y lib/ruta.ts la reexportan.

/** Hoy en España (AAAA-MM-DD), aunque el equipo esté en otra zona horaria. */
export function hoyEnEspana(ahora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora)
}

/** Suma días a una fecha AAAA-MM-DD (sin horas: no le afecta el cambio de hora). */
export function sumarDias(fecha: string, dias: number): string {
  const [a, m, d] = fecha.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10)
}

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']

/** «Salida para mañana jue 11/12», «… para hoy …» o «… para el …» (#281). Sin horas: no le afecta el cambio de hora. */
export function textoFechaSalida(fecha: string, hoy: string): string {
  const [a, m, d] = fecha.split('-').map(Number)
  const dia = `${DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`
  if (fecha === hoy) return `Salida para hoy ${dia}`
  if (fecha === sumarDias(hoy, 1)) return `Salida para mañana ${dia}`
  return `Salida para el ${dia}${fecha < hoy ? ' (ya pasada)' : ''}`
}
