// Ficha del equipo con su historial (Encargo 2, apartado 2.3). Solo LEE: el equipo, sus filas en los trabajos, la situación
// que ya calcula `v_equipos_situacion` y los eventos que las políticas dejan ver (la oficina, todos; el técnico, los suyos).
// De ahí salen las cuentas (mantenimientos, reparaciones, días fuera del cliente), las sustituciones y la línea de tiempo.
// Lo que la base no da con una consulta razonable no se inventa: se dice como hueco. Repositorio público: sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'
import { hoyEnEspana } from './fechas'
import type { FilaEquipo } from './paneles'
import { DEF, mostrar } from './datosMaestros'
import { leerConfiguraciones, textoConfiguracion, type Configuracion } from './configuracion'

const PAGINA = 1000

type Respuesta = { data: unknown; error: { message: string } | null }
type ConsultaPaginable = { range: (desde: number, hasta: number) => PromiseLike<Respuesta> }

/** Lee todas las filas, de 1000 en 1000 (límite de la API): lanza si una página falla. */
export async function todasLasPaginas<T>(consulta: () => ConsultaPaginable): Promise<T[]> {
  const filas: T[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const r = await consulta().range(desde, desde + PAGINA - 1)
    if (r.error) throw new Error(r.error.message)
    const lote = (Array.isArray(r.data) ? r.data : []) as T[]
    filas.push(...lote)
    if (lote.length < PAGINA) return filas
  }
}

export type EquipoFicha = {
  id: number; modelo: string | null; numero_serie: string | null; activo: boolean | null
  creado_en: string | null; alta_desde: string | null
  cliente: string | null; centro: string | null
  /** Para enlazar a la ficha del centro y a la del cliente (23/12, 13:43). null si la lectura no lo trae: el nombre queda como texto. */
  centro_id: number | null; cliente_id: number | null
}

export type TrabajoDelEquipo = {
  fila_id: number; trabajo_id: number; tipo: string | null; estado: string | null; plan_id: string | null
  donde_se_hace: string | null; abierto_en: string | null
  situacion: string; terminado_en: string | null; entregado_en: string | null
}

export type ToneEvento = 'info' | 'ok' | 'aviso' | 'neutra'
export type EventoFicha = {
  clave: string
  /** Instante (ISO) o día (AAAA-MM-DD) en que ocurrió. */
  cuando: string
  titulo: string
  /** Lo que se sabe además: trabajo, cantidad, notas… (sin datos que no lleguen). */
  detalle: string
  trabajo_id: number | null
  /** «Trabajo T-00013 · Mantenimiento»; vacío si el evento no es de un trabajo. */
  trabajo_texto: string
  /** Nombre de quien lo anotó; null si el evento no lo trae o no se ha podido leer. */
  autor: string | null
  tono: ToneEvento
}

/**
 * Un trabajo en el que ha estado el equipo (fila de trabajo_equipos no anulada), para «Último trabajo» e «Historial de
 * trabajos» (petición de administración del 23/12/2026, 12:17). Solo datos que ya existen; lo que no se puede leer, null.
 */
export type TrabajoHistorial = {
  trabajo_id: number; tipo: string | null
  /** ABIERTO, CERRADO o ANULADO (el del trabajo). */
  estado: string | null
  abierto_en: string | null; cerrado_en: string | null; anulado_en: string | null
  /** Qué fue del equipo en ese trabajo, dicho para la oficina («Entregado el 14/06/2026», «Mantenido en el centro»…). */
  situacion: string
  /** Resultado del servicio registrado (REALIZADO, PARCIAL…) y su fecha; null si no hay. */
  resultado: string | null; resultado_fecha: string | null
  /** Nombre del técnico asignado; null si no tiene o no se puede leer. */
  tecnico: string | null
}

/** Un mantenimiento del plan (tabla servicios) mientras el equipo estaba en él. */
export type MantenimientoPlan = { id: number; fecha: string; resultado: string; trabajo_id: number | null; importado: boolean }

/**
 * Un plan en el que ha estado el equipo (fila de plan_equipos), para «Historial de planes» (diseño aprobado el 23/12/2026).
 * Los mantenimientos se anotan por plan: salen los del plan con fecha dentro del periodo del equipo en él.
 */
export type PlanHistorial = {
  fila_id: number; plan_id: string
  /** planes.modalidad_sat («Tipo de SAT»); null = sin definir; undefined = no se ha podido leer. */
  modalidad_sat: string | null | undefined
  cliente: string | null; centro: string | null
  desde: string; hasta: string | null
  periodicidad: number | null
  vencimiento: string | null; dias: number | null; estado: string | null
  mantenimientos: MantenimientoPlan[]
}

export type Sustitucion = { otro_id: number | null; otro: string; dia: string; tipo: 'intercambio' | 'sustitucion'; trabajo_id: number | null }

