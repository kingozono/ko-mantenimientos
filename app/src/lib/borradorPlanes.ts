// Planes SAT · borrador de cambios de fecha (decisión de administración del 23/12/2026). Los cambios se apuntan en un
// borrador guardado en la base y no mueven NINGÚN plan hasta que administración lo autoriza. La regla vive en la base
// (migración 20261223190000: v_planes_borradores, v_planes_borradores_filas y fn_planes_borrador_*): aquí se lee, se
// llama y se explica. Si la base aún no tiene esa parte, `leerBorradores` devuelve undefined y las pantallas no ofrecen el
// borrador. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { construirAgenda, type FilaAgenda } from './agendaPlanes'
import { rpcComoUsuario } from './cola/envio'
import { ESTADOS_POR_RESOLVER, fechaCorta, todas, type Fila } from './vencimientos'
import { codigoTrabajo } from './trabajoCodigo'

export type EstadoBorrador = 'BORRADOR' | 'AUTORIZADO' | 'DESHECHO' | 'DESCARTADO'
export const TEXTO_ESTADO: Record<EstadoBorrador, string> = { BORRADOR: 'Borrador', AUTORIZADO: 'Autorizado', DESHECHO: 'Deshecho', DESCARTADO: 'Descartado' }

export type Borrador = {
  id: number; nombre: string; estado: EstadoBorrador
  creado_por: string | null; creado_por_nombre: string | null; creado_en: string
  autorizado_por_nombre: string | null; autorizado_en: string | null
  deshecho_por_nombre: string | null; deshecho_en: string | null
  descartado_por_nombre: string | null; descartado_en: string | null
  planes: number; marcados: number; movidos: number; devueltos: number; no_devueltos: number
  primera_fecha: string | null; ultima_fecha: string | null
}

export type Cambio = 'FECHA' | 'VENCIMIENTO' | 'SITUACION' | 'BAJA'
export type FilaBorrador = {
  id: number; borrador_id: number; borrador_estado: EstadoBorrador; plan_id: string
  cliente: string; centro_id: number; centro: string | null; poblacion: string | null
  zona_codigo: string | null; zona_nombre: string | null; zona_estado: string | null
  vencimiento: string | null; margen_dias: number | null; plan_estado: string
  fecha_anterior: string | null; fecha_partida: string | null; fecha_propuesta: string; fecha_actual: string | null
  desplazamiento: number | null
  origen: 'MANUAL' | 'PROPUESTA'; motivo: string | null; marcada: boolean
  resultado: 'MOVIDA' | 'NO_AUTORIZADA' | 'DEVUELTA' | 'NO_DEVUELTA' | null; resultado_motivo: string | null
  fuera_de_margen: boolean; pasa_del_vencimiento: boolean; trabajos_abiertos: number[]
  salidas: { salida_id: number; fecha: string; estado: string; confirmacion: string }[]; visita_confirmada: boolean
  sin_zona: boolean; zona_por_confirmar: boolean; periodicidad_sin_confirmar: boolean; otros_borradores: string[]
  cambios: Cambio[]; fecha_pasada: boolean; no_se_devuelve: 'FECHA' | 'RESULTADO' | 'BAJA' | null
}

/** Un plan que se añade: `antes` es la fecha programada que se está viendo (la base comprueba que siga siendo esa). */
export type FilaNueva = { plan_id: string; antes: string | null; fecha: string; origen?: 'MANUAL' | 'PROPUESTA'; motivo?: string }

/** La base todavía no tiene el borrador (migración sin aplicar). */
export const faltaBorrador = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || /Could not find the table|relation .* does not exist/i.test(e.message ?? ''))

export const TEXTO_SIN_BORRADOR = 'El borrador de fechas todavía no está activado en la base de datos: hasta entonces no se ofrece y todo sigue como hasta ahora.'

/** Todos los borradores, el más reciente primero; undefined si la base aún no los tiene. Un fallo de lectura se lanza. */
export async function leerBorradores(cliente: SupabaseClient): Promise<Borrador[] | undefined> {
  const { data, error } = await cliente.from('v_planes_borradores').select('*').order('id', { ascending: false }).limit(500)
  if (error) { if (faltaBorrador(error)) return undefined; throw new Error(error.message) }
  return (data ?? []) as Borrador[]
}

/** Los planes de un borrador, por fecha propuesta. */
export async function leerFilas(cliente: SupabaseClient, borradorId: number): Promise<FilaBorrador[]> {
  const filas: FilaBorrador[] = []
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await cliente.from('v_planes_borradores_filas').select('*').eq('borrador_id', borradorId)
      .order('fecha_propuesta').order('plan_id').range(desde, desde + 999)
    if (error) throw new Error(error.message)
    filas.push(...((data ?? []) as FilaBorrador[]))
    if (!data || data.length < 1000) return filas
  }
}

