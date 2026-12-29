// Seguimiento de las salidas de hoy en PC (solo lectura). [C-PC]
// Todo se deduce de lo ya registrado (paradas y eventos): no hay ubicación del técnico ni se escribe nada.
//  · Las salidas del mismo técnico y día se ven juntas (siguen siendo salidas distintas en la base de datos).
//  · Una visita aplazada y vuelta a citar ese día cuenta una sola vez; la aplazada queda como historial de la nueva.
//  · Si pasa más de 1 h sin registros nuevos, avisa (puede ser falta de cobertura).
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Accion } from './salidas'
import { estadoRegistroParada, faltaResuelta, textoRegistroParada, type ProgresoParada } from './ruta'
import { hoyEnEspana, sumarDias } from './fechas'

export type SalidaSeg = { id: number; fecha: string; estado: string; tecnico_id: string | null }

export type ParadaSeg = {
  id: number; salida_id: number; orden: number; plan_id: string; trabajo_id: number | null; accion: Accion
  confirmacion: string; cita_hora: string | null; parada_origen_id: number | null; etiqueta: string
  /** Cancelada por Administración (no cambia «confirmacion»): no es una visita vigente. */
  cancelada_en?: string | null
  /** 22/12 (migración 20261222170000): HECHA (su acción ya se hizo, también desde la oficina) o NO_HACE_FALTA (además cancelada).
   *  `undefined`: base sin la migración; entonces se deduce con `trabajo_estado` y el progreso del trabajo. */
  resuelta_como?: string | null
  /** 29/12: `trabajo_id` no venía enlazado: se ha deducido (`completarTrabajos`). No compite con una visita que sí lo tiene enlazado. */
  trabajo_deducido?: boolean
  /** Estado del trabajo enlazado (ABIERTO, CERRADO, ANULADO), si se pudo leer. */
  trabajo_estado?: string | null
}

/** 22/12: ¿la acción de la visita ya está hecha según el trabajo, aunque no la haya registrado el técnico? Con la migración lo dice
 *  la base (`resuelta_como`); sin ella se deduce: trabajo cerrado o anulado con algo entregado o recogido (o cerrado, en el resto de
 *  acciones), o trabajo abierto con la entrega o la recogida completa. `null`: no se sabe o no aplica. */
export function resolucionSeguimiento(p: ParadaSeg, progreso: ProgresoParada | undefined): 'HECHA' | 'NO_HACE_FALTA' | null {
  if (p.resuelta_como !== undefined) return p.resuelta_como === 'HECHA' ? 'HECHA' : p.resuelta_como === 'NO_HACE_FALTA' ? 'NO_HACE_FALTA' : null
  if (p.trabajo_id == null || p.cancelada_en || p.confirmacion === 'APLAZADA' || !p.trabajo_estado) return null
  const er = p.accion === 'ENTREGA' || p.accion === 'RECOGIDA'
  if (p.trabajo_estado === 'CERRADO' || p.trabajo_estado === 'ANULADO') {
    const hecha = p.accion === 'ENTREGA' ? (progreso?.entregados ?? 0) > 0
      : p.accion === 'RECOGIDA' ? (progreso?.recogidos ?? 0) > 0 : p.trabajo_estado === 'CERRADO'
    return hecha ? 'HECHA' : er && !progreso ? null : 'NO_HACE_FALTA'
  }
  if (p.trabajo_estado === 'ABIERTO' && er && progreso) {
    const e = estadoRegistroParada(p.accion as 'ENTREGA' | 'RECOGIDA', progreso, false)
    return e.tipo === 'registrada' && e.completa ? 'HECHA' : null
  }
  return null
}

export type EventoSeg = {
  tipo: string; tabla: string | null; registro_id: string | null; datos: Record<string, unknown> | null
  origen: string; autor: string | null; ocurrido_en: string; registrado_en: string
}

/** Qué evento registra cada acción de una parada. Lista cerrada a propósito: el resto (abrir o asignar un trabajo,
 *  identificar equipos, un conflicto…) no cuenta como parada hecha. Los nombres salen de las migraciones: a comprobar
 *  con la base real. */
export const EVENTOS_POR_ACCION: Record<string, readonly string[]> = {
  RECOGIDA: ['trabajo_recoger'],
  ENTREGA: ['trabajo_entregar'],
  MANTENIMIENTO_CENTRO: ['trabajo_registrar_resultado', 'trabajo_no_realizado'],
  REPARACION: ['trabajo_registrar_resultado', 'trabajo_no_realizado'],
  PRESUPUESTO: ['trabajo_registrar_resultado', 'trabajo_no_realizado'],
}

/** Eventos que enseñan que el técnico ha actuado hoy (además de los de parada). */
const EVENTOS_DE_ACTIVIDAD = ['parada_posponer', 'trabajo_identificar', ...new Set(Object.values(EVENTOS_POR_ACCION).flat())]

const OPERACIONES = [...new Set(Object.values(EVENTOS_POR_ACCION).flat())]

export const MINUTOS_SIN_REGISTROS = 60