export type FichaEquipo = {
  equipo: EquipoFicha
  /** La fila de `v_equipos_situacion` de este equipo; null si no sale o no se ha podido leer. */
  situacion: FilaEquipo | null
  trabajos: TrabajoDelEquipo[]
  cuenta: { mantenimientos: number; reparaciones: number; otros: number }
  /** Días fuera del cliente (salidas al taller). `sinFecha`: salidas que no se cuentan porque no consta cuándo salió. */
  fuera: { dias: number; sinFecha: number }
  /** Le sustituyó (entró otro en su lugar) y ha sustituido a (entró él en lugar de otro). */
  sustituciones: { leSustituyo: Sustitucion[]; haSustituidoA: Sustitucion[] }
  eventos: EventoFicha[]
  /** Trabajos del equipo, del más reciente al más antiguo (el primero es el «Último trabajo»). */
  historialTrabajos: TrabajoHistorial[]
  /** Tipo de SAT del plan actual (planes.modalidad_sat): null = sin definir; undefined = no se ha podido leer o no hay plan. */
  modalidadPlan: string | null | undefined
  /** Planes del equipo, del más reciente al más antiguo. */
  historialPlanes: PlanHistorial[]
  /** Lecturas parciales que han fallado: la ficha sale igual, pero se dice qué falta. */
  avisos: string[]
}

type Evento = { id: number; tipo: string; tabla: string | null; registro_id: string | null; datos: Record<string, unknown> | null
  autor: string | null; ocurrido_en: string }
type FilaTe = { id: number; trabajo_id: number; situacion: string; terminado_en: string | null; entregado_en: string | null; anulado: boolean | null
  trabajos: { id: number; tipo: string | null; estado: string | null; plan_id: string | null; donde_se_hace: string | null; abierto_en: string | null
    cerrado_en?: string | null; anulado_en?: string | null; tecnico_id?: string | null } | null }
type CentroLeido = { numero: string | null; nombre: string | null; poblacion: string | null; clientes: { codigo_erp: string | null; nombre: string | null } | null }

const COLUMNAS_EVENTO = 'id, tipo, tabla, registro_id, datos, autor, ocurrido_en'
const entero = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null }
const dia = (x: string) => (x.length > 10 ? hoyEnEspana(new Date(x)) : x)
const ms = (d: string) => { const [a, m, dd] = d.split('-').map(Number); return Date.UTC(a, m - 1, dd) }
const nombreEquipo = (q: { modelo: string | null; numero_serie: string | null } | undefined, id: number | null) =>
  q ? `${q.modelo ?? 'Equipo'}${q.numero_serie ? ` · nº ${q.numero_serie}` : ''}` : id != null ? `equipo ${id}` : 'otro equipo'

/** ¿La recogida (evento `trabajo_recoger`) incluye esta fila? Sin selección, recogió todo lo que quedaba en el cliente. */
function recogeFila(e: Evento, filaId: number): boolean {
  const sel = e.datos?.seleccion
  if (!Array.isArray(sel)) return true
  return sel.some((x) => entero((x as Record<string, unknown> | null)?.fila ?? x) === filaId)
}

const diasEntre = (a: string, b: string) => Math.max(0, Math.round((ms(b) - ms(a)) / 86_400_000))

export type FilaFuera = { id: number; trabajo_id: number; situacion: string; entregado_en: string | null; donde_se_hace: string | null }
type EventoFuera = Pick<Evento, 'tipo' | 'registro_id' | 'datos' | 'ocurrido_en'>

/**
 * Días que el equipo ha estado fuera del cliente, contando cada día una sola vez.
 * - Salidas: las filas de trabajos de taller que han salido del cliente, desde su recogida (o su entrada en el taller).
 * - Cada salida acaba en la primera entrega del equipo (cualquier fila ENTREGADO con fecha) en o después de su inicio;
 *   si no hay ninguna, sigue fuera: hasta hoy.
 * - Se unen los intervalos que se solapan (dos trabajos a la vez sobre el mismo equipo) y se suman.
 * `sinFecha`: salidas que no se cuentan porque no consta cuándo empezaron.
 */
export function diasFueraDelCliente(filas: FilaFuera[], eventos: EventoFuera[], hoy: string): { dias: number; sinFecha: number } {
  const entregas = filas.filter((f) => f.situacion === 'ENTREGADO' && f.entregado_en).map((f) => f.entregado_en as string).sort()
  const intervalos: [string, string][] = []
  let sinFecha = 0
  for (const f of filas) {
    if (f.situacion === 'EN_CLIENTE' || f.donde_se_hace === 'CENTRO') continue
    const inicio = eventos.filter((e) => (e.tipo === 'trabajo_recoger' && Number(e.registro_id) === f.trabajo_id && recogeFila(e as Evento, f.id))
      || (e.tipo === 'trabajo_recibir' && Number(e.registro_id) === f.id))
      .map((e) => dia(e.tipo === 'trabajo_recoger' && typeof e.datos?.fecha === 'string' ? e.datos.fecha : e.ocurrido_en)).sort()[0]
    if (!inicio) { sinFecha++; continue }
    const fin = entregas.find((d) => d >= inicio) ?? (f.situacion === 'ENTREGADO' ? null : hoy)
    if (!fin) { sinFecha++; continue }
    intervalos.push([inicio, fin])
  }
  intervalos.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
  let dias = 0
  let actual: [string, string] | null = null
  for (const [i, f] of intervalos) {
    if (actual && i <= actual[1]) { if (f > actual[1]) actual[1] = f; continue }
    if (actual) dias += diasEntre(actual[0], actual[1])
    actual = [i, f]
  }
  if (actual) dias += diasEntre(actual[0], actual[1])
  return { dias, sinFecha }
}

type FilaPlanEquipo = { id: number; plan_id: string; alta_en: string; baja_en: string | null
  planes: { id: string; periodicidad_meses?: number | null; modalidad_sat?: string | null; centros?: CentroLeido | null } | null }
