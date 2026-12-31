// Preparar salida (#26). La oficina edita directamente salidas y paradas (datos de organización):
// crear la salida, añadir paradas, ordenarlas, poner técnico y confirmarla.
// Confirmar SOLO cambia el estado de la salida: no toca trabajos ni servicios (nada queda «realizado»).
import type { SupabaseClient } from '@supabase/supabase-js'

// (lib/ruta.ts la reexporta: una sola copia.)
export type Accion = 'RECOGIDA' | 'ENTREGA' | 'MANTENIMIENTO_CENTRO' | 'REPARACION' | 'PRESUPUESTO'

import { hoyEnEspana } from './fechas'
import { faltaCanceladaEn } from './ruta'
import { todas, zonaNivel2 } from './vencimientos'
export { hoyEnEspana }

export type EstadoSalida = 'PREPARADA' | 'CONFIRMADA' | 'EN_CURSO' | 'CERRADA' | 'ANULADA'

export type Tecnico = { id: string; nombre: string }

export type ParadaEdicion = {
  id?: number                 // sin id: aún no guardada (se puede quitar)
  clave?: string              // solo en pantalla: identifica una parada recién añadida
  accionManual?: boolean      // solo en pantalla: la oficina eligió la acción (no se propone otra)
  plan_id: string
  trabajo_id: number | null
  accion: Accion
  cita_hora: string | null    // HH:MM
  notas: string | null
  confirmacion?: string
  etiqueta: string            // «Cliente · Centro» para la pantalla
  /** Solo en pantalla (21/12): datos del centro para ordenar de un vistazo. Pueden faltar. */
  centro?: string | null
  cliente?: string | null
  poblacion?: string | null
  zona?: string | null        // código de zona del centro (NN.NN…), si tiene
  /** Parada nueva que vuelve a poner una aplazada («Pospuestos», 21/12): se guarda como `parada_origen_id` al crearla. */
  parada_origen_id?: number | null
  /** Visita cancelada (#310, 070000): solo se lee para decidir acciones (no se guarda con la salida). Sin la columna, falta. */
  cancelada_en?: string | null
}

export type SalidaEdicion = {
  id: number | null
  fecha: string
  tecnico_id: string | null
  estado: EstadoSalida
  notas: string | null
  paradas: ParadaEdicion[]
}

export type ZonaSalida = { codigo: string; nombre: string }
/** `zonas`: las zonas que visita, en el orden de sus paradas (22/12). */
export type ResumenSalida = { id: number; fecha: string; tecnico_id: string | null; estado: EstadoSalida; paradas: number; zonas: ZonaSalida[] }

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as T
}

export async function cargarTecnicos(cliente: SupabaseClient): Promise<Tecnico[]> {
  return comprobar(await cliente.from('usuarios').select('id, nombre').eq('rol', 'tecnico').eq('activo', true).order('nombre')) as Tecnico[]
}

/**
 * Técnico por defecto: el predeterminado de la empresa si está activo (#306). Si no, si solo hay uno activo,
 * ese. Si hay varios, el de la última salida preparada (sigue siendo quien suele salir) y, si no, el primero
 * por nombre. Siempre se puede cambiar en el selector.
 */
export function tecnicoPorDefecto(tecnicos: Tecnico[], ultimaSalidaTecnico: string | null, predeterminado: string | null = null): string | null {
  if (tecnicos.length === 0) return null
  if (predeterminado && tecnicos.some((t) => t.id === predeterminado)) return predeterminado
  if (tecnicos.length === 1) return tecnicos[0].id
  if (ultimaSalidaTecnico && tecnicos.some((t) => t.id === ultimaSalidaTecnico)) return ultimaSalidaTecnico
  return tecnicos[0].id
}

/**
 * Por qué se propone ese técnico (#306): se muestra bajo el selector de una salida nueva. `predeterminado`:
 * el configurado (null si no hay; `undefined` si la base aún no lo admite).
 */
