// Check del técnico al terminar un equipo (administración, 24/12/2026): cada modelo tiene el suyo, lo pone administración en su ficha, y el
// técnico lo contesta al pulsar «Terminado». Va DENTRO de la anotación `trabajo_equipo_terminar` de la cola: o entran el equipo terminado y
// su check, o ninguno de los dos. Sin la migración 20261224150000 aplicada, las lecturas devuelven null y todo sigue como antes.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'
import { faltaEnLaBase as faltaObjeto, TEXTO_CAUSA, TEXTO_TRANSPORTE, type Causa, type TransportePor } from './coberturas'
import type { Anotacion } from './cola/tipos'

/** Sin la migración, una lectura con las líneas dentro también puede fallar porque no existe la relación (PGRST200). */
const faltaEnLaBase = (e: { code?: string; message?: string }) => faltaObjeto(e) || e.code === 'PGRST200'

export type Clase = 'PIEZA' | 'TAREA'
/** Por qué un equipo no tiene check. Los tres últimos los pone la vista de la oficina; NO_APLICA, la lectura del técnico (otro tipo de trabajo). */
export type SinCheck = 'BLOQUE' | 'SIN_IDENTIFICAR' | 'SIN_MODELO' | 'MODELO_SIN_CHECK' | 'SIN_LEER' | 'APP_ANTERIOR' | 'INTERCAMBIO' | 'ANTERIOR' | 'NO_APLICA'
export const TEXTO_SIN_CHECK: Record<SinCheck, string> = {
  BLOQUE: 'Se terminaron varios a la vez, sin identificar',
  SIN_IDENTIFICAR: 'El equipo no estaba identificado',
  SIN_MODELO: 'El equipo no tiene modelo',
  MODELO_SIN_CHECK: 'Su modelo no tenía check',
  SIN_LEER: 'El técnico estaba sin conexión y no tenía el check en el móvil',
  APP_ANTERIOR: 'Se envió desde una app sin actualizar',
  INTERCAMBIO: 'Se cambió por otro equipo en la visita',
  ANTERIOR: 'Se terminó antes de que hubiera check',
  NO_APLICA: 'En este tipo de trabajo no hay check',
}

// ----------------------------------------------------------------------------- lo que contesta el técnico

export type Anotada = { cantidad: number; causa: Causa; transporte_por: TransportePor | null }
export type LineaCheck = {
  linea_id: number; articulo_id: number; clase: Clase; descripcion: string; obligatorio: boolean
  habitual: number
  /** La pieza, si ya está anotada en el equipo (por ejemplo, con «Piezas cambiadas»). */
  anotada?: Anotada | null
}
export type RespuestaAnterior = { articulo_id: number; respuesta: 'SI' | 'NO'; cantidad: number | null; causa: Causa | null; transporte_por: TransportePor | null }
export type CheckDeEquipo = {
  trabajo_equipo_id: number; equipo_id: number | null; modelo_id: number | null; modelo: string | null
  /** null: hay que hacer el check. */
  sin_check: SinCheck | null
  check_id: number | null; version: number | null; causas: Causa[]
  lineas: LineaCheck[] | null
  /** Piezas ya anotadas en el equipo que no están en el check. */
  otras: { articulo_id: number; descripcion: string; cantidad: number }[]
  /** Lo que se contestó antes de rectificar el equipo. */
  anterior: RespuestaAnterior[] | null
}

export type Respuesta = { respuesta: 'SI' | 'NO'; cantidad: number; causa: Causa; por: TransportePor | '' }
export type Respuestas = Record<number, Respuesta | undefined>
/** Lo que viaja en la anotación. */
export type CheckEnviado = {
  check_id: number; ninguna: boolean; repetido?: true
  respuestas: { linea_id: number; respuesta: 'SI' | 'NO'; cantidad?: number; causa?: Causa; transporte_por?: TransportePor; quitar?: true }[]
}