type VencimientoLeido = { plan_id: string; vencimiento: string | null; dias: number | null; estado: string | null; periodicidad_aplicada?: number | null }
type ServicioPlan = { id: number; plan_id: string; trabajo_id: number | null; tipo: string; resultado: string; fecha: string; origen: string | null; anulado?: boolean }

/**
 * Planes del equipo (plan_equipos), con su vencimiento (v_vencimientos) y los mantenimientos del plan (servicios no anulados
 * de tipo MANTENIMIENTO) con fecha dentro del periodo del equipo en el plan. Lo que los permisos no dejan leer llega vacío
 * (sin error); un fallo de lectura se anota en `avisos` y el bloque sale con lo que haya.
 */
export async function leerHistorialPlanes(cliente: SupabaseClient, equipoId: number, avisos: string[]): Promise<PlanHistorial[]> {
  let filas: FilaPlanEquipo[]
  try {
    filas = await todasLasPaginas<FilaPlanEquipo>(() => cliente.from('plan_equipos')
      .select('id, plan_id, alta_en, baja_en, planes(id, periodicidad_meses, modalidad_sat, centros(numero, nombre, poblacion, clientes(codigo_erp, nombre)))')
      .eq('equipo_id', equipoId).order('id'))
  } catch (e) { avisos.push(`sus planes (${(e as Error).message})`); return [] }
  if (filas.length === 0) return []
  const planes = [...new Set(filas.map((f) => f.plan_id))]
  const [venc, servicios] = await Promise.all([
    todasLasPaginas<VencimientoLeido>(() => cliente.from('v_vencimientos').select('plan_id, vencimiento, dias, estado, periodicidad_aplicada')
      .in('plan_id', planes).order('plan_id'))
      .catch((e: Error) => { avisos.push(`el vencimiento de sus planes (${e.message})`); return [] as VencimientoLeido[] }),
    todasLasPaginas<ServicioPlan>(() => cliente.from('servicios').select('id, plan_id, trabajo_id, tipo, resultado, fecha, origen, anulado')
      .in('plan_id', planes).eq('anulado', false).eq('tipo', 'MANTENIMIENTO').order('fecha', { ascending: false }).order('id'))
      .catch((e: Error) => { avisos.push(`los mantenimientos de sus planes (${e.message})`); return [] as ServicioPlan[] }),
  ])
  const hoy = hoyEnEspana()
  return filas.map((f) => {
    const v = venc.find((x) => x.plan_id === f.plan_id)
    const c = f.planes?.centros ?? null
    const hasta = f.baja_en ?? hoy
    return {
      fila_id: f.id, plan_id: f.plan_id, modalidad_sat: f.planes ? f.planes.modalidad_sat ?? null : undefined,
      cliente: c?.clientes ? [c.clientes.codigo_erp, c.clientes.nombre].filter(Boolean).join(' ') || null : null,
      centro: c ? [c.numero ? `centro ${c.numero}` : null, c.nombre, c.poblacion].filter(Boolean).join(' · ') || null : null,
      desde: f.alta_en, hasta: f.baja_en,
      periodicidad: v?.periodicidad_aplicada ?? f.planes?.periodicidad_meses ?? null,
      // El vencimiento es el del plan hoy: solo tiene sentido mientras el equipo sigue en él.
      vencimiento: f.baja_en ? null : v?.vencimiento ?? null, dias: f.baja_en ? null : v?.dias ?? null, estado: f.baja_en ? null : v?.estado ?? null,
      mantenimientos: servicios
        .filter((x) => x.plan_id === f.plan_id && !x.anulado && x.tipo === 'MANTENIMIENTO' && x.fecha >= f.alta_en && x.fecha <= hasta)
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id)
        .map((x) => ({ id: x.id, fecha: x.fecha, resultado: x.resultado, trabajo_id: x.trabajo_id, importado: x.origen === 'MIGRACION' })),
    }
  }).sort((a, b) => (a.hasta == null ? 0 : 1) - (b.hasta == null ? 0 : 1) || b.desde.localeCompare(a.desde) || b.fila_id - a.fila_id)
}

type ServicioLeido = { id: number; trabajo_id: number | null; resultado: string; fecha: string; anulado?: boolean }

const fechaTexto = (d: string | null) => {
  if (!d) return null
  const [a, m, x] = dia(d).split('-')
  return `${x}/${m}/${a}`
}

/** Qué fue del equipo en ese trabajo: lo que dicen su fila y, si salió del cliente por sustitución, intercambio o baja, el evento. */
export function situacionEnTrabajo(f: Pick<FilaTe, 'trabajo_id' | 'situacion' | 'entregado_en' | 'terminado_en'> & { donde_se_hace: string | null; estado: string | null },
  eventos: Pick<Evento, 'tipo' | 'datos' | 'registro_id' | 'tabla'>[], equipoId: number, filaId: number): string {
  const deEste = (e: Pick<Evento, 'tipo' | 'datos' | 'registro_id' | 'tabla'>) => (e.tabla === 'trabajo_equipos' ? Number(e.registro_id) === filaId
    : entero(e.datos?.trabajo_id) === f.trabajo_id || (e.tabla === 'trabajos' && Number(e.registro_id) === f.trabajo_id))
  // Sustituido por avería: se lo llevan a reparar y vuelve en el mismo trabajo (su fila dice dónde acabó); se añade la nota.
  let nota = ''
  for (const e of eventos.filter(deEste)) {
    if (e.tipo === 'trabajo_terminar' && Array.isArray(e.datos?.retirados_dados_de_baja)
      && (e.datos!.retirados_dados_de_baja as Record<string, unknown>[]).some((x) => entero(x?.equipo_id) === equipoId)) return 'Retirado y dado de baja'
    if (e.tipo === 'trabajo_equipo_intercambiar' && entero(e.datos?.retirado_equipo_id) === equipoId) return 'Retirado en un intercambio, al almacén'
    if (e.tipo === 'trabajo_equipo_sustituir' && entero(e.datos?.equipo_averiado_id) === equipoId) nota = ' · sustituido mientras se reparaba'
  }
  return base(f) + nota
}