export type VisitaSeg = {
  id: number
  salidaId: number
  planId: string
  etiqueta: string
  accion: Accion
  cita: string | null
  /** Trabajo de la visita (si lo tiene) y confirmación de la cita (PENDIENTE, CONFIRMADA o SIN_RESPUESTA). Para la lista filtrada. */
  trabajoId?: number | null
  confirmacion?: string | null
  /** pendiente · parcial (registrada, pero faltan unidades) · completa · sin_detalle (registrada, sin poder saber cuántas unidades). */
  estado: 'pendiente' | 'parcial' | 'completa' | 'sin_detalle'
  /** Para el texto de la tarjeta: «Recogida registrada (2 de 3)». null si no hay nada que decir. */
  detalle: string | null
  /** Registrada del todo: solo si está completa. Parcial o sin detalle de unidades NO cuenta como hecha. */
  hecha: boolean
  /** Hora (ISO) del último registro de esta visita, si lo hay. */
  registradaEn: string | null
  /** Hora (ISO) del último equipo identificado en esta visita, si aún no hay recogida ni entrega registrada (29/12). */
  empezadaEn?: string | null
  /** Si esta visita sustituye a otra aplazada antes ese día: su id (el historial no se borra). */
  aplazadaAntes: number | null
}

export type AplazadaSeg = { id: number; salidaId: number; etiqueta: string }

export type PosicionSeg =
  | { tipo: 'sin_salir' }
  | { tipo: 'entre'; desde: number; hasta: number }   // números de visita (1, 2, 3…)
  | { tipo: 'antes_de_la_primera'; hasta: number }
  | { tipo: 'parcial'; parada: number }              // la visita pendiente más próxima tiene un registro parcial
  | { tipo: 'sin_detalle'; parada: number }          // registrada, pero sin poder saber si está completa
  | { tipo: 'pendiente_anterior'; parada: number }   // hay registros posteriores, pero una parada anterior sigue sin completar
  | { tipo: 'terminada' }
  | { tipo: 'sin_paradas' }

export type GrupoSeg = {
  /** Una clave estable por técnico y día. */
  clave: string
  tecnicoId: string | null
  salidas: { id: number; estado: string }[]
  visitas: VisitaSeg[]
  aplazadas: AplazadaSeg[]
  hechas: number
  /** Registradas pero con unidades pendientes (no cuentan como hechas). */
  parciales: number
  /** Registradas sin poder saber cuántas unidades eran o faltan (no cuentan como hechas). */
  sinDetalle: number
  total: number
  /** Último registro (hora del dispositivo) y último envío del móvil (hora del servidor). null si no hay. */
  ultimoRegistro: string | null
  ultimoEnvioMovil: string | null
  posicion: PosicionSeg
  /** Minutos desde el último registro, solo si hay aviso (más de 1 h con visitas pendientes). */
  avisoSinRegistros: number | null
  /** Cuántas visitas aplazadas y vueltas a citar se han fundido con su nueva visita. */
  aplazadasFundidas: number
  /** Todas las visitas hechas o ninguna pendiente: nada más que hacer hoy. */
  terminado: boolean
}

type Datos = {
  salidas: SalidaSeg[]; paradas: ParadaSeg[]; eventos: EventoSeg[]; ahora?: Date
  /** Unidades ya registradas de cada trabajo (como las lee la ruta del técnico). Sin ellas, no se sabe si una recogida es parcial. */
  progresos?: Record<number, ProgresoParada>
  /** La lectura de operaciones de otros autores falló: no se sabe si hubo registros ajenos; ninguna visita se completa por el acumulado. */
  operacionesIncompletas?: boolean
}

function esDeHoy(iso: string, fecha: string): boolean {
  return hoyEnEspana(new Date(iso)) === fecha
}

const maxIso = (a: string | null, b: string | null) => (a === null ? b : b === null ? a : a >= b ? a : b)

/** `datos.parada_id` del evento (número o texto numérico), o null si no consta. */
function paradaDelEvento(e: EventoSeg): number | null {
  const v = e.datos?.parada_id
  if (typeof v === 'number' && Number.isInteger(v) && v > 0) return v
  if (typeof v === 'string' && /^[0-9]+$/.test(v)) return Number(v)
  return null
}

/**
 * Identificador REAL del trabajo al que se refiere el evento. No se usa `registro_id` a ciegas: en `trabajo_entregar`
 * guarda el número de equipos entregados (una cantidad) y en `trabajo_registrar_resultado` / `trabajo_no_realizado` el
 * id del servicio; en esos tipos el trabajo va en `datos.trabajo_id`. Solo en `trabajo_recoger` (tabla `trabajos`)
 * el `registro_id` es el trabajo, y `datos.trabajo_id` manda si consta.
 */
function trabajoDelEvento(e: EventoSeg): number | null {
  const v = e.datos?.trabajo_id
  if (typeof v === 'number' && Number.isInteger(v) && v > 0) return v
  if (typeof v === 'string' && /^[0-9]+$/.test(v)) return Number(v)
  if (e.tipo === 'trabajo_recoger' && e.tabla === 'trabajos' && e.registro_id !== null && /^[0-9]+$/.test(e.registro_id)) return Number(e.registro_id)
  return null
}