export type EnBorrador = { borrador_id: number; fecha_propuesta: string }
/** Qué planes están ya en un borrador abierto (para decirlo en la agenda y no proponerlos otra vez). */
export async function leerEnBorrador(cliente: SupabaseClient, abiertos: number[]): Promise<Map<string, EnBorrador>> {
  if (abiertos.length === 0) return new Map()
  const filas = await todas<EnBorrador & { plan_id: string; quitada_en: string | null }>(cliente, 'planes_borradores_filas',
    'plan_id, borrador_id, fecha_propuesta, quitada_en', 'id')
  return new Map(filas.filter((f) => f.quitada_en == null && abiertos.includes(f.borrador_id)).map((f) => [f.plan_id, f]))
}

// ------------------------------------------------------------------ Operaciones (la base comprueba el rol)
type Quien = { cliente: SupabaseClient; usuarioId: string }
export const crearBorrador = (q: Quien, clave: string, nombre: string) =>
  rpcComoUsuario(q.cliente, q.usuarioId, 'fn_planes_borrador_crear', { p_clave: clave, p_nombre: nombre.trim() })
export const anadirFilas = (q: Quien, clave: string, borradorId: number, filas: FilaNueva[]) =>
  rpcComoUsuario(q.cliente, q.usuarioId, 'fn_planes_borrador_anadir', { p_clave: clave, p_borrador_id: borradorId, p_filas: filas })
export const cambiarFilas = (q: Quien, clave: string, borradorId: number, planes: string[], cambios: { fecha?: string; marcada?: boolean; revisada?: true }) =>
  rpcComoUsuario(q.cliente, q.usuarioId, 'fn_planes_borrador_filas_cambiar', { p_clave: clave, p_borrador_id: borradorId, p_planes: planes, p_cambios: cambios })
export const quitarFilas = (q: Quien, clave: string, borradorId: number, planes: string[]) =>
  rpcComoUsuario(q.cliente, q.usuarioId, 'fn_planes_borrador_filas_quitar', { p_clave: clave, p_borrador_id: borradorId, p_planes: planes })
export const descartarBorrador = (q: Quien, clave: string, borradorId: number) =>
  rpcComoUsuario(q.cliente, q.usuarioId, 'fn_planes_borrador_descartar', { p_clave: clave, p_borrador_id: borradorId })
/** Se manda lo que administración tiene delante: si el borrador ya no es ese, la base no mueve nada. */
export const autorizarBorrador = (q: Quien, clave: string, borradorId: number, filas: FilaBorrador[]) =>
  rpcComoUsuario(q.cliente, q.usuarioId, 'fn_planes_borrador_autorizar', { p_clave: clave, p_borrador_id: borradorId, p_filas: vistas(filas) })
export const deshacerBorrador = (q: Quien, clave: string, borradorId: number) =>
  rpcComoUsuario(q.cliente, q.usuarioId, 'fn_planes_borrador_deshacer', { p_clave: clave, p_borrador_id: borradorId })
export const vistas = (filas: FilaBorrador[]) => filas.map((f) => ({ plan_id: f.plan_id, antes: f.fecha_anterior, fecha: f.fecha_propuesta }))

// ------------------------------------------------------------------ Textos
export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** «12 días antes», «el mismo día», «30 días después»; sin fecha de partida, «sin fecha antes». */
export function textoDesplazamiento(dias: number | null): string {
  if (dias == null) return 'sin fecha antes'
  if (dias === 0) return 'el mismo día'
  return `${plural(Math.abs(dias), 'día', 'días')} ${dias > 0 ? 'después' : 'antes'}`
}

export type AvisoFila = { clave: string; tono: 'error' | 'aviso' | 'neutra'; texto: string; detalle: string }

/** Lo que conviene mirar antes de autorizar. No lo impide: administración decide. */
export function avisosFila(f: FilaBorrador): AvisoFila[] {
  const a: AvisoFila[] = []
  if (f.visita_confirmada) a.push({ clave: 'confirmada', tono: 'error', texto: 'Visita confirmada: llamar al cliente', detalle: 'El cliente ya tiene confirmada la visita: hay que volver a llamarle.' })
  if (f.fuera_de_margen) a.push({ clave: 'margen', tono: 'error', texto: 'Fuera del margen', detalle: `A más de ${f.margen_dias} días del vencimiento: el ciclo puede quedar por decidir.` })
  if (f.pasa_del_vencimiento) a.push({ clave: 'vencimiento', tono: 'aviso', texto: 'Pasa del vencimiento', detalle: 'La visita queda después de la fecha en que vence el plan.' })
  if (f.salidas.length > 0) a.push({ clave: 'salida', tono: 'aviso', texto: `En la salida del ${f.salidas.map((s) => fechaCorta(s.fecha)).join(', ')}`, detalle: 'Mover la fecha no lo saca de la salida: cámbialo también allí.' })
  if (f.trabajos_abiertos.length > 0) a.push({ clave: 'trabajo', tono: 'aviso', texto: `Trabajo abierto ${f.trabajos_abiertos.map(codigoTrabajo).join(', ')}`, detalle: 'Mover la fecha no cambia el trabajo.' })
  if (f.sin_zona) a.push({ clave: 'sin-zona', tono: 'aviso', texto: 'Sin zona', detalle: 'El centro no tiene zona de reparto.' })
  if (f.zona_por_confirmar) a.push({ clave: 'zona', tono: 'aviso', texto: 'Zona sin confirmar', detalle: 'La zona del centro es una propuesta: confírmala en Datos.' })
  if (f.periodicidad_sin_confirmar) a.push({ clave: 'periodicidad', tono: 'neutra', texto: 'Periodicidad sin confirmar', detalle: 'El vencimiento puede cambiar cuando se confirme cada cuánto se hace.' })
  if (f.otros_borradores.length > 0) a.push({ clave: 'otro', tono: 'neutra', texto: `También en «${f.otros_borradores.join('», «')}»`, detalle: 'Al autorizar uno, en el otro saldrá como cambiado.' })
  return a
}

