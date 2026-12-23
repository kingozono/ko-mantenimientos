// Paneles (#49 y #36). Solo leen las vistas de la base de datos (#131), que ya calculan todo:
//   · v_panel_oficina      una fila con las cifras clave (cada número respeta lo que el perfil ve)
//   · v_equipos_situacion  una fila por equipo: dónde está, qué le queda a su trabajo y cuándo vence
// Aquí no se recalcula nada: solo se filtra y se dice adónde lleva cada cifra.
// Repositorio público: sin datos.
import { hoyEnEspana } from './fechas'
import type { SupabaseClient } from '@supabase/supabase-js'
import { resumirEquipos, type EquiposDelTrabajo } from './trabajoEquipos'
import { todas, compararPlan } from './vencimientos'
import { pegatinaBuscada, serieCompacta } from './pegatina'

export type Panel = {
  p1: number; p2: number; p3: number; p4: number
  vencidos: number; proximos: number; falta_fecha: number; por_resolver: number; reclaman: number; planes_activos: number
  trabajos_abiertos: number; mantenimientos_abiertos: number; reparaciones_abiertas: number; trabajos_sin_tecnico: number
  equipos_recogidos: number; equipos_en_taller: number; equipos_parciales: number; equipos_por_entregar: number
  avisos_abiertos: number; ficheros_sin_importar: number; pedidos_afectados: number; conflictos_abiertos: number; centros_revisar: number
}

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

/** La fila del panel (o null si la vista no devuelve ninguna). */
export async function leerPanel(cliente: SupabaseClient): Promise<Panel | null> {
  const filas = (comprobar(await cliente.from('v_panel_oficina').select('*').limit(1)) ?? []) as Panel[]
  return filas[0] ?? null
}

export type ConflictoPanel = {
  plan_id: string | null
  /** Solo en los conflictos sin plan: el trabajo al que pertenecen (para ir a su ficha); null si no se conoce. */
  trabajo_id: number | null
  n: number
}

/**
 * Conflictos por decidir, agrupados para el panel: uno por plan (para ir a su ficha).
 * #403: los que llegan sin plan (hoy no ocurre: los conflictos son de planes) se agrupan por trabajo, al final, con
 * `plan_id` null; nunca como un plan llamado «null».
 */
export async function leerConflictos(cliente: SupabaseClient): Promise<ConflictoPanel[]> {
  const filas = (comprobar(await cliente.from('v_conflictos_abiertos').select('plan_id, trabajo_id').order('plan_id')) ?? []) as
    { plan_id: string | null; trabajo_id?: number | null }[]
  const n = new Map<string, ConflictoPanel>()
  for (const f of filas) {
    const plan = f.plan_id || null
    const trabajo = plan ? null : f.trabajo_id ?? null
    const k = plan ? `p:${plan}` : `t:${trabajo ?? ''}`
    const x = n.get(k) ?? { plan_id: plan, trabajo_id: trabajo, n: 0 }
    x.n++; n.set(k, x)
  }
  return [...n.values()].sort((a, b) => compararPlan(a.plan_id, b.plan_id) || (a.trabajo_id ?? Infinity) - (b.trabajo_id ?? Infinity))
}

// ----------------------------------------------------------------------------- situación de los equipos

// 2A (21/12): TRASLADADO = el equipo pasó a otro trabajo sin entregarse (la fila de origen de un traslado REP → MTP).
export type Situacion = 'EN_CLIENTE' | 'RECOGIDO' | 'EN_TALLER' | 'PARCIAL' | 'TERMINADO' | 'ENTREGADO' | 'TRASLADADO'