export function motivoTecnicoPorDefecto(tecnicos: Tecnico[], ultimaSalidaTecnico: string | null, predeterminado: string | null | undefined): string {
  if (tecnicos.length === 0) return 'No hay técnicos activos.'
  if (predeterminado && tecnicos.some((t) => t.id === predeterminado)) return 'Propuesto: técnico predeterminado de la empresa.'
  const antes = predeterminado ? 'El técnico predeterminado de la empresa no está activo: ' : predeterminado === null ? 'Sin técnico predeterminado configurado: ' : ''
  const regla = tecnicos.length === 1 ? 'se propone el único técnico activo.'
    : ultimaSalidaTecnico && tecnicos.some((t) => t.id === ultimaSalidaTecnico) ? 'se propone el técnico de la última salida.'
    : 'se propone el primer técnico activo por nombre.'
  const texto = antes + regla
  return texto.charAt(0).toUpperCase() + texto.slice(1) + ' Puedes cambiarlo.'
}

export async function ultimoTecnico(cliente: SupabaseClient): Promise<string | null> {
  const r = comprobar(await cliente.from('salidas').select('tecnico_id').neq('estado', 'ANULADA')
    .order('id', { ascending: false }).limit(1)) as { tecnico_id: string | null }[]
  return r[0]?.tecnico_id ?? null
}

export type FiltroSalidas = { desde: string; hasta?: string; anuladas?: boolean }

/** Salidas entre dos fechas (inclusive). Por defecto, sin las anuladas; las futuras de la más próxima a la más lejana y el pasado de la más reciente a la más antigua. */
export async function listarSalidas(cliente: SupabaseClient, filtro: string | FiltroSalidas): Promise<ResumenSalida[]> {
  const f: FiltroSalidas = typeof filtro === 'string' ? { desde: filtro } : filtro
  let q = cliente.from('salidas').select('id, fecha, tecnico_id, estado').gte('fecha', f.desde)
  if (f.hasta) q = q.lte('fecha', f.hasta)
  if (!f.anuladas) q = q.neq('estado', 'ANULADA')
  const descendente = f.desde < hoyEnEspana()
  const salidas = comprobar(await q.order('fecha', { ascending: !descendente }).order('id', { ascending: !descendente })) as Omit<ResumenSalida, 'paradas' | 'zonas'>[]
  if (salidas.length === 0) return []
  const [paradas, nombres] = await Promise.all([leerParadasConZona(cliente, salidas.map((s) => s.id)), leerNombresZona(cliente)])
  return salidas.map((s) => {
    const suyas = paradas.filter((p) => p.salida_id === s.id)
    return { ...s, paradas: suyas.length, zonas: zonasDeParadas(suyas, nombres) }
  })
}

type ParadaConZona = { salida_id: number; orden: number; planes: { centros: { zona_codigo: string | null } | null } | null }
const PAGINA = 1000
const TROZO_IDS = 150

/** Paradas de esas salidas con la zona de su centro (la misma lectura que «Preparar salida»). Por trozos de ids y de
 *  1000 en 1000 (límite de la API), para que «Todas» no se quede corta. */
async function leerParadasConZona(cliente: SupabaseClient, ids: number[]): Promise<ParadaConZona[]> {
  const filas: ParadaConZona[] = []
  for (let i = 0; i < ids.length; i += TROZO_IDS) {
    const trozo = ids.slice(i, i + TROZO_IDS)
    for (let desde = 0; ; desde += PAGINA) {
      const datos = comprobar(await cliente.from('paradas').select('id, salida_id, orden, planes(centros(zona_codigo))')
        .in('salida_id', trozo).order('salida_id').order('orden').order('id').range(desde, desde + PAGINA - 1)) as unknown as ParadaConZona[]
      filas.push(...datos)
      if (datos.length < PAGINA) break
    }
  }
  return filas
}

/** Nombres de las zonas para el `title`. Si no se pueden leer, se enseñan solo los códigos (no es imprescindible). */
async function leerNombresZona(cliente: SupabaseClient): Promise<Map<string, string>> {
  try {
    const zonas = await todas<{ codigo: string; nombre: string | null }>(cliente, 'zonas', 'codigo, nombre', 'codigo')
    return new Map(zonas.map((z) => [z.codigo, z.nombre ?? '']))
  } catch {
    return new Map()
  }
}

/** Zonas distintas (nivel NN.NN, como en «Preparar salida») en el orden de las paradas. Sin zona: no se inventa. */
export function zonasDeParadas(paradas: ParadaConZona[], nombres: Map<string, string> = new Map()): ZonaSalida[] {
  const vistas: ZonaSalida[] = []
  for (const p of [...paradas].sort((a, b) => a.orden - b.orden)) {
    const codigo = zonaNivel2(p.planes?.centros?.zona_codigo ?? null)
    if (codigo && !vistas.some((z) => z.codigo === codigo)) vistas.push({ codigo, nombre: nombres.get(codigo) ?? '' })
  }
  return vistas
}

