// Recogida e identificación (#29). El técnico registra que recoge lo del trabajo y, si quiere,
// identifica equipos (modelo y número de serie). Las cuatro formas de detalle del trabajo
// (DECISIONES: identificados, cantidad, mixto, sin cantidad; ninguna obligatoria) admiten la recogida;
// identificar solo es posible mientras queden equipos sin identificar en el alcance.
// Todo se anota en la cola del móvil (#32) y sale por fn_movil_enviar: aquí solo se LEE.
import type { SupabaseClient } from '@supabase/supabase-js'

export type NivelDetalle = 'IDENTIFICADOS' | 'CANTIDAD' | 'MIXTO' | 'SIN_CANTIDAD'
// 2A (21/12): TRASLADADO = el equipo pasó a otro trabajo sin entregarse (la fila de origen de un traslado REP → MTP).
export type Situacion = 'EN_CLIENTE' | 'RECOGIDO' | 'EN_TALLER' | 'TERMINADO' | 'PARCIAL' | 'ENTREGADO' | 'TRASLADADO'

export type FilaEquipos = {
  id: number
  equipo_id: number | null
  cantidad: number
  situacion: Situacion
  modelo: string | null
  numero_serie: string | null
  /** Intercambio hecho (#177): el equipo que se retiró y se llevó al almacén (la fila ya es del que se dejó). */
  retirado_equipo_id?: number | null
  retirado_modelo?: string | null
  retirado_numero_serie?: string | null
  /** BD-16: desde cuándo está bajo custodia del taller (entró en el taller o se recogió). Solo se lee en trabajos del CENTRO. */
  recibido_en?: string | null
}

export type TrabajoRecogida = {
  trabajo_id: number
  plan_id: string
  /** `trabajos.tipo` tal cual (MANTENIMIENTO, REPARACION o el código del tipo nuevo); sin el dato (vista anterior) se trata como mantenimiento. */
  tipo: string
  estado: string
  nivel_detalle: NivelDetalle
  alcance: number | null
  identificados: number
  sin_identificar: number
  cliente: string
  centro: string
  filas: FilaEquipos[]
  /** Dónde se hace el trabajo (#238): solo en uno de TALLER se ofrece «Recibir en taller». Sin el dato
   *  (copia antigua o sin permiso de lectura) no se ofrece. */
  donde_se_hace?: 'TALLER' | 'CENTRO' | null
  /** BD-16: en un trabajo del CENTRO se ha podido leer `recibido_en` de sus filas. Sin la columna en la base (migración sin
   *  aplicar) o en una copia antigua no se sabe, y la entrega se comporta como antes. */
  custodia_leida?: boolean
}

/**
 * ¿Se ofrece esta fila para entregar? (P1 del dictamen sobre c7f7b3f, #554). Lo terminado, salvo en un trabajo del CENTRO:
 * ahí solo lo que sigue bajo custodia del taller (`recibido_en`, el mismo criterio que la custodia efectiva de paneles.ts).
 * Lo mantenido en el cliente queda TERMINADO y no se entrega: ya está allí. El servidor (fn_trabajo_entregar) aplica lo mismo.
 */
export function filaEntregable(t: Pick<TrabajoRecogida, 'donde_se_hace' | 'custodia_leida'>, f: Pick<FilaEquipos, 'situacion' | 'recibido_en'>): boolean {
  if (f.situacion !== 'TERMINADO') return false
  if (t.donde_se_hace !== 'CENTRO' || !t.custodia_leida) return true
  return !!f.recibido_en
}

/** Terminado en un trabajo del CENTRO y mantenido en el cliente: no hay nada que entregar. */
export const mantenidoEnCentro = (t: Pick<TrabajoRecogida, 'donde_se_hace' | 'custodia_leida'>, f: Pick<FilaEquipos, 'situacion' | 'recibido_en'>) =>
  f.situacion === 'TERMINADO' && !filaEntregable(t, f)

/** `recibido_en` de las filas de un trabajo (BD-16). Sin la columna en la base devuelve null; cualquier otro error se lanza. */
async function leerCustodia(cliente: SupabaseClient, trabajoId: number): Promise<Map<number, string | null> | null> {
  const r = await cliente.from('trabajo_equipos').select('id, recibido_en').eq('trabajo_id', trabajoId).eq('anulado', false)
  if (r.error) {
    if (r.error.code === '42703' || /recibido_en/.test(r.error.message ?? '')) return null
    throw new Error(r.error.message)
  }
  return new Map(((r.data ?? []) as { id: number; recibido_en?: string | null }[]).map((x) => [Number(x.id), x.recibido_en ?? null]))
}

