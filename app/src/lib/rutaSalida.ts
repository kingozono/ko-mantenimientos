// Ruta de una salida con Google (#47), en la pantalla de la oficina.
// Se piden a la función del servidor `ruta-optimizar` (supabase.functions.invoke) SOLO direcciones e
// identificadores de parada; las reglas (qué es una dirección válida, máximo de paradas) son las de
// lib/rutaGoogle.ts, las mismas que aplica el servidor. Una ruta sin Google nunca se presenta como
// resultado de Google: se muestra el orden de la salida, el motivo y el enlace a Maps.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Accion } from './salidas'
import { lineaDireccion } from './ruta'
import { MAX_INTERMEDIOS_ENLACE, MAX_PARADAS, enlacesMaps, motivoDireccionNoValida } from './rutaGoogle'

export { MAX_PARADAS }

export type ParadaRutaSalida = {
  id: number
  orden: number
  plan_id: string
  /** Trabajo enlazado: para saber si su pedido ya está hecho (30/12). */
  trabajo_id: number | null
  cancelada_en?: string | null
  accion: Accion
  cita_hora: string | null
  confirmacion: string
  centro_id: number | null
  etiqueta: string
  direccion: string
}

export type SalidaRuta = { id: number; fecha: string; estado: string; paradas: ParadaRutaSalida[] }