const si = (l: LineaCheck, a?: Partial<Anotada> | null): Respuesta => ({ respuesta: 'SI', cantidad: a?.cantidad ?? l.habitual, causa: a?.causa ?? 'DESGASTE', por: a?.transporte_por ?? '' })
export const respuestaNueva = (l: LineaCheck, r: 'SI' | 'NO'): Respuesta => ({ ...si(l), respuesta: r })

/** Con qué se abre: lo ya anotado, puesto; y, si se rectificó, lo que se contestó entonces. Una pieza que ya no está anotada no se da por cambiada. */
export function respuestasIniciales(d: CheckDeEquipo): Respuestas {
  const antes = new Map((d.anterior ?? []).map((a) => [Number(a.articulo_id), a]))
  return Object.fromEntries((d.lineas ?? []).map((l) => {
    if (l.anotada) return [l.linea_id, si(l, l.anotada)]
    const a = antes.get(Number(l.articulo_id))
    return [l.linea_id, a && (l.clase === 'TAREA' || a.respuesta === 'NO') ? respuestaNueva(l, a.respuesta) : undefined]
  }))
}

/** Qué falta para poder terminar, en una frase por cosa. Vacío: está todo. */
export function queFalta(d: CheckDeEquipo, r: Respuestas, ninguna: boolean): { linea_id: number | null; texto: string }[] {
  const lineas = d.lineas ?? []
  const falta: { linea_id: number | null; texto: string }[] = lineas.filter((l) => l.obligatorio && !r[l.linea_id]).map((l) => ({ linea_id: l.linea_id, texto: `Contesta: ${l.descripcion}.` }))
  for (const l of lineas) {
    const x = r[l.linea_id]
    if (l.clase === 'PIEZA' && x?.respuesta === 'SI' && x.causa === 'TRANSPORTE' && !x.por) falta.push({ linea_id: l.linea_id, texto: `Di quién llevaba el equipo cuando se rompió: ${l.descripcion}.` })
  }
  const piezas = lineas.filter((l) => l.clase === 'PIEZA')
  if (piezas.length > 0 && !ninguna && d.otras.length === 0 && !piezas.some((l) => r[l.linea_id]?.respuesta === 'SI')) {
    falta.push({ linea_id: null, texto: 'Marca la pieza que has cambiado o «No he cambiado ninguna pieza».' })
  }
  return falta
}

export function paraEnviar(d: CheckDeEquipo, r: Respuestas, ninguna: boolean, repetido: boolean): CheckEnviado {
  return {
    check_id: d.check_id!, ninguna, ...(repetido ? { repetido: true } : {}),
    respuestas: (d.lineas ?? []).flatMap((l): CheckEnviado['respuestas'] => {
      const x = r[l.linea_id]
      if (!x) return []
      if (l.clase === 'PIEZA' && x.respuesta === 'SI') {
        return [{ linea_id: l.linea_id, respuesta: 'SI', cantidad: x.cantidad, causa: x.causa, ...(x.causa === 'TRANSPORTE' && x.por ? { transporte_por: x.por } : {}) }]
      }
      // «quitar»: la ha visto anotada y ha dicho que no. Lo que haya anotado otra persona sin que él lo viera no se quita.
      return [{ linea_id: l.linea_id, respuesta: x.respuesta, ...(l.clase === 'PIEZA' && l.anotada ? { quitar: true } : {}) }]
    }),
  }
}

/** Lo enviado para otro equipo, como respuestas de este (mismo check: las mismas líneas). */
export function deEnviado(d: CheckDeEquipo, e: CheckEnviado): { respuestas: Respuestas; ninguna: boolean } {
  const porLinea = new Map(e.respuestas.map((x) => [Number(x.linea_id), x]))
  return {
    ninguna: e.ninguna && d.otras.length === 0,
    respuestas: Object.fromEntries((d.lineas ?? []).map((l) => {
      const x = porLinea.get(Number(l.linea_id))
      return [l.linea_id, x && { respuesta: x.respuesta, cantidad: x.cantidad ?? l.habitual, causa: x.causa ?? 'DESGASTE', por: x.transporte_por ?? '' }]
    })),
  }
}