/**
 * Ayuda para identificar sin duplicar (#152): equipos que la app ya conoce en el centro (los del plan
 * primero) y catálogo de modelos activos. Se lee aparte: si tarda o falla, se teclea como antes.
 */
export type AyudaIdentificar = { conocidos: EquipoConocido[]; modelos: Modelo[] }
const lista = <T,>(x: unknown): T[] => (Array.isArray(x) ? x as T[] : [])
export async function cargarAyudaIdentificar(cliente: SupabaseClient, trabajoId: number): Promise<AyudaIdentificar> {
  const [conocidos, modelos] = await Promise.all([
    cliente.rpc('fn_equipos_para_recogida', { p_trabajo_id: trabajoId }).then(comprobar),
    cliente.from('modelos_equipos').select('id, nombre').eq('activo', true).order('nombre').then(comprobar),
  ])
  return { conocidos: lista<EquipoConocido>(conocidos), modelos: lista<Modelo>(modelos) }
}

export type EquipoConocido = { equipo_id: number; modelo_id: number | null; modelo: string | null; numero_serie: string | null; del_plan: boolean }
export type Modelo = { id: number; nombre: string }

/** Igual que `fn_equipo_normalizar` en la base de datos: solo A–Z y 0–9, en mayúsculas. */
export const normalizar = (t: string | null | undefined) => (t ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Modelo del catálogo que corresponde a lo escrito (sin distinguir mayúsculas, espacios ni signos). */
export function modeloDe(modelos: Modelo[], texto: string): Modelo | undefined {
  const n = normalizar(texto)
  return n ? modelos.find((m) => normalizar(m.nombre) === n) : undefined
}

export const TEXTO_NIVEL: Record<NivelDetalle, string> = {
  IDENTIFICADOS: 'Equipos identificados',
  CANTIDAD: 'Por cantidad',
  MIXTO: 'Mixto',
  SIN_CANTIDAD: 'Sin cantidad',
}

export const TEXTO_SITUACION: Record<Situacion, string> = {
  EN_CLIENTE: 'En el cliente',
  RECOGIDO: 'Recogido',
  EN_TALLER: 'En taller',
  TERMINADO: 'Terminado',
  PARCIAL: 'Parcial',
  ENTREGADO: 'Entregado',
  TRASLADADO: 'Pasó a otro trabajo',
}

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

/** Resumen de lo que hay en el trabajo, según su forma de detalle. */
export function resumenDetalle(t: Pick<TrabajoRecogida, 'nivel_detalle' | 'alcance' | 'identificados' | 'sin_identificar'>): string {
  const n = (x: number, uno: string, varios: string) => `${x} ${x === 1 ? uno : varios}`
  // Ya identificados todos (30/12): no se habla de lo que falta.
  if (t.identificados > 0 && t.sin_identificar === 0) {
    return `${n(t.identificados, 'equipo identificado', 'equipos identificados')}${(t.alcance ?? 0) > t.identificados ? ` (${t.alcance} previstos)` : ''}`
  }
  switch (t.nivel_detalle) {
    case 'IDENTIFICADOS': return n(t.identificados, 'equipo identificado', 'equipos identificados')
    case 'CANTIDAD': return `${n(t.alcance ?? 0, 'equipo previsto', 'equipos previstos')}, ${t.sin_identificar} sin identificar`
    case 'MIXTO': return `${n(t.identificados, 'identificado', 'identificados')} y ${t.sin_identificar} sin identificar (${t.alcance ?? 0} previstos)`
    case 'SIN_CANTIDAD': return 'Sin cantidad prevista'
  }
}

/** Ya recogido: hay filas y ninguna sigue en el cliente. (Sin filas —sin cantidad— no se sabe aquí.) */
export function yaRecogido(t: Pick<TrabajoRecogida, 'filas'>): boolean {
  return t.filas.length > 0 && t.filas.every((f) => f.situacion !== 'EN_CLIENTE')
}

export async function cargarTrabajo(cliente: SupabaseClient, trabajoId: number): Promise<TrabajoRecogida | null> {
  const p = comprobar(await cliente.from('v_trabajos_progreso')
    .select('trabajo_id, plan_id, tipo, estado, nivel_detalle, alcance_vigente, identificados, sin_identificar')
    .eq('trabajo_id', trabajoId).maybeSingle()) as {
      trabajo_id: number; plan_id: string; tipo?: string; estado: string; nivel_detalle: NivelDetalle
      alcance_vigente: number | null; identificados: number; sin_identificar: number
    } | null
  if (!p) return null
  const [filas, plan, donde] = await Promise.all([
    cliente.from('trabajo_equipos').select('id, equipo_id, cantidad, situacion, retirado_equipo_id, equipos!trabajo_equipos_equipo_id_fkey(modelo, numero_serie), retirado:equipos!trabajo_equipos_retirado_equipo_id_fkey(modelo, numero_serie)')
      .eq('trabajo_id', trabajoId).eq('anulado', false).order('id').then(comprobar),
    cliente.from('planes').select('id, centros(nombre, clientes(nombre))').eq('id', p.plan_id).maybeSingle().then(comprobar),
    cliente.from('trabajos').select('donde_se_hace').eq('id', trabajoId).maybeSingle().then(comprobar),
  ]) as unknown as [
    { id: number; equipo_id: number | null; cantidad: number; situacion: Situacion; retirado_equipo_id?: number | null
      equipos: { modelo: string | null; numero_serie: string | null } | null
      retirado?: { modelo: string | null; numero_serie: string | null } | null }[],
    { centros: { nombre: string | null; clientes: { nombre: string } | null } | null } | null,
    { donde_se_hace: 'TALLER' | 'CENTRO' } | null,
  ]
  // BD-16: en un trabajo del CENTRO, qué filas siguen bajo custodia del taller (las únicas que se entregan).
  const custodia = donde?.donde_se_hace === 'CENTRO' ? await leerCustodia(cliente, trabajoId) : null
  return {
    trabajo_id: p.trabajo_id,
    plan_id: p.plan_id,
    tipo: p.tipo || 'MANTENIMIENTO',
    estado: p.estado,
    nivel_detalle: p.nivel_detalle,
    alcance: p.alcance_vigente,
    identificados: p.identificados,
    sin_identificar: p.sin_identificar,
    cliente: plan?.centros?.clientes?.nombre ?? '',
    centro: plan?.centros?.nombre ?? '',
    donde_se_hace: donde?.donde_se_hace ?? null,
    ...(custodia ? { custodia_leida: true } : {}),
    filas: (filas ?? []).map((f) => ({
      id: f.id, equipo_id: f.equipo_id, cantidad: f.cantidad, situacion: f.situacion,
      modelo: f.equipos?.modelo ?? null, numero_serie: f.equipos?.numero_serie ?? null,
      retirado_equipo_id: f.retirado_equipo_id ?? null,
      retirado_modelo: f.retirado?.modelo ?? null, retirado_numero_serie: f.retirado?.numero_serie ?? null,
      ...(custodia ? { recibido_en: custodia.get(Number(f.id)) ?? null } : {}),
    })),
  }
}

// ----------------------------------------------------------------- copia en el móvil (sin cobertura)
// Para anotar un intercambio o una sustitución sin cobertura hay que elegir la fila del equipo: se guardan
// los últimos trabajos leídos (solo del mismo técnico) y se borran al cerrar sesión.
const CLAVE_COPIA = 'ko-mto-recogida'
const MAX_COPIAS = 20
/** reflejadas: claves de anotaciones ya confirmadas que esa lectura incluye. */
export type CopiaRecogida = { leida_en: string; trabajo: TrabajoRecogida; reflejadas: string[]; recepcionAmpliada?: boolean }
type Copias = { usuarioId: string; trabajos: CopiaRecogida[] }

function leerCopias(usuarioId: string): CopiaRecogida[] {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE_COPIA) ?? 'null') as Copias | null
    return x && x.usuarioId === usuarioId && Array.isArray(x.trabajos) ? x.trabajos : []
  } catch {
    return []
  }
}