type FilaParada = {
  id: number; plan_id: string; trabajo_id: number | null; accion: Accion; cita_hora: string | null; notas: string | null
  confirmacion: string; orden: number; cancelada_en?: string | null
  planes: { centros: { nombre: string | null; poblacion?: string | null; zona_codigo?: string | null; clientes: { nombre: string } | null } | null } | null
}

export async function cargarSalida(cliente: SupabaseClient, id: number): Promise<SalidaEdicion | null> {
  const s = comprobar(await cliente.from('salidas').select('id, fecha, tecnico_id, estado, notas').eq('id', id).maybeSingle()) as
    Omit<SalidaEdicion, 'paradas'> | null
  if (!s) return null
  // `cancelada_en` (070000) para no ofrecer acciones sobre una visita cancelada (P1 de Codex, #599). Solo se tolera su ausencia.
  const leer = (conCancelada: boolean) => cliente.from('paradas')
    .select('id, plan_id, trabajo_id, accion, cita_hora, notas, confirmacion, orden, ' + (conCancelada ? 'cancelada_en, ' : '') +
      'planes(centros(nombre, poblacion, zona_codigo, clientes(nombre)))')
    .eq('salida_id', id).order('orden')
  let lectura = await leer(true)
  if (lectura.error && faltaCanceladaEn(lectura.error)) lectura = await leer(false)
  const filas = comprobar(lectura) as unknown as FilaParada[]
  return {
    ...s,
    paradas: filas.sort((a, b) => a.orden - b.orden).map((f) => ({
      id: f.id, plan_id: f.plan_id, trabajo_id: f.trabajo_id, accion: f.accion, cita_hora: f.cita_hora?.slice(0, 5) ?? null,
      notas: f.notas, confirmacion: f.confirmacion, ...(f.cancelada_en !== undefined ? { cancelada_en: f.cancelada_en } : {}),
      etiqueta: [f.planes?.centros?.clientes?.nombre, f.planes?.centros?.nombre].filter(Boolean).join(' · '),
      centro: f.planes?.centros?.nombre ?? null, cliente: f.planes?.centros?.clientes?.nombre ?? null,
      poblacion: f.planes?.centros?.poblacion ?? null, zona: f.planes?.centros?.zona_codigo ?? null,
    })),
  }
}

/** Acción propuesta al añadir un plan: entrega si tiene equipos terminados por entregar; en el centro si se mantiene allí. */
export function accionPropuesta(dondeSeHace: string | undefined, trabajoConEntrega: number | null): Accion {
  if (trabajoConEntrega) return 'ENTREGA'
  return dondeSeHace === 'CENTRO' ? 'MANTENIMIENTO_CENTRO' : 'RECOGIDA'
}

/** Sube o baja una parada en la lista (solo en pantalla; se guarda con «Guardar»). */
export function mover<T>(lista: T[], i: number, paso: -1 | 1): T[] {
  const j = i + paso
  if (j < 0 || j >= lista.length) return lista
  const copia = [...lista]
  ;[copia[i], copia[j]] = [copia[j], copia[i]]
  return copia
}

/** Lleva la parada de la posición `desde` a la posición `hasta` (arrastrar con el ratón; solo en pantalla). */
export function moverA<T>(lista: T[], desde: number, hasta: number): T[] {
  if (desde === hasta || desde < 0 || hasta < 0 || desde >= lista.length || hasta >= lista.length) return lista
  const copia = [...lista]
  const [x] = copia.splice(desde, 1)
  copia.splice(hasta, 0, x)
  return copia
}

// Al reordenar, (salida_id, orden) es único y no se puede aplazar la comprobación: primero se
// apartan las paradas guardadas a posiciones provisionales LIBRES (por encima del mayor orden que
// haya ahora en la base de datos, sea cual sea la lista) y después se ponen en su sitio.

/**
 * Guarda la salida y sus paradas en el orden de la lista. Devuelve el id de la salida.
 * No es una transacción (son varias peticiones): por eso, cada cosa que queda guardada se anota en
 * la copia que se va pasando a `progreso` (id de la salida y de cada parada insertada). Si falla a
 * mitad, la pantalla se queda con esos id y el reintento actualiza lo ya guardado en vez de volver
 * a crearlo: ni salidas ni paradas duplicadas.
 */