const motivoPieza = (causa?: Causa | null, por?: TransportePor | null) => (causa && causa !== 'DESGASTE' ? ` (${TEXTO_CAUSA[causa].toLowerCase()}${por ? `; lo llevaba: ${TEXTO_TRANSPORTE[por]}` : ''})` : '')
/** «Cambiada × 2 (caída o golpe)», «No cambiada», «Hecha», «No hecha», «Sin contestar». */
export function textoRespuesta(clase: Clase, x: { respuesta?: 'SI' | 'NO' | null; cantidad?: number | null; causa?: Causa | null; transporte_por?: TransportePor | null } | undefined): string {
  if (!x?.respuesta) return 'Sin contestar'
  if (clase === 'TAREA') return x.respuesta === 'SI' ? 'Hecha' : 'No hecha'
  return x.respuesta === 'SI' ? `Cambiada × ${x.cantidad ?? 1}${motivoPieza(x.causa, x.transporte_por)}` : 'No cambiada'
}

/** Lo anotado con «Piezas cambiadas» en este móvil después de leer el check, que la lectura todavía no trae. */
export function conLaCola(d: CheckDeEquipo, anotaciones: Anotacion[], desde: number): CheckDeEquipo {
  const suyas = anotaciones.filter((a) => (a.operacion === 'trabajo_pieza_marcar' || a.operacion === 'trabajo_pieza_quitar')
    && Number(a.args.trabajo_equipo_id) === d.trabajo_equipo_id && (a.estado === 'PENDIENTE' || (a.estado === 'REGISTRADA' && a.orden >= desde))).sort((a, b) => a.orden - b.orden)
  if (!suyas.length || !d.lineas) return d
  let { lineas, otras } = d
  for (const a of suyas) {
    const id = Number(a.args.articulo_id), marca = a.operacion === 'trabajo_pieza_marcar'
    const cantidad = Number(a.args.cantidad) || 1
    if (lineas.some((l) => Number(l.articulo_id) === id)) {
      const anotada = marca ? { cantidad, causa: (a.args.causa as Causa) ?? 'DESGASTE', transporte_por: (a.args.transporte_por as TransportePor) ?? null } : null
      lineas = lineas.map((l) => (Number(l.articulo_id) === id ? { ...l, anotada } : l))
    } else {
      otras = otras.filter((o) => Number(o.articulo_id) !== id)
      // «Pieza cambiada · <descripción> · <equipo>»
      if (marca) otras = [...otras, { articulo_id: id, descripcion: a.descripcion.split(' · ')[1] ?? 'Otra pieza', cantidad }]
    }
  }
  return { ...d, lineas, otras }
}

// ----------------------------------------------------------------------------- lectura y copia en el móvil

/** El check de cada equipo. null: la base aún no tiene la función. */
export async function leerChecks(cliente: SupabaseClient, filas: number[]): Promise<CheckDeEquipo[] | null> {
  const { data, error } = await cliente.rpc('fn_trabajo_checks_opciones', { p_filas: filas })
  if (error) { if (faltaEnLaBase(error)) return null; throw new Error(error.message) }
  return Array.isArray(data) ? (data as CheckDeEquipo[]).map((d) => ({ ...d, trabajo_equipo_id: Number(d.trabajo_equipo_id), otras: d.otras ?? [] })) : null
}