export type FilaEquipo = {
  fila_id: number | null
  equipo_id: number | null
  modelo: string | null
  numero_serie: string | null
  cantidad: number
  situacion: Situacion
  situacion_desde: string | null
  dias_en_situacion: number | null
  terminado_en: string | null
  entregado_en: string | null
  trabajos_abiertos: number | null
  trabajo_id: number | null
  /** false: el perfil no puede ver ese trabajo; solo se sabe si el equipo está en el taller o en el cliente. */
  trabajo_visible: boolean
  trabajo_tipo: string | null
  donde_se_hace: 'TALLER' | 'CENTRO' | null
  /** BD-16 (P1-1 del dictamen del 20/12 sobre #554): terminado en un trabajo del CENTRO pero recibido en el taller y aún sin entregar.
   *  Sigue bajo nuestra custodia: se ve en el taller y se puede entregar. Lo rellena leerEquipos; sin la columna en la base, no se marca. */
  custodia_taller?: boolean
  tecnico_id: string | null
  /**
   * #403 (D09): null si el equipo está en un trabajo sin plan (una reparación sin plan no hereda el plan del equipo).
   * Entonces vencimiento, días, estado del plan y prioridad llegan vacíos: no es «al día» ni «vencido», es «sin plan».
   */
  plan_id: string | null
  /** Sin plan, el centro y el cliente son los del equipo identificado; una fila por cantidad sin plan viene sin ellos. */
  centro_id: number | null
  cliente_codigo: string | null
  cliente: string | null
  centro_numero: string | null
  centro: string | null
  poblacion: string | null
  zona_codigo: string | null
  alcance_vigente: number | null
  trabajo_terminados: number | null
  trabajo_pendientes: number | null
  trabajo_pendientes_entrega: number | null
  vencimiento: string | null
  dias_vencimiento: number | null
  estado_plan: string | null
  prioridad: string | null
}

export function leerEquipos(cliente: SupabaseClient): Promise<FilaEquipo[]> {
  // Los días de un equipo terminado cuentan desde que se terminó, no desde la última edición del registro.
  return todas<FilaEquipo>(cliente, 'v_equipos_situacion', '*', 'plan_id').then((filas) => {
    const hoy = hoyEnEspana()
    return filas.map((f) => {
      const d = f.situacion === 'TERMINADO' ? desdeCuando(f, hoy) : null
      return d ? { ...f, dias_en_situacion: d.dias } : f
    })
  }).then((filas) => marcarCustodiaTaller(cliente, filas))
}

/** Lee las filas TERMINADAS de esos trabajos que llevan la marca recibido_en (BD-16). Sin la columna en la base (migración aún sin
 *  aplicar) devuelve null: la pantalla se comporta como antes. Cualquier otro error se lanza (se ve, no se esconde). */
export async function terminadasEnCustodia(cliente: SupabaseClient, trabajoIds: number[]):
  Promise<{ id: number; trabajo_id: number; equipo_id: number | null }[] | null> {
  const ids = [...new Set(trabajoIds)]
  const salida: { id: number; trabajo_id: number; equipo_id: number | null }[] = []
  // P1 de Codex sobre f4d07e1: la API devuelve como mucho 1000 filas por consulta. Se filtra la marca en el servidor y se pagina
  // cada lote con un orden estable, para no perder marcas cuando hay muchas filas.
  const PAGINA = 1000
  for (let i = 0; i < ids.length; i += 200) {
    for (let desde = 0; ; desde += PAGINA) {
      const r = await cliente.from('trabajo_equipos').select('id, trabajo_id, equipo_id, situacion, anulado, recibido_en')
        .in('trabajo_id', ids.slice(i, i + 200)).eq('situacion', 'TERMINADO').eq('anulado', false)
        .not('recibido_en', 'is', null).order('id', { ascending: true }).range(desde, desde + PAGINA - 1)
      if (r.error) {
        if (r.error.code === '42703' || /recibido_en/.test(r.error.message ?? '')) return null
        throw new Error(r.error.message)
      }
      const datos = (r.data ?? []) as { id: number; trabajo_id: number; equipo_id: number | null; recibido_en?: string | null }[]
      for (const x of datos) {
        if (x.recibido_en) salida.push({ id: Number(x.id), trabajo_id: Number(x.trabajo_id), equipo_id: x.equipo_id == null ? null : Number(x.equipo_id) })
      }
      if (datos.length < PAGINA) break
    }
  }
  return salida
}