export async function guardarSalida(
  cliente: SupabaseClient, original: SalidaEdicion, progreso: (s: SalidaEdicion) => void = () => {},
): Promise<number> {
  if (original.estado === 'EN_CURSO' || original.estado === 'CERRADA' || original.estado === 'ANULADA') {
    throw new Error('Esta salida ya no se puede cambiar')
  }
  if (!original.fecha) throw new Error('Falta la fecha')
  const s: SalidaEdicion = { ...original, paradas: original.paradas.map((p) => ({ ...p })) }
  const datos = { fecha: s.fecha, tecnico_id: s.tecnico_id, notas: s.notas?.trim() || null }

  if (s.id === null) {
    const r = await cliente.from('salidas').insert({ ...datos, estado: 'PREPARADA' }).select('id').single()
    s.id = (comprobar(r) as { id: number }).id
    progreso({ ...s, paradas: s.paradas.map((p) => ({ ...p })) })
  } else {
    comprobar(await cliente.from('salidas').update(datos).eq('id', s.id))
  }
  const id = s.id

  const guardadas = s.paradas.filter((p) => p.id !== undefined)
  if (guardadas.length) {
    const mayor = comprobar(await cliente.from('paradas').select('orden').eq('salida_id', id)
      .order('orden', { ascending: false }).limit(1)) as { orden: number }[]
    const base = Math.max(mayor[0]?.orden ?? 0, s.paradas.length)
    for (const [n, p] of guardadas.entries()) {
      comprobar(await cliente.from('paradas').update({ orden: base + n + 1 }).eq('id', p.id!))
    }
  }
  for (const [i, p] of s.paradas.entries()) {
    const valores = { plan_id: p.plan_id, trabajo_id: p.trabajo_id, accion: p.accion, cita_hora: p.cita_hora || null,
      notas: p.notas?.trim() || null, orden: i + 1 }
    if (p.id !== undefined) {
      comprobar(await cliente.from('paradas').update(valores).eq('id', p.id))
    } else {
      const origen = p.parada_origen_id != null ? { parada_origen_id: p.parada_origen_id } : {}
      const r = await cliente.from('paradas').insert({ ...valores, ...origen, salida_id: id }).select('id').single()
      p.id = (comprobar(r) as { id: number }).id
      progreso({ ...s, paradas: s.paradas.map((x) => ({ ...x })) })
    }
  }
  return id
}

/** Confirmar: solo el estado de la salida. No toca trabajos, servicios ni vencimientos. */
export async function confirmarSalida(cliente: SupabaseClient, id: number): Promise<void> {
  comprobar(await cliente.from('salidas').update({ estado: 'CONFIRMADA' }).eq('id', id).eq('estado', 'PREPARADA'))
}

/**
 * Cerrar la salida (decisión 06/12/2026): la salida pasa a CERRADA y los equipos recogidos de sus paradas de
 * recogida llegan solos al taller. Lo hace la base de datos en una sola operación (fn_salida_cerrar); devuelve
 * cuántos equipos han llegado. Con la misma clave, repetir no cambia nada.
 */
type FilaEquipo = { trabajo_id: number; situacion: string; anulado?: boolean }
type FilaServicio = { trabajo_id: number | null; anulado?: boolean }

/** Paradas sin registrar al terminar la salida (#279). Ninguna parada aplazada cuenta. Del resto:
 *  · sin trabajo enlazado: no consta nada registrado;
 *  · recogida: algún equipo todavía en el cliente, o ninguno registrado;
 *  · entrega: algún equipo terminado (o parcial) sin entregar;
 *  · mantenimiento en el centro, reparación y presupuesto: ningún servicio (resultado) vigente de su trabajo. */
export function paradasSinRegistrar(paradas: ParadaEdicion[], equipos: FilaEquipo[], servicios: FilaServicio[]): ParadaEdicion[] {
  return paradas.filter((p) => {
    if (p.id === undefined || p.confirmacion === 'APLAZADA' || p.cancelada_en) return false
    if (p.trabajo_id == null) return true
    const suyas = equipos.filter((f) => f.trabajo_id === p.trabajo_id && !f.anulado)
    if (p.accion === 'RECOGIDA') return suyas.length === 0 || suyas.some((f) => f.situacion === 'EN_CLIENTE')
    if (p.accion === 'ENTREGA') return suyas.some((f) => f.situacion === 'TERMINADO' || f.situacion === 'PARCIAL')
    return !servicios.some((s) => s.trabajo_id === p.trabajo_id && !s.anulado)
  })
}

