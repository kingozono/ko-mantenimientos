// Ficha del plan (#25): vencimiento y situación física de los equipos a la vez, historial y
// conflictos abiertos. Todo se lee de la base de datos (vistas y tablas); aquí solo se junta y
// se redacta. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { leerComentariosAdmin } from './notasCentro'
import { fechaCorta } from './vencimientos'
import { textoEstado } from './ciclo'

export type Plan = {
  id: string
  periodicidad_meses: number | null
  nivel_periodicidad: string
  situacion: string
  reclama: boolean
  fecha_programada: string | null
  nivel_detalle: string
  cantidad_prevista: number | null
  descripcion_equipos: string | null
  donde_se_hace: string
  /** Tipo de SAT habitual (#325); `undefined` si la base aún no tiene la columna. */
  modalidad_sat?: string | null
  notas: string | null
  centros: {
    id?: number
    /** 21/12: para enlazar a la ficha del cliente desde la del plan. */
    cliente_id?: number | null
    nombre: string | null; direccion: string | null; codigo_postal: string | null; poblacion: string | null
    horario?: string | null; comentario_tecnico?: string | null
    telefono: string | null; telefono_movil?: string | null; ubicacion_equipos?: string | null; contacto: string | null; clientes: { nombre: string; codigo_erp: string } | null
  } | null
}

export type Vencimiento = {
  plan_id: string; estado: string; prioridad: string | null; vencimiento: string | null; dias: number | null
  /** Del plan o por una incidencia abierta (#113). */
  reclama?: boolean | null
  ultimo_servicio_vigente: string | null; periodicidad_aplicada: number | null; periodicidad_origen: string | null
}

export type Progreso = {
  trabajo_id: number; plan_id: string; tipo: string; estado: string; nivel_detalle: string | null
  /** De la tabla trabajos (no está en la vista): TALLER o CENTRO del cliente. */
  donde_se_hace?: 'TALLER' | 'CENTRO'
  alcance_vigente: number | null; terminados: number; pendientes: number; pendientes_entrega: number; entregados: number
  completo: boolean
  /** Cierre del trabajo (#151): solo existen cuando la base de datos ya los da; si no, no se ofrece cerrar. */
  se_puede_cerrar?: boolean | null
  motivo_no_cerrable?: string | null
}

export type EquipoTrabajo = {
  id: number; trabajo_id: number; equipo_id: number | null; cantidad: number; situacion: string; anulado: boolean
}

export type Servicio = {
  id: number; trabajo_id: number | null; tipo: string; resultado: string; fecha: string; origen: string
  anulado: boolean; revisar: boolean; notas: string | null
}

export type Evento = {
  id: number; tipo: string; tabla: string | null; registro_id: string | null; datos: Record<string, unknown>
  origen: string; ocurrido_en: string; registrado_en: string; autor?: string | null
}

export type Conflicto = {
  conflicto_id: number; trabajo_id: number; plan_id: string; motivo: string | null
  operacion_movil: string | null; datos_movil: Record<string, unknown> | null
  hecho_en_movil: string; recibido_en: string
  motivo_rectificacion: string | null; rectificado_en: string | null; creado_en: string
}

export type Ficha = {
  plan: Plan
  venc: Vencimiento | null
  trabajos: Progreso[]
  equipos: EquipoTrabajo[]
  servicios: Servicio[]
  eventos: Evento[]
  conflictos: Conflicto[]
  /** Nombre de los equipos que aparecen en intercambios y sustituciones (#177), por id. */
  equiposMovidos: Record<number, string>
  /** Nombre de quien hizo cada intercambio o sustitución, por id de usuario (#177). */
  autoresMovidos: Record<string, string>
  /** Comentario del centro para administración (#188): la base de datos solo lo devuelve a oficina y administración. */
  comentarioAdministracion?: string | null
}

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