export function guardarCopiaRecogida(usuarioId: string, trabajo: TrabajoRecogida, reflejadas: Iterable<string>, ahora = new Date(), recepcionAmpliada = false) {
  const resto = leerCopias(usuarioId).filter((c) => c.trabajo.trabajo_id !== trabajo.trabajo_id)
  const copias: Copias = { usuarioId, trabajos: [{ leida_en: ahora.toISOString(), trabajo, reflejadas: [...reflejadas], recepcionAmpliada }, ...resto].slice(0, MAX_COPIAS) }
  try { localStorage.setItem(CLAVE_COPIA, JSON.stringify(copias)) } catch { /* sin espacio: no pasa nada */ }
}

export function leerCopiaRecogida(usuarioId: string, trabajoId: number): CopiaRecogida | null {
  const c = leerCopias(usuarioId).find((x) => x.trabajo.trabajo_id === trabajoId)
  return c ? { ...c, reflejadas: Array.isArray(c.reflejadas) ? c.reflejadas : [] } : null
}

export function borrarCopiaRecogida() {
  try { localStorage.removeItem(CLAVE_COPIA) } catch { /* nada */ }
}

// ----------------------------------------------------------------- recibir en taller (#238)
// Operación propia `trabajo_recibir` (fn_trabajo_recibir, paso 2): pasa a EN_TALLER una fila EN_CLIENTE o
// RECOGIDO con el ORIGEN de la entrada como dato y notas; de un bloque se puede recibir solo una parte.
// Idempotente por clave y en la cola del móvil. El cierre de salida solo mueve RECOGIDO: no hay doble llegada.