/**
 * Recogidas a medias (30/12): visitas con algún equipo que ya consta recogido y aún no está en el taller. No se pueden posponer desde el fin
 * de salida: al terminar, la base no mira las visitas pospuestas y esos equipos se quedarían sin entrar. Devuelve los id de las paradas.
 */
export async function paradasConRecogidos(cliente: SupabaseClient, paradas: ParadaEdicion[]): Promise<Set<number>> {
  const recogidas = paradas.filter((p) => p.id !== undefined && p.accion === 'RECOGIDA')
  if (recogidas.length === 0) return new Set()
  const sinEnlace = [...new Set(recogidas.filter((p) => p.trabajo_id == null).map((p) => p.plan_id))]
  const delPlan = sinEnlace.length
    ? (comprobar(await cliente.from('trabajos').select('id, plan_id').in('plan_id', sinEnlace).eq('estado', 'ABIERTO')) as { id: number; plan_id: string }[])
    : []
  const ids = [...new Set([...recogidas.map((p) => p.trabajo_id).filter((x): x is number => x != null), ...delPlan.map((t) => Number(t.id))])]
  if (ids.length === 0) return new Set()
  const filas = comprobar(await cliente.from('trabajo_equipos').select('trabajo_id').in('trabajo_id', ids).eq('situacion', 'RECOGIDO').eq('anulado', false)) as { trabajo_id: number }[]
  const con = new Set(filas.map((f) => Number(f.trabajo_id)))
  return new Set(recogidas.filter((p) => (p.trabajo_id != null ? con.has(Number(p.trabajo_id))
    : delPlan.some((t) => t.plan_id === p.plan_id && con.has(Number(t.id))))).map((p) => p.id!))
}

/** Qué falta en una parada sin registrar, para el aviso. */
export function faltaEnParada(p: Pick<ParadaEdicion, 'accion' | 'trabajo_id'>): string {
  if (p.trabajo_id == null) return 'sin trabajo enlazado: no consta nada registrado de esta visita'
  if (p.accion === 'RECOGIDA') return 'recogida sin registrar'
  if (p.accion === 'ENTREGA') return 'entrega sin registrar'
  return 'resultado sin registrar'
}

// ── #395: paradas sin trabajo enlazado ─────────────────────────────────────────────────────────────────────────────
// Hoy casi todas las paradas se guardan sin `trabajo_id` (#236). El plan SUGIERE el trabajo, pero por sí solo no
// acredita que la visita se hiciera: hace falta evidencia de ESTA visita. Solo cuentan la recogida y la entrega:
//   · un registro (`trabajo_recoger` / `trabajo_entregar`) de un trabajo del plan que diga desde qué visita se hizo
//     (`datos.parada_id`) y sea esta parada; o, si no lo dice,
//   · uno con la fecha de la salida, siempre que no haya ambigüedad: un solo trabajo del plan con registros ese día y
//     ninguna otra parada activa del mismo plan y la misma acción ese día (en esta salida o en otra no anulada).
// Un registro que dice venir de otra visita, de otro día (operación posterior o entrega histórica) o ambiguo no
// acredita nada: la parada sigue «sin registrar». Si algo no se puede leer, null (la pantalla pide confirmar sin lista).
// Si `parada_id` y la fecha discrepan (dice esta visita pero es de otro día), NO prevalece ninguno: es una lectura
// ambigua y la parada sigue avisándose (P1 de R13 sobre 53467ae; mientras no haya un criterio probado).
// Acreditar la visita NO es completarla (P1 de R13 sobre 53467ae): con la visita atribuida a un trabajo, se aplica el
// mismo cálculo de pendientes que a una parada enlazada (paradasSinRegistrar): una recogida con unidades aún en el
// cliente o una entrega con unidades terminadas sin entregar se siguen avisando.
export type RegistroVisita = { tipo: 'trabajo_recoger' | 'trabajo_entregar'; trabajo_id: number; fecha: string | null; parada_id: number | null }
export type ContextoSinEnlace = {
  fecha: string                                  // fecha de la salida (AAAA-MM-DD)
  trabajosDelPlan: Record<string, number[]>      // plan → trabajos de ese plan
  registros: RegistroVisita[]                    // recogidas y entregas de esos trabajos
  rivales: Record<string, number>                // «plan|acción» → paradas activas ese día (esta salida y las otras)
}