/** Unidades que dice haber recogido ESTE evento de recogida (`datos.equipos[].cantidad`), o null si no consta. */
function unidadesDelEvento(e: EventoSeg): number | null {
  if (e.tipo !== 'trabajo_recoger') return null
  const eq = e.datos?.equipos
  if (!Array.isArray(eq) || eq.length === 0) return null
  let n = 0
  for (const x of eq) {
    const c = (x as { cantidad?: unknown } | null)?.cantidad
    if (typeof c !== 'number' || !Number.isFinite(c) || c < 1) return null
    n += c
  }
  return n
}

/** «PARCIAL» o «REALIZADO» si el evento de resultado del servicio lo dice (`datos.resultado`); null si no consta. */
function resultadoDelEvento(e: EventoSeg): string | null {
  const r = e.tipo === 'trabajo_registrar_resultado' ? e.datos?.resultado : null
  return typeof r === 'string' ? r : null
}

type VisitaDelDia = { p: ParadaSeg; tecnico: string | null }

type RegistroVisita = { hora: string; unidades: number | null; resultado: string | null }

/**
 * Atribuye cada evento a UNA visita, sin adivinar:
 *  · si el evento dice desde qué parada se hizo (`datos.parada_id`), cuenta solo para esa visita (aunque sea la segunda
 *    del mismo trabajo) y solo si esa visita es del mismo trabajo y su acción registra ese tipo de evento;
 *  · si no consta parada, solo se atribuye cuando hay UNA única visita posible (mismo trabajo y clase de acción);
 *    con varias posibles se deja sin atribuir.
 * Devuelve, por id de parada, la hora del último evento que le corresponde y las unidades que ese evento declara
 * (null si no constan: entonces no se inventan).
 */
function repartirEventos(visitas: ParadaSeg[], eventos: EventoSeg[], autor: string | null, delDia: VisitaDelDia[], usados: Set<EventoSeg>): Map<number, RegistroVisita> {
  const asignado = new Map<number, RegistroVisita>()
  const poner = (id: number, e: EventoSeg) => {
    usados.add(e)
    const antes = asignado.get(id)
    const u = unidadesDelEvento(e)
    const res = resultadoDelEvento(e)
    if (!antes) { asignado.set(id, { hora: e.ocurrido_en, unidades: u, resultado: res }); return }
    const mas = e.ocurrido_en >= antes.hora   // el resultado que vale es el del evento más reciente (con empate, el último leído)
    asignado.set(id, { hora: mas ? e.ocurrido_en : antes.hora, unidades: antes.unidades !== null && u !== null ? antes.unidades + u : null,
      resultado: mas ? res : antes.resultado })
  }
  const porId = new Map(visitas.map((v) => [v.id, v]))
  for (const e of eventos) {
    const trabajo = trabajoDelEvento(e)
    if (trabajo === null || (autor && e.autor && e.autor !== autor)) continue
    const idParada = paradaDelEvento(e)
    if (idParada !== null) {
      const v = porId.get(idParada)
      if (v && v.trabajo_id === trabajo && (EVENTOS_POR_ACCION[v.accion] ?? []).includes(e.tipo)) poner(v.id, e)
      continue   // con parada que no es de este grupo, o de otro trabajo o acción: no se atribuye a nadie
    }
    // «Única visita posible» se mide en TODO el día (todos los grupos), no solo en este grupo: si otra visita de otro
    // grupo (p. ej. una salida sin técnico) también podría ser la de este evento, no se atribuye a ninguna.
    const candidatas = delDia.filter((x) => x.p.trabajo_id === trabajo
      && (EVENTOS_POR_ACCION[x.p.accion] ?? []).includes(e.tipo) && (x.tecnico === null || !e.autor || e.autor === x.tecnico))
    const enlazadas = candidatas.filter((x) => !x.p.trabajo_deducido)
    const posibles = enlazadas.length > 0 ? enlazadas : candidatas
    if (posibles.length === 1 && porId.has(posibles[0].p.id)) poner(posibles[0].p.id, e)
  }
  return asignado
}

/**
 * Estado de una visita con registro.
 *  · La ÚLTIMA visita registrada del trabajo (por hora) se juzga por el estado del trabajo: parcial si aún quedan
 *    unidades por recoger o entregar, completa si ya no.
 *  · Una visita ANTERIOR de ese mismo trabajo y acción NO pasa a completa porque el acumulado del trabajo se haya
 *    completado después: solo vale su propia evidencia. En una recogida, las unidades que declara su evento
 *    (completa solo si ella sola cubría todo lo previsto; si no, parcial). En una entrega no consta cuántas
 *    unidades fueron en cada visita: «sin detalle».
 */
