// Pantalla de vencimientos: datos SOLO de la vista `v_vencimientos` (estado, prioridad, vencimiento
// y días los calcula la base de datos; aquí no se recalcula nada). De `centros`, `clientes` y
// `zonas` solo se toman los nombres para mostrar y filtrar por zona.
import type { SupabaseClient } from '@supabase/supabase-js'
import { leerCiclos, type Ciclo } from './ciclo'
import { provinciaDeCp } from './provinciasEspana'

export type FilaVista = {
  plan_id: string
  centro_id: number
  situacion: string
  reclama: boolean
  vencimiento: string | null
  dias: number | null
  estado: string
  prioridad: string | null
  ultimo_servicio_vigente: string | null
  /** Para la Agenda Planes (#337): periodicidad aplicada y su origen, y si el plan está de alta de verdad. */
  periodicidad_aplicada?: number | null
  periodicidad_origen?: string | null
  activo_efectivo?: boolean | null
}

export type Fila = FilaVista & {
  /** 21/12: para enlazar a la ficha del cliente desde la lista (null si no se sabe). */
  cliente_id?: number | null
  cliente: string
  centro: string
  poblacion: string
  zona: string       // código de nivel 2 (NN.NN) o '' si el centro no tiene zona
  zonaNombre: string
  provincia: string  // código de nivel 1 (NN) o '' si el centro no tiene zona (#110)
  provinciaNombre: string
  /** Mapa de Planes SAT (22/12): provincia del código postal del centro (01–52) o '' si no es un CP válido. No es la zona. */
  provinciaCp?: string
  /** Tipo de SAT habitual del plan (#325/#326); null = sin definir; undefined = la base aún no lo tiene. */
  modalidad_sat?: string | null
  /** Ciclo anclado (21/12/2026), de `v_vencimientos_ciclo`. Todo undefined si la base aún no lo tiene. */
  fecha_visita?: string | null
  margen_dias?: number | null
  ciclo_por_decidir?: boolean
  ciclo_base?: string | null
  ciclo_numero?: number | null
}

/** ¿La base ya da el ciclo anclado? (si no, las pantallas lo avisan: AUD-06). Sin filas no se sabe: se da por sí. */
export const cicloDisponible = (filas: Fila[]) => filas.length === 0 || filas.some((f) => f.ciclo_por_decidir !== undefined)

/** Une a las filas los datos del ciclo de cada plan. */
export function unirCiclo<T extends { plan_id: string }>(filas: T[], ciclos: Map<string, Ciclo> | undefined): T[] {
  if (!ciclos) return filas
  return filas.map((f) => {
    const c = ciclos.get(f.plan_id)
    return { ...f, fecha_visita: c?.fecha_visita ?? null, margen_dias: c?.margen_dias ?? null, ciclo_por_decidir: c?.ciclo_por_decidir ?? false,
      ciclo_base: c?.ciclo_base ?? null, ciclo_numero: c?.ciclo_numero ?? null }
  })
}

/** Estado, prioridad y zona admiten varios valores a la vez (vacío = todos). */
export type Filtros = {
  estado: string[]; prioridad: string[]; zona: string[]; texto: string; reclama?: boolean; sat?: string
  /** #344: vencen de hoy a `dias` días inclusive, sin los vencidos (`?dias=7`). */
  dias?: number
  /** Mapa de Planes SAT (22/12): provincias por el código postal del centro (`?cp=48,20`), no por la zona de reparto. */
  cp?: string[]
}
export const SIN_FILTROS: Filtros = { estado: [], prioridad: [], zona: [], texto: '' }
/** Estado «por resolver» (el del panel, #49): los tres estados que piden una decisión de la oficina. */
export const POR_RESOLVER = 'POR_RESOLVER'
export const ESTADOS_POR_RESOLVER = ['PENDIENTE DE RESULTADO', 'NO REALIZADO — REPROGRAMAR', 'PARCIAL — COMPLETAR']

/**
 * #344: las cuatro cifras de arriba de Vencimientos (y las que coinciden en el panel de Inicio). Cada una lleva a la
 * Lista con un solo filtro, el mismo con el que se cuenta: así la tarjeta y la lista enseñan los mismos planes.
 */
