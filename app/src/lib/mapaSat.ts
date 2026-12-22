// Mapa de Planes SAT (encargo de administración del 22/12/2026): cifras de la cartera de planes, «cumplido hasta hoy»
// y resumen por provincia o comunidad autónoma. Solo lee. Estado, vencimiento, días y prioridad salen de `v_vencimientos`
// (fn_vencimientos con la fecha de hoy): aquí solo se CUENTAN, no se recalculan. La provincia sale de los dos primeros
// dígitos del código postal del centro (lib/provinciasEspana.ts), no del campo «provincia».
//
// FACTURACIÓN ESTIMADA ANUAL (propuesta, pendiente de que administración la confirme):
//   por cada plan activo, el importe de su último documento de los últimos 12 meses —albarán de Líder vinculado al plan
//   («Su Ref.» = ID del plan, `albaranes.importe`) o pedido de mantenimiento preparado en la app (`pedido_lineas`:
//   Σ cantidad × precio)—, el más reciente; si coinciden en fecha, manda el albarán (es lo que se facturó). Ese importe se
//   anualiza con la periodicidad aplicada del plan: importe × 12 / meses. Los planes sin documento en 12 meses, o sin
//   periodicidad, cuentan como «sin importe conocido». Importes sin IVA (como en Líder). Abonos e importes a cero no cuentan.
// Repositorio público: sin datos; las pruebas usan los planes ficticios 9001.
import type { SupabaseClient } from '@supabase/supabase-js'
import { zonaNivel2, type FilaVista } from './vencimientos'
import { comunidadDeProvincia, provinciaDeCp } from './provinciasEspana'

/** Fila de `v_vencimientos` que usa el mapa (la vista solo trae los planes de alta: activo_efectivo). */
export type PlanVista = Pick<FilaVista, 'plan_id' | 'centro_id' | 'situacion' | 'estado' | 'prioridad' | 'vencimiento' | 'dias'
  | 'ultimo_servicio_vigente' | 'periodicidad_aplicada'>
export type CentroMapa = { id: number; cliente_id: number | null; nombre: string | null; codigo_postal: string | null; zona_codigo: string | null
  clientes?: { nombre: string } | null }
export type ZonaMapa = { codigo: string; nombre: string }
export type PlanFicha = { id: string; cantidad_prevista: number | null }
export type PlanEquipo = { plan_id: string; equipo_id: number }
export type EquipoActivo = { id: number; activo: boolean }
export type Albaran = { plan_id: string | null; fecha: string; importe: number | string | null }
export type TrabajoPedido = { id: number; plan_id: string | null; abierto_en: string }
export type LineaPedido = { trabajo_id: number; cantidad_centesimas: number; pvp_centimos: number }

export type DatosMapa = {
  hoy: string
  planes: PlanVista[]
  centros: CentroMapa[]
  zonas: ZonaMapa[]
  fichas: PlanFicha[]
  planEquipos: PlanEquipo[]
  equipos: EquipoActivo[]
  albaranes: Albaran[]
  trabajos: TrabajoPedido[]
  lineas: LineaPedido[]
}

/** Un plan cuenta en las cifras si su situación es ACTIVO (A RECUPERAR, BAJA, CANAL… no son cartera en servicio). */
export const esPlanActivo = (p: Pick<PlanVista, 'situacion'>) => p.situacion === 'ACTIVO'

/** Plazo de «próximos»: de hoy a 30 días inclusive, sin los vencidos (el mismo `?dias=30` de Planes SAT). */
export const DIAS_PROXIMOS = 30

/** Fecha (AAAA-MM-DD) de hace 12 meses: inicio de la ventana de importes. */
export function haceUnAnio(hoy: string): string {
  const [a, m, d] = hoy.split('-').map(Number)
  const f = new Date(Date.UTC(a - 1, m - 1, d))
  if (f.getUTCMonth() !== m - 1) f.setUTCDate(0)   // 29/02 → 28/02
  return f.toISOString().slice(0, 10)
}

const aCentimos = (v: number | string | null): number | null => {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? Math.round(n * 100) : null
}

export type ImportePlan = { centimos: number; fecha: string; origen: 'albaran' | 'pedido' }