/** Lo que SÍ impide autorizar la fila, en una frase; null si nada. */
export function textoCambio(f: FilaBorrador): string | null {
  if (f.cambios.includes('BAJA')) return 'El plan está de baja'
  if (f.cambios.includes('FECHA')) return `Ha cambiado: ahora tiene ${f.fecha_actual ? `fecha ${fechaCorta(f.fecha_actual)}` : 'la fecha quitada'}`
  if (f.cambios.includes('VENCIMIENTO')) return `Ha cambiado: ahora vence el ${fechaCorta(f.vencimiento)}`
  if (f.cambios.includes('SITUACION')) return 'Ha cambiado la situación del plan'
  return f.fecha_pasada ? 'La fecha propuesta ya ha pasado' : null
}

export const TEXTO_NO_DEVUELVE: Record<string, string> = {
  FECHA: 'alguien cambió su fecha después', RESULTADO: 'ya tiene un resultado registrado después', BAJA: 'el plan está de baja',
}

// ------------------------------------------------------------------ Antes y después, por meses
/** Fecha con la que el plan sale hoy en la agenda (la misma regla que `construirAgenda`). */
export function fechaActual(f: Pick<Fila, 'fecha_visita' | 'estado' | 'vencimiento'>, hoy: string): string | null {
  const p = f.fecha_visita ?? null
  return p != null && (p >= hoy || ESTADOS_POR_RESOLVER.includes(f.estado)) ? p : f.vencimiento
}

export type CambioMes = { mes: string; antes: number; despues: number; llegan: number; salen: number }

/**
 * Visitas de toda la cartera en cada mes que toca el borrador, antes y después de mover las filas dadas. Es la misma
 * cuenta que la agenda (vista Meses, sin filtros), para que los números coincidan.
 */
export function antesYDespues(filas: Fila[], cambios: Pick<FilaBorrador, 'plan_id' | 'fecha_propuesta' | 'fecha_partida'>[], hoy: string): CambioMes[] {
  const nueva = new Map(cambios.map((c) => [c.plan_id, c.fecha_propuesta]))
  const llegan = new Map<string, number>(), salen = new Map<string, number>()
  const sumar = (m: Map<string, number>, fecha: string | null) => { if (fecha && fecha >= hoy) m.set(fecha.slice(0, 7), (m.get(fecha.slice(0, 7)) ?? 0) + 1) }
  for (const c of cambios) {
    if (c.fecha_partida?.slice(0, 7) === c.fecha_propuesta.slice(0, 7)) continue
    sumar(salen, c.fecha_partida); sumar(llegan, c.fecha_propuesta)
  }
  const meses = [...new Set([...cambios.map((c) => c.fecha_propuesta.slice(0, 7)), ...salen.keys()])].sort()
  const agendas = (conCambios: boolean) => {
    const datos: FilaAgenda[] = filas.map((f) => ({ ...f, cantidad_prevista: null,
      fecha_programada: (conCambios ? nueva.get(f.plan_id) : undefined) ?? f.fecha_visita ?? null }))
    return new Map([...new Set(meses.map((m) => Number(m.slice(0, 4))))].map((a) => [a, construirAgenda(datos, a, hoy)]))
  }
  const antes = agendas(false), despues = agendas(true)
  const cuantas = (a: typeof antes, mes: string) => a.get(Number(mes.slice(0, 4)))!.meses[Number(mes.slice(5, 7)) - 1].length
  return meses.map((mes) => ({ mes, antes: cuantas(antes, mes), despues: cuantas(despues, mes), llegan: llegan.get(mes) ?? 0, salen: salen.get(mes) ?? 0 }))
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
/** «enero de 2027» a partir de 'aaaa-mm'. */
export const nombreMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`
/** Los `n` meses desde el de `hoy`, como 'aaaa-mm'. */
export const mesesDesde = (hoy: string, n: number) => Array.from({ length: n }, (_, i) => {
  const t = Number(hoy.slice(0, 4)) * 12 + Number(hoy.slice(5, 7)) - 1 + i
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
})
