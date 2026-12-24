// Agenda Planes (#337): previsión anual del trabajo recurrente por meses y trimestres. Solo lectura y sin
// recalcular nada oficial: la fecha sale de la fecha programada del plan si sigue pendiente o, si no, del vencimiento oficial de
// `v_vencimientos`. Las siguientes visitas del año solo se proyectan si la periodicidad es conocida (no la de
// «POR DEFECTO (12)»), con la misma suma de meses que la base de datos (fin de mes ajustado: 31/01 + 1 mes = 28/02).
// No es la agenda de disponibilidad del técnico (#327). Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { ESTADOS_POR_RESOLVER, compararPlan, fechaCorta, type Fila } from './vencimientos'
import { editar } from './datosMaestros'
import { fueraDelMargen, previsionCiclo, sumarMeses, type PrevisionCiclo } from './ciclo'

export type TipoFecha = 'PROGRAMADA' | 'ESTIMADA' | 'PROYECCION'

/** Lo que la agenda necesita de cada plan además de la fila de vencimientos. */
export type DatosPlanAgenda = {
  fecha_programada: string | null
  cantidad_prevista: number | null
}

export type FilaAgenda = Fila & DatosPlanAgenda & {
  periodicidad_aplicada?: number | null
  periodicidad_origen?: string | null
  activo_efectivo?: boolean | null
}

export type Visita = {
  plan_id: string
  centro_id: number
  cliente: string
  centro: string
  zona: string
  zonaNombre: string
  /** Localidad del centro; '' si no la tiene. */
  poblacion?: string
  fecha: string
  tipo: TipoFecha
  /** Unidades previstas del plan; null si el plan no las tiene. */
  equipos: number | null
  /** Importe neto previsto. Hoy siempre null: no hay una tarifa fiable por servicio (ver `importeConocido`). */
  importe: number | null
  /** Vencimiento oficial del plan (para avisar si se mueve más allá). */
  vencimiento: string | null
  /** Fecha programada actual del plan (el «antes» al moverla). */
  programada: string | null
  /** Ciclo anclado: margen del plan en días (antes o después del vencimiento). null si la base aún no lo da. */
  margen?: number | null
  /** Ciclo anclado: base y número del ciclo y periodicidad con que calcula la base (para `previsionCiclo`). null si no se sabe. */
  cicloBase?: string | null
  cicloNumero?: number | null
  periodicidad?: number | null
  /** #345: solo la próxima visita de cada plan se mueve (con la fecha programada); las proyecciones, en la Parte 2. */
  movible: boolean
}

export type Indicadores = {
  visitas: number
  centros: number
  zonas: number
  centrosSinZona: number
  equipos: number
  equiposParcial: boolean
  /** Visitas sin importe conocido. */
  sinImporte: number
  /** Suma de los importes conocidos; null si no se conoce ninguno («Sin estimación», nunca 0 €). */
  importe: number | null
}

export type Agenda = {
  anio: number
  /** Visitas de cada mes, 0 = enero. */
  meses: Visita[][]
  /** Vencidos o con la fecha programada ya pasada: no se arrastran a un mes futuro. */
  atrasados: FilaAgenda[]
  /** Sin fecha programada ni vencimiento. */
  sinFecha: FilaAgenda[]
  /** #363: vencidos (vencimiento oficial pasado) con una visita futura programada. Siguen vencidos hasta que se haga
   *  el servicio: la visita sale en su mes y el plan, además, aquí. */
  vencidosConCita: FilaAgenda[]
  /** #363: planes ACTIVOS en BAJA, CANAL o TRASPASADO que no se han contado (no son carga operativa). La casilla los incluye. */
  noOperativos: number
  /** #363: planes efectivamente inactivos (plan, centro o cliente de baja): nunca entran en la previsión (regla de #337),
   *  tampoco con la casilla. Se consultan en la «Lista». */
  inactivos: number
  /** #403: filas sin código de plan (no debería haber: la vista da una fila por plan). Fuera de la previsión y de las
   *  demás cifras; aquí queda el recuento por si la pantalla tiene que avisarlo. */
  sinPlan: number
}

/** #363: estado oficial (de `fn_vencimientos`) de los planes sin carga operativa (BAJA, CANAL y TRASPASADO): fuera de
 *  la previsión salvo que se pidan expresamente. La app no reclasifica: usa el estado que da la base de datos. */
export const ESTADO_NO_OPERATIVO = '—'

export const NOMBRES_MES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
export const TEXTO_TIPO: Record<TipoFecha, string> = { PROGRAMADA: 'Programada', ESTIMADA: 'Estimada (vencimiento)', PROYECCION: 'Proyección' }

// La suma de meses vive en ./ciclo (la usan también las previsiones del ciclo); se reexporta aquí como antes.
export { sumarMeses }

const PAGINA = 1000