function base(f: Pick<FilaTe, 'situacion' | 'entregado_en' | 'terminado_en'> & { donde_se_hace: string | null; estado: string | null }): string {
  const centro = f.donde_se_hace === 'CENTRO'
  switch (f.situacion) {
    case 'ENTREGADO': return f.entregado_en ? `Entregado el ${fechaTexto(f.entregado_en)}` : 'Entregado'
    case 'TERMINADO': return centro ? `Mantenido en el centro${f.terminado_en ? ` el ${fechaTexto(f.terminado_en)}` : ''}`
      : `Terminado en el taller${f.terminado_en ? ` el ${fechaTexto(f.terminado_en)}` : ''}, sin entregar`
    case 'EN_TALLER': return 'En el taller'
    case 'RECOGIDO': return 'Recogido, de camino al taller'
    case 'PARCIAL': return 'A medias'
    default: return f.estado === 'ANULADO' ? 'En el cliente (trabajo anulado)' : f.estado === 'CERRADO' ? 'En el cliente' : 'En el cliente, pendiente'
  }
}

const ORDEN_RESULTADO = ['REALIZADO', 'PARCIAL', 'NO REALIZADO', 'REPROGRAMADO']

export function historialDeTrabajos(filas: FilaTe[], eventos: Pick<Evento, 'tipo' | 'datos' | 'registro_id' | 'tabla'>[], servicios: ServicioLeido[],
  equipoId: number, nombre: (id: string | null | undefined) => string | null): TrabajoHistorial[] {
  const vistos = new Map<number, TrabajoHistorial>()
  for (const f of filas) {
    if (vistos.has(f.trabajo_id)) continue
    const t = f.trabajos
    // El resultado: el último servicio registrado del trabajo (por fecha); a igual fecha, el de más peso.
    const s = servicios.filter((x) => x.trabajo_id === f.trabajo_id && !x.anulado)
      .sort((a, b) => b.fecha.localeCompare(a.fecha) || ORDEN_RESULTADO.indexOf(a.resultado) - ORDEN_RESULTADO.indexOf(b.resultado))[0]
    vistos.set(f.trabajo_id, {
      trabajo_id: f.trabajo_id, tipo: t?.tipo ?? null, estado: t?.estado ?? null,
      abierto_en: t?.abierto_en ?? null, cerrado_en: t?.cerrado_en ?? null, anulado_en: t?.anulado_en ?? null,
      situacion: situacionEnTrabajo({ ...f, donde_se_hace: t?.donde_se_hace ?? null, estado: t?.estado ?? null }, eventos, equipoId, f.id),
      resultado: s?.resultado ?? null, resultado_fecha: s?.fecha ?? null, tecnico: nombre(t?.tecnico_id),
    })
  }
  const clave = (x: TrabajoHistorial) => (x.abierto_en ? Date.parse(x.abierto_en.length > 10 ? x.abierto_en : `${x.abierto_en}T00:00:00Z`) : 0)
  return [...vistos.values()].sort((a, b) => clave(b) - clave(a) || b.trabajo_id - a.trabajo_id)
}

/** Qué pasó, dicho para la oficina. Un tipo que esta versión no conoce se dice tal cual (no se esconde). */
const TITULOS: Record<string, { titulo: string; tono: ToneEvento }> = {
  trabajo_abrir: { titulo: 'Trabajo abierto', tono: 'neutra' },
  trabajo_asignar: { titulo: 'Trabajo asignado', tono: 'neutra' },
  trabajo_recoger: { titulo: 'Recogido en el cliente', tono: 'info' },
  trabajo_recibir: { titulo: 'Entrada en el taller', tono: 'info' },
  trabajo_equipo_situacion: { titulo: 'Cambio de situación', tono: 'info' },
  trabajo_equipo_terminar: { titulo: 'Terminado', tono: 'ok' },
  trabajo_entregar: { titulo: 'Entregado al cliente', tono: 'ok' },
  trabajo_terminar: { titulo: 'Trabajo terminado', tono: 'ok' },
  trabajo_cerrar: { titulo: 'Trabajo cerrado', tono: 'neutra' },
  trabajo_identificar: { titulo: 'Identificado', tono: 'neutra' },
  trabajo_equipo_intercambiar: { titulo: 'Intercambio de equipo', tono: 'aviso' },
  trabajo_equipo_sustituir: { titulo: 'Sustitución por avería', tono: 'aviso' },
  trabajo_entregar_otro: { titulo: 'Se entrega otro equipo en su lugar', tono: 'aviso' },
  prestamo_recoger: { titulo: 'Préstamo recogido, al almacén', tono: 'info' },
  trabajo_confirmar: { titulo: 'Trabajo confirmado por la oficina', tono: 'neutra' },
  trabajo_alcance: { titulo: 'Cambio de equipos del trabajo', tono: 'neutra' },
  // Baja de equipos con motivo (21/12/2026).
  equipo_baja: { titulo: 'Dado de baja', tono: 'aviso' },
  equipo_alta_de_nuevo: { titulo: 'Vuelve a estar de alta', tono: 'info' },
  // Ficha única (23/12/2026): las altas y cambios de datos hechos desde la app (lo que contaba el historial de Datos).
  dato_crear: { titulo: 'Alta del equipo', tono: 'neutra' },
  dato_editar: { titulo: 'Datos cambiados', tono: 'neutra' },
}

