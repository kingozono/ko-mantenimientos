// Configuración y mediciones de los equipos (#153). Contrato de la base de datos (#181):
//   · equipos_configuraciones: consigna + unidad, modo y tiempos (minutos). Sin intervención = la
//     referencia (solo administración); con intervención (`trabajo_equipo_id`) = un cambio que anota
//     el técnico en su trabajo abierto. La referencia vigente es la última sin intervención.
//   · equipos_mediciones: magnitud con su unidad fija, valor ≥ 0, fase ANTES/DESPUES, punto,
//     instrumento y fecha, siempre en una intervención.
// Se escriben con INSERT directo (columnas concedidas) y un id uuid del cliente: repetir el envío con
// el mismo id choca con la clave primaria y no duplica. Necesitan conexión (no van por la cola).
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'

export const MAGNITUDES = [
  { valor: 'OZONO_AIRE', texto: 'Ozono en aire', unidad: 'ppm' },
  { valor: 'OZONO_AGUA', texto: 'Ozono en agua', unidad: 'mg/L' },
  { valor: 'CAUDAL_AGUA', texto: 'Caudal de agua', unidad: 'L/min' },
  { valor: 'CAUDAL_GAS', texto: 'Caudal de gas', unidad: 'L/min' },
  { valor: 'PRESION', texto: 'Presión', unidad: 'bar' },
] as const
export type Magnitud = (typeof MAGNITUDES)[number]['valor']
export const magnitud = (v: string) => MAGNITUDES.find((m) => m.valor === v)

export type Configuracion = {
  id: string; equipo_id: number; trabajo_equipo_id: number | null
  consigna: number | null; unidad_consigna: string | null; modo: string | null; tiempos_minutos: number[] | null
  creado_en: string
}
export type Medicion = {
  id: string; equipo_id: number; trabajo_equipo_id: number; magnitud: Magnitud; valor: number; unidad: string
  fase: 'ANTES' | 'DESPUES'; punto: string; instrumento: string; medido_en: string
}

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}
const yaExiste = (e: { message?: string; code?: string } | null) => !!e && (e.code === '23505' || /duplicate key/i.test(e.message ?? ''))

/** Configuraciones del equipo, de la más reciente a la más antigua. */
export async function leerConfiguraciones(cliente: SupabaseClient, equipoId: number): Promise<Configuracion[]> {
  return (comprobar(await cliente.from('equipos_configuraciones')
    .select('id, equipo_id, trabajo_equipo_id, consigna, unidad_consigna, modo, tiempos_minutos, creado_en')
    .eq('equipo_id', equipoId).order('creado_en', { ascending: false }).order('id', { ascending: false })) ?? []) as Configuracion[]
}
export const referenciaVigente = (c: Configuracion[]) => c.find((x) => x.trabajo_equipo_id == null)

export async function leerMediciones(cliente: SupabaseClient, trabajoEquipoId: number): Promise<Medicion[]> {
  return (comprobar(await cliente.from('equipos_mediciones')
    .select('id, equipo_id, trabajo_equipo_id, magnitud, valor, unidad, fase, punto, instrumento, medido_en')
    .eq('trabajo_equipo_id', trabajoEquipoId).order('medido_en')) ?? []) as Medicion[]
}

/** «1,5» o «1.5» → 1.5; vacío → null; texto no numérico → NaN. */
export function numero(t: string): number | null {
  const s = t.trim().replace(',', '.')
  if (!s) return null
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : Number.NaN
}

/** «10, 20, 5» → [10, 20, 5]; vacío → null; algo que no sea minutos enteros → error. */
export function tiempos(t: string): number[] | null | { error: string } {
  const partes = t.split(/[,;\s]+/).filter(Boolean)
  if (partes.length === 0) return null
  if (partes.some((p) => !/^\d+$/.test(p))) return { error: 'Los tiempos van en minutos enteros, separados por comas.' }
  return partes.map(Number)
}

export function textoConfiguracion(c: Pick<Configuracion, 'consigna' | 'unidad_consigna' | 'modo' | 'tiempos_minutos'>): string {
  return [
    c.consigna != null && `Consigna ${String(c.consigna).replace('.', ',')} ${c.unidad_consigna ?? ''}`.trim(),
    c.modo && `Modo ${c.modo}`,
    c.tiempos_minutos?.length && `Tiempos ${c.tiempos_minutos.join(', ')} min`,
  ].filter(Boolean).join(' · ')
}

export type NuevaConfiguracion = {
  id: string; equipo_id: number; trabajo_equipo_id: number | null
  consigna: number | null; unidad_consigna: string | null; modo: string | null; tiempos_minutos: number[] | null
}
export async function guardarConfiguracion(cliente: SupabaseClient, c: NuevaConfiguracion) {
  const r = await cliente.from('equipos_configuraciones').insert(c)
  if (r.error && !yaExiste(r.error)) throw new Error(r.error.message)
}

export type NuevaMedicion = Omit<Medicion, 'unidad'>
export async function guardarMedicion(cliente: SupabaseClient, m: NuevaMedicion) {
  const r = await cliente.from('equipos_mediciones').insert({ ...m, unidad: magnitud(m.magnitud)!.unidad })
  if (r.error && !yaExiste(r.error)) throw new Error(r.error.message)
}

/** Comprueba los campos de una configuración; devuelve los datos o el error. */
export function validarConfiguracion(d: { consigna: string; unidad: string; modo: string; tiempos: string }):
  { error: string } | Pick<NuevaConfiguracion, 'consigna' | 'unidad_consigna' | 'modo' | 'tiempos_minutos'> {
  const consigna = numero(d.consigna)
  if (Number.isNaN(consigna)) return { error: 'La consigna tiene que ser un número (por ejemplo 2,5).' }
  const unidad = d.unidad.trim()
  if ((consigna == null) !== (unidad === '')) return { error: 'La consigna y su unidad van juntas.' }
  if (unidad.length > 30) return { error: 'La unidad admite hasta 30 caracteres.' }
  const modo = d.modo.trim()
  if (modo.length > 80) return { error: 'El modo admite hasta 80 caracteres.' }
  const t = tiempos(d.tiempos)
  if (t && 'error' in t) return t
  if (consigna == null && !modo && !t) return { error: 'Indica al menos la consigna, el modo o los tiempos.' }
  return { consigna, unidad_consigna: unidad || null, modo: modo || null, tiempos_minutos: t }
}