function estadoVisita(p: ParadaSeg, progreso: ProgresoParada | undefined, ctx: { esUltima: boolean; unidades: number | null; resultado: string | null }): { estado: VisitaSeg['estado']; detalle: string | null } {
  if (p.accion !== 'RECOGIDA' && p.accion !== 'ENTREGA') {
    // Mantenimiento en el centro, reparación, presupuesto: un servicio PARCIAL deja la visita a medias, no hecha.
    return ctx.resultado === 'PARCIAL' ? { estado: 'parcial', detalle: 'Servicio parcial: quedan unidades por hacer' } : { estado: 'completa', detalle: null }
  }
  if (!progreso) return { estado: 'sin_detalle', detalle: 'Registrada, sin detalle de unidades' }
  if (!ctx.esUltima) {
    if (p.accion === 'RECOGIDA' && ctx.unidades !== null && progreso.previstos !== null) {
      const de = Math.max(progreso.previstos, ctx.unidades)
      return ctx.unidades >= de
        ? { estado: 'completa', detalle: `Recogidas ${ctx.unidades} de ${de} en esta visita` }
        : { estado: 'parcial', detalle: `Recogidas ${ctx.unidades} de ${de} en esta visita` }
    }
    return { estado: 'sin_detalle', detalle: 'Registrada, sin detalle de unidades de esta visita' }
  }
  const e = estadoRegistroParada(p.accion, progreso, false)
  if (e.tipo === 'registrada') {
    // Sin saber cuántas unidades eran (de = null) no se puede decir que esté completa.
    if (e.de === null) return { estado: 'sin_detalle', detalle: textoRegistroParada(p.accion, e) }
    return { estado: e.completa ? 'completa' : 'parcial', detalle: textoRegistroParada(p.accion, e) }
  }
  if (e.tipo === 'taller') return { estado: 'parcial', detalle: textoRegistroParada(p.accion, e) }
  return { estado: 'sin_detalle', detalle: 'Registrada, sin unidades que consten' }
}