/** Fecha programada y unidades previstas de cada plan (tabla `planes`, lectura con los permisos de quien consulta). */
export async function leerDatosAgenda(cliente: SupabaseClient): Promise<Map<string, DatosPlanAgenda>> {
  const m = new Map<string, DatosPlanAgenda>()
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await cliente.from('planes').select('id, fecha_programada, cantidad_prevista').order('id').range(desde, desde + PAGINA - 1)
    if (error) throw new Error(error.message)
    for (const f of (data ?? []) as ({ id: string } & DatosPlanAgenda)[]) m.set(f.id, { fecha_programada: f.fecha_programada, cantidad_prevista: f.cantidad_prevista })
    if (!data || data.length < PAGINA) return m
  }
}

/**
 * Importe neto previsto de una visita. **No hay hoy una fuente fiable**: el plan no tiene tarifa, un albarán histórico
 * no es un precio confirmado y no hay regla para cuotas periódicas. Por eso siempre null («sin importe»): cuando
 * exista una tarifa aprobada, se lee aquí.
 */
export function importeConocido(_plan: FilaAgenda): number | null {
  return null
}

/** Construye la agenda del año con las filas (ya filtradas con los filtros de la pantalla). */
export function construirAgenda(filas: FilaAgenda[], anio: number, hoy: string, opciones: { incluirNoOperativos?: boolean } = {}): Agenda {
  const meses: Visita[][] = Array.from({ length: 12 }, () => [])
  const atrasados: FilaAgenda[] = []
  const sinFecha: FilaAgenda[] = []
  const vencidosConCita: FilaAgenda[] = []
  let noOperativos = 0
  let inactivos = 0
  let sinPlan = 0
  const desde = `${anio}-01-01`
  const hasta = `${anio}-12-31`
  for (const f of filas) {
    // #403 (D09): lo que no cuelga de un plan no genera citas ni previsión. No se cuenta como atrasado, sin fecha ni
    // inactivo (serían cifras falsas): se cuenta aparte en `sinPlan`.
    if (!f.plan_id) { sinPlan++; continue }
    if (f.activo_efectivo === false) { inactivos++; continue }   // de baja (plan, centro o cliente): no hay previsión (#337)
    // #363: BAJA, CANAL y TRASPASADO no son carga operativa aunque el indicador siga activo (se pueden pedir).
    if (f.estado === ESTADO_NO_OPERATIVO && !opciones.incluirNoOperativos) { noOperativos++; continue }
    // La fecha programada vale solo si sigue siendo una actuación pendiente (P1 de revisión sobre bfb0844):
    //  · futura (o de hoy): es la próxima visita;
    //  · pasada y el estado oficial dice que sigue pendiente (pendiente de resultado, no realizado o parcial): atrasado,
    //    no se arrastra a un mes futuro;
    //  · pasada y ya atendida (cualquier otro estado oficial): se usa el vencimiento oficial tal cual, sin recalcularlo.
    const programadaPendiente = f.fecha_programada != null && (f.fecha_programada >= hoy || ESTADOS_POR_RESOLVER.includes(f.estado))
    const base = programadaPendiente ? f.fecha_programada : f.vencimiento
    if (!base) { sinFecha.push(f); continue }
    if (base < hoy) { atrasados.push(f); continue }       // no se arrastra a un mes futuro
    // #363: una cita futura no borra el atraso. Se mira por los DÍAS OFICIALES que da `fn_vencimientos` (`dias` < 0:
    // el vencimiento oficial ya pasó), sin volver a calcular nada aquí; la visita sale en su mes igualmente.
    if (f.dias != null && f.dias < 0) vencidosConCita.push(f)
    const tipo: TipoFecha = programadaPendiente ? 'PROGRAMADA' : 'ESTIMADA'
    const visita = (fecha: string, t: TipoFecha): Visita => ({
      plan_id: f.plan_id, centro_id: f.centro_id, cliente: f.cliente, centro: f.centro, zona: f.zona, zonaNombre: f.zonaNombre, poblacion: f.poblacion,
      fecha, tipo: t, equipos: f.cantidad_prevista ?? null, importe: importeConocido(f),
      vencimiento: f.vencimiento ?? null, programada: f.fecha_programada ?? null, movible: t !== 'PROYECCION',
      margen: f.margen_dias ?? null,
      cicloBase: f.ciclo_base ?? null, cicloNumero: f.ciclo_numero ?? null, periodicidad: f.periodicidad_aplicada ?? null,
    })
    const fechas: [string, TipoFecha][] = [[base, tipo]]
    // Proyección: solo con periodicidad conocida. Desde la última renovación si es el vencimiento oficial (misma
    // suma que la base de datos) o desde la fecha programada.
    const p = f.periodicidad_aplicada ?? null
    if (p && p > 0 && f.periodicidad_origen && f.periodicidad_origen !== 'POR DEFECTO (12)') {
      // Ciclo anclado: las siguientes siguen el calendario del contrato (base + n × periodicidad), también tras una
      // visita adelantada o retrasada. Sin el ciclo en la base, como antes.
      const anclado = f.ciclo_base != null && f.ciclo_numero != null
      const origen = anclado ? f.ciclo_base! : tipo === 'ESTIMADA' && f.ultimo_servicio_vigente ? f.ultimo_servicio_vigente : base
      const primero = anclado ? f.ciclo_numero! + 1 : tipo === 'ESTIMADA' && f.ultimo_servicio_vigente ? 2 : 1
      for (let k = primero; k < 200; k++) {
        const fecha = sumarMeses(origen, k * p)
        if (fecha > hasta) break
        if (fecha > base) fechas.push([fecha, 'PROYECCION'])
      }
    }
    for (const [fecha, t] of fechas) if (fecha >= desde && fecha <= hasta) meses[Number(fecha.slice(5, 7)) - 1].push(visita(fecha, t))
  }
  for (const m of meses) m.sort((a, b) => a.fecha.localeCompare(b.fecha) || compararPlan(a.plan_id, b.plan_id))
  return { anio, meses, atrasados, sinFecha, vencidosConCita, noOperativos, inactivos, sinPlan }
}

