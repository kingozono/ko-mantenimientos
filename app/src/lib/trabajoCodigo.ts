// Código visible de un trabajo y pequeñas piezas de lectura de la lista «Trabajos abiertos». [C-PC]
// El código se deriva del identificador interno del trabajo (`trabajos.id`, único en toda la tabla y para siempre,
// sea del tipo que sea). No es una columna nueva: si algún día se quiere un código propio (por año o por tipo),
// es un cambio de esquema que decide administración; aquí basta cambiar `codigoTrabajo`. Sin datos reales.
import type { TrabajoAbierto } from './paneles'

/** «T-00009»: la letra no depende del tipo de trabajo, así que sirve igual para mantenimientos, reparaciones y lo que venga. */
export function codigoTrabajo(id: number): string {
  return `T-${String(id).padStart(5, '0')}`
}

/** ¿El texto buscado es un código de trabajo escrito a mano («T-9», «t00009», «T-00009»)? Devuelve su número. */
export function idDeCodigo(texto: string): number | null {
  const m = /^t-?(\d+)$/i.exec(texto.trim())
  return m ? Number(m[1]) : null
}

/** Búsqueda de la lista: código, plan, cliente, centro o técnico. «T-9» encuentra el trabajo 9 y solo ese. */
export function coincideBusqueda(t: Pick<TrabajoAbierto, 'id' | 'plan_id' | 'cliente' | 'centro' | 'tecnico'>, texto: string): boolean {
  const q = texto.trim().toLowerCase()
  if (!q) return true
  const id = idDeCodigo(q)
  if (id !== null) return t.id === id
  return [codigoTrabajo(t.id), t.plan_id, t.cliente, t.centro, t.tecnico ?? ''].some((s) => (s ?? '').toLowerCase().includes(q))
}

const dia = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)

/** «hoy», «ayer», «hace 4 días»: días naturales de España entre la apertura y ahora. */
export function antiguedad(abiertoEn: string, ahora: Date = new Date()): string {
  const a = Date.parse(`${dia(new Date(abiertoEn))}T00:00:00Z`), b = Date.parse(`${dia(ahora)}T00:00:00Z`)
  const n = Math.max(0, Math.round((b - a) / 86_400_000))
  return n === 0 ? 'hoy' : n === 1 ? 'ayer' : `hace ${n} días`
}

export type Avance =
  | { tipo: 'sin_cantidad' }
  | { tipo: 'cantidad'; terminados: number; total: number; porEntregar: number; completo: boolean }

/** Cuántos van terminados de los previstos (la misma cuenta de siempre: previstos menos «por terminar»). */
export function avanceDe(t: Pick<TrabajoAbierto, 'alcance_vigente' | 'pendientes' | 'pendientes_entrega'>): Avance {
  if (t.alcance_vigente == null) return { tipo: 'sin_cantidad' }
  const pendientes = t.pendientes ?? t.alcance_vigente
  const terminados = Math.min(t.alcance_vigente, Math.max(0, t.alcance_vigente - pendientes))
  return { tipo: 'cantidad', terminados, total: t.alcance_vigente, porEntregar: t.pendientes_entrega ?? 0, completo: t.pendientes === 0 }
}