const TIPO_DE_ACCION: Partial<Record<Accion, RegistroVisita['tipo']>> = { RECOGIDA: 'trabajo_recoger', ENTREGA: 'trabajo_entregar' }

/** Trabajo al que se atribuye ESTA parada (sin trabajo enlazado) por evidencia de su visita, o null si no hay
 *  evidencia o es ambigua. Solo recogida y entrega. No dice si la visita se completó: eso lo decide después el mismo
 *  cálculo de pendientes que las paradas enlazadas. */
export function trabajoDeVisita(p: Pick<ParadaEdicion, 'id' | 'plan_id' | 'accion'>, c: ContextoSinEnlace): number | null {
  const tipo = TIPO_DE_ACCION[p.accion]
  if (!tipo || p.id === undefined) return null
  const trabajos = new Set(c.trabajosDelPlan[p.plan_id] ?? [])
  const suyos = c.registros.filter((r) => r.tipo === tipo && trabajos.has(r.trabajo_id))
  const unico = (rs: RegistroVisita[]) => { const t = new Set(rs.map((r) => r.trabajo_id)); return t.size === 1 ? rs[0].trabajo_id : null }
  // 1. El registro dice desde qué visita se hizo. Si es esta pero de otro día (discrepan visita y fecha), ambiguo.
  const deEsta = suyos.filter((r) => r.parada_id === p.id)
  if (deEsta.length > 0) return deEsta.every((r) => r.fecha === c.fecha) ? unico(deEsta) : null
  // 2. Sin visita indicada: misma fecha, un solo trabajo y ninguna otra visita activa del plan con esa acción ese día.
  const delDia = suyos.filter((r) => r.parada_id == null && r.fecha === c.fecha)
  if (delDia.length === 0) return null
  if ((c.rivales[`${p.plan_id}|${p.accion}`] ?? 0) !== 1) return null
  return unico(delDia)
}

/** ¿Hay evidencia de que ESTA parada (sin trabajo enlazado) es de un trabajo concreto? (solo atribución). */
export function visitaAcreditada(p: Pick<ParadaEdicion, 'id' | 'plan_id' | 'accion'>, c: ContextoSinEnlace): boolean {
  return trabajoDeVisita(p, c) !== null
}

/** Fecha en España (AAAA-MM-DD) de un instante. */
function fechaMadrid(instante: string | null | undefined): string | null {
  if (!instante) return null
  const d = new Date(instante)
  if (Number.isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

type FilaEvento = { tipo: string; tabla: string | null; registro_id: string | null; datos: Record<string, unknown> | null; ocurrido_en: string | null }

/** Recogida o entrega de un evento: su trabajo, su fecha (la del registro o, si no, la del momento) y su visita. */
export function registroDeEvento(e: FilaEvento): RegistroVisita | null {
  if (e.tipo !== 'trabajo_recoger' && e.tipo !== 'trabajo_entregar') return null
  const d = e.datos ?? {}
  const num = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && /^[0-9]{1,18}$/.test(v))) ? Number(v) : null
  const trabajo = num(d.trabajo_id) ?? (e.tabla === 'trabajos' ? num(e.registro_id) : null)
  if (trabajo == null) return null
  const fecha = typeof d.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.fecha) ? d.fecha : fechaMadrid(e.ocurrido_en)
  return { tipo: e.tipo, trabajo_id: trabajo, fecha, parada_id: num(d.parada_id) }
}