/** «Modelo: A → B · Nº de serie: C» con las etiquetas y formatos de Datos; en un alta, solo el valor puesto. */
export function textoCamposDato(datos: Record<string, unknown> | null, alta: boolean): string {
  const campos = datos?.campos
  if (!campos || typeof campos !== 'object') return ''
  return Object.entries(campos as Record<string, { antes?: unknown; despues?: unknown } | null>).map(([nombre, v]) => {
    const campo = DEF.equipos.campos.find((c) => c.nombre === nombre)
    const etiqueta = campo?.etiqueta ?? nombre
    return alta ? `${etiqueta}: ${mostrar(campo, v?.despues ?? null)}` : `${etiqueta}: ${mostrar(campo, v?.antes ?? null)} → ${mostrar(campo, v?.despues ?? null)}`
  }).join(' · ')
}
const textoSituacion: Record<string, string> = {
  EN_CLIENTE: 'en el cliente', RECOGIDO: 'recogido', EN_TALLER: 'en el taller', PARCIAL: 'a medias', TERMINADO: 'terminado', ENTREGADO: 'entregado',
}

/**
 * Lee la ficha de un equipo. Lanza solo si no se puede leer el propio equipo (la pantalla lo dice); el resto, si falla,
 * se anota en `avisos` y la ficha sale con lo demás. `null`: el equipo no existe o este perfil no lo puede ver.
 */