/** Último importe conocido de cada plan en la ventana [desde, hoy]: albarán o pedido, el más reciente (empate: albarán). */
export function ultimoImportePorPlan(d: Pick<DatosMapa, 'albaranes' | 'trabajos' | 'lineas' | 'hoy'>): Map<string, ImportePlan> {
  const desde = haceUnAnio(d.hoy)
  const dentro = (f: string) => f >= desde && f <= d.hoy
  // Documentos por plan y fecha: los del mismo día y origen se suman (un albarán partido, dos pedidos del mismo día).
  const docs = new Map<string, Map<string, { albaran: number; pedido: number; hayAlbaran: boolean; hayPedido: boolean }>>()
  const sumar = (plan: string, fecha: string, origen: 'albaran' | 'pedido', c: number) => {
    const porFecha = docs.get(plan) ?? new Map()
    const x = porFecha.get(fecha) ?? { albaran: 0, pedido: 0, hayAlbaran: false, hayPedido: false }
    if (origen === 'albaran') { x.albaran += c; x.hayAlbaran = true } else { x.pedido += c; x.hayPedido = true }
    porFecha.set(fecha, x)
    docs.set(plan, porFecha)
  }
  for (const a of d.albaranes) {
    const c = aCentimos(a.importe)
    if (!a.plan_id || c == null || c <= 0 || !dentro(a.fecha)) continue
    sumar(a.plan_id, a.fecha, 'albaran', c)
  }
  const lineasPorTrabajo = new Map<number, number>()
  for (const l of d.lineas) {
    lineasPorTrabajo.set(l.trabajo_id, (lineasPorTrabajo.get(l.trabajo_id) ?? 0) + Math.round((l.cantidad_centesimas * l.pvp_centimos) / 100))
  }
  for (const t of d.trabajos) {
    const fecha = t.abierto_en.slice(0, 10)
    const c = lineasPorTrabajo.get(t.id)
    if (!t.plan_id || c == null || c <= 0 || !dentro(fecha)) continue
    sumar(t.plan_id, fecha, 'pedido', c)
  }
  const r = new Map<string, ImportePlan>()
  for (const [plan, porFecha] of docs) {
    const fecha = [...porFecha.keys()].sort().at(-1)!
    const x = porFecha.get(fecha)!
    r.set(plan, x.hayAlbaran ? { centimos: x.albaran, fecha, origen: 'albaran' } : { centimos: x.pedido, fecha, origen: 'pedido' })
  }
  return r
}

/** Importe anualizado: importe × 12 / periodicidad (en meses). null si no hay periodicidad. */
export function anualizar(centimos: number, periodicidad: number | null | undefined): number | null {
  if (!periodicidad || periodicidad <= 0) return null
  return Math.round((centimos * 12) / periodicidad)
}

/** Cifras de un conjunto de planes (toda la cartera, una provincia, una comunidad). */
export type Resumen = {
  clientes: number
  centros: number
  planes: number
  equipos: number
  /** Facturación estimada anual, en céntimos, de los planes con importe conocido. */
  facturacion: number
  /** Planes activos sin importe conocido (sin documento en 12 meses o sin periodicidad). */
  sinImporte: number
  /** Zonas de reparto (nivel 2, NN.NN) con algún centro con plan activo. */
  zonas: number
  /** Cumplido del año: planes con el servicio del año hecho y planes que vencen o vencieron en el año sin hacer. */
  cumplidos: number
  pendientesAnio: number
  /** Como en Planes SAT (todos los planes de la vista, no solo los ACTIVO). */
  vencidos: number
  proximos: number
  p1: number
}

/** % cumplido del año (0–100, entero) o null si no hay nada que cumplir. */
export const porcentajeCumplido = (r: Pick<Resumen, 'cumplidos' | 'pendientesAnio'>): number | null => {
  const total = r.cumplidos + r.pendientesAnio
  return total === 0 ? null : Math.round((r.cumplidos * 100) / total)
}

export type CentroZona = { id: number; nombre: string; cliente: string }
export type ZonaResumen = { codigo: string; nombre: string; centros: CentroZona[] }