/** Une las salidas de hoy por técnico y las resume. `ahora` solo se cambia en las pruebas. */
export function resumirSeguimiento(fecha: string, datos: Datos): GrupoSeg[] {
  // Una parada cancelada por Administración conserva su «confirmacion»: no es una visita vigente (ni pendiente, ni candidata).
  // 22/12: tampoco cuenta la que ya no hace falta (su trabajo se cerró o anuló sin su acción): la base la cancela; sin la migración,
  // se deduce.
  const d: Datos = { ...datos, paradas: datos.paradas.filter((p) => !p.cancelada_en
    && resolucionSeguimiento(p, p.trabajo_id != null ? datos.progresos?.[p.trabajo_id] : undefined) !== 'NO_HACE_FALTA') }
  const ahora = d.ahora ?? new Date()
  const vivas = d.salidas.filter((s) => s.fecha === fecha && s.estado !== 'ANULADA')
  const porTecnico = new Map<string, SalidaSeg[]>()
  for (const s of vivas) {
    const k = s.tecnico_id ?? 'sin-tecnico'
    porTecnico.set(k, [...(porTecnico.get(k) ?? []), s])
  }
  const tecnicoDeSalida = new Map(vivas.map((s) => [s.id, s.tecnico_id]))
  const visitasDelDia: VisitaDelDia[] = d.paradas
    .filter((p) => tecnicoDeSalida.has(p.salida_id) && p.confirmacion !== 'APLAZADA')
    .map((p) => ({ p, tecnico: tecnicoDeSalida.get(p.salida_id) ?? null }))
  const atribuidos = new Set<EventoSeg>()   // eventos que algún grupo ha podido atribuir a una visita
  const preparados = Array.from(porTecnico, ([k, salidas]) => {
    salidas.sort((a, b) => a.id - b.id)
    const tecnicoId = salidas[0].tecnico_id
    const ids = new Set(salidas.map((s) => s.id))
    const paradas = d.paradas.filter((p) => ids.has(p.salida_id))
      .sort((a, b) => a.salida_id - b.salida_id || a.orden - b.orden)
    const eventosDelTecnico = d.eventos.filter((e) => (tecnicoId === null || e.autor === tecnicoId) && esDeHoy(e.ocurrido_en, fecha))

    // Visita aplazada que se ha vuelto a citar ese día: la nueva apunta a la antigua con `parada_origen_id`. Sin ese
    // enlace NO se supone nada (otra visita del mismo plan puede ser independiente): cada una cuenta por separado.
    // Se cuenta la nueva; la aplazada queda como historial.
    const aplazadas = paradas.filter((p) => p.confirmacion === 'APLAZADA')
    const vivasP = paradas.filter((p) => p.confirmacion !== 'APLAZADA')
    const sustituta = new Map<number, ParadaSeg>()   // id aplazada → parada que la sustituye
    for (const a of aplazadas) {
      const nueva = vivasP.find((p) => p.parada_origen_id === a.id && !Array.from(sustituta.values()).includes(p))
      if (nueva) sustituta.set(a.id, nueva)
    }
    const origenDe = new Map<number, number>()
    for (const [aid, nueva] of sustituta) origenDe.set(nueva.id, aid)

    // Orden de ruta: por la cita y, si no la hay, por salida y orden.
    const ordenadas = [...vivasP].sort((a, b) => {
      if (a.cita_hora && b.cita_hora && a.cita_hora !== b.cita_hora) return a.cita_hora < b.cita_hora ? -1 : 1
      return a.salida_id - b.salida_id || a.orden - b.orden
    })
    const registros = repartirEventos(ordenadas, eventosDelTecnico, tecnicoId, visitasDelDia, atribuidos)
    return { k, salidas, tecnicoId, eventosDelTecnico, aplazadas, sustituta, origenDe, ordenadas, registros }
  })
  // La última visita registrada de cada trabajo y acción (por hora) en TODO el día, de todos los grupos: solo ella se
  // juzga por el estado del trabajo. Una visita de otro grupo o técnico que termina después no completa a las anteriores.
  // Operaciones de hoy de un trabajo que NO se han podido atribuir a ninguna visita: si una es posterior o de la MISMA
  // hora que el registro de una visita (sin un orden fiable), el acumulado del trabajo ya no habla solo de esa visita:
  // no se completa por el acumulado y conserva su propia evidencia (Parcial) o «Sin detalle».
  const sinAtribuirHasta = new Map<string, string>()   // trabajo:acción → hora de la última operación sin atribuir
  for (const e of d.eventos) {
    const t = trabajoDelEvento(e)
    if (t === null || atribuidos.has(e) || !esDeHoy(e.ocurrido_en, fecha)) continue
    for (const [accion, tipos] of Object.entries(EVENTOS_POR_ACCION)) {
      if (!tipos.includes(e.tipo)) continue
      const kk = `${t}:${accion}`
      sinAtribuirHasta.set(kk, maxIso(sinAtribuirHasta.get(kk) ?? null, e.ocurrido_en) as string)
    }
  }
  const ultimaDe = new Map<string, { id: number; hora: string }>()
  for (const g of preparados) {
    for (const p of g.ordenadas) {
      const r = g.registros.get(p.id)
      if (!r || p.trabajo_id == null) continue
      const kk = `${p.trabajo_id}:${p.accion}`
      const u = ultimaDe.get(kk)
      if (!u || r.hora >= u.hora) ultimaDe.set(kk, { id: p.id, hora: r.hora })
    }
  }
  const grupos: GrupoSeg[] = []
  for (const { k, salidas, tecnicoId, eventosDelTecnico, aplazadas, sustituta, origenDe, ordenadas, registros } of preparados) {
    const visitas: VisitaSeg[] = ordenadas.map((p) => {
      const reg = registros.get(p.id) ?? null
      // 22/12: hecha aunque no la haya registrado el técnico (p. ej. la oficina registró la entrega o cerró el trabajo): cuenta como hecha.
      // Sin la migración y con el trabajo abierto, solo se deduce en una visita SIN registro propio: una con registro conserva su
      // propia evidencia (una visita anterior no se completa por lo que se registró después).
      const resuelta = resolucionSeguimiento(p, p.trabajo_id != null ? d.progresos?.[p.trabajo_id] : undefined) === 'HECHA'
        && (reg === null || p.resuelta_como !== undefined || p.trabajo_estado !== 'ABIERTO')
      const { estado, detalle } = resuelta && reg === null ? { estado: 'completa' as const, detalle: 'Hecha · registrada desde la oficina' }
        : resuelta ? { estado: 'completa' as const, detalle: null }
        : reg === null ? { estado: 'pendiente' as const, detalle: null }
        : estadoVisita(p, p.trabajo_id != null ? d.progresos?.[p.trabajo_id] : undefined,
          { esUltima: !d.operacionesIncompletas && ultimaDe.get(`${p.trabajo_id}:${p.accion}`)?.id === p.id
            && !((sinAtribuirHasta.get(`${p.trabajo_id}:${p.accion}`) ?? '') >= reg.hora), unidades: reg.unidades, resultado: reg.resultado })
      return {
        id: p.id, salidaId: p.salida_id, planId: p.plan_id, etiqueta: p.etiqueta, accion: p.accion,
        cita: p.cita_hora?.slice(0, 5) ?? null, trabajoId: p.trabajo_id, confirmacion: p.confirmacion, estado, detalle, hecha: estado === 'completa',
        registradaEn: reg?.hora ?? null,
        empezadaEn: estado !== 'pendiente' ? null : eventosDelTecnico
          .filter((e) => e.tipo === 'trabajo_identificar' && paradaDelEvento(e) === p.id)
          .reduce<string | null>((h, e) => maxIso(h, e.ocurrido_en), null),
        aplazadaAntes: origenDe.get(p.id) ?? null,
      }
    })
    const sueltas = aplazadas.filter((a) => !sustituta.has(a.id))
      .map((a) => ({ id: a.id, salidaId: a.salida_id, etiqueta: a.etiqueta }))

    const hechas = visitas.filter((v) => v.hecha).length
    const parciales = visitas.filter((v) => v.estado === 'parcial').length
    const sinDetalle = visitas.filter((v) => v.estado === 'sin_detalle').length
    const total = visitas.length
    let ultimoRegistro: string | null = null
    for (const e of eventosDelTecnico) {
      if ((EVENTOS_DE_ACTIVIDAD as string[]).includes(e.tipo)) ultimoRegistro = maxIso(ultimoRegistro, e.ocurrido_en)
    }
    // Último envío del móvil: lo último que el servidor recibió de ese técnico desde el móvil hoy.
    let ultimoEnvioMovil: string | null = null
    for (const e of d.eventos) {
      if (e.origen !== 'MOVIL' || (tecnicoId !== null && e.autor !== tecnicoId) || !esDeHoy(e.registrado_en, fecha)) continue
      ultimoEnvioMovil = maxIso(ultimoEnvioMovil, e.registrado_en)
    }

    // Posición deducida de lo registrado: entre la última visita hecha (en el orden de la ruta) y la siguiente.
    const primeraPendiente = visitas.findIndex((v) => !v.hecha)
    const ultimaHecha = visitas.map((v) => v.hecha).lastIndexOf(true)
    let posicion: PosicionSeg
    if (total === 0) posicion = { tipo: 'sin_paradas' }
    else if (primeraPendiente === -1) posicion = { tipo: 'terminada' }
    else if (visitas[primeraPendiente].estado === 'parcial') posicion = { tipo: 'parcial', parada: primeraPendiente + 1 }
    else if (visitas[primeraPendiente].estado === 'sin_detalle') posicion = { tipo: 'sin_detalle', parada: primeraPendiente + 1 }
    else if (ultimaHecha === -1) {
      const salio = salidas.some((s) => s.estado === 'EN_CURSO') || ultimoEnvioMovil !== null
      posicion = salio ? { tipo: 'antes_de_la_primera', hasta: 1 } : { tipo: 'sin_salir' }
    } else {
      const siguiente = visitas.findIndex((v, i) => i > ultimaHecha && !v.hecha)
      // Si la última parada con registro es posterior a una pendiente, la ruta NO está terminada: queda esa anterior.
      posicion = siguiente !== -1 ? { tipo: 'entre', desde: ultimaHecha + 1, hasta: siguiente + 1 } : { tipo: 'pendiente_anterior', parada: primeraPendiente + 1 }
    }
    const terminado = posicion.tipo === 'terminada'

    let aviso: number | null = null
    if (ultimoRegistro && !terminado && total > hechas) {
      const min = Math.floor((ahora.getTime() - new Date(ultimoRegistro).getTime()) / 60000)
      if (min > MINUTOS_SIN_REGISTROS) aviso = min
    }
    grupos.push({
      clave: `${fecha}:${k}`, tecnicoId, salidas: salidas.map((s) => ({ id: s.id, estado: s.estado })), visitas, aplazadas: sueltas,
      hechas, parciales, sinDetalle, total, ultimoRegistro, ultimoEnvioMovil, posicion, avisoSinRegistros: aviso,
      aplazadasFundidas: sustituta.size, terminado,
    })
  }
  return grupos.sort((a, b) => a.salidas[0].id - b.salidas[0].id)
}