export const INDICADORES = [
  { clave: 'vencidos', texto: 'Vencidos', consulta: 'estado=VENCIDO', filtro: { estado: ['VENCIDO'] } },
  { clave: 'vencen7', texto: 'Vencen en 7 días', consulta: 'dias=7', filtro: { dias: 7 } },
  { clave: 'p1', texto: 'Prioridad P1', consulta: 'prioridad=P1', filtro: { prioridad: ['P1'] } },
  { clave: 'reclaman', texto: 'Reclaman', consulta: 'reclama=1', filtro: { reclama: true } },
] as const satisfies readonly { clave: string; texto: string; consulta: string; filtro: Partial<Filtros> }[]
export type ClaveIndicador = (typeof INDICADORES)[number]['clave']
export const consultaIndicador = (clave: ClaveIndicador) => INDICADORES.find((i) => i.clave === clave)!.consulta
/**
 * #355: en PC, las tarjetas «Vencen en…» y «Prioridad» tienen un selector. Plazo: de hoy al último día inclusive, sin
 * vencidos (el mismo `?dias=`). Prioridad: acumulada (P1; P1+P2; P1+P2+P3), el mismo `?prioridad=` del listado.
 */
export const PLAZOS_TARJETA = [
  { dias: 7, opcion: '1 semana' }, { dias: 14, opcion: '2 semanas' }, { dias: 30, opcion: '1 mes (30 días)' },
] as const
export type PlazoTarjeta = (typeof PLAZOS_TARJETA)[number]['dias']
export const PRIORIDADES_TARJETA = [
  { valores: ['P1'], opcion: 'P1' }, { valores: ['P1', 'P2'], opcion: 'P1 + P2' }, { valores: ['P1', 'P2', 'P3'], opcion: 'P1 + P2 + P3' },
] as const
/** Tarjeta de plazo: texto, consulta del listado y filtro con el que se cuenta (los mismos). */
export function tarjetaPlazo(dias: number) {
  return { clave: 'vencen7' as const, texto: `Vencen en ${dias} días`, consulta: `dias=${dias}`, filtro: { dias } as Partial<Filtros> }
}
/** Tarjeta de prioridad acumulada (n = 1, 2 o 3). */
export function tarjetaPrioridad(n: number) {
  const valores = PRIORIDADES_TARJETA[Math.min(Math.max(n, 1), 3) - 1].valores
  return { clave: 'p1' as const, texto: `Prioridad ${valores.join(' + ')}`, consulta: new URLSearchParams({ prioridad: valores.join(',') }).toString(),
    filtro: { prioridad: [...valores] } as Partial<Filtros> }
}

/** `?dias=` válido (1 a 365) o undefined. */
export const diasDeParam = (v: string | null): number | undefined => (v && /^\d{1,3}$/.test(v) && Number(v) >= 1 && Number(v) <= 365 ? Number(v) : undefined)

/** Valores de un filtro en la dirección: `?prioridad=P1,P2` (también vale uno solo, como antes). */
export const listaDeParam = (v: string | null): string[] => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean)
export const SIN_PRIORIDAD = 'sin'
export const SIN_ZONA = 'sin'
/** Filtro «Tipo de SAT» (#326): `?sat=RUTA_TALLER`, o `?sat=sin` para los planes sin definir. */
export const SAT_SIN_DEFINIR = 'sin'

const PAGINA = 1000

/** Lee todas las filas de una tabla o vista, de 1000 en 1000 (límite de la API). */
export async function todas<T>(cliente: SupabaseClient, tabla: string, columnas: string, orden: string): Promise<T[]> {
  const filas: T[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await cliente.from(tabla).select(columnas).order(orden).range(desde, desde + PAGINA - 1)
    if (error) throw new Error(error.message)
    filas.push(...((data ?? []) as T[]))
    if (!data || data.length < PAGINA) return filas
  }
}

type Centro = { id: number; cliente_id?: number | null; nombre: string | null; poblacion: string | null; zona_codigo: string | null; codigo_postal?: string | null
  clientes: { nombre: string } | null }
type Zona = { codigo: string; nombre: string }

/** Provincia (nivel 1, NN) a partir del código de cualquier nivel. */
export function zonaNivel1(codigo: string | null): string {
  const m = codigo?.match(/^\d{2}(?=\.|$)/)
  return m ? m[0] : ''
}

/** Un filtro de zona de nivel 1 (NN) abarca todas las zonas de esa provincia. */
export function esProvincia(filtro: string): boolean {
  return /^\d{2}$/.test(filtro)
}

/** Zona de nivel 2 (NN.NN) a partir del código de cualquier nivel. */
export function zonaNivel2(codigo: string | null): string {
  if (!codigo) return ''
  const m = codigo.match(/^\d{2}\.\d{2}/)
  return m ? m[0] : codigo
}