/** Lee lo necesario para acreditar las paradas sin trabajo enlazado. null si algo no se puede leer. Solo lecturas. */
async function leerContextoSinEnlace(cliente: SupabaseClient, sinEnlace: ParadaEdicion[]): Promise<ContextoSinEnlace | null> {
  const ok = <T,>(r: { data: unknown; error: unknown }): T[] | null => (r.error || !Array.isArray(r.data) ? null : r.data as T[])
  const ids = sinEnlace.map((p) => p.id).filter((x): x is number => x !== undefined)
  const pr = ok<{ id: number; salida_id: number }>(await cliente.from('paradas').select('id, salida_id').in('id', ids))
  const salidaId = pr?.[0]?.salida_id
  if (!pr || salidaId == null || pr.some((x) => x.salida_id !== salidaId)) return null
  const sa = ok<{ id: number; fecha: string }>(await cliente.from('salidas').select('id, fecha').eq('id', salidaId))
  const fecha = sa?.[0]?.fecha
  if (!fecha) return null
  const planes = [...new Set(sinEnlace.map((p) => p.plan_id))]
  const [tr, mismoDia] = await Promise.all([
    cliente.from('trabajos').select('id, plan_id').in('plan_id', planes),
    cliente.from('salidas').select('id, estado').eq('fecha', fecha),
  ])
  const trabajos = ok<{ id: number; plan_id: string }>(tr)
  const salidasDia = ok<{ id: number; estado: string }>(mismoDia)
  if (!trabajos || !salidasDia) return null
  const delDia = salidasDia.filter((x) => x.estado !== 'ANULADA').map((x) => x.id)
  const idsTrabajos = trabajos.map((t) => String(t.id))
  const [pd, rec, ent] = await Promise.all([
    delDia.length ? cliente.from('paradas').select('id, salida_id, plan_id, accion, confirmacion').in('salida_id', delDia) : Promise.resolve({ data: [], error: null }),
    idsTrabajos.length ? cliente.from('eventos').select('tipo, tabla, registro_id, datos, ocurrido_en').eq('tipo', 'trabajo_recoger').eq('tabla', 'trabajos').in('registro_id', idsTrabajos) : Promise.resolve({ data: [], error: null }),
    idsTrabajos.length ? cliente.from('eventos').select('tipo, tabla, registro_id, datos, ocurrido_en').eq('tipo', 'trabajo_entregar').in('datos->>trabajo_id', idsTrabajos) : Promise.resolve({ data: [], error: null }),
  ])
  const paradasDia = ok<{ plan_id: string; accion: Accion; confirmacion: string | null }>(pd)
  const eventos = [ok<FilaEvento>(rec), ok<FilaEvento>(ent)]
  if (!paradasDia || eventos.some((x) => x == null)) return null
  const trabajosDelPlan: Record<string, number[]> = {}
  for (const t of trabajos) (trabajosDelPlan[t.plan_id] ??= []).push(t.id)
  const rivales: Record<string, number> = {}
  for (const x of paradasDia) if (x.confirmacion !== 'APLAZADA') rivales[`${x.plan_id}|${x.accion}`] = (rivales[`${x.plan_id}|${x.accion}`] ?? 0) + 1
  const registros = eventos.flat().map((e) => registroDeEvento(e as FilaEvento)).filter((r): r is RegistroVisita => r != null)
  return { fecha, trabajosDelPlan, registros, rivales }
}

/** Lee la situación de los equipos y los servicios de los trabajos de las paradas y devuelve las que siguen
 *  sin registrar. Las paradas sin trabajo enlazado solo dejan de avisarse con evidencia de esa visita (#395).
 *  Si no se puede leer, null: la pantalla pide confirmar igualmente, sin lista. Solo lee: nada se escribe. */
export async function leerParadasSinRegistrar(cliente: SupabaseClient, paradas: ParadaEdicion[]): Promise<ParadaEdicion[] | null> {
  const ids = [...new Set(paradas.map((p) => p.trabajo_id).filter((x): x is number => x != null))]
  let pendientes: ParadaEdicion[]
  if (ids.length === 0) pendientes = paradasSinRegistrar(paradas, [], [])
  else {
    const [e, sv] = await Promise.all([
      cliente.from('trabajo_equipos').select('trabajo_id, situacion, anulado').in('trabajo_id', ids),
      cliente.from('servicios').select('trabajo_id, anulado').in('trabajo_id', ids),
    ])
    if (e.error || sv.error || !Array.isArray(e.data) || !Array.isArray(sv.data)) return null
    pendientes = paradasSinRegistrar(paradas, e.data as FilaEquipo[], sv.data as FilaServicio[])
  }
  const sinEnlace = pendientes.filter((p) => p.trabajo_id == null && TIPO_DE_ACCION[p.accion] !== undefined)
  if (sinEnlace.length === 0) return pendientes
  const contexto = await leerContextoSinEnlace(cliente, sinEnlace)
  if (!contexto) return null
  // Paradas atribuidas por evidencia: se les aplica el cálculo de pendientes de una parada enlazada, con su trabajo.
  const atribuidas = new Map<ParadaEdicion, number>()
  for (const p of sinEnlace) { const t = trabajoDeVisita(p, contexto); if (t !== null) atribuidas.set(p, t) }
  if (atribuidas.size === 0) return pendientes
  const ids2 = [...new Set(atribuidas.values())]
  const [e2, sv2] = await Promise.all([
    cliente.from('trabajo_equipos').select('trabajo_id, situacion, anulado').in('trabajo_id', ids2),
    cliente.from('servicios').select('trabajo_id, anulado').in('trabajo_id', ids2),
  ])
  if (e2.error || sv2.error || !Array.isArray(e2.data) || !Array.isArray(sv2.data)) return null
  const resultado: ParadaEdicion[] = []
  for (const p of pendientes) {
    const t = atribuidas.get(p)
    if (t === undefined) { resultado.push(p); continue }
    // Con su trabajo atribuido: si sigue pendiente, se avisa como una enlazada («recogida/entrega sin registrar»).
    const conTrabajo = { ...p, trabajo_id: t }
    if (paradasSinRegistrar([conTrabajo], e2.data as FilaEquipo[], sv2.data as FilaServicio[]).length > 0) resultado.push(conTrabajo)
  }
  return resultado
}