// ── Lectura (solo SELECT: no escribe nada) ─────────────────────────────────────────────────────────────────

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as T
}

type FilaParadaLeida = Omit<ParadaSeg, 'etiqueta'> & {
  planes: { centros: { nombre: string | null; clientes: { nombre: string | null } | null } | null } | null
}

/** Nombre de una parada en el seguimiento: solo el del centro (petición del 22/12); si el centro no tiene nombre,
 *  el del cliente como respaldo. Vacío si no hay ninguno (la pantalla pone entonces «Plan …»). */
export function nombreParadaSeg(centro: string | null | undefined, cliente: string | null | undefined): string {
  return centro?.trim() || cliente?.trim() || ''
}

export type SeguimientoLeido = { grupos: GrupoSeg[]; tecnicos: Record<string, string>; leidoEn: string }

/** Lee las salidas de la fecha, sus paradas y los eventos de los técnicos, y las resume. */
export async function cargarSeguimiento(cliente: SupabaseClient, fecha: string = hoyEnEspana()): Promise<SeguimientoLeido> {
  const salidas = comprobar(await cliente.from('salidas').select('id, fecha, estado, tecnico_id')
    .eq('fecha', fecha).neq('estado', 'ANULADA').order('id')) as SalidaSeg[]
  if (salidas.length === 0) return { grupos: [], tecnicos: {}, leidoEn: new Date().toISOString() }
  // 22/12: `resuelta_como` solo existe con la migración 20261222170000; sin ella se lee como antes (y se deduce).
  const leerParadas = (conResuelta: boolean) => cliente.from('paradas')
    .select('id, salida_id, orden, plan_id, trabajo_id, accion, confirmacion, cita_hora, parada_origen_id, cancelada_en, ' +
      (conResuelta ? 'resuelta_como, ' : '') + 'planes(centros(nombre, clientes(nombre)))')
    .in('salida_id', salidas.map((s) => s.id)).order('salida_id').order('orden')
  let lecturaParadas = await leerParadas(true)
  if (lecturaParadas.error && faltaResuelta(lecturaParadas.error)) lecturaParadas = await leerParadas(false)
  const filas = comprobar(lecturaParadas) as unknown as FilaParadaLeida[]
  // Estado de los trabajos enlazados (para deducir sin la migración). Si no se puede leer, no se deduce nada.
  const idsTrabajos = [...new Set(filas.map((f) => f.trabajo_id).filter((x): x is number => x != null))]
  const estados = new Map<number, string>()
  if (idsTrabajos.length) {
    try {
      const r = await cliente.from('trabajos').select('id, estado').in('id', idsTrabajos)
      if (!r.error && Array.isArray(r.data)) for (const t of r.data as { id: number; estado: string }[]) estados.set(Number(t.id), t.estado)
    } catch { /* sin estado: no se deduce */ }
  }
  const paradas: ParadaSeg[] = filas.map(({ planes, ...p }) => ({
    ...p, etiqueta: nombreParadaSeg(planes?.centros?.nombre, planes?.centros?.clientes?.nombre),
    ...(p.trabajo_id != null && estados.has(Number(p.trabajo_id)) ? { trabajo_estado: estados.get(Number(p.trabajo_id)) } : {}),
  }))
  const tecnicosIds = [...new Set(salidas.map((s) => s.tecnico_id).filter((x): x is string => x != null))]
  const desde = `${sumarDias(fecha, -1)}T00:00:00Z`
  const [usuarios, eventos, operaciones] = await Promise.all([
    tecnicosIds.length ? cliente.from('usuarios').select('id, nombre').in('id', tecnicosIds) : Promise.resolve({ data: [], error: null }),
    // Un día de margen por la zona horaria; luego se filtra por día de España.
    tecnicosIds.length ? cliente.from('eventos')
      .select('tipo, tabla, registro_id, datos, origen, autor, ocurrido_en, registrado_en')
      .in('autor', tecnicosIds).gte('registrado_en', desde)
      .order('registrado_en', { ascending: false }).limit(2000) : Promise.resolve({ data: [], error: null }),
    // Operaciones sobre trabajos de CUALQUIER autor (p. ej. Administración desde el PC): no cuentan para el técnico, pero
    // el acumulado del trabajo las incluye, así que hay que saber que existen para no completar una visita por ellas.
    tecnicosIds.length ? cliente.from('eventos')
      .select('tipo, tabla, registro_id, datos, origen, autor, ocurrido_en, registrado_en')
      .in('tipo', OPERACIONES).gte('registrado_en', desde)
      .order('registrado_en', { ascending: false }).limit(2000) : Promise.resolve({ data: [], error: null }),
  ])
  const nombres: Record<string, string> = {}
  for (const u of comprobar(usuarios as { data: { id: string; nombre: string }[] | null; error: { message: string } | null })) nombres[u.id] = u.nombre
  const delTecnico = comprobar(eventos as { data: EventoSeg[] | null; error: { message: string } | null })
  // Si esta segunda lectura falla, la pantalla no se rompe, pero la ausencia de eventos NO certifica cierre: ninguna visita se
  // completa por el acumulado del trabajo (conservan su propia evidencia: Parcial o «Sin detalle»).
  const lecturaFallida = Boolean((operaciones as { error: unknown }).error)
  const deOtros = lecturaFallida ? [] : ((operaciones as { data: EventoSeg[] | null }).data ?? [])
  const clave = (e: EventoSeg) => `${e.tipo}|${e.tabla}|${e.registro_id}|${e.autor}|${e.ocurrido_en}|${e.registrado_en}|${JSON.stringify(e.datos)}`
  const vistos = new Set(delTecnico.map(clave))
  const evs = [...delTecnico, ...deOtros.filter((e) => !vistos.has(clave(e)))]
  await completarTrabajos(cliente, paradas, evs)
  const progresos = await leerProgresos(cliente, paradas)
  return { grupos: resumirSeguimiento(fecha, { salidas, paradas, eventos: evs, progresos, operacionesIncompletas: lecturaFallida }), tecnicos: nombres, leidoEn: new Date().toISOString() }
}