/** Marca custodia_taller en las filas TERMINADAS de trabajos del CENTRO que se recibieron en el taller (P1-1 del dictamen sobre #554). */
export async function marcarCustodiaTaller(cliente: SupabaseClient, filas: FilaEquipo[]): Promise<FilaEquipo[]> {
  const candidatas = filas.filter((f) => f.situacion === 'TERMINADO' && f.donde_se_hace === 'CENTRO' && f.trabajo_visible && f.trabajo_id != null)
  if (candidatas.length === 0) return filas
  const marcadas = await terminadasEnCustodia(cliente, candidatas.map((f) => Number(f.trabajo_id)))
  if (!marcadas || marcadas.length === 0) return filas
  const porFila = new Set(marcadas.map((m) => m.id))
  const porEquipo = new Set(marcadas.filter((m) => m.equipo_id != null).map((m) => `${m.trabajo_id}:${m.equipo_id}`))
  return filas.map((f) => candidatas.includes(f)
    && ((f.fila_id != null && porFila.has(Number(f.fila_id))) || (f.equipo_id != null && porEquipo.has(`${f.trabajo_id}:${f.equipo_id}`)))
    ? { ...f, custodia_taller: true } : f)
}

/** ¿El equipo terminado sigue en el taller, por entregar? Trabajo del taller, o del centro con la marca de custodia (BD-16). */
export const terminadoEnTaller = (f: Pick<FilaEquipo, 'situacion' | 'donde_se_hace' | 'custodia_taller'>) =>
  f.situacion === 'TERMINADO' && (f.donde_se_hace === 'TALLER' || !!f.custodia_taller)

/** Dónde está, dicho para la oficina. Sin acceso al trabajo, solo «En el taller» o «En el cliente». */
/**
 * Desde cuándo está el equipo así. Terminado: la fecha en que se terminó (no la de la última edición del registro);
 * si no, la de la situación. Devuelve días y fecha AAAA-MM-DD, en hora de España.
 */
export function desdeCuando(f: Pick<FilaEquipo, 'situacion' | 'terminado_en' | 'situacion_desde' | 'dias_en_situacion'>, hoy: string): { dias: number; fecha: string } | null {
  const bruta = f.situacion === 'TERMINADO' && f.terminado_en ? f.terminado_en : f.situacion_desde
  if (!bruta) return f.dias_en_situacion != null ? { dias: f.dias_en_situacion, fecha: '' } : null
  const fecha = bruta.length > 10
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(bruta))
    : bruta
  const ms = (x: string) => { const [a, m, d] = x.split('-').map(Number); return Date.UTC(a, m - 1, d) }
  return { dias: Math.max(0, Math.round((ms(hoy) - ms(fecha)) / 86400000)), fecha }
}

export function textoDonde(f: Pick<FilaEquipo, 'situacion' | 'donde_se_hace' | 'trabajo_visible' | 'custodia_taller'>): string {
  if (!f.trabajo_visible) return f.situacion === 'EN_CLIENTE' ? 'En el cliente' : 'En el taller'
  switch (f.situacion) {
    case 'EN_CLIENTE': return 'En el cliente'
    case 'RECOGIDO': return 'Recogido, de camino al taller'
    case 'EN_TALLER': return 'En el taller'
    case 'PARCIAL': return 'En el taller, a medias'
    case 'TERMINADO': return f.donde_se_hace === 'CENTRO' && !f.custodia_taller ? 'Mantenido en el centro' : 'Terminado en el taller, por entregar'
    case 'ENTREGADO': return 'Entregado'
    case 'TRASLADADO': return 'Pasó a otro trabajo'
  }
}