export function unir(vista: FilaVista[], centros: Centro[], zonas: Zona[], modalidades?: Map<string, string | null>): Fila[] {
  const porCentro = new Map(centros.map((c) => [c.id, c]))
  const nombreZona = new Map(zonas.map((z) => [z.codigo, z.nombre]))
  return vista.map((v) => {
    const c = porCentro.get(v.centro_id)
    const zona = zonaNivel2(c?.zona_codigo ?? null)
    const provincia = zonaNivel1(c?.zona_codigo ?? null)
    return {
      ...v,
      cliente_id: c?.cliente_id ?? null,
      cliente: c?.clientes?.nombre ?? '',
      centro: c?.nombre ?? '',
      poblacion: c?.poblacion ?? '',
      zona,
      zonaNombre: nombreZona.get(zona) ?? '',
      provincia,
      provinciaNombre: nombreZona.get(provincia) ?? '',
      ...(c && 'codigo_postal' in c ? { provinciaCp: provinciaDeCp(c.codigo_postal) ?? '' } : {}),
      ...(modalidades ? { modalidad_sat: (v.plan_id ? modalidades.get(v.plan_id) : null) ?? null } : {}),
    }
  })
}

/**
 * Tipo de SAT de cada plan (#325), de la tabla `planes` (la vista de vencimientos no lo trae). `undefined` si la
 * base aún no tiene la columna: entonces no se ofrece el filtro.
 */
export async function leerModalidades(cliente: SupabaseClient): Promise<Map<string, string | null> | undefined> {
  const m = new Map<string, string | null>()
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await cliente.from('planes').select('id, modalidad_sat').order('id').range(desde, desde + PAGINA - 1)
    if (error) {
      if (error.code === '42703' || /modalidad_sat/.test(error.message ?? '')) return undefined
      throw new Error(error.message)
    }
    for (const f of (data ?? []) as { id: string; modalidad_sat: string | null }[]) m.set(f.id, f.modalidad_sat ?? null)
    if (!data || data.length < PAGINA) return m
  }
}

export async function cargarVencimientos(cliente: SupabaseClient): Promise<Fila[]> {
  const [vista, centros, zonas, modalidades, ciclos] = await Promise.all([
    todas<FilaVista>(cliente, 'v_vencimientos',
      'plan_id, centro_id, situacion, reclama, vencimiento, dias, estado, prioridad, ultimo_servicio_vigente, periodicidad_aplicada, periodicidad_origen, activo_efectivo', 'plan_id'),
    todas<Centro>(cliente, 'centros', 'id, cliente_id, nombre, poblacion, zona_codigo, codigo_postal, clientes(nombre)', 'id'),
    todas<Zona>(cliente, 'zonas', 'codigo, nombre', 'codigo'),
    leerModalidades(cliente),
    leerCiclos(cliente),
  ])
  return unirCiclo(unir(vista, centros, zonas, modalidades), ciclos)
}