/**
 * 29/12: una salida preparada antes de abrir los trabajos (al generar los pedidos) deja sus paradas sin `trabajo_id`. El técnico trabaja
 * igual, porque su ruta usa el único trabajo abierto del plan; aquí se resuelve lo mismo, y si no la parada saldría «Pendiente» ya hecha.
 * Manda el trabajo que dice el registro hecho desde esa parada; si no hay, el único abierto del plan. Con dudas, se queda sin trabajo.
 */
async function completarTrabajos(cliente: SupabaseClient, paradas: ParadaSeg[], eventos: EventoSeg[]): Promise<void> {
  const sin = paradas.filter((p) => p.trabajo_id == null && !p.cancelada_en)
  if (sin.length === 0) return
  const abiertos = new Map<string, number[]>()
  try {
    const r = await cliente.from('trabajos').select('id, plan_id').in('plan_id', [...new Set(sin.map((p) => p.plan_id))]).eq('estado', 'ABIERTO')
    if (!r.error && Array.isArray(r.data)) {
      for (const t of r.data as { id: number; plan_id: string }[]) abiertos.set(t.plan_id, [...(abiertos.get(t.plan_id) ?? []), Number(t.id)])
    }
  } catch { /* sin trabajos: solo lo que digan los registros */ }
  for (const p of sin) {
    const tipos = [...(EVENTOS_POR_ACCION[p.accion] ?? []), 'trabajo_identificar']
    const dichos = new Set(eventos.filter((e) => tipos.includes(e.tipo) && paradaDelEvento(e) === p.id).map(trabajoDelEvento).filter((x): x is number => x !== null))
    const candidatos = dichos.size > 0 ? [...dichos] : abiertos.get(p.plan_id) ?? []
    if (candidatos.length === 1) { p.trabajo_id = candidatos[0]; p.trabajo_deducido = true }
  }
}

/** Unidades registradas de los trabajos de las recogidas y entregas (misma cuenta que la ruta del técnico). Solo SELECT.
 *  Si no se pueden leer, no se inventa nada: las visitas salen «sin detalle de unidades», nunca como completas. */