const CLAVE = 'ko-mto-checks', MAXIMO = 150
export type CopiaCheck = { leido: number; check: CheckDeEquipo }
/** `disponible`: la base ya contestó alguna vez. Si no, sin conexión se termina como siempre: no se sabe si hay checks. */
type Copia = { usuarioId: string; disponible: boolean; equipos: CopiaCheck[] }
export function leerCopiaChecks(usuarioId: string): Pick<Copia, 'disponible' | 'equipos'> {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as Copia | null
    if (x && x.usuarioId === usuarioId && Array.isArray(x.equipos)) return x
  } catch { /* como si no hubiera */ }
  return { disponible: false, equipos: [] }
}
export function guardarCopiaChecks(usuarioId: string, leidos: CheckDeEquipo[], leido: number) {
  const ids = new Set(leidos.map((x) => x.trabajo_equipo_id))
  const equipos = [...leidos.map((check) => ({ leido, check })), ...leerCopiaChecks(usuarioId).equipos.filter((x) => !ids.has(x.check.trabajo_equipo_id))].slice(0, MAXIMO)
  try { localStorage.setItem(CLAVE, JSON.stringify({ usuarioId, disponible: true, equipos } satisfies Copia)) } catch { /* sin espacio: no pasa nada */ }
}
export function borrarCopiaChecks() { try { localStorage.removeItem(CLAVE) } catch { /* nada */ } }

// ----------------------------------------------------------------------------- el check de un modelo (administración)

export type ArticuloModelo = { articulo_id: number; codigo: string; descripcion: string; clase: Clase; cantidad: number }
export type LineaModelo = { articulo_id: number; clase: Clase; descripcion: string; obligatorio: boolean }
export type CheckModelo = { id: number; version: number; alta_en: string; lineas: LineaModelo[] }

export const claseDe = (esServicio: boolean | null | undefined): Clase => (esServicio ? 'TAREA' : 'PIEZA')
const LINEAS = 'lineas:modelo_check_lineas(articulo_id, clase, descripcion, orden, obligatorio)'
const ordenadas = (l: (LineaModelo & { orden: number })[]) => [...l].sort((a, b) => a.orden - b.orden).map(({ articulo_id, clase, descripcion, obligatorio }) => ({ articulo_id, clase, descripcion, obligatorio }))

/** undefined: la base aún no los tiene. null: el modelo no tiene check. */
export async function leerCheckModelo(cliente: SupabaseClient, modeloId: number): Promise<CheckModelo | null | undefined> {
  const { data, error } = await cliente.from('modelo_checks').select(`id, version, alta_en, ${LINEAS}`).eq('modelo_id', modeloId).is('baja_en', null).limit(1)
  if (error) { if (faltaEnLaBase(error)) return undefined; throw new Error(error.message) }
  const c = (data ?? [])[0] as unknown as (Omit<CheckModelo, 'lineas'> & { lineas: (LineaModelo & { orden: number })[] }) | undefined
  return c ? { ...c, lineas: ordenadas(c.lineas) } : null
}

/** Los artículos que lleva el modelo, en su orden. */
export async function leerArticulosModelo(cliente: SupabaseClient, modeloId: number): Promise<ArticuloModelo[]> {
  const { data, error } = await cliente.from('modelo_piezas').select('articulo_id, cantidad, orden, articulo:articulos(codigo, descripcion, es_servicio)')
    .eq('modelo_id', modeloId).is('baja_en', null).order('orden')
  if (error) throw new Error(error.message)
  return ((data ?? []) as unknown as { articulo_id: number; cantidad: number; articulo: { codigo: string; descripcion: string; es_servicio: boolean | null } | null }[])
    .map((p) => ({ articulo_id: Number(p.articulo_id), cantidad: p.cantidad, codigo: p.articulo?.codigo ?? '?', descripcion: p.articulo?.descripcion ?? 'Artículo no encontrado', clase: claseDe(p.articulo?.es_servicio) }))
}

export const guardarCheckModelo = (cliente: SupabaseClient, usuarioId: string, clave: string, modeloId: number, lineas: { articulo_id: number; obligatorio: boolean }[]) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_modelo_check_guardar', { p_clave: clave, p_modelo_id: modeloId, p_lineas: lineas })
export const copiarCheckModelo = (cliente: SupabaseClient, usuarioId: string, clave: string, modeloId: number, checkId: number, anadirPiezas: boolean) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_modelo_check_copiar', { p_clave: clave, p_modelo_id: modeloId, p_check_id: checkId, p_anadir_piezas: anadirPiezas })