export async function cargarFicha(cliente: SupabaseClient, planId: string): Promise<Ficha | null> {
  const plan = comprobar(await cliente.from('planes')
    .select('*, centros(id, cliente_id, nombre, direccion, codigo_postal, poblacion, horario, comentario_tecnico, telefono, telefono_movil, ubicacion_equipos, contacto, clientes(nombre, codigo_erp))')
    .eq('id', planId).maybeSingle()) as Plan | null
  if (!plan) return null

  const [venc, trabajos, servicios, conflictos, evPlan] = await Promise.all([
    cliente.from('v_vencimientos').select('*').eq('plan_id', planId).maybeSingle().then(comprobar),
    cliente.from('v_trabajos_progreso').select('*').eq('plan_id', planId).order('trabajo_id', { ascending: false }).then(comprobar),
    cliente.from('servicios').select('*').eq('plan_id', planId).order('fecha', { ascending: false }).limit(200).then(comprobar),
    cliente.from('v_conflictos_abiertos').select('*').eq('plan_id', planId).order('creado_en').then(comprobar),
    cliente.from('eventos').select('*').eq('datos->>plan_id', planId).order('ocurrido_en', { ascending: false }).limit(200).then(comprobar),
  ])
  const progreso = (trabajos ?? []) as Progreso[]
  const ids = progreso.map((t) => t.trabajo_id)
  // Dónde se hace cada trabajo (taller o centro del cliente): cambia lo que significa «terminado».
  if (ids.length) {
    const donde = comprobar(await cliente.from('trabajos').select('id, donde_se_hace').in('id', ids)) as
      { id: number; donde_se_hace: 'TALLER' | 'CENTRO' }[] | null
    const porId = new Map((donde ?? []).map((d) => [d.id, d.donde_se_hace]))
    for (const t of progreso) t.donde_se_hace = porId.get(t.trabajo_id) ?? 'TALLER'
  }
  const centroId = plan.centros?.id
  const comentarioAdministracion = centroId != null ? (await leerComentariosAdmin(cliente, [centroId])).get(centroId) ?? null : null
  const abiertos = progreso.filter((t) => t.estado === 'ABIERTO').map((t) => t.trabajo_id)

  const [equipos, evTrabajo, evDatos] = ids.length
    ? await Promise.all([
        abiertos.length
          ? cliente.from('trabajo_equipos').select('*').in('trabajo_id', abiertos).eq('anulado', false).then(comprobar)
          : Promise.resolve([]),
        cliente.from('eventos').select('*').eq('tabla', 'trabajos').in('registro_id', ids.map(String))
          .order('ocurrido_en', { ascending: false }).limit(200).then(comprobar),
        cliente.from('eventos').select('*').in('datos->>trabajo_id', ids.map(String))
          .order('ocurrido_en', { ascending: false }).limit(200).then(comprobar),
      ])
    : [[], [], []]

  const porId = new Map<number, Evento>()
  for (const e of [...(evPlan as Evento[] ?? []), ...(evTrabajo as Evento[] ?? []), ...(evDatos as Evento[] ?? [])]) {
    if (eventoDelPlan(e, planId, ids)) porId.set(e.id, e)
  }
  const eventos = [...porId.values()].sort((a, b) => b.ocurrido_en.localeCompare(a.ocurrido_en))

  const { equipos: equiposMovidos, autores: autoresMovidos } = await nombresMovidos(cliente, eventos)

  return {
    plan,
    venc: (venc as Vencimiento | null) ?? null,
    trabajos: progreso,
    equipos: (equipos ?? []) as EquipoTrabajo[],
    servicios: (servicios ?? []) as Servicio[],
    eventos,
    conflictos: (conflictos ?? []) as Conflicto[],
    equiposMovidos,
    autoresMovidos,
    comentarioAdministracion,
  }
}

export const ES_CAMBIO_EQUIPO = (tipo: string) => tipo === 'trabajo_equipo_intercambiar' || tipo === 'trabajo_equipo_sustituir'