type FilaParada = {
  id: number; orden: number; plan_id: string; trabajo_id?: number | null; cancelada_en?: string | null; accion: Accion; cita_hora: string | null; confirmacion: string
  planes: { centros: { id: number; nombre: string | null; direccion: string | null; codigo_postal: string | null
    poblacion: string | null; provincia: string | null; clientes: { nombre: string | null } | null } | null } | null
}
type Correccion = { centro_id: number; campo: string; valor: string }

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T | null {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

/** La salida y sus paradas, con la dirección que se usa (corrección vigente si la hay; si no, la del centro). */
export async function cargarSalidaRuta(cliente: SupabaseClient, salidaId: number): Promise<SalidaRuta | null> {
  const s = comprobar(await cliente.from('salidas').select('id, fecha, estado').eq('id', salidaId).maybeSingle()) as
    Omit<SalidaRuta, 'paradas'> | null
  if (!s) return null
  const filas = (comprobar(await cliente.from('paradas')
    .select('id, orden, plan_id, trabajo_id, cancelada_en, accion, cita_hora, confirmacion, ' +
      'planes(centros(id, nombre, direccion, codigo_postal, poblacion, provincia, clientes(nombre)))')
    .eq('salida_id', salidaId).order('orden')) ?? []) as unknown as FilaParada[]
  const centros = [...new Set(filas.map((f) => f.planes?.centros?.id).filter((x): x is number => x != null))]
  const correcciones = centros.length
    ? ((comprobar(await cliente.from('correcciones_centro').select('centro_id, campo, valor')
        .in('centro_id', centros).eq('estado', 'VIGENTE')) ?? []) as Correccion[])
    : []
  const valor = (c: NonNullable<NonNullable<FilaParada['planes']>['centros']> | undefined,
    campo: 'direccion' | 'codigo_postal' | 'poblacion' | 'provincia') =>
    correcciones.find((x) => x.centro_id === c?.id && x.campo === campo)?.valor ?? c?.[campo] ?? null
  return {
    ...s,
    paradas: filas.sort((a, b) => a.orden - b.orden).map((f) => {
      const c = f.planes?.centros ?? undefined
      return {
        id: f.id, orden: f.orden, plan_id: f.plan_id, trabajo_id: f.trabajo_id ?? null, cancelada_en: f.cancelada_en ?? null, accion: f.accion, cita_hora: f.cita_hora?.slice(0, 5) ?? null,
        confirmacion: f.confirmacion, centro_id: c?.id ?? null,
        etiqueta: [c?.clientes?.nombre, c?.nombre].filter(Boolean).join(' · '),
        direccion: lineaDireccion({ direccion: valor(c, 'direccion'), codigo_postal: valor(c, 'codigo_postal'),
          poblacion: valor(c, 'poblacion'), provincia: valor(c, 'provincia') }),
      }
    }),
  }
}

/** Paradas que entran en la ruta: todas menos las aplazadas (ese día no se va). */
export const paradasDeRuta = (s: SalidaRuta) => s.paradas.filter((p) => p.confirmacion !== 'APLAZADA')

export type Problema = { tipo: 'demasiadas'; total: number } | { tipo: 'sin_paradas' }
  | { tipo: 'direccion'; parada: ParadaRutaSalida; numero: number; motivo: string }

/** Lo que impide pedir la ruta, antes de llamar al servidor (mismas reglas que él). */
export function problemas(paradas: ParadaRutaSalida[]): Problema[] {
  if (paradas.length === 0) return [{ tipo: 'sin_paradas' }]
  if (paradas.length > MAX_PARADAS) return [{ tipo: 'demasiadas', total: paradas.length }]
  return paradas.flatMap((p, i) => {
    const motivo = motivoDireccionNoValida(p.direccion)
    return motivo ? [{ tipo: 'direccion' as const, parada: p, numero: i + 1, motivo }] : []
  })
}

/** Un tramo de Google Maps: como mucho 3 paradas intermedias (límite de Maps en el móvil). */
export type Tramo = { enlace: string; desde: string; hasta: string }

export type Resultado =
  | { origen: 'GOOGLE'; orden: ParadaRutaSalida[]; duracion_segundos: number | null; distancia_metros: number | null; tramos: Tramo[]
      avisos: AvisoRuta[]; nota: string | null }
  | { origen: 'SIN_GOOGLE'; motivo: string; orden: ParadaRutaSalida[]; tramos: Tramo[] }
  | { error: string }

/** Aviso de Google sobre una dirección, ya con el nombre que se enseña. */
export type AvisoRuta = { donde: string; motivo: string }

/** Avisos del servidor con nombre legible; se descarta lo que no cuadre con lo enviado. */
export function avisosDeRuta(avisos: unknown, paradas: ParadaRutaSalida[]): AvisoRuta[] {
  if (!Array.isArray(avisos)) return []
  const porId = new Map(paradas.map((p) => [String(p.id), p]))
  const res: AvisoRuta[] = []
  for (const a of avisos as Array<{ id?: unknown; motivo?: unknown }>) {
    if (!a || typeof a.id !== 'string' || typeof a.motivo !== 'string' || !a.motivo.trim()) continue
    const p = porId.get(a.id)
    const donde = a.id === 'origen' ? 'Salida' : a.id === 'destino' ? 'Vuelta' : p ? `${p.etiqueta || p.plan_id} (${p.plan_id})` : null
    if (donde) res.push({ donde, motivo: a.motivo.slice(0, 300) })
  }
  return res
}

/** Solo se enlaza a Google Maps (nunca a otra dirección que pudiera venir en la respuesta). */
const esEnlaceMaps = (u: unknown): u is string => typeof u === 'string' && u.startsWith('https://www.google.com/maps/')

/**
 * Tramos de Maps con lo que se dice en cada botón. Los puntos son salida, paradas en orden y vuelta;
 * cada tramo empieza donde acabó el anterior (como hace el servidor con `enlacesMaps`). Si el servidor
 * no manda enlaces válidos, se calculan aquí con la misma regla.
 */
export function tramosMaps(enlaces: unknown, n: number, calcular: () => string[]): Tramo[] {
  const lista = Array.isArray(enlaces) && enlaces.length > 0 && enlaces.every(esEnlaceMaps) ? enlaces : calcular()
  const salto = MAX_INTERMEDIOS_ENLACE + 1
  const nombre = (i: number) => (i === 0 ? 'salida' : i === n + 1 ? 'vuelta' : `parada ${i}`)
  const cuadra = lista.length === Math.ceil((n + 1) / salto)
  return lista.map((enlace, k) => ({
    enlace,
    desde: cuadra ? nombre(k * salto) : '',
    hasta: cuadra ? nombre(Math.min((k + 1) * salto, n + 1)) : '',
  }))
}

/** Mensaje del servidor tal cual (FunctionsHttpError trae la respuesta en `context`). */
async function mensajeDe(error: unknown): Promise<string> {
  const e = error as { name?: string; message?: string; context?: { json?: () => Promise<unknown>; status?: number } }
  if (e?.context && typeof e.context.json === 'function') {
    try {
      const cuerpo = await e.context.json() as { error?: string } | null
      if (cuerpo?.error) return cuerpo.error
    } catch { /* sin cuerpo JSON */ }
    if (e.context.status) return `El servidor respondió ${e.context.status}`
  }
  if (e?.name === 'FunctionsFetchError') return 'No se ha podido contactar con el servidor (¿sin conexión?)'
  return e?.message || 'Error desconocido'
}

/** Pide el orden al servidor. Solo van direcciones e identificadores de parada. */
export async function pedirRuta(cliente: SupabaseClient, origen: string, destino: string | null,
  paradas: ParadaRutaSalida[]): Promise<Resultado> {
  const body = {
    origen: origen.trim(),
    ...(destino?.trim() ? { destino: destino.trim() } : {}),
    paradas: paradas.map((p) => ({ id: String(p.id), direccion: p.direccion })),
  }
  let r: { data: unknown; error: unknown }
  try {
    r = await cliente.functions.invoke('ruta-optimizar', { body })
  } catch (e) {
    return { error: await mensajeDe(e) }
  }
  if (r.error) return { error: await mensajeDe(r.error) }
  const d = r.data as { origen?: string; orden?: unknown; motivo?: string
    duracion_segundos?: number | null; distancia_metros?: number | null } | null
  // El orden tiene que ser exactamente las paradas enviadas; si no, no se da por bueno.
  const porId = new Map(paradas.map((p) => [String(p.id), p]))
  const ids = Array.isArray(d?.orden) ? (d.orden as unknown[]).map(String) : []
  const orden = ids.map((id) => porId.get(id)).filter((p): p is ParadaRutaSalida => p != null)
  if (orden.length !== paradas.length || new Set(ids).size !== ids.length) return { error: 'La respuesta del servidor no trae el orden de todas las paradas.' }
  const peticion = { origen: body.origen, destino: body.destino, paradas: body.paradas }
  const tramos = tramosMaps((d as { enlaces_maps?: unknown } | null)?.enlaces_maps, orden.length,
    () => enlacesMaps(peticion, orden.map((p) => String(p.id))))
  if (d?.origen === 'GOOGLE') {
    const extra = d as { avisos?: unknown; nota?: unknown }
    return { origen: 'GOOGLE', orden, duracion_segundos: d.duracion_segundos ?? null, distancia_metros: d.distancia_metros ?? null, tramos,
      avisos: avisosDeRuta(extra.avisos, paradas), nota: typeof extra.nota === 'string' && extra.nota.trim() ? extra.nota.slice(0, 300) : null }
  }
  if (d?.origen === 'SIN_GOOGLE') {
    return { origen: 'SIN_GOOGLE', motivo: d.motivo || 'Sin Google: orden manual', orden, tramos }
  }
  return { error: 'Respuesta del servidor no reconocida.' }
}

/** «1 h 25 min», «40 min». */
export function textoDuracion(seg: number | null): string | null {
  if (seg == null || !Number.isFinite(seg)) return null
  const min = Math.round(seg / 60)
  const h = Math.floor(min / 60)
  return h ? `${h} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`
}

/** «63,2 km». */
export function textoDistancia(m: number | null): string | null {
  if (m == null || !Number.isFinite(m)) return null
  return `${(m / 1000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} km`
}

// Dirección de salida (el taller): se recuerda en este dispositivo, no se guarda en la base de datos.
const CLAVE_ORIGEN = 'ko-mto-ruta-origen'
export function origenGuardado(): string {
  try { return localStorage.getItem(CLAVE_ORIGEN) ?? '' } catch { return '' }
}
export function guardarOrigen(o: string) {
  try { localStorage.setItem(CLAVE_ORIGEN, o.trim()) } catch { /* nada */ }
}