export async function leerFichaEquipo(cliente: SupabaseClient, equipoId: number, nombreTipo: (t: string | null) => string): Promise<FichaEquipo | null> {
  const avisos: string[] = []
  const r = await cliente.from('equipos')
    .select('id, modelo, numero_serie, activo, creado_en, alta_desde, centro_id, centros(id, cliente_id, numero, nombre, poblacion, clientes(id, codigo_erp, nombre))')
    .eq('id', equipoId).maybeSingle()
  if (r.error) throw new Error(r.error.message)
  if (!r.data) return null
  const q = r.data as unknown as { id: number; modelo: string | null; numero_serie: string | null; activo?: boolean | null; creado_en?: string | null
    alta_desde?: string | null; centro_id?: number | null; centros?: (CentroLeido & { id?: number | null; cliente_id?: number | null; clientes: { id?: number | null } | null }) | null }
  const c = q.centros ?? null

  // Situación (la vista ya la calcula) y filas del equipo en los trabajos, a la vez.
  const [vista, filas] = await Promise.all([
    cliente.from('v_equipos_situacion').select('*').eq('equipo_id', equipoId).limit(1)
      .then((x) => { if (x.error) { avisos.push(`dónde está ahora (${x.error.message})`); return null } return ((x.data ?? []) as FilaEquipo[])[0] ?? null }),
    todasLasPaginas<FilaTe>(() => cliente.from('trabajo_equipos')
      .select('id, trabajo_id, situacion, terminado_en, entregado_en, anulado, trabajos(id, tipo, estado, plan_id, donde_se_hace, abierto_en, cerrado_en, anulado_en, tecnico_id)')
      .eq('equipo_id', equipoId).order('id'))
      .catch((e: Error) => { avisos.push(`sus trabajos (${e.message})`); return [] as FilaTe[] }),
  ])
  const vigentes = filas.filter((f) => !f.anulado)
  const trabajos: TrabajoDelEquipo[] = vigentes.map((f) => ({
    fila_id: f.id, trabajo_id: f.trabajo_id, tipo: f.trabajos?.tipo ?? null, estado: f.trabajos?.estado ?? null, plan_id: f.trabajos?.plan_id || null,
    donde_se_hace: f.trabajos?.donde_se_hace ?? null, abierto_en: f.trabajos?.abierto_en ?? null,
    situacion: f.situacion, terminado_en: f.terminado_en, entregado_en: f.entregado_en,
  }))
  const filaIds = vigentes.map((f) => String(f.id))
  const trabajoIds = [...new Set(vigentes.map((f) => String(f.trabajo_id)))]

  // Eventos: los de sus filas, los de sus trabajos (recogida, apertura, cierre), sus entregas, los del propio equipo y los
  // intercambios o sustituciones en que entra o sale. Cada lectura que falla se dice; las que funcionan se enseñan.
  const leer = (que: string, f: () => ConsultaPaginable) => todasLasPaginas<Evento>(f).catch((e: Error) => { avisos.push(`${que} (${e.message})`); return [] as Evento[] })
  const base = () => cliente.from('eventos').select(COLUMNAS_EVENTO)
  const id = String(equipoId)
  const lotes = await Promise.all([
    filaIds.length ? leer('el historial de sus trabajos', () => base().eq('tabla', 'trabajo_equipos').in('registro_id', filaIds).order('id')) : Promise.resolve([]),
    trabajoIds.length ? leer('las recogidas', () => base().eq('tabla', 'trabajos').in('registro_id', trabajoIds)
      .in('tipo', ['trabajo_abrir', 'trabajo_recoger', 'trabajo_cerrar', 'trabajo_terminar']).order('id')) : Promise.resolve([]),
    trabajoIds.length ? leer('las entregas', () => base().eq('tipo', 'trabajo_entregar').in('datos->>trabajo_id', trabajoIds).order('id')) : Promise.resolve([]),
    leer('el historial del equipo', () => base().eq('tabla', 'equipos').eq('registro_id', id).order('id')),
    leer('las sustituciones (entra)', () => base().in('tipo', ['trabajo_equipo_intercambiar', 'trabajo_equipo_sustituir']).eq('datos->>equipo_dejado_id', id).order('id')),
    // Otro equipo en lugar del terminado (01/01/2027): en la historia de los dos, y la recogida del prestado.
    leer('los préstamos y cambios (entra)', () => base().eq('tipo', 'trabajo_entregar_otro').eq('datos->>equipo_dejado_id', id).order('id')),
    leer('los préstamos y cambios (sale)', () => base().eq('tipo', 'trabajo_entregar_otro').eq('datos->>equipo_original_id', id).order('id')),
    leer('los préstamos recogidos', () => base().eq('tipo', 'prestamo_recoger').eq('datos->>equipo_id', id).order('id')),
    leer('las sustituciones (sale)', () => base().eq('tipo', 'trabajo_equipo_intercambiar').eq('datos->>retirado_equipo_id', id).order('id')),
    leer('las sustituciones (avería)', () => base().eq('tipo', 'trabajo_equipo_sustituir').eq('datos->>equipo_averiado_id', id).order('id')),
  ])
  // Ficha única (23/12/2026): la configuración de referencia y los cambios observados también van en el historial (antes, en
  // un historial aparte dentro de «Configuración»). Si no se puede leer, se dice.
  // Historial de trabajos (23/12): el resultado de cada trabajo sale de sus servicios (no anulados). Si no se puede leer, se dice.
  const [configuraciones, servicios, historialPlanes] = await Promise.all([
    leerConfiguraciones(cliente, equipoId)
      .catch((e: Error) => { avisos.push(`la configuración (${e.message})`); return [] as Configuracion[] }),
    trabajoIds.length
      ? todasLasPaginas<ServicioLeido>(() => cliente.from('servicios').select('id, trabajo_id, resultado, fecha, anulado')
        .in('trabajo_id', trabajoIds).eq('anulado', false).order('id'))
        .catch((e: Error) => { avisos.push(`los resultados de sus trabajos (${e.message})`); return [] as ServicioLeido[] })
      : Promise.resolve([] as ServicioLeido[]),
    leerHistorialPlanes(cliente, equipoId, avisos),
  ])
  const porId = new Map<number, Evento>()
  for (const e of lotes.flat()) porId.set(e.id, e)
  const filaPorId = new Map(vigentes.map((f) => [f.id, f]))
  const filasDe = (trabajo: number) => vigentes.filter((f) => f.trabajo_id === trabajo)
  // Solo los eventos que son de este equipo: una recogida o entrega del trabajo que no incluyó su fila no cuenta.
  const eventos = [...porId.values()].filter((e) => {
    if (e.tipo === 'trabajo_recoger') return filasDe(Number(e.registro_id)).some((f) => recogeFila(e, f.id))
    if (e.tipo === 'trabajo_entregar') {
      const ids = Array.isArray(e.datos?.ids) ? (e.datos!.ids as unknown[]).map(entero) : null
      return !ids || filasDe(Number(e.datos?.trabajo_id)).some((f) => ids.includes(f.id))
    }
    return true
  })

  // Nombres de quien lo anotó y de los otros equipos de las sustituciones (si no se pueden leer, se dice el número).
  const tecnicos = vigentes.map((f) => f.trabajos?.tecnico_id).filter((a): a is string => !!a)
  const autores = [...new Set([...eventos.map((e) => e.autor).filter((a): a is string => !!a), ...tecnicos])]
  const otros = new Set<number>()
  for (const e of eventos) for (const k of ['equipo_dejado_id', 'retirado_equipo_id', 'equipo_averiado_id', 'equipo_original_id']) {
    const o = entero(e.datos?.[k]); if (o != null && o !== equipoId) otros.add(o)
  }
  const [us, eqs] = await Promise.all([
    autores.length ? cliente.from('usuarios').select('id, nombre').in('id', autores) : Promise.resolve({ data: [], error: null }),
    otros.size ? cliente.from('equipos').select('id, modelo, numero_serie').in('id', [...otros]) : Promise.resolve({ data: [], error: null }),
  ])
  const nombres = new Map(((us.error ? [] : us.data ?? []) as { id: string; nombre: string }[]).map((u) => [u.id, u.nombre]))
  const equipos = new Map(((eqs.error ? [] : eqs.data ?? []) as { id: number; modelo: string | null; numero_serie: string | null }[]).map((x) => [x.id, x]))

  // Trabajo de cada evento: en los de filas, el de la fila; en los de trabajos, el propio; si no, el que diga el evento.
  const trabajoDe = (e: Evento): number | null => {
    if (e.tabla === 'trabajo_equipos') { const f = filaPorId.get(Number(e.registro_id)); if (f) return f.trabajo_id }
    if (e.tabla === 'trabajos' && e.tipo !== 'trabajo_entregar') return entero(e.registro_id)
    return entero(e.datos?.trabajo_id)
  }
  const tipoDe = new Map(trabajos.map((t) => [t.trabajo_id, t.tipo]))

  const leSustituyo: Sustitucion[] = []
  const haSustituidoA: Sustitucion[] = []
  const lineas: EventoFicha[] = eventos.map((e) => {
    const t = trabajoDe(e)
    const partes: string[] = []
    const trabajoTexto = t != null ? `Trabajo T-${String(t).padStart(5, '0')}${tipoDe.has(t) ? ` · ${nombreTipo(tipoDe.get(t) ?? null)}` : ''}` : ''
    const conocido = TITULOS[e.tipo]
    let titulo = conocido?.titulo ?? e.tipo
    const cuando = e.tipo === 'trabajo_recoger' && typeof e.datos?.fecha === 'string' ? e.datos.fecha
      : e.tipo === 'trabajo_entregar' && typeof e.datos?.fecha === 'string' ? e.datos.fecha
      : e.tipo === 'trabajo_equipo_terminar' && typeof e.datos?.fecha === 'string' ? e.datos.fecha
      : e.tipo === 'trabajo_equipo_intercambiar' && typeof e.datos?.fecha_visita === 'string' ? e.datos.fecha_visita
      : (e.tipo === 'trabajo_entregar_otro' || e.tipo === 'prestamo_recoger') && typeof e.datos?.fecha === 'string' ? e.datos.fecha
      : e.ocurrido_en
    if (e.tipo === 'trabajo_equipo_intercambiar' || e.tipo === 'trabajo_equipo_sustituir') {
      const sust = e.tipo === 'trabajo_equipo_sustituir'
      const entra = entero(e.datos?.equipo_dejado_id)
      const sale = entero(sust ? e.datos?.equipo_averiado_id : e.datos?.retirado_equipo_id)
      if (entra === equipoId) {
        const s = { otro_id: sale, otro: nombreEquipo(sale != null ? equipos.get(sale) : undefined, sale), dia: dia(cuando), tipo: sust ? 'sustitucion' as const : 'intercambio' as const, trabajo_id: t }
        haSustituidoA.push(s)
        titulo = sust ? 'Deja de sustituto' : 'Entra en un intercambio'
        partes.push(`en lugar de ${s.otro}`)
      } else if (sale === equipoId) {
        const s = { otro_id: entra, otro: nombreEquipo(entra != null ? equipos.get(entra) : undefined, entra), dia: dia(cuando), tipo: sust ? 'sustitucion' as const : 'intercambio' as const, trabajo_id: t }
        leSustituyo.push(s)
        titulo = sust ? 'Retirado por avería, a reparación' : 'Retirado en un intercambio, al almacén'
        partes.push(`entra ${s.otro}`)
      }
    }
    if (e.tipo === 'trabajo_entregar_otro') {
      const entra = entero(e.datos?.equipo_dejado_id), original = entero(e.datos?.equipo_original_id), prestado = e.datos?.cobertura === 'TEMPORAL'
      const nombre = (x: number | null) => nombreEquipo(x != null ? equipos.get(x) : undefined, x)
      if (entra === equipoId) { titulo = prestado ? 'Prestado al centro' : 'Se queda en el centro'; partes.push(`en lugar de ${nombre(original)}`) }
      else if (original === equipoId) { titulo = prestado ? 'Se presta otro mientras se entrega' : 'Cambiado por otro, al almacén'; partes.push(`se deja ${nombre(entra)}`) }
    }
    if (e.tipo === 'trabajo_recibir') {
      const n = entero(e.datos?.cantidad); if (n && n > 1) partes.push(`${n} equipos`)
      if (typeof e.datos?.notas === 'string' && e.datos.notas) partes.push(e.datos.notas)
    }
    if (e.tipo === 'trabajo_equipo_situacion' && typeof e.datos?.situacion === 'string') partes.push(`pasa a ${textoSituacion[e.datos.situacion] ?? e.datos.situacion}`)
    if (e.tipo === 'equipo_baja') {
      if (typeof e.datos?.motivo_nombre === 'string') partes.push(e.datos.motivo_nombre)
      if (typeof e.datos?.nota === 'string' && e.datos.nota) partes.push(e.datos.nota)
      const planes = Array.isArray(e.datos?.planes) ? (e.datos!.planes as unknown[]).map(String) : []
      if (planes.length) partes.push(`sale de ${planes.length === 1 ? 'su plan' : 'sus planes'} ${planes.join(', ')}`)
      if (e.datos?.completa_baja_anterior === true) titulo = 'Motivo de la baja anotado'
    }
    if (e.tipo === 'equipo_alta_de_nuevo' && typeof e.datos?.motivo === 'string') partes.push(e.datos.motivo)
    // Cierre de una desinstalación con este equipo ya dado de baja (decisión del 21/12: cuenta como resuelto).
    if (e.tipo === 'trabajo_terminar' && Array.isArray(e.datos?.retirados_dados_de_baja)) {
      const r = (e.datos!.retirados_dados_de_baja as Record<string, unknown>[]).find((x) => entero(x?.equipo_id) === equipoId)
      if (r) { titulo = 'Retirado y dado de baja'; if (typeof r.motivo_nombre === 'string') partes.push(r.motivo_nombre) }
    }
    if (e.tipo === 'trabajo_identificar' && typeof e.datos?.numero_serie === 'string' && e.datos.numero_serie) partes.push(`nº ${e.datos.numero_serie}`)
    if (e.tipo === 'dato_crear' || e.tipo === 'dato_editar') {
      if (e.tipo === 'dato_crear') partes.push('Dado de alta en la app')
      const c = textoCamposDato(e.datos, e.tipo === 'dato_crear')
      partes.push(c || 'Sin cambios en los valores')
    }
    return { clave: `e${e.id}`, cuando, titulo, detalle: partes.join(' · '), trabajo_id: t, trabajo_texto: trabajoTexto, autor: e.autor ? nombres.get(e.autor) ?? null : null, tono: conocido?.tono ?? 'neutra' }
  })
  // Configuración: la referencia (oficina) y los cambios observados en una intervención (con su trabajo).
  for (const c of configuraciones) {
    if (!c.creado_en) continue                     // la base siempre la pone; sin ella no hay dónde colocarla
    const fila = c.trabajo_equipo_id != null ? filaPorId.get(c.trabajo_equipo_id) : undefined
    const t = fila?.trabajo_id ?? null
    lineas.push({ clave: `c${c.id}`, cuando: c.creado_en, tono: 'neutra', autor: null,
      titulo: c.trabajo_equipo_id == null ? 'Configuración de referencia' : 'Cambio de configuración observado',
      detalle: textoConfiguracion(c) || 'Sin valores', trabajo_id: t,
      trabajo_texto: t != null ? `Trabajo T-${String(t).padStart(5, '0')}${tipoDe.has(t) ? ` · ${nombreTipo(tipoDe.get(t) ?? null)}` : ''}` : '' })
  }
  // El alta del equipo (no es un evento: es el propio registro). Si se dio de alta desde la app, ya está su evento
  // («Alta del equipo», con quién y qué datos): no se repite.
  if (q.creado_en && !eventos.some((e) => e.tipo === 'dato_crear')) {
    lineas.push({ clave: 'alta', cuando: q.creado_en, titulo: 'Alta del equipo', trabajo_id: null, trabajo_texto: '', autor: null, tono: 'neutra',
      detalle: q.alta_desde === 'MIGRACION' ? 'Importado del histórico' : q.alta_desde === 'MOVIL' ? 'Dado de alta desde el móvil' : 'Dado de alta en la oficina' })
  }
  lineas.sort((a, b) => (Date.parse(b.cuando.length > 10 ? b.cuando : `${b.cuando}T23:59:59Z`) - Date.parse(a.cuando.length > 10 ? a.cuando : `${a.cuando}T23:59:59Z`)) || b.clave.localeCompare(a.clave))

  // Tipo de SAT del plan actual (12:27): el de su fila en el historial de planes o, si no está ahí, el del propio plan.
  const planActual = vista?.plan_id ?? null
  let modalidadPlan: string | null | undefined
  if (planActual) {
    const enHistorial = historialPlanes.find((p) => p.plan_id === planActual && p.modalidad_sat !== undefined)
    if (enHistorial) modalidadPlan = enHistorial.modalidad_sat
    else {
      const r = await cliente.from('planes').select('id, modalidad_sat').eq('id', planActual).maybeSingle()
      modalidadPlan = !r.error && r.data ? ((r.data as { modalidad_sat?: string | null }).modalidad_sat ?? null) : undefined
    }
  }

  // Historial de trabajos (23/12): una línea por trabajo, del más reciente al más antiguo.
  const historialTrabajos = historialDeTrabajos(vigentes, eventos, servicios, equipoId, (id) => (id ? nombres.get(id) ?? null : null))

  // Mantenimientos y reparaciones: trabajos (no anulados) en los que ha estado este equipo.
  const cuenta = { mantenimientos: 0, reparaciones: 0, otros: 0 }
  for (const t of new Map(trabajos.map((x) => [x.trabajo_id, x])).values()) {
    if (t.estado === 'ANULADO') continue
    if (t.tipo === 'MANTENIMIENTO') cuenta.mantenimientos++
    else if (t.tipo === 'REPARACION') cuenta.reparaciones++
    else cuenta.otros++
  }

  // Días fuera del cliente (dictamen de Codex sobre b4da7c3): intervalos FÍSICOS del equipo. Cada salida (recogida o, si no
  // hubo, entrada en el taller) se cierra con la primera entrega del equipo desde entonces, sea del trabajo que sea (un equipo
  // en un mantenimiento y una reparación a la vez se entrega una vez: la otra fila puede quedarse en TERMINADO; mismo
  // criterio que fn_equipos_ubicacion). Si no ha vuelto, hasta hoy. Los intervalos que se solapan se unen antes de sumar.
  const fuera = diasFueraDelCliente(vigentes.map((f) => ({
    id: f.id, trabajo_id: f.trabajo_id, situacion: f.situacion, entregado_en: f.entregado_en, donde_se_hace: f.trabajos?.donde_se_hace ?? null,
  })), eventos, hoyEnEspana())

  return {
    equipo: { id: q.id, modelo: q.modelo, numero_serie: q.numero_serie, activo: q.activo ?? null, creado_en: q.creado_en ?? null, alta_desde: q.alta_desde ?? null,
      cliente: c?.clientes ? [c.clientes.codigo_erp, c.clientes.nombre].filter(Boolean).join(' ') : null,
      centro: c ? [c.numero ? `centro ${c.numero}` : null, c.nombre, c.poblacion].filter(Boolean).join(' · ') : null,
      centro_id: entero(q.centro_id ?? c?.id), cliente_id: entero(c?.cliente_id ?? c?.clientes?.id) },
    situacion: vista, trabajos, cuenta, fuera, sustituciones: { leSustituyo, haSustituidoA }, eventos: lineas, historialTrabajos, historialPlanes, modalidadPlan, avisos,
  }
}