/** Nombres de los equipos y de los autores de los eventos de intercambio y sustitución. Si no se leen, se omiten. */
async function nombresMovidos(cliente: SupabaseClient, eventos: Evento[]):
  Promise<{ equipos: Record<number, string>; autores: Record<string, string> }> {
  const ids = new Set<number>()
  const autores = new Set<string>()
  for (const e of eventos) {
    if (!ES_CAMBIO_EQUIPO(e.tipo)) continue
    if (e.autor) autores.add(e.autor)
    for (const k of ['retirado_equipo_id', 'equipo_averiado_id', 'equipo_dejado_id']) {
      const v = Number(e.datos?.[k])
      if (Number.isInteger(v) && v > 0) ids.add(v)
    }
  }
  if (ids.size === 0 && autores.size === 0) return { equipos: {}, autores: {} }
  const [eq, us] = await Promise.all([
    ids.size ? cliente.from('equipos').select('id, modelo, numero_serie').in('id', [...ids]) : Promise.resolve({ data: [], error: null }),
    autores.size ? cliente.from('usuarios').select('id, nombre').in('id', [...autores]) : Promise.resolve({ data: [], error: null }),
  ])
  const equipos = eq.error || !Array.isArray(eq.data) ? {} : Object.fromEntries(
    (eq.data as { id: number; modelo: string | null; numero_serie: string | null }[])
      .map((q) => [q.id, `${q.modelo ?? 'Equipo'}${q.numero_serie ? ` · nº ${q.numero_serie}` : ''}`]))
  const nombres = us.error || !Array.isArray(us.data) ? {} : Object.fromEntries(
    (us.data as { id: string; nombre: string }[]).map((u) => [u.id, u.nombre]))
  return { equipos, autores: nombres }
}

/** Frase del movimiento de un evento de intercambio o sustitución: qué sale y qué entra. */
export function textoCambioEquipo(e: Evento, nombres: Record<number, string>, autores: Record<string, string> = {}): string {
  const quien = ` · por ${(e.autor && autores[e.autor]) || 'usuario no identificado'}`
  const n = (k: string) => { const id = Number(e.datos?.[k]); return nombres[id] ?? (Number.isInteger(id) && id > 0 ? `equipo ${id}` : '—') }
  if (e.tipo === 'trabajo_equipo_intercambiar') {
    return `Entra ${n('equipo_dejado_id')} · sale ${n('retirado_equipo_id')} (al almacén) · el mantenimiento cuenta el ${fechaCorta(String(e.datos?.fecha_visita ?? ''))}${quien}`
  }
  return `Entra ${n('equipo_dejado_id')} · sale ${n('equipo_averiado_id')} (a reparación) · no renueva el plan${quien}`
}

/**
 * ¿Es el evento de este plan? Si trae `datos.trabajo_id`, manda ese trabajo (algunas funciones
 * guardan en `registro_id` otra cosa: p. ej. la entrega guarda el número de filas entregadas).
 * Si no, `datos.plan_id` o, para la tabla trabajos, `registro_id`.
 */
export function eventoDelPlan(e: Evento, planId: string, trabajoIds: number[]): boolean {
  const trabajo = e.datos?.trabajo_id
  if (trabajo !== undefined && trabajo !== null) return trabajoIds.includes(Number(trabajo))
  if (e.datos?.plan_id !== undefined && e.datos?.plan_id !== null) return e.datos.plan_id === planId
  return e.tabla === 'trabajos' && trabajoIds.includes(Number(e.registro_id))
}