/** Filtros de la pantalla (van en la dirección, para que el panel pueda llevar a cada cifra). */
export type FiltroEquipos = {
  /** situación o «POR_ENTREGAR» (terminado en el taller) */
  situacion: string
  tipo: string
  sinTecnico: boolean
  conTrabajo: boolean
  texto: string
}
export const POR_ENTREGAR = 'POR_ENTREGAR'

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** `busquedaPc`: solo en PC (#374, dictamen R13 sobre 0e9d9a5). En el móvil la búsqueda sigue siendo la de siempre. */
export function filtrarEquipos(filas: FilaEquipo[], f: FiltroEquipos, busquedaPc = false): FilaEquipo[] {
  const t = normalizar(f.texto.trim())
  // #374 (PC B-2): «Serie o pegatina»: una pegatina se busca exacta; un número de fábrica, también sin espacios ni guiones.
  const pegatina = busquedaPc ? pegatinaBuscada(f.texto) : null
  const compacta = busquedaPc ? serieCompacta(f.texto.trim()) : ''
  const coincide = (x: FilaEquipo) => pegatina ? x.numero_serie === pegatina
    : normalizar(`${x.plan_id ?? ''} ${x.cliente ?? ''} ${x.centro ?? ''} ${x.poblacion ?? ''} ${x.modelo ?? ''} ${x.numero_serie ?? ''}`).includes(t)
      || (compacta.length >= 3 && serieCompacta(x.numero_serie).includes(compacta))
  return filas.filter((x) =>
    (!f.situacion || (f.situacion === POR_ENTREGAR
      ? x.trabajo_visible && terminadoEnTaller(x)
      : x.situacion === f.situacion)) &&
    (!f.tipo || (x.trabajo_visible && x.trabajo_tipo === f.tipo)) &&
    (!f.sinTecnico || (x.trabajo_visible && x.trabajo_id != null && x.tecnico_id == null)) &&
    (!f.conTrabajo || (x.trabajo_visible && x.trabajo_id != null)) &&
    (!t || coincide(x)),
  )
}

/**
 * Orden por el avance del proceso (decisión 06/12/2026): en el cliente, recogidos, en el taller, a medias,
 * por entregar (terminado en el taller), terminado en el centro y, el último, entregados.
 * Dentro de cada situación, por prioridad y plan.
 */
export function pesoSituacion(x: Pick<FilaEquipo, 'situacion' | 'donde_se_hace'>): number {
  if (x.situacion === 'TERMINADO') return terminadoEnTaller(x) ? 4 : 5
  const peso: Record<Exclude<Situacion, 'TERMINADO'>, number> = { EN_CLIENTE: 0, RECOGIDO: 1, EN_TALLER: 2, PARCIAL: 3, ENTREGADO: 6, TRASLADADO: 7 }
  return peso[x.situacion]
}
export function ordenarEquipos(filas: FilaEquipo[]): FilaEquipo[] {
  const p = (x: FilaEquipo) => (x.prioridad ? Number(x.prioridad.slice(1)) : 9)
  return [...filas].sort((a, b) => pesoSituacion(a) - pesoSituacion(b) || p(a) - p(b) || compararPlan(a.plan_id, b.plan_id)
    || (a.equipo_id ?? 0) - (b.equipo_id ?? 0))
}

// ----------------------------------------------------------------------------- trabajos abiertos

/**
 * Trabajos abiertos (detalle de las cifras de trabajos del panel). Se leen de `trabajos`, no de la
 * vista de equipos: un trabajo sin equipos (sin cantidad) o que comparte equipos con otro trabajo
 * abierto no sale allí, pero cuenta en el panel y hay que poder encontrarlo.
 */
export type TrabajoAbierto = {
  /** `plan_id` null: trabajo sin plan (#403). Entonces cliente y centro van vacíos hasta que el trabajo tenga su centro. */
  id: number; plan_id: string | null; tipo: 'MANTENIMIENTO' | 'REPARACION'; donde_se_hace: 'TALLER' | 'CENTRO'
  tecnico_id: string | null; tecnico: string | null; abierto_en: string; cliente: string; centro: string
  alcance_vigente: number | null; pendientes: number | null; pendientes_entrega: number | null
  /** `completo` y `fecha_ultimo_terminado` de v_trabajos_progreso (para registrar el resultado desde la lista); ausentes si no llegan. */
  completo?: boolean | null; fecha_ultimo_terminado?: string | null
  /** Cierre (#151): solo existen cuando la base de datos ya los da. */
  se_puede_cerrar?: boolean | null; motivo_no_cerrable?: string | null
  /** «Tipo de SAT» del plan (#325): solo si la base de datos ya lo da; null = sin definir. */
  modalidad_sat?: string | null
  /** Dónde están los equipos del trabajo; ausente si no se han podido leer (no se inventa nada). */
  equipos?: EquiposDelTrabajo
  /** Cuándo se cerró (#E-12): solo en los trabajos cerrados; en los abiertos no viene. */
  cerrado_en?: string | null
  /**
   * Centro propio del trabajo (trabajos.centro_id, 190000). Un trabajo sin plan enseña su cliente y su centro por aquí
   * (AUD-10); un interno sin centro (FAB, INT, ALQ) lo trae null y no se le inventa ninguno. Ausente en datos antiguos.
   */
  centro_id?: number | null
  /**
   * Último movimiento del trabajo: el cambio más reciente de sus equipos o, si no hay ninguno, su apertura.
   * Ausente si los equipos no se han podido leer (entonces no se sabe cuánto lleva parado: no se inventa).
   */
  ultimo_movimiento?: string
}

type FilaTrabajo = { id: number; plan_id: string | null; tipo: TrabajoAbierto['tipo']; donde_se_hace: TrabajoAbierto['donde_se_hace']
  tecnico_id: string | null; abierto_en: string; cerrado_en?: string | null; centro_id?: number | null
  centros?: CentroIncrustado | null
  planes: { centros: CentroIncrustado | null } | null }
type FilaEquipoTrabajo = { trabajo_id: number; cantidad: number | null; situacion: string; actualizado_en?: string | null; recibido_en?: string | null }
type CentroIncrustado = { nombre: string | null; clientes: { nombre: string | null } | null }
type Progreso = { trabajo_id: number; alcance_vigente: number | null; pendientes: number | null; pendientes_entrega: number | null
  completo?: boolean | null; fecha_ultimo_terminado?: string | null
  se_puede_cerrar?: boolean | null; motivo_no_cerrable?: string | null }

/** Los trabajos abiertos, los más antiguos primero: es la lista de lo que queda por hacer. */
export async function leerTrabajosAbiertos(cliente: SupabaseClient): Promise<TrabajoAbierto[]> {
  return leerTrabajosDe(cliente, 'ABIERTO')
}

/** Cuántos cerrados se leen de una vez: la lista crece sin fin y no se lee entera. */
export const TOPE_CERRADOS = 200
/** Al buscar se lee más, porque el buscador filtra sobre lo leído y lo buscado puede ser antiguo. */
export const TOPE_CERRADOS_BUSCANDO = 1000

/**
 * Los trabajos ya cerrados, los últimos primero (#E-12).
 *
 * Hasta ahora no había forma de consultarlos: la pantalla leía solo los abiertos y un trabajo cerrado
 * solo se veía entrando por la ficha de su plan, de uno en uno y sabiendo cuál buscar.
 *
 * Van con tope porque la lista crece sin fin. El buscador filtra sobre lo leído, así que al buscar se
 * lee más; y si aun así se llega al tope, la pantalla lo dice en vez de dar a entender que no hay más
 * (dictamen de #526: el texto prometía encontrar los antiguos y no podía).
 */
export async function leerTrabajosCerrados(cliente: SupabaseClient, tope = TOPE_CERRADOS): Promise<TrabajoAbierto[]> {
  return leerTrabajosDe(cliente, 'CERRADO', tope)
}

/** Filas por página de la API (PostgREST no da más de 1000 de una vez). */
const PAGINA_TRABAJOS = 1000
/** Ids por petición en los `in(…)`: la lista va en la dirección y no puede crecer sin fin. */
const IDS_POR_PETICION = 150

type Respuesta<T> = { data: T[] | null; error: { message: string } | null }

/** Lee de página en página hasta que una vuelve incompleta (patrón `todas` de vencimientos.ts). */
async function paginado<T>(pedir: (desde: number, hasta: number) => PromiseLike<Respuesta<T>>, tope?: number): Promise<Respuesta<T>> {
  const filas: T[] = []
  for (let desde = 0; ; desde += PAGINA_TRABAJOS) {
    const hasta = Math.min(desde + PAGINA_TRABAJOS, tope ?? Infinity) - 1
    const r = await pedir(desde, hasta)
    if (r.error) return { data: null, error: r.error }
    filas.push(...(r.data ?? []))
    if (!r.data || r.data.length < hasta - desde + 1 || (tope != null && filas.length >= tope)) return { data: filas, error: null }
  }
}

/** Lo mismo por trozos de ids: cada trozo, paginado. Un trozo que falla hace fallar el conjunto (no se enseña a medias). */
async function porIds<T>(ids: (number | string)[], pedir: (trozo: (number | string)[], desde: number, hasta: number) => PromiseLike<Respuesta<T>>): Promise<Respuesta<T>> {
  const filas: T[] = []
  for (let i = 0; i < ids.length; i += IDS_POR_PETICION) {
    const trozo = ids.slice(i, i + IDS_POR_PETICION)
    const r = await paginado<T>((d, h) => pedir(trozo, d, h))
    if (r.error) return r
    filas.push(...(r.data ?? []))
  }
  return { data: filas, error: null }
}

async function leerTrabajosDe(cliente: SupabaseClient, estado: 'ABIERTO' | 'CERRADO', tope?: number): Promise<TrabajoAbierto[]> {
  const cerrados = estado === 'CERRADO'
  // El centro propio (trabajos.centro_id → centros → clientes) da cliente y centro a los trabajos sin plan (AUD-10).
  // Los abiertos se leen enteros, de 1000 en 1000; los cerrados, hasta el tope.
  const trabajos = await paginado<FilaTrabajo>((desde, hasta) => cliente.from('trabajos')
    .select('id, plan_id, tipo, donde_se_hace, tecnico_id, abierto_en, cerrado_en, centro_id, centros(nombre, clientes(nombre)), planes(centros(nombre, clientes(nombre)))')
    .eq('estado', estado)
    // Cerrados: los más recientes, hasta el tope (≤ 1000, una página). Abiertos: por id, que es único y no
    // deja huecos ni repetidos entre páginas; después se ordenan por apertura, los más antiguos primero.
    .order(cerrados ? 'cerrado_en' : 'id', cerrados ? { ascending: false, nullsFirst: false } : undefined)
    .range(desde, hasta) as unknown as PromiseLike<Respuesta<FilaTrabajo>>, tope)
  const t = comprobar(trabajos) ?? []
  if (!cerrados) t.sort((a, b) => Date.parse(a.abierto_en) - Date.parse(b.abierto_en) || a.id - b.id)
  const ids = t.map((x) => x.id), planesIds = [...new Set(t.map((x) => x.plan_id).filter((p): p is string => !!p))]
  const [progreso, usuarios, eqs, mods] = await Promise.all([
    // '*': las columnas del cierre (#151) llegan cuando la base de datos las tenga, sin romper antes.
    // Solo los trabajos leídos (por trozos): leer la vista entera se quedaba en las primeras 1000 filas.
    porIds<Progreso>(ids, (trozo, d, h) => cliente.from('v_trabajos_progreso').select('*').eq('estado', estado).in('trabajo_id', trozo)
      .order('trabajo_id').range(d, h) as unknown as PromiseLike<Respuesta<Progreso>>),
    cliente.from('usuarios').select('id, nombre'),
    // Datos de apoyo (situación de los equipos y tipo de SAT del plan): si no se pueden leer, la lista sale igual, sin ellos.
    // '*' y no la lista: así trae recibido_en (BD-16) si la base ya lo tiene —para saber qué terminados de un trabajo del centro
    // hay que entregar— y no falla si aún no (mismo criterio que la ficha del trabajo).
    porIds<FilaEquipoTrabajo>(ids, (trozo, d, h) =>
      cliente.from('trabajo_equipos').select('*').in('trabajo_id', trozo).eq('anulado', false)
        .order('id').range(d, h) as unknown as PromiseLike<Respuesta<FilaEquipoTrabajo>>),
    porIds<{ id: string; modalidad_sat: string | null }>(planesIds, (trozo, d, h) => cliente.from('planes').select('id, modalidad_sat').in('id', trozo)
      .order('id').range(d, h) as unknown as PromiseLike<Respuesta<{ id: string; modalidad_sat: string | null }>>),
  ])
  const porTrabajo = new Map<number, FilaEquipoTrabajo[]>()
  const ultimo = new Map<number, string>()
  const hayEquipos = !eqs.error && Array.isArray(eqs.data)
  if (hayEquipos) {
    for (const f of eqs.data!) {
      const id = Number(f.trabajo_id)
      porTrabajo.set(id, [...(porTrabajo.get(id) ?? []), f])
      if (f.actualizado_en && (!ultimo.has(id) || Date.parse(f.actualizado_en) > Date.parse(ultimo.get(id)!))) ultimo.set(id, f.actualizado_en)
    }
  }
  const modalidad = !mods.error && Array.isArray(mods.data) ? new Map(mods.data.map((m) => [m.id, m.modalidad_sat ?? null])) : null
  const p = new Map((comprobar(progreso) ?? []).map((x) => [Number(x.trabajo_id), x]))
  // Sin poder leer nombres, el trabajo sigue saliendo (con «Técnico asignado»).
  const nombres = new Map(((usuarios.error ? [] : usuarios.data ?? []) as { id: string; nombre: string }[]).map((u) => [u.id, u.nombre]))
  return t.map((x) => {
    // Centro: el propio del trabajo y, si la fila no lo trae (datos anteriores a la 190000), el del plan.
    const centro = x.centros ?? x.planes?.centros ?? null
    const mov = ultimo.get(x.id)
    return {
      id: x.id, plan_id: x.plan_id || null, tipo: x.tipo, donde_se_hace: x.donde_se_hace, tecnico_id: x.tecnico_id,
      tecnico: x.tecnico_id ? nombres.get(x.tecnico_id) ?? 'Técnico asignado' : null, abierto_en: x.abierto_en,
      cliente: centro?.clientes?.nombre ?? '', centro: centro?.nombre ?? '',
      alcance_vigente: p.get(x.id)?.alcance_vigente ?? null, pendientes: p.get(x.id)?.pendientes ?? null,
      pendientes_entrega: p.get(x.id)?.pendientes_entrega ?? null,
      ...(p.get(x.id) && 'completo' in p.get(x.id)! ? { completo: p.get(x.id)!.completo ?? null } : {}),
      ...(p.get(x.id) && 'fecha_ultimo_terminado' in p.get(x.id)! ? { fecha_ultimo_terminado: p.get(x.id)!.fecha_ultimo_terminado ?? null } : {}),
      ...(modalidad ? { modalidad_sat: (x.plan_id ? modalidad.get(x.plan_id) : null) ?? null } : {}),
      ...(hayEquipos ? { equipos: resumirEquipos(porTrabajo.get(x.id) ?? []) } : {}),
      ...(hayEquipos ? { ultimo_movimiento: mov && Date.parse(mov) > Date.parse(x.abierto_en) ? mov : x.abierto_en } : {}),
      ...('se_puede_cerrar' in (p.get(x.id) ?? {}) ? { se_puede_cerrar: p.get(x.id)!.se_puede_cerrar, motivo_no_cerrable: p.get(x.id)!.motivo_no_cerrable ?? null } : {}),
      ...(x.cerrado_en ? { cerrado_en: x.cerrado_en } : {}),
      ...('centro_id' in x ? { centro_id: x.centro_id ?? null } : {}),
    }
  })
}

/** Días naturales de España que lleva parado un trabajo (desde su último movimiento); null si no se sabe. */
export function diasParado(t: Pick<TrabajoAbierto, 'ultimo_movimiento'>, ahora: Date = new Date()): number | null {
  if (!t.ultimo_movimiento) return null
  const dia = (d: Date) => Date.parse(`${hoyEnEspana(d)}T00:00:00Z`)
  return Math.max(0, Math.round((dia(ahora) - dia(new Date(t.ultimo_movimiento))) / 86_400_000))
}

/** Abiertos por tipo (valor de `trabajos.tipo`), para la rejilla de tarjetas. */
export function contarPorTipo(l: Pick<TrabajoAbierto, 'tipo'>[]): Map<string, number> {
  const n = new Map<string, number>()
  for (const t of l) n.set(t.tipo, (n.get(t.tipo) ?? 0) + 1)
  return n
}

export type FiltroTrabajos = { tipo: string; sinTecnico: boolean; texto: string; listos?: boolean }

export function filtrarTrabajos(l: TrabajoAbierto[], f: FiltroTrabajos): TrabajoAbierto[] {
  const q = f.texto.trim().toLowerCase()
  return l.filter((x) => (!f.tipo || x.tipo === f.tipo) && (!f.sinTecnico || x.tecnico_id == null) && (!f.listos || x.se_puede_cerrar === true)
    && (!q || [x.plan_id, x.cliente, x.centro, x.tecnico].some((s) => (s ?? '').toLowerCase().includes(q))))
}