async function leerProgresos(cliente: SupabaseClient, paradas: ParadaSeg[]): Promise<Record<number, ProgresoParada>> {
  const ids = [...new Set(paradas.filter((p) => p.trabajo_id != null && (p.accion === 'RECOGIDA' || p.accion === 'ENTREGA')).map((p) => Number(p.trabajo_id)))]
  const m: Record<number, ProgresoParada> = {}
  if (ids.length === 0) return m
  try {
    const [eq, pr] = await Promise.all([
      cliente.from('trabajo_equipos').select('trabajo_id, cantidad, situacion').in('trabajo_id', ids).eq('anulado', false),
      cliente.from('v_trabajos_progreso').select('trabajo_id, alcance_vigente').in('trabajo_id', ids),
    ])
    if (eq.error || !Array.isArray(eq.data)) return {}
    const previstos = new Map(((Array.isArray(pr.data) && !pr.error ? pr.data : []) as { trabajo_id: number; alcance_vigente: number | null }[])
      .map((x) => [Number(x.trabajo_id), x.alcance_vigente]))
    for (const id of ids) m[id] = { recogidos: 0, entregados: 0, por_entregar: 0, en_taller: 0, previstos: previstos.get(id) ?? null }
    for (const f of eq.data as { trabajo_id: number; cantidad: number | null; situacion: string }[]) {
      const p = m[Number(f.trabajo_id)]; if (!p) continue
      const n = Number(f.cantidad ?? 1)
      if (f.situacion !== 'EN_CLIENTE') p.recogidos += n
      if (f.situacion === 'ENTREGADO') p.entregados += n
      if (f.situacion === 'TERMINADO') p.por_entregar += n
      if (f.situacion === 'RECOGIDO' || f.situacion === 'EN_TALLER' || f.situacion === 'PARCIAL') p.en_taller = (p.en_taller ?? 0) + n
    }
  } catch { return {} }
  return m
}

// ── Filtro por acción (Panel › «Entregas previstas», propuesta del 22/12) ──────────────────────────────────

/** Acciones por las que se puede filtrar el seguimiento desde un enlace (`?accion=`). */
export const ACCIONES_FILTRO = ['ENTREGA', 'RECOGIDA'] as const
export type AccionFiltro = (typeof ACCIONES_FILTRO)[number]
export const esAccionFiltro = (x: string | null | undefined): x is AccionFiltro => ACCIONES_FILTRO.includes(x as AccionFiltro)

export type VisitaFiltrada = VisitaSeg & { tecnicoId: string | null }

/** Las visitas vigentes de hoy de esa acción, de todos los técnicos, por hora de cita (sin cita, al final). Misma cuenta que el Panel:
 *  sin aplazadas (la que se ha vuelto a citar cuenta una vez) ni canceladas. */
export function visitasDeAccion(grupos: GrupoSeg[], accion: AccionFiltro): VisitaFiltrada[] {
  return grupos.flatMap((g) => g.visitas.filter((v) => v.accion === accion).map((v) => ({ ...v, tecnicoId: g.tecnicoId })))
    .sort((a, b) => (a.cita ?? '99') < (b.cita ?? '99') ? -1 : (a.cita ?? '99') > (b.cita ?? '99') ? 1 : a.salidaId - b.salidaId || a.id - b.id)
}

/** «Cita confirmada» · «Pendiente de llamar» · «Sin respuesta». */
export function textoConfirmacion(c: string | null | undefined): string {
  if (c === 'CONFIRMADA') return 'Cita confirmada'
  if (c === 'SIN_RESPUESTA') return 'Sin respuesta'
  return 'Pendiente de llamar'
}

/** «Hecha» · «Pendiente» · «Parcial (…)» · «Registrada sin detalle». */
export function textoEstadoVisita(v: Pick<VisitaSeg, 'estado' | 'detalle'>): string {
  if (v.estado === 'completa') return 'Hecha'
  if (v.estado === 'parcial') return v.detalle ? `Parcial · ${v.detalle}` : 'Parcial'
  if (v.estado === 'sin_detalle') return 'Registrada, sin detalle de unidades'
  return 'Pendiente'
}

// ── Textos ─────────────────────────────────────────────────────────────────────────────────────────────────

export function textoPosicion(p: PosicionSeg): string {
  switch (p.tipo) {
    case 'sin_salir': return 'Aún no ha registrado nada'
    case 'antes_de_la_primera': return `Va hacia la parada ${p.hasta}`
    case 'pendiente_anterior': return `Queda sin completar la parada ${p.parada}`
    case 'sin_detalle': return `En la parada ${p.parada}: registrada, sin detalle de unidades`
    case 'parcial': return `En la parada ${p.parada}: registro parcial, faltan unidades`
    case 'entre': return `Entre la parada ${p.desde} y la ${p.hasta}`
    case 'terminada': return 'Ha registrado todas las paradas'
    case 'sin_paradas': return 'Sin paradas'
  }
}

export function textoProgreso(hechas: number, total: number): string {
  return `${hechas} de ${total} ${total === 1 ? 'parada' : 'paradas'}`
}

/** Hora y minutos de un instante, en España («09:58»). */
export function horaEspana(iso: string | null): string | null {
  if (!iso) return null
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))
}

export function textoAvisoSinRegistros(min: number): string {
  const h = Math.floor(min / 60), m = min % 60
  const tiempo = h > 0 ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`
  return `Sin registros nuevos desde hace ${tiempo}: puede estar sin cobertura (lo anotado llegará al recuperarla).`
}