/** «AL DÍA · vence 15/12/2026», «FALTA FECHA», «— · BAJA», «VENCIDO · visita 20/01 · vence 15/12/2026» (ciclo anclado). */
export function titularVencimiento(v: Vencimiento | null, situacion: string, fechaVisita: string | null = null): string {
  if (!v) return 'Sin datos de vencimiento'
  if (v.estado === '—') return `— · ${situacion}`
  const estado = textoEstado({ estado: v.estado, fecha_visita: fechaVisita })
  if (!v.vencimiento) return estado
  return `${estado} · vence ${fechaCorta(v.vencimiento)}`
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

const TEXTO_TALLER: Record<string, (n: number) => string> = {
  EN_CLIENTE: (n) => `${plural(n, 'equipo', 'equipos')} en el cliente, por recoger`,
  RECOGIDO: (n) => `${plural(n, 'equipo recogido', 'equipos recogidos')}, camino del taller`,
  EN_TALLER: (n) => `${plural(n, 'equipo', 'equipos')} en taller`,
  PARCIAL: (n) => `${plural(n, 'equipo', 'equipos')} en taller, a medias`,
  TERMINADO: (n) => `${plural(n, 'equipo', 'equipos')} en taller, ${n === 1 ? 'pendiente' : 'pendientes'} de entrega`,
  ENTREGADO: (n) => `${plural(n, 'equipo entregado', 'equipos entregados')}`,
  // 2A: la fila de origen de un traslado (el equipo sigue en otro trabajo).
  TRASLADADO: (n) => `${plural(n, 'equipo pasado', 'equipos pasados')} a otro trabajo`,
}
// En el centro del cliente el equipo no se mueve: «terminado» es «hecho allí», sin entrega pendiente.
export const TEXTO_CENTRO: Record<string, (n: number) => string> = {
  EN_CLIENTE: (n) => `${plural(n, 'equipo', 'equipos')} en el cliente, por mantener allí`,
  RECOGIDO: (n) => `${plural(n, 'equipo recogido', 'equipos recogidos')} (trabajo en el centro del cliente)`,
  EN_TALLER: (n) => `${plural(n, 'equipo', 'equipos')} en taller (trabajo en el centro del cliente)`,
  // D-T2 = C: a medias puede estar allí o en el taller (recibido sin cambiar el trabajo): no se inventa dónde.
  PARCIAL: (n) => `${plural(n, 'equipo', 'equipos')} a medias (trabajo en el centro del cliente)`,
  TERMINADO: (n) => `${plural(n, 'equipo mantenido', 'equipos mantenidos')} en el cliente`,
  ENTREGADO: (n) => `${plural(n, 'equipo', 'equipos')} en el cliente, terminados`,
  TRASLADADO: (n) => `${plural(n, 'equipo pasado', 'equipos pasados')} a otro trabajo`,
}
export const ORDEN_SITUACION = ['TERMINADO', 'PARCIAL', 'EN_TALLER', 'RECOGIDO', 'EN_CLIENTE', 'ENTREGADO', 'TRASLADADO']

/**
 * Dónde están los equipos de los trabajos abiertos, en frases: «2 equipos en taller, pendientes de
 * entrega». Si el alcance tiene más equipos de los anotados, se dice cuántos faltan por anotar.
 */
export function situacionFisica(trabajos: Progreso[], equipos: EquipoTrabajo[]): string[] {
  const abiertos = trabajos.filter((t) => t.estado === 'ABIERTO')
  if (abiertos.length === 0) return ['Sin trabajos abiertos: los equipos están en el cliente.']
  const donde = new Map(abiertos.map((t) => [t.trabajo_id, t.donde_se_hace === 'CENTRO' ? 'CENTRO' : 'TALLER']))
  const suma = new Map<string, number>()            // clave: «TALLER|TERMINADO», «CENTRO|TERMINADO»…
  for (const e of equipos) {
    const d = donde.get(e.trabajo_id)
    if (e.anulado || !d) continue
    const k = `${d}|${e.situacion}`
    suma.set(k, (suma.get(k) ?? 0) + e.cantidad)
  }
  const frases: string[] = []
  for (const d of ['TALLER', 'CENTRO'] as const) {
    const textos = d === 'CENTRO' ? TEXTO_CENTRO : TEXTO_TALLER
    for (const s of ORDEN_SITUACION) {
      const n = suma.get(`${d}|${s}`)
      if (n) frases.push(textos[s](n))
    }
  }
  const anotados = [...suma.values()].reduce((a, b) => a + b, 0)
  const previstos = abiertos.reduce((a, t) => a + (t.alcance_vigente ?? 0), 0)
  if (previstos > anotados) frases.push(`${plural(previstos - anotados, 'equipo previsto', 'equipos previstos')} sin anotar todavía`)
  if (frases.length === 0) frases.push('Trabajo abierto, sin equipos anotados todavía.')
  return frases
}

const NOMBRE_EVENTO: Record<string, string> = {
  trabajo_abrir: 'Trabajo abierto',
  trabajo_recoger: 'Recogida',
  trabajo_identificar: 'Equipo identificado',
  trabajo_equipo_terminar: 'Equipo terminado',
  trabajo_equipo_situacion: 'Cambio de situación de un equipo',
  trabajo_alcance_ajustar: 'Ajuste del alcance',
  trabajo_registrar_resultado: 'Resultado registrado',
  trabajo_entregar: 'Entrega',
  trabajo_equipo_intercambiar: 'Intercambio de equipo en la visita',
  trabajo_equipo_sustituir: 'Sustitución de equipo en la incidencia',
  trabajo_entregar_otro: 'Se entrega otro equipo en su lugar',
  prestamo_recoger: 'Equipo prestado recogido',
  trabajo_confirmar: 'Trabajo del técnico confirmado',
  aviso_enganchar: 'Aviso del cliente enlazado al trabajo',
  aviso_responder: 'Respuesta al aviso del cliente',
  trabajo_equipo_diagnosticar: 'Diagnóstico de un equipo',
  trabajo_pieza_marcar: 'Pieza cambiada',
  trabajo_pieza_quitar: 'Pieza quitada',
  trabajo_cerrar: 'Trabajo cerrado',
  trabajo_anular: 'Trabajo anulado',
  parada_cancelar: 'Visita cancelada',
  rectificar: 'Rectificación',
  movil_en_conflicto: 'Anotación del móvil en conflicto',
  conflicto_resolver: 'Conflicto resuelto',
  albaran_vincular: 'Albarán vinculado',
  pedidos_generar: 'Pedido para el ERP',
  MIGRACION_SERVICIO: 'Servicio cargado del Excel',
  MIGRACION_SERVICIO_ANULADO: 'Servicio del Excel anulado',
  servicio_historico_guardar: 'Servicio histórico guardado',
}
export const nombreEvento = (tipo: string) => NOMBRE_EVENTO[tipo] ?? tipo

const NOMBRE_OPERACION: Record<string, string> = {
  trabajo_abrir: 'abrir el trabajo',
  trabajo_recoger: 'registrar la recogida',
  trabajo_identificar: 'identificar un equipo',
  trabajo_equipo_terminar: 'terminar un equipo',
  trabajo_equipo_situacion: 'cambiar la situación de un equipo',
  trabajo_registrar_resultado: 'registrar el resultado',
  trabajo_entregar: 'registrar la entrega',
  trabajo_equipo_intercambiar: 'intercambiar un equipo',
  trabajo_equipo_sustituir: 'sustituir un equipo',
  trabajo_entregar_otro: 'entregar otro equipo en su lugar',
  prestamo_recoger: 'recoger el equipo prestado',
  aviso_responder: 'contestar el aviso del cliente',
  trabajo_equipo_diagnosticar: 'diagnosticar un equipo',
  trabajo_pieza_marcar: 'anotar una pieza cambiada',
  trabajo_pieza_quitar: 'quitar una pieza anotada',
  rectificar: 'rectificar',
}
export const nombreOperacion = (op: string | null) => (op ? NOMBRE_OPERACION[op] ?? op : '?')

export const fechaHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'