export type Ambito = { resumen: Resumen; zonas: ZonaResumen[] }

export type Cartera = {
  total: Resumen
  porProvincia: Map<string, Ambito>
  porComunidad: Map<string, Ambito>
  /** Centros con plan activo cuyo código postal no da una provincia (vacío o mal escrito). */
  centrosSinProvincia: number
  anio: number
}

const finDeAnio = (hoy: string) => `${hoy.slice(0, 4)}-12-31`
const anioDe = (hoy: string) => hoy.slice(0, 4)

/**
 * ¿Cumplido del año? Sobre los planes ACTIVO y solo con lo que da v_vencimientos:
 *  · pendiente: su vencimiento cae en este año o antes (vencidos incluidos);
 *  · cumplido: el último servicio vigente es de este año y el vencimiento ya pasa al año que viene.
 * Un plan sin servicio este año y con el vencimiento en el año que viene no entra (no le tocaba).
 */
export function cumplimiento(p: PlanVista, hoy: string): 'cumplido' | 'pendiente' | null {
  const fin = finDeAnio(hoy)
  if (p.vencimiento != null && p.vencimiento <= fin) return 'pendiente'
  if (p.ultimo_servicio_vigente?.startsWith(anioDe(hoy))) return 'cumplido'
  return null
}

const vacio = (): Resumen => ({ clientes: 0, centros: 0, planes: 0, equipos: 0, facturacion: 0, sinImporte: 0, zonas: 0, cumplidos: 0,
  pendientesAnio: 0, vencidos: 0, proximos: 0, p1: 0 })

type Acumulador = { r: Resumen; clientes: Set<number | string>; centros: Set<number>; zonas: Map<string, Map<number, CentroZona>> }
const nuevoAcumulador = (): Acumulador => ({ r: vacio(), clientes: new Set(), centros: new Set(), zonas: new Map() })

/** Equipos de cada plan: los identificados en el plan (vigentes y de alta) o, si es mayor, la cantidad prevista del plan. */
export function equiposPorPlan(d: Pick<DatosMapa, 'fichas' | 'planEquipos' | 'equipos'>): Map<string, number> {
  const deAlta = new Set(d.equipos.filter((e) => e.activo).map((e) => e.id))
  const identificados = new Map<string, Set<number>>()
  for (const pe of d.planEquipos) {
    if (!deAlta.has(pe.equipo_id)) continue
    const s = identificados.get(pe.plan_id) ?? new Set<number>()
    s.add(pe.equipo_id)
    identificados.set(pe.plan_id, s)
  }
  const r = new Map<string, number>()
  const planes = new Set([...identificados.keys(), ...d.fichas.map((f) => f.id)])
  const prevista = new Map(d.fichas.map((f) => [f.id, f.cantidad_prevista ?? 0]))
  for (const p of planes) r.set(p, Math.max(identificados.get(p)?.size ?? 0, prevista.get(p) ?? 0))
  return r
}