export type CheckDeOtro = CheckModelo & { modelo_id: number; modelo: string }
/** Los modelos que tienen check, con sus líneas. null: la base aún no los tiene. */
export async function leerModelosConCheck(cliente: SupabaseClient): Promise<CheckDeOtro[] | null> {
  const { data, error } = await cliente.from('modelo_checks').select(`id, version, alta_en, modelo_id, modelo:modelos_equipos(nombre), ${LINEAS}`).is('baja_en', null).order('modelo_id')
  if (error) { if (faltaEnLaBase(error)) return null; throw new Error(error.message) }
  return ((data ?? []) as unknown as (Omit<CheckDeOtro, 'modelo' | 'lineas'> & { modelo: { nombre: string } | null; lineas: (LineaModelo & { orden: number })[] })[])
    .map((c) => ({ ...c, modelo_id: Number(c.modelo_id), modelo: c.modelo?.nombre ?? `Modelo ${c.modelo_id}`, lineas: ordenadas(c.lineas) }))
    .sort((a, b) => a.modelo.localeCompare(b.modelo, 'es', { numeric: true }))
}

/** Qué pasaría al copiar: lo que entra, lo que ya está y lo que este modelo no lleva entre sus piezas. */
export function previaCopia(origen: LineaModelo[], actual: LineaModelo[], articulos: ArticuloModelo[]) {
  const ya = new Set(actual.map((l) => Number(l.articulo_id))), lleva = new Set(articulos.map((a) => a.articulo_id))
  const nuevas = origen.filter((l) => !ya.has(Number(l.articulo_id)))
  return { entran: nuevas.filter((l) => lleva.has(Number(l.articulo_id))), faltan: nuevas.filter((l) => !lleva.has(Number(l.articulo_id))), estan: origen.filter((l) => ya.has(Number(l.articulo_id))) }
}

// ----------------------------------------------------------------------------- lo que ve la oficina

export type LineaHecha = { descripcion: string; clase: Clase; obligatorio: boolean; respuesta: 'SI' | 'NO' | null; cantidad: number | null; causa: Causa | null; transporte_por: TransportePor | null
  aviso: 'CARGO_REVISADO' | 'SIGUE_ANOTADA' | null; quitada: boolean | null }
export type CheckHecho = {
  trabajo_check_id: number | null; trabajo_id: number; trabajo_equipo_id: number; equipo_id: number | null; modelo: string | null; numero_serie: string | null; cantidad: number
  version: number | null; sin_check: SinCheck | null; ninguna_pieza: boolean; version_anterior: boolean; otro_modelo: boolean; repetido: boolean
  hecho_por_nombre: string | null; hecho_en: string | null; registrado_en: string | null; baja_en: string | null; terminado_en: string | null
  lineas: LineaHecha[]; otras: { descripcion: string; cantidad: number; causa: Causa }[]
}
/** null: la base aún no los tiene. */
export async function leerChecksHechos(cliente: SupabaseClient, de: { trabajoId: number } | { equipoId: number }): Promise<CheckHecho[] | null> {
  const { data, error } = await cliente.from('v_trabajo_checks')
    .select('trabajo_check_id, trabajo_id, trabajo_equipo_id, equipo_id, modelo, numero_serie, cantidad, version, sin_check, ninguna_pieza, version_anterior, otro_modelo, repetido, hecho_por_nombre, hecho_en, registrado_en, baja_en, terminado_en, lineas, otras')
    .eq('trabajoId' in de ? 'trabajo_id' : 'equipo_id', 'trabajoId' in de ? de.trabajoId : de.equipoId)
    .order('trabajo_equipo_id', { ascending: 'trabajoId' in de }).order('trabajo_check_id', { ascending: false }).limit(300)
  if (error) { if (faltaEnLaBase(error)) return null; throw new Error(error.message) }
  return (data ?? []) as unknown as CheckHecho[]
}