/** Visitas de un trimestre (0 = T1). */
export const visitasTrimestre = (a: Agenda, t: number) => a.meses.slice(t * 3, t * 3 + 3).flat()

/** Indicadores de un periodo: centros y zonas deduplicados por identificador dentro del periodo (no se suman meses). */
export function indicadores(visitas: Visita[]): Indicadores {
  const centros = new Set(visitas.map((v) => v.centro_id))
  const zonas = new Set(visitas.filter((v) => v.zona).map((v) => v.zona))
  const sinZona = new Set(visitas.filter((v) => !v.zona).map((v) => v.centro_id))
  const conocidos = visitas.filter((v) => v.importe != null)
  return {
    visitas: visitas.length,
    centros: centros.size,
    zonas: zonas.size,
    centrosSinZona: sinZona.size,
    equipos: visitas.reduce((s, v) => s + (v.equipos ?? 0), 0),
    equiposParcial: visitas.some((v) => v.equipos == null),
    sinImporte: visitas.length - conocidos.length,
    importe: conocidos.length ? conocidos.reduce((s, v) => s + (v.importe ?? 0), 0) : null,
  }
}

const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' })
/** Texto del importe previsto: nunca «0 €» como sustituto de lo que no se sabe. */
export function textoImporte(i: Indicadores): string {
  if (i.visitas === 0) return '—'
  if (i.importe == null) return `Sin estimación (${i.sinImporte} sin importe)`
  return i.sinImporte > 0 ? `${euros.format(i.importe)} (parcial: ${i.sinImporte} sin importe)` : euros.format(i.importe)
}

// ----------------------------------------------------------------------------- #345 · mover visitas de mes

/**
 * La fecha nueva queda fuera de plazo: se avisa en rojo, pero se deja (decisión de administración).
 * Con el ciclo anclado (21/12/2026), «fuera del margen»: a más días del vencimiento (antes o después) que el margen del
 * plan. Eso NO asegura que el ciclo quede por decidir (puede ser el mismo ciclo ya cubierto): lo dice `previsionVisita`. Sin el ciclo en la base, como antes: después del vencimiento.
 */
export const pasaDelVencimiento = (v: Pick<Visita, 'vencimiento'> & { margen?: number | null }, fecha: string) =>
  v.margen != null ? fueraDelMargen(v.vencimiento, v.margen, fecha) : v.vencimiento != null && fecha > v.vencimiento

/** Qué hará la base con un mantenimiento en `fecha` para esta visita (ver `previsionCiclo`: la base es la fuente oficial). */
export const previsionVisita = (v: DatosVisitaCiclo, fecha: string): PrevisionCiclo => previsionCiclo(v, fecha)

/** Lo que usa la previsión. `visitaCubierta` (visita que cubrió el último ciclo) aún no llega de la base: sin ella, la
 *  agenda nunca afirma «quedará por decidir», solo «puede» (P1 de la revisión de 1e59fc9). */
type DatosVisitaCiclo = Pick<Visita, 'vencimiento' | 'margen' | 'cicloBase' | 'cicloNumero' | 'periodicidad'> & { visitaCubierta?: string | null }

/**
 * Aviso de una fecha fuera del margen del vencimiento pendiente. Solo asegura «quedará por decidir» cuando la regla de la
 * base (replicada en `previsionCiclo`) lo da por seguro; si cae en el ciclo ya cubierto, lo dice; si la pantalla no
 * tiene datos para saberlo (p. ej. no conoce la visita que cubrió el último ciclo), «puede quedar por decidir» y lo
 * confirma el sistema (P1 de las revisiones de 8e0de71 y 1e59fc9).
 */