function normalizar(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export function filtrar(filas: Fila[], f: Filtros): Fila[] {
  const texto = normalizar(f.texto.trim())
  const zonaCumple = (x: Fila, z: string) => (z === SIN_ZONA ? x.zona === '' : esProvincia(z) ? x.provincia === z : x.zona === z)
  return filas.filter((x) =>
    (f.estado.length === 0 || f.estado.some((e) => (e === POR_RESOLVER ? ESTADOS_POR_RESOLVER.includes(x.estado) : x.estado === e))) &&
    (!f.reclama || x.reclama) &&
    (f.dias == null || (x.dias != null && x.dias >= 0 && x.dias <= f.dias && x.estado !== 'VENCIDO')) &&
    // Sin la columna en la base (modalidad_sat undefined), un ?sat= guardado en la dirección no filtra nada (P1 sobre 9a8567a).
    (!f.sat || x.modalidad_sat === undefined || (f.sat === SAT_SIN_DEFINIR ? x.modalidad_sat === null : x.modalidad_sat === f.sat)) &&
    (f.prioridad.length === 0 || f.prioridad.some((p) => (p === SIN_PRIORIDAD ? x.prioridad === null : x.prioridad === p))) &&
    (f.zona.length === 0 || f.zona.some((z) => zonaCumple(x, z))) &&
    (!f.cp?.length || f.cp.includes(x.provinciaCp ?? '')) &&
    (!texto || normalizar(`${x.plan_id ?? ''} ${x.cliente} ${x.centro} ${x.poblacion}`).includes(texto)),
  )
}

/** Órdenes del listado (#159): prioridad (el de siempre), vencimiento o zona de nivel 2. */
export type Orden = 'prioridad' | 'vencimiento' | 'zona'
export const ORDENES: { valor: Orden; texto: string }[] = [
  { valor: 'prioridad', texto: 'Prioridad' },
  { valor: 'vencimiento', texto: 'Vencimiento (más antiguo primero)' },
  { valor: 'zona', texto: 'Zona y vencimiento' },
]
export const ordenDeParam = (v: string | null): Orden => (v === 'vencimiento' || v === 'zona' ? v : 'prioridad')

/** Zona de nivel 2 (NN.NN) de la fila, o '' si el centro no la tiene (sin zona o solo provincia). */
const zona2 = (x: Fila) => (/^\d{2}\.\d{2}$/.test(x.zona) ? x.zona : '')
/** Compara dos textos dejando los vacíos al final. */
const vaciosAlFinal = (a: string, b: string) => (a === b ? 0 : !a ? 1 : !b ? -1 : a < b ? -1 : 1)

/** Texto único para lo que no cuelga de un plan (#403, D09): un trabajo de cliente puede no tener plan. */
export const TEXTO_SIN_PLAN = 'Sin plan de mantenimiento'

/**
 * Orden por código de plan que no falla si falta (#403): lo que no tiene plan va al final. Es el desempate de todos
 * los listados; antes era `a.plan_id.localeCompare(b.plan_id)`, que rompía la pantalla con un plan vacío.
 */
export function compararPlan(a: string | null | undefined, b: string | null | undefined): number {
  return vaciosAlFinal(a ?? '', b ?? '')
}

/**
 * prioridad: P1 primero (sin prioridad al final), después días (menos días primero) y plan.
 * vencimiento: fecha ascendente sin mirar la prioridad; sin fecha al final; empate por plan.
 * zona: zona de nivel 2 ascendente (sin zona al final) y dentro, por vencimiento; empate por plan.
 */
export function ordenar(filas: Fila[], orden: Orden = 'prioridad'): Fila[] {
  const plan = (a: Fila, b: Fila) => compararPlan(a.plan_id, b.plan_id)
  const venc = (a: Fila, b: Fila) => vaciosAlFinal(a.vencimiento ?? '', b.vencimiento ?? '')
  if (orden === 'vencimiento') return [...filas].sort((a, b) => venc(a, b) || plan(a, b))
  if (orden === 'zona') return [...filas].sort((a, b) => vaciosAlFinal(zona2(a), zona2(b)) || venc(a, b) || plan(a, b))
  const p = (x: Fila) => (x.prioridad ? Number(x.prioridad.slice(1)) : 99)
  const d = (x: Fila) => (x.dias ?? Number.POSITIVE_INFINITY)
  return [...filas].sort((a, b) => p(a) - p(b) || d(a) - d(b) || plan(a, b))
}

export function opciones(filas: Fila[]) {
  const unico = (xs: string[]) => [...new Set(xs)].sort((a, b) => a.localeCompare(b, 'es'))
  const zonas = new Map<string, string>()
  for (const x of filas) if (x.zona) zonas.set(x.zona, x.zonaNombre)
  // Agrupadas por provincia (nivel 1) para el desplegable: la provincia y debajo sus zonas de nivel 2.
  const provincias = new Map<string, { codigo: string; nombre: string; zonas: { codigo: string; nombre: string }[] }>()
  for (const x of filas) {
    if (!x.provincia) continue
    const p = provincias.get(x.provincia) ?? { codigo: x.provincia, nombre: x.provinciaNombre, zonas: [] }
    if (x.zona !== x.provincia && !p.zonas.some((z) => z.codigo === x.zona)) p.zonas.push({ codigo: x.zona, nombre: x.zonaNombre })
    provincias.set(x.provincia, p)
  }
  return {
    estados: unico(filas.map((x) => x.estado)),
    prioridades: unico(filas.flatMap((x) => (x.prioridad ? [x.prioridad] : []))),
    hayPrioridadVacia: filas.some((x) => x.prioridad === null),
    zonas: [...zonas].sort(([a], [b]) => a.localeCompare(b)).map(([codigo, nombre]) => ({ codigo, nombre })),
    provincias: [...provincias.values()].sort((a, b) => a.codigo.localeCompare(b.codigo))
      .map((p) => ({ ...p, zonas: p.zonas.sort((a, b) => a.codigo.localeCompare(b.codigo)) })),
    hayZonaVacia: filas.some((x) => x.zona === ''),
  }
}

/** dd/mm/aaaa a partir de 'aaaa-mm-dd' (sin zona horaria: es una fecha, no un instante). */
export function fechaCorta(iso: string | null): string {
  if (!iso) return '—'
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

export function claseEstado(estado: string): string {
  if (estado === 'VENCIDO') return 'estado-rojo'
  if (estado === 'PRÓXIMO') return 'estado-ambar'
  if (estado === 'AL DÍA') return 'estado-verde'
  if (estado === 'PROGRAMADO') return 'estado-azul'
  if (estado === 'FALTA FECHA' || estado === '—') return 'estado-gris'
  return 'estado-naranja'   // pendientes: PARCIAL, NO REALIZADO, PENDIENTE DE RESULTADO
}