// Confirmar el contrato nuevo sin llamar nunca a una operación que pueda escribir.
export async function admiteRecepcionAmpliada(cliente: SupabaseClient): Promise<boolean> {
  try {
    const { data, error } = await cliente.rpc('fn_capacidad_trabajo_recibir', {}, { get: true })
    return !error && data === true
  } catch {
    return false
  }
}

// Mientras no se haya aplicado la migración se conserva íntegro el paso 1.
export const COMO_LLEGA = ['Lo trae el técnico', 'Lo trae el cliente', 'Mensajería'] as const
export type ComoLlega = (typeof COMO_LLEGA)[number]

export function notaRecepcion(como: ComoLlega, notas: string): string {
  const n = notas.trim()
  return `Recibido en taller · ${como}${n ? ` · ${n}` : ''}`
}

export const SE_RECIBE: Situacion[] = ['EN_CLIENTE', 'RECOGIDO']

/** Origen de la entrada (decisión de administración 07/12/2026). «Otro» exige nota. */
export type OrigenEntrada = 'CLIENTE_EN_PERSONA' | 'MENSAJERIA_CLIENTE' | 'RECOGIDA_AGENCIA' | 'OTRO'
export const ORIGENES_ENTRADA: { valor: OrigenEntrada; texto: string }[] = [
  { valor: 'CLIENTE_EN_PERSONA', texto: 'Lo entrega el cliente en persona' },
  { valor: 'MENSAJERIA_CLIENTE', texto: 'Mensajería del cliente' },
  { valor: 'RECOGIDA_AGENCIA', texto: 'Recogida pedida a nuestra agencia' },
  { valor: 'OTRO', texto: 'Otro' },
]

/**
 * Orígenes que se pueden LEER (historial «Recibidos», filtros y recuentos): los del formulario más «Lo trae el técnico»
 * (TECNICO), que añade la migración 20261215180000 (#447). Sirve con y sin ella: sin la migración no hay ninguna entrada
 * TECNICO y el filtro simplemente sale a 0. La migración está aplicada en producción desde el 15/12: el formulario
 * «Dar entrada en el taller» del tablero de Equipos ya ofrece esta lista entera; el de la pantalla del trabajo (Recogida)
 * sigue ofreciendo solo ORIGENES_ENTRADA. [C-PC] PC-L
 */
export type OrigenEntradaLeido = OrigenEntrada | 'TECNICO'
export const ORIGENES_ENTRADA_LECTURA: { valor: OrigenEntradaLeido; texto: string }[] = [
  ...ORIGENES_ENTRADA.filter((o) => o.valor !== 'OTRO'),
  { valor: 'TECNICO', texto: 'Lo trae el técnico' },
  { valor: 'OTRO', texto: 'Otro' },
]

/** ¿Se ofrece «Recibir en taller» en esta fila? Trabajo abierto de taller y fila aún sin llegar. */
export function seOfreceRecibir(t: Pick<TrabajoRecogida, 'estado' | 'donde_se_hace'>, f: Pick<FilaEquipos, 'situacion'>): boolean {
  return t.estado === 'ABIERTO' && t.donde_se_hace === 'TALLER' && SE_RECIBE.includes(f.situacion)
}