export function textoMoverFueraDelMargen(visita: DatosVisitaCiclo, fecha: string): string {
  const inicio = `Fuera del margen (vence el ${fechaCorta(visita.vencimiento!)}, margen ± ${visita.margen} días)`
  switch (previsionVisita(visita, fecha)) {
    case 'POR_DECIDIR': return `${inicio}: si el mantenimiento se hace ese día, el ciclo quedará por decidir.`
    case 'MISMO': return `${inicio}: ese día cae en el ciclo ya cubierto; no cuenta para este vencimiento ni pide decisión.`
    default: return `${inicio}: si el mantenimiento se hace ese día, el ciclo puede quedar por decidir; lo confirmará el sistema al registrarlo.`
  }
}

/** Texto corto del aviso: «fuera del margen» con el ciclo anclado; si no, «pasa del vencimiento». */
export const textoFueraDePlazo = (v: { margen?: number | null }) => (v.margen != null ? 'fuera del margen' : 'pasa del vencimiento')

/** Aviso «pasa del vencimiento» del desglose. Las proyecciones copian el vencimiento de la próxima visita, así que solo la
 *  próxima (la movible) se compara con él; si no, toda visita recurrente posterior saldría como incumplida (P1 de Codex, #573). */
export const avisoPasaDelVencimiento = (v: Pick<Visita, 'vencimiento' | 'fecha' | 'movible' | 'margen'>) => v.movible && pasaDelVencimiento(v, v.fecha)

/**
 * Mueve la próxima visita de un plan: guarda la fecha nueva como fecha programada con `fn_dato_editar`
 * (solo administración; deja evento con autor y fecha y comprueba que nadie la cambió entre medias con `antes`).
 * No toca el vencimiento oficial ni los partes.
 */
export function moverVisita(cliente: SupabaseClient, usuarioId: string, clave: string, v: Pick<Visita, 'plan_id' | 'programada'>, fecha: string) {
  return editar(cliente, usuarioId, clave, 'planes', v.plan_id, { fecha_programada: fecha }, { fecha_programada: v.programada })
}

export type Sugerencia = {
  zona: string
  zonaNombre: string
  /** Mes de origen y de destino (0 = enero). */
  desde: number
  a: number
  /** Visitas que se moverían (solo las movibles del mes de origen). */
  visitas: Visita[]
  /** Visitas de la zona que ya hay en el mes de destino. */
  enDestino: number
  /** Fecha propuesta: la de la visita de la zona más cercana en el mes de destino, para hacer una sola salida. */
  fecha: string
}

/**
 * Sugerencias para juntar salidas de una misma zona en meses seguidos (mes anterior o siguiente). Solo propone:
 * mover lo es de administración. Se propone llevar las visitas del mes con menos visitas de la zona al vecino con
 * más; si empatan, al anterior (adelantar no deja el plan fuera de plazo). Nunca a una fecha anterior a hoy.
 */
export function sugerencias(agenda: Agenda, hoy: string): Sugerencia[] {
  const porZona = new Map<string, { nombre: string; meses: Visita[][] }>()
  agenda.meses.forEach((vs, m) => {
    for (const v of vs) {
      if (!v.zona) continue
      const z = porZona.get(v.zona) ?? { nombre: v.zonaNombre, meses: Array.from({ length: 12 }, () => []) }
      z.meses[m].push(v)
      porZona.set(v.zona, z)
    }
  })
  const res: Sugerencia[] = []
  for (const [zona, { nombre, meses }] of [...porZona].sort(([a], [b]) => a.localeCompare(b))) {
    const fuentes = new Set<number>()   // meses que se vacían: no reciben
    const destinos = new Set<number>()  // meses que reciben: no se vacían
    for (let m = 0; m < 12; m++) {
      const movibles = meses[m].filter((v) => v.movible)
      if (movibles.length === 0 || destinos.has(m)) continue
      const candidatos = [m - 1, m + 1].filter((x) => x >= 0 && x < 12 && meses[x].length > 0 && !fuentes.has(x))
        .filter((x) => meses[x].length > meses[m].length || (meses[x].length === meses[m].length && x < m))
        .sort((a, b) => meses[b].length - meses[a].length || a - b)
      const a = candidatos[0]
      if (a == null) continue
      const futuras = meses[a].map((v) => v.fecha).filter((f) => f >= hoy).sort()
      if (futuras.length === 0) continue
      const fecha = a < m ? futuras[futuras.length - 1] : futuras[0]   // la más cercana al mes de origen
      res.push({ zona, zonaNombre: nombre, desde: m, a, visitas: movibles, enDestino: meses[a].length, fecha })
      fuentes.add(m)
      destinos.add(a)
    }
  }
  return res
}