/** Calcula las cifras de toda la cartera y por provincia y comunidad. Función pura: la prueban los datos ficticios. */
export function calcularCartera(d: DatosMapa): Cartera {
  const centros = new Map(d.centros.map((c) => [c.id, c]))
  const nombreZona = new Map(d.zonas.map((z) => [z.codigo, z.nombre]))
  const importes = ultimoImportePorPlan(d)
  const equipos = equiposPorPlan(d)
  const total = nuevoAcumulador()
  const porProvincia = new Map<string, Acumulador>()
  const porComunidad = new Map<string, Acumulador>()
  const sinProvincia = new Set<number>()

  for (const p of d.planes) {
    const c = centros.get(p.centro_id)
    const prov = provinciaDeCp(c?.codigo_postal)
    const com = prov ? comunidadDeProvincia(prov) : null
    const destinos = [total]
    if (prov) { if (!porProvincia.has(prov)) porProvincia.set(prov, nuevoAcumulador()); destinos.push(porProvincia.get(prov)!) }
    if (com) { if (!porComunidad.has(com)) porComunidad.set(com, nuevoAcumulador()); destinos.push(porComunidad.get(com)!) }
    // Vencidos, próximos y P1: los mismos que cuenta Planes SAT (toda la vista).
    const vencido = p.estado === 'VENCIDO'
    const proximo = !vencido && p.dias != null && p.dias >= 0 && p.dias <= DIAS_PROXIMOS
    const p1 = p.prioridad === 'P1'
    for (const a of destinos) {
      if (vencido) a.r.vencidos++
      if (proximo) a.r.proximos++
      if (p1) a.r.p1++
    }
    if (!esPlanActivo(p)) continue
    if (!prov) sinProvincia.add(p.centro_id)
    const imp = importes.get(p.plan_id)
    const anual = imp ? anualizar(imp.centimos, p.periodicidad_aplicada) : null
    const cumple = cumplimiento(p, d.hoy)
    const zona = zonaNivel2(c?.zona_codigo ?? null)
    for (const a of destinos) {
      a.r.planes++
      a.centros.add(p.centro_id)
      a.clientes.add(c?.cliente_id ?? `centro-${p.centro_id}`)
      a.r.equipos += equipos.get(p.plan_id) ?? 0
      if (anual == null) a.r.sinImporte++
      else a.r.facturacion += anual
      if (cumple === 'cumplido') a.r.cumplidos++
      if (cumple === 'pendiente') a.r.pendientesAnio++
      if (zona) {
        const z = a.zonas.get(zona) ?? new Map<number, CentroZona>()
        z.set(p.centro_id, { id: p.centro_id, nombre: c?.nombre ?? `Centro ${p.centro_id}`, cliente: c?.clientes?.nombre ?? '' })
        a.zonas.set(zona, z)
      }
    }
  }

  const cerrar = (a: Acumulador): Ambito => ({
    resumen: { ...a.r, clientes: a.clientes.size, centros: a.centros.size, zonas: a.zonas.size },
    zonas: [...a.zonas.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([codigo, cs]) => ({
      codigo, nombre: nombreZona.get(codigo) ?? '',
      centros: [...cs.values()].sort((x, y) => x.nombre.localeCompare(y.nombre, 'es')),
    })),
  })
  const mapa = (m: Map<string, Acumulador>) => new Map([...m.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([k, a]) => [k, cerrar(a)]))
  return {
    total: cerrar(total).resumen,
    porProvincia: mapa(porProvincia),
    porComunidad: mapa(porComunidad),
    centrosSinProvincia: sinProvincia.size,
    anio: Number(anioDe(d.hoy)),
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Lectura (de 1000 en 1000, el límite de la API). Cada tabla con su filtro; RLS decide qué se ve (oficina y administración).
// ---------------------------------------------------------------------------------------------------------------------
const PAGINA = 1000

type Consulta = { order: (c: string) => Consulta; range: (d: number, h: number) => PromiseLike<{ data: unknown; error: { message: string } | null }> }

async function leerTodas<T>(cliente: SupabaseClient, tabla: string, columnas: string, orden: string,
  filtro: (q: ReturnType<ReturnType<SupabaseClient['from']>['select']>) => unknown = (q) => q): Promise<T[]> {
  const filas: T[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const q = filtro(cliente.from(tabla).select(columnas)) as Consulta
    const { data, error } = await q.order(orden).range(desde, desde + PAGINA - 1)
    if (error) throw new Error(`${tabla}: ${error.message}`)
    const lote = (data ?? []) as T[]
    filas.push(...lote)
    if (lote.length < PAGINA) return filas
  }
}

export async function leerDatosMapa(cliente: SupabaseClient, hoy: string): Promise<DatosMapa> {
  const desde = haceUnAnio(hoy)
  const [planes, centros, zonas, fichas, planEquipos, equipos, albaranes, trabajos, lineas] = await Promise.all([
    leerTodas<PlanVista>(cliente, 'v_vencimientos',
      'plan_id, centro_id, situacion, estado, prioridad, vencimiento, dias, ultimo_servicio_vigente, periodicidad_aplicada', 'plan_id'),
    leerTodas<CentroMapa>(cliente, 'centros', 'id, cliente_id, nombre, codigo_postal, zona_codigo, clientes(nombre)', 'id'),
    leerTodas<ZonaMapa>(cliente, 'zonas', 'codigo, nombre', 'codigo'),
    leerTodas<PlanFicha>(cliente, 'planes', 'id, cantidad_prevista', 'id'),
    leerTodas<PlanEquipo>(cliente, 'plan_equipos', 'plan_id, equipo_id', 'id', (q) => q.is('baja_en', null)),
    leerTodas<EquipoActivo>(cliente, 'equipos', 'id, activo', 'id'),
    leerTodas<Albaran>(cliente, 'albaranes', 'plan_id, fecha, importe', 'id', (q) => q.not('plan_id', 'is', null).gte('fecha', desde)),
    // Solo pedidos de mantenimiento (el plan) de los últimos 12 meses, sin los trabajos anulados.
    leerTodas<TrabajoPedido>(cliente, 'trabajos', 'id, plan_id, abierto_en', 'id',
      (q) => q.eq('tipo', 'MANTENIMIENTO').neq('estado', 'ANULADO').gte('abierto_en', desde)),
    leerTodas<LineaPedido>(cliente, 'pedido_lineas', 'trabajo_id, cantidad_centesimas, pvp_centimos', 'id', (q) => q.eq('anulada', false)),
  ])
  return { hoy, planes, centros, zonas, fichas, planEquipos, equipos, albaranes, trabajos, lineas }
}

// ---------------------------------------------------------------------------------------------------------------------
// Métricas del mapa
// ---------------------------------------------------------------------------------------------------------------------
export type Metrica = 'centros' | 'clientes' | 'planes' | 'equipos' | 'facturacion' | 'vencidos' | 'cumplido'
export const METRICAS: { valor: Metrica; texto: string }[] = [
  { valor: 'centros', texto: 'Centros' },
  { valor: 'clientes', texto: 'Clientes' },
  { valor: 'planes', texto: 'Planes' },
  { valor: 'equipos', texto: 'Equipos' },
  { valor: 'facturacion', texto: 'Facturación estimada' },
  { valor: 'vencidos', texto: 'Vencidos' },
  { valor: 'cumplido', texto: 'Cumplido %' },
]
export const esMetrica = (v: string | null): v is Metrica => METRICAS.some((m) => m.valor === v)

/** Valor de la métrica en un ámbito (null: sin dato, p. ej. cumplido sin nada que cumplir). */
export function valorMetrica(r: Resumen, m: Metrica): number | null {
  if (m === 'cumplido') return porcentajeCumplido(r)
  return r[m]
}

const EUROS = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
const ENTERO = new Intl.NumberFormat('es-ES')
export const euros = (centimos: number) => EUROS.format(Math.round(centimos / 100))
export const entero = (n: number) => ENTERO.format(n)

export function textoMetrica(valor: number | null, m: Metrica): string {
  if (valor == null) return '—'
  if (m === 'facturacion') return euros(valor)
  if (m === 'cumplido') return `${valor} %`
  return entero(valor)
}

/** Paleta secuencial (un solo tono, de claro a oscuro) y el gris de «sin datos». */
export const ESCALA = ['#cce3fd', '#84b9f3', '#338ced', '#1b64be', '#0e3d7e'] as const
export const SIN_DATOS = '#eeedef'

/** Tramos de la leyenda: 5 tramos iguales de 0 al máximo (cumplido: de 0 a 100). */
export function tramos(valores: (number | null)[], m: Metrica): { desde: number; hasta: number }[] {
  const max = m === 'cumplido' ? 100 : Math.max(0, ...valores.filter((v): v is number => v != null))
  if (max <= 0) return []
  const paso = max / ESCALA.length
  return ESCALA.map((_, i) => ({ desde: i * paso, hasta: (i + 1) * paso }))
}

/** Color de un valor: gris si no hay dato o es 0 (salvo cumplido 0 %, que sí es un dato); si no, su tramo. */
export function colorDe(valor: number | null, m: Metrica, t: { desde: number; hasta: number }[]): string {
  if (valor == null || t.length === 0) return SIN_DATOS
  if (valor === 0 && m !== 'cumplido') return SIN_DATOS
  const i = t.findIndex((x) => valor <= x.hasta)
  return ESCALA[i < 0 ? ESCALA.length - 1 : i]
}