export async function cerrarSalida(cliente: SupabaseClient, id: number, clave: string = crypto.randomUUID()): Promise<number> {
  const r = await cliente.rpc('fn_salida_cerrar', { p_clave: clave, p_salida_id: id })
  return Number(comprobar(r) ?? 0)
}

// ── #306: diferencias de técnico por parada (solo aviso; nunca reasigna nada) ──────────────────────────────
export type TecnicosDeParadas = { habitual: Record<string, string | null>; delTrabajo: Record<string, string | null> }

/**
 * Técnico habitual de cada plan y técnico ya asignado al trabajo de cada parada: el enlazado o, si la parada aún
 * no tiene trabajo, el abierto del plan. Para avisar en «Preparar salida» si no coinciden con el de la salida.
 */
export async function leerTecnicosDeParadas(cliente: SupabaseClient, paradas: Pick<ParadaEdicion, 'plan_id' | 'trabajo_id'>[]): Promise<TecnicosDeParadas> {
  const planes = [...new Set(paradas.map((p) => p.plan_id))]
  if (!planes.length) return { habitual: {}, delTrabajo: {} }
  const [pl, tr] = await Promise.all([
    cliente.from('planes').select('id, tecnico_habitual_id').in('id', planes),
    cliente.from('trabajos').select('id, plan_id, tecnico_id, estado').in('plan_id', planes),
  ])
  const filasPlan = comprobar(pl) as { id: string; tecnico_habitual_id: string | null }[]
  const filasTrabajo = comprobar(tr) as { id: number; plan_id: string; tecnico_id: string | null; estado: string }[]
  const habitual: Record<string, string | null> = {}
  for (const f of filasPlan) habitual[f.id] = f.tecnico_habitual_id
  const delTrabajo: Record<string, string | null> = {}
  for (const p of paradas) {
    const t = p.trabajo_id != null
      ? filasTrabajo.find((w) => w.id === p.trabajo_id)
      : filasTrabajo.filter((w) => w.plan_id === p.plan_id && w.estado === 'ABIERTO').length === 1
        ? filasTrabajo.find((w) => w.plan_id === p.plan_id && w.estado === 'ABIERTO') : undefined
    delTrabajo[`${p.plan_id}:${p.trabajo_id ?? ''}`] = t?.tecnico_id ?? null
  }
  return { habitual, delTrabajo }
}

/** Avisos de una parada si el técnico de la salida no es el habitual del plan o el ya asignado al trabajo. */
export function avisosTecnicoParada(p: Pick<ParadaEdicion, 'plan_id' | 'trabajo_id'>, tecnicoSalida: string | null,
  datos: TecnicosDeParadas, nombre: (id: string) => string): string[] {
  if (!tecnicoSalida) return []
  const avisos: string[] = []
  const delTrabajo = datos.delTrabajo[`${p.plan_id}:${p.trabajo_id ?? ''}`]
  if (delTrabajo && delTrabajo !== tecnicoSalida) avisos.push(`Trabajo asignado a otro técnico: ${nombre(delTrabajo)}`)
  const habitual = datos.habitual[p.plan_id]
  if (habitual && habitual !== tecnicoSalida && habitual !== delTrabajo) avisos.push(`Técnico habitual del plan: ${nombre(habitual)}`)
  return avisos
}
