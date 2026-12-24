// Ruta del día del técnico (#28): sus salidas de hoy y sus paradas, en el orden que puso la oficina.
// Dirección: la corrección VIGENTE (correcciones_centro) y, si no hay, la ficha del centro.
// El enlace a mapas es una URL normal de Google Maps: no usa ninguna API ni consume cuota.
// La última ruta leída se guarda en el móvil para verla sin cobertura; se borra al cerrar sesión.
import type { SupabaseClient } from '@supabase/supabase-js'

import { faltanColumnasPosponer } from './posponer'
import type { Accion } from './salidas'
export type { Accion }

export type Parada = {
  id: number
  salida_id: number
  orden: number
  plan_id: string
  trabajo_id: number | null
  /** Tipo (`trabajos.tipo`) del trabajo de la parada, si se pudo leer: para la etiqueta «T-xxxxx · Incidencia». Copias antiguas: sin el campo. */
  trabajo_tipo?: string | null
  accion: Accion
  confirmacion: 'PENDIENTE' | 'CONFIRMADA' | 'SIN_RESPUESTA' | 'APLAZADA'
  cita_hora: string | null
  notas: string | null
  cliente: string
  centro: string
  direccion: string
  telefono: string | null
  /** Móvil del centro (#170). */
  telefono_movil: string | null
  contacto: string | null
  equipos: string | null
  /** Centro (para sus planos) y dónde están los equipos dentro de él (#153). */
  centro_id?: number | null
  ubicacion_equipos?: string | null
  /** Horario del centro y comentario para el técnico (#188). El comentario para administración no viaja aquí. */
  horario?: string | null
  comentario_tecnico?: string | null
  /** Recogida y entrega (#236): trabajos ABIERTOS del plan que este usuario puede ver (RLS), leídos con
   *  conexión y guardados con la copia. Sin el campo (copia antigua) no se sabe: no se resuelve por plan. */
  trabajos?: TrabajoParada[]
  /** Aplazamiento con motivo (#235). */
  aplazada_motivo?: string | null
  aplazada_notas?: string | null
  /** F1 (#310): cancelada por la oficina (no cambia «confirmacion»). Una parada cancelada no es una visita vigente: no es
   *  pendiente ni se puede registrar. Sin el campo (copia antigua o base sin la migración 070000) = no consta cancelada. */
  cancelada_en?: string | null
  /** Motivo de la cancelación (#310). Sin el campo: copia antigua. */
  cancelada_motivo?: string | null
  /** 22/12 (migración 20261222170000): la parada quedó resuelta sola porque su acción ya se hizo (HECHA) o su trabajo se cerró
   *  o anuló sin ella (NO_HACE_FALTA, además cancelada). Quién y cuándo. Sin el campo: base anterior o copia antigua. */
  resuelta_como?: 'HECHA' | 'NO_HACE_FALTA' | null
  resuelta_en?: string | null
  resuelta_por?: string | null
  /** 22/12: el trabajo enlazado cuando NO está entre los abiertos que ve este usuario. `null`: no se puede leer (de otro técnico).
   *  Sin el campo (`undefined`): no se sabe (copia antigua o lectura fallida); entonces la parada sale como antes. */
  trabajo_enlazado?: TrabajoEnlazado | null
}

/** 22/12: el trabajo enlazado a una parada que ya no está entre los abiertos del usuario (cerrado, anulado o ajeno). */
export type TrabajoEnlazado = {
  id: number; estado: string; tecnico_id: string | null; cerrado_en: string | null; anulado_en: string | null
  progreso?: ProgresoParada
}

/** `tipo`: lo que guarda `trabajos.tipo` (MANTENIMIENTO, REPARACION o el código de los tipos nuevos: INC, DIA, PRE…). */
export type TrabajoParada = { id: number; tipo: string; progreso?: ProgresoParada }

/** Lo ya registrado del trabajo, en unidades (#283), leído con la ruta: recogidos (fuera del cliente),
 *  entregados, por entregar (terminados sin entregar) y previstos (alcance; null si no se sabe). */
export type ProgresoParada = { recogidos: number; entregados: number; por_entregar: number; previstos: number | null
  /** #362 (P1-05): unidades aún en el taller sin terminar (recogidas, en taller, a medias): no se pueden entregar. */
  en_taller?: number
  /** 22/12: última hora en que se entregó algo y si lo registró alguien distinto del técnico de la ruta (la oficina). Lo mismo con
   *  lo recogido que aún está «recogido». Solo constan si la fila dice quién la cambió. */
  entregado_en?: string | null; entregado_por_otro?: boolean
  recogido_en?: string | null; recogido_por_otro?: boolean }

/** Qué muestra una parada de recogida o entrega (#283, decisión de administración 10/12/2026: opción B).
 *  Nada registrado → el botón de siempre. Algo registrado → «Recogida registrada (N de M)» y «Registrar más»;
 *  todo registrado → «Ver o corregir». Una anotación en la cola sin enviar → «anotada · pendiente de enviar»;
 *  si además ya había algo confirmado, se ven las dos cosas: lo confirmado (sin contar lo pendiente) y el aviso. */
export type EstadoRegistroParada =
  | { tipo: 'nada' }
  | { tipo: 'anotada' }
  | { tipo: 'registrada'; hechos: number; de: number | null; completa: boolean; pendiente: boolean; soloTaller?: boolean }
  /** #362 (P1-05): entrega sin nada terminado y con trabajo aún en el taller (con o sin una entrega anotada en camino). */
  | { tipo: 'taller'; pendiente: boolean }

export function estadoRegistroParada(accion: 'RECOGIDA' | 'ENTREGA', progreso: ProgresoParada | undefined, anotadaSinEnviar: boolean): EstadoRegistroParada {
  const hechos = progreso ? (accion === 'RECOGIDA' ? progreso.recogidos : progreso.entregados) : 0
  // #362 (P1-05, dictamen R13 sobre 39e2bf9): en una entrega sin nada terminado y con trabajo en el taller no hay nada
  // que entregar: nunca se ofrece «Registrar más», haya o no una entrega anotada en camino (su aviso se conserva).
  const soloTaller = accion === 'ENTREGA' && !!progreso && progreso.por_entregar === 0 && (progreso.en_taller ?? 0) > 0
  if (hechos === 0) {
    if (soloTaller) return { tipo: 'taller', pendiente: anotadaSinEnviar }
    return anotadaSinEnviar ? { tipo: 'anotada' } : { tipo: 'nada' }
  }
  const de = accion === 'RECOGIDA'
    ? (progreso!.previstos != null ? Math.max(progreso!.previstos, hechos) : null)
    : hechos + progreso!.por_entregar + (progreso!.en_taller ?? 0)
  // Lo pendiente de enviar NO se cuenta como confirmado: solo se avisa (P1 de #291).
  return { tipo: 'registrada', hechos, de, completa: !anotadaSinEnviar && de != null && hechos >= de, pendiente: anotadaSinEnviar,
    ...(soloTaller ? { soloTaller } : {}) }
}

export function textoRegistroParada(accion: 'RECOGIDA' | 'ENTREGA', e: Extract<EstadoRegistroParada, { tipo: 'registrada' | 'anotada' | 'taller' }>): string {
  const que = accion === 'RECOGIDA' ? 'Recogida' : 'Entrega'
  if (e.tipo === 'anotada') return `${que} anotada · pendiente de enviar`
  if (e.tipo === 'taller') return `Nada terminado para entregar todavía${e.pendiente ? ' · una entrega anotada, pendiente de enviar' : ''}`
  const n = (x: number) => `${x} ${x === 1 ? 'equipo' : 'equipos'}`
  const base = `${que} registrada (${e.de != null ? `${e.hechos} de ${e.de}` : n(e.hechos)})`
  return e.pendiente ? `${base} · otra ${que.toLowerCase()} anotada, pendiente de enviar` : base
}

/** A qué trabajo lleva el botón de recogida o entrega de una parada (#236). Nunca se elige uno
 *  al azar: con varios abiertos, el técnico elige; con el enlazado cerrado o ajeno, no hay botón. */
export type TrabajoResuelto =
  | { tipo: 'uno'; id: number }
  | { tipo: 'varios'; trabajos: TrabajoParada[] }
  | { tipo: 'ninguno' }
  | { tipo: 'enlazado_no_valido' }
  | { tipo: 'sin_datos' }

export function trabajoDeParada(p: Pick<Parada, 'trabajo_id' | 'trabajos'>): TrabajoResuelto {
  if (p.trabajos === undefined) return p.trabajo_id != null ? { tipo: 'uno', id: p.trabajo_id } : { tipo: 'sin_datos' }
  if (p.trabajo_id != null) {
    return p.trabajos.some((t) => t.id === p.trabajo_id) ? { tipo: 'uno', id: p.trabajo_id } : { tipo: 'enlazado_no_valido' }
  }
  if (p.trabajos.length === 1) return { tipo: 'uno', id: p.trabajos[0].id }
  return p.trabajos.length === 0 ? { tipo: 'ninguno' } : { tipo: 'varios', trabajos: p.trabajos }
}

/** Acciones de parada que llevan a una pantalla de un trabajo. */
const CON_TRABAJO: Accion[] = ['RECOGIDA', 'ENTREGA', 'MANTENIMIENTO_CENTRO']

export type Ruta = {
  fecha: string
  salidas: { id: number; estado: string; notas: string | null }[]
  paradas: Parada[]
  leida_en: string
  posponerDisponible?: boolean
  /** F3 (#297): por salida en curso, los ids de las paradas que se pueden mover, en su orden actual (`fn_salida_movibles`, leída
   *  con la ruta y guardada con la copia). Sin la clave (base anterior, función ausente o sin conexión al leer) no se ofrece ordenar. */
  movibles?: Record<number, number[]>
}

type FilaParada = {
  id: number; salida_id: number; orden: number; plan_id: string; trabajo_id: number | null; accion: Accion
  confirmacion: Parada['confirmacion']; cita_hora: string | null; notas: string | null
  aplazada_motivo?: string | null; aplazada_notas?: string | null; cancelada_en?: string | null; cancelada_motivo?: string | null
  resuelta_como?: Parada['resuelta_como']; resuelta_en?: string | null; resuelta_por?: string | null
  planes: {
    descripcion_equipos: string | null
    centros: {
      id: number; nombre: string | null; direccion: string | null; codigo_postal: string | null; poblacion: string | null
      provincia: string | null; telefono: string | null; telefono_movil?: string | null; contacto: string | null
      ubicacion_equipos?: string | null
      horario?: string | null; comentario_tecnico?: string | null
      clientes: { nombre: string } | null
    } | null
  } | null
}

type Correccion = { centro_id: number; campo: string; valor: string }

export { hoyEnEspana } from './fechas'

/** Une calle, CP, población y provincia en una línea (sin repetir la provincia si es la población). */
export function lineaDireccion(p: { direccion: string | null; codigo_postal: string | null; poblacion: string | null; provincia: string | null }): string {
  const lugar = [p.codigo_postal, p.poblacion].filter(Boolean).join(' ')
  const provincia = p.provincia && p.provincia !== p.poblacion ? p.provincia : null
  return [p.direccion, lugar, provincia].filter(Boolean).join(', ')
}

/** Enlace de «Navegar» (Google Maps, indicaciones hasta la dirección). URL pública, sin API ni clave; solo lleva la dirección:
 *  no usa GPS ni la ubicación del teléfono, y abrirlo no anota nada. */
export function enlaceMapas(direccion: string): string | null {
  const d = direccion.trim()
  return d ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(d)}` : null
}

/** Enlace de «Ver mapa»: el mapa con la dirección marcada (sin indicaciones). Mismas reglas que `enlaceMapas`. */
export function enlaceVerMapa(direccion: string): string | null {
  const d = direccion.trim()
  return d ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d)}` : null
}

export function enlaceTelefono(telefono: string | null): string | null {
  const t = (telefono ?? '').replace(/[^\d+]/g, '')
  return t.length >= 6 ? `tel:${t}` : null
}

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as T
}

/** Solo la ausencia de la columna de #310 indica la base anterior a 070000; no oculta otros errores. */
export function faltaCanceladaEn(error: { code?: string; message: string } | null): boolean {
  return error?.code === '42703' && /\bcancelada_(en|motivo)\b/.test(error.message)
}

/** 22/12: base sin la migración 20261222170000 (columnas `resuelta_*`). Solo eso se tolera. */
export function faltaResuelta(error: { code?: string; message: string } | null): boolean {
  return error?.code === '42703' && /\bresuelta_(como|en|por)\b/.test(error.message)
}

/** F3 (#297): paradas movibles de cada salida en curso. Una salida cuya lectura falla (función ausente en la base, sin permiso,
 *  respuesta rara) simplemente no se ofrece para ordenar; nunca estropea la lectura de la ruta. */
async function leerMovibles(cliente: SupabaseClient, salidas: Ruta['salidas'], paradas: Parada[]): Promise<Record<number, number[]> | null> {
  const res: Record<number, number[]> = {}
  for (const s of salidas) {
    if (s.estado !== 'CONFIRMADA' && s.estado !== 'EN_CURSO') continue
    try {
      const r = await cliente.rpc('fn_salida_movibles', { p_salida_id: s.id })
      const ids = (r as { data: unknown; error: unknown }).error ? null : (r as { data: unknown }).data
      if (!Array.isArray(ids)) continue
      const propios = new Set(paradas.filter((p) => p.salida_id === s.id).map((p) => p.id))
      const lista = ids.map(Number)
      if (lista.every((id) => propios.has(id))) res[s.id] = lista
    } catch { /* no se ofrece ordenar */ }
  }
  return Object.keys(res).length ? res : null
}

export async function cargarRuta(cliente: SupabaseClient, tecnicoId: string, fecha: string): Promise<Ruta> {
  const salidas = comprobar(await cliente.from('salidas').select('id, estado, notas')
    .eq('tecnico_id', tecnicoId).eq('fecha', fecha).neq('estado', 'ANULADA').order('id')) as Ruta['salidas']
  if (salidas.length === 0) return { fecha, salidas, paradas: [], leida_en: new Date().toISOString() }

  // Columnas opcionales según la versión de la base: los motivos de aplazamiento (#235) y `cancelada_en` (#310, 070000).
  // Solo la ausencia de esas columnas se tolera; cualquier otro error se propaga.
  const leerParadas = (conMotivo: boolean, conCancelada: boolean, conResuelta: boolean) => cliente.from('paradas')
    .select('id, salida_id, orden, plan_id, trabajo_id, accion, confirmacion, cita_hora, notas, ' +
      (conMotivo ? 'aplazada_motivo, aplazada_notas, ' : '') + (conCancelada ? 'cancelada_en, cancelada_motivo, ' : '') +
      (conResuelta ? 'resuelta_como, resuelta_en, resuelta_por, ' : '') +
      'planes(descripcion_equipos, centros(id, nombre, direccion, codigo_postal, poblacion, provincia, telefono, telefono_movil, contacto, ubicacion_equipos, horario, comentario_tecnico, clientes(nombre)))')
    .in('salida_id', salidas.map((s) => s.id)).order('salida_id').order('orden')
  let conMotivo = true, conCancelada = true, conResuelta = true
  let lectura = await leerParadas(conMotivo, conCancelada, conResuelta)
  while (lectura.error) {
    if (conResuelta && faltaResuelta(lectura.error)) conResuelta = false
    else if (conCancelada && faltaCanceladaEn(lectura.error)) conCancelada = false
    else if (conMotivo && faltanColumnasPosponer(lectura.error)) conMotivo = false
    else break
    lectura = await leerParadas(conMotivo, conCancelada, conResuelta)
  }
  const posponerDisponible = conMotivo
  const filas = comprobar(lectura) as unknown as FilaParada[]

  const centros = [...new Set(filas.map((f) => f.planes?.centros?.id).filter((x): x is number => x != null))]
  const correcciones = centros.length
    ? comprobar(await cliente.from('correcciones_centro').select('centro_id, campo, valor')
        .in('centro_id', centros).eq('estado', 'VIGENTE')) as Correccion[]
    : []
  const corregido = (centro: number | undefined, campo: string) =>
    correcciones.find((c) => c.centro_id === centro && c.campo === campo)?.valor

  // Trabajos abiertos de los planes con recogida o entrega (#236). La consulta pasa por los permisos de
  // la sesión: el técnico solo recibe los suyos o sin asignar; nunca uno cerrado.
  const planesConTrabajo = [...new Set(filas.filter((f) => CON_TRABAJO.includes(f.accion)).map((f) => f.plan_id))]
  const abiertos = planesConTrabajo.length
    ? comprobar(await cliente.from('trabajos').select('id, plan_id, tipo')
        .in('plan_id', planesConTrabajo).eq('estado', 'ABIERTO').order('id')) as (TrabajoParada & { plan_id: string })[]
    : []
  // Tipo del trabajo de cada parada (16/12, tipos nuevos) y, desde el 22/12, el estado de los trabajos enlazados que no están entre
  // los abiertos de este usuario (cerrados, anulados o de otro técnico: estos últimos no se pueden leer). Es una ayuda: si la lectura
  // falla, la parada sale sin tipo y como antes.
  const tipoDe = new Map<number, string>(abiertos.map((t) => [Number(t.id), t.tipo]))
  const enlazados = new Map<number, Omit<TrabajoEnlazado, 'progreso'>>()
  let enlazadosLeidos = false
  const faltan = [...new Set(filas.map((f) => f.trabajo_id).filter((x): x is number => x != null && !tipoDe.has(Number(x))))]
  if (faltan.length) {
    try {
      const r = await cliente.from('trabajos').select('id, tipo, estado, tecnico_id, cerrado_en, anulado_en').in('id', faltan)
      if (!r.error && Array.isArray(r.data)) {
        enlazadosLeidos = true
        for (const t of r.data as { id: number; tipo: string; estado?: string; tecnico_id?: string | null; cerrado_en?: string | null; anulado_en?: string | null }[]) {
          if (t.tipo) tipoDe.set(Number(t.id), t.tipo)
          if (t.estado) enlazados.set(Number(t.id), { id: Number(t.id), estado: t.estado, tecnico_id: t.tecnico_id ?? null, cerrado_en: t.cerrado_en ?? null, anulado_en: t.anulado_en ?? null })
        }
      }
    } catch { /* sin etiqueta de tipo ni estado del trabajo enlazado */ }
  }
  // Lo ya registrado de cada trabajo (#283), también de los enlazados no abiertos (22/12). Es una ayuda: si no se puede leer, la
  // parada sale como antes.
  const progresos = await leerProgresos(cliente, [...abiertos.map((t) => Number(t.id)), ...enlazados.keys()], tecnicoId)
  const trabajosDe = (plan: string): TrabajoParada[] =>
    abiertos.filter((t) => t.plan_id === plan).map((t) => {
      const progreso = progresos.get(Number(t.id))
      return { id: Number(t.id), tipo: t.tipo, ...(progreso ? { progreso } : {}) }
    })

  // 21/12: los equipos REGISTRADOS del plan (plan_equipos vigentes) mandan sobre el texto previsto del Excel. Es una ayuda: si no se
  // pueden leer, la parada sale con el texto previsto, como antes.
  const registrados = await leerEquiposRegistrados(cliente, [...new Set(filas.map((f) => f.plan_id))])
  const ordenSalida = new Map(salidas.map((s, i) => [s.id, i]))
  const paradas = filas
    .map((f): Parada => {
      const c = f.planes?.centros
      const valor = (campo: 'direccion' | 'codigo_postal' | 'poblacion' | 'provincia' | 'telefono' | 'telefono_movil' | 'contacto') =>
        corregido(c?.id, campo) ?? c?.[campo] ?? null
      return {
        id: f.id, salida_id: f.salida_id, orden: f.orden, plan_id: f.plan_id, trabajo_id: f.trabajo_id, accion: f.accion,
        confirmacion: f.confirmacion, cita_hora: f.cita_hora, notas: f.notas,
        aplazada_motivo: f.aplazada_motivo ?? null, aplazada_notas: f.aplazada_notas ?? null, cancelada_en: f.cancelada_en ?? null,
        ...(f.cancelada_motivo !== undefined ? { cancelada_motivo: f.cancelada_motivo } : {}),
        ...(f.resuelta_como !== undefined ? { resuelta_como: f.resuelta_como, resuelta_en: f.resuelta_en ?? null, resuelta_por: f.resuelta_por ?? null } : {}),
        cliente: c?.clientes?.nombre ?? '', centro: c?.nombre ?? '',
        direccion: lineaDireccion({ direccion: valor('direccion'), codigo_postal: valor('codigo_postal'),
          poblacion: valor('poblacion'), provincia: valor('provincia') }),
        telefono: valor('telefono'), telefono_movil: valor('telefono_movil'), contacto: valor('contacto'),
        centro_id: c?.id ?? null, ubicacion_equipos: c?.ubicacion_equipos ?? null,
        horario: c?.horario ?? null, comentario_tecnico: c?.comentario_tecnico ?? null, equipos: registrados.get(f.plan_id) ?? f.planes?.descripcion_equipos ?? null,
        ...(CON_TRABAJO.includes(f.accion) ? { trabajos: trabajosDe(f.plan_id) } : {}),
        ...(f.trabajo_id != null && tipoDe.has(Number(f.trabajo_id)) ? { trabajo_tipo: tipoDe.get(Number(f.trabajo_id)) } : {}),
        ...(f.trabajo_id != null && enlazadosLeidos && !abiertos.some((t) => Number(t.id) === Number(f.trabajo_id))
          ? { trabajo_enlazado: enlazados.has(Number(f.trabajo_id))
              ? { ...enlazados.get(Number(f.trabajo_id))!, ...(progresos.has(Number(f.trabajo_id)) ? { progreso: progresos.get(Number(f.trabajo_id)) } : {}) }
              : null }
          : {}),
      }
    })
    .sort((a, b) => (ordenSalida.get(a.salida_id)! - ordenSalida.get(b.salida_id)!) || a.orden - b.orden)

  const movibles = await leerMovibles(cliente, salidas, paradas)
  return { fecha, salidas, paradas, leida_en: new Date().toISOString(), posponerDisponible, ...(movibles ? { movibles } : {}) }
}

/**
 * Texto de los equipos registrados de cada plan, a partir de plan_equipos vigentes y equipos activos:
 * «1× K-600 nº 435» o, con varios, «2× K-600 (nº 1, nº 2) · 1× K-300 (nº 7)». Sin número de serie: solo el modelo.
 * Si la lectura falla, devuelve un mapa vacío (la parada usa el texto previsto del plan).
 */
export async function leerEquiposRegistrados(cliente: SupabaseClient, planes: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>()
  if (planes.length === 0) return m
  try {
    const r = await cliente.from('plan_equipos').select('plan_id, equipo_id, equipos(modelo, numero_serie, activo)')
      .in('plan_id', planes).is('baja_en', null)
    if (r.error || !Array.isArray(r.data)) return m
    const porPlan = new Map<string, { modelo: string; serie: string | null }[]>()
    type Eq = { modelo: string | null; numero_serie: string | null; activo: boolean | null }
    for (const x of r.data as unknown as { plan_id: string; equipos: Eq | Eq[] | null }[]) {
      const e = Array.isArray(x.equipos) ? x.equipos[0] : x.equipos
      if (!e || e.activo === false) continue
      const lista = porPlan.get(x.plan_id) ?? []
      lista.push({ modelo: (e.modelo ?? '').trim() || 'Modelo sin indicar', serie: (e.numero_serie ?? '').trim() || null })
      porPlan.set(x.plan_id, lista)
    }
    for (const [plan, lista] of porPlan) m.set(plan, textoEquiposRegistrados(lista))
  } catch { /* sin equipos registrados: texto previsto */ }
  return m
}

/** «1× K-600 nº 435» · «2× K-600 (nº 1, nº 2) · 1× K-300». Ordena por modelo y por número de serie. */
export function textoEquiposRegistrados(lista: { modelo: string; serie: string | null }[]): string {
  const grupos = new Map<string, (string | null)[]>()
  for (const e of [...lista].sort((a, b) => a.modelo.localeCompare(b.modelo, 'es') || (a.serie ?? '').localeCompare(b.serie ?? '', 'es', { numeric: true }))) {
    grupos.set(e.modelo, [...(grupos.get(e.modelo) ?? []), e.serie])
  }
  return [...grupos].map(([modelo, series]) => {
    const conSerie = series.filter((x): x is string => !!x).map((x) => `nº ${x}`)
    const detalle = series.length === 1 ? (conSerie[0] ? ` ${conSerie[0]}` : '') : (conSerie.length ? ` (${conSerie.join(', ')})` : '')
    return `${series.length}× ${modelo}${detalle}`
  }).join(' · ')
}

async function leerProgresos(cliente: SupabaseClient, ids: number[], tecnicoId?: string): Promise<Map<number, ProgresoParada>> {
  const m = new Map<number, ProgresoParada>()
  if (ids.length === 0) return m
  try {
    const [eq, pr] = await Promise.all([
      cliente.from('trabajo_equipos').select('trabajo_id, cantidad, situacion, actualizado_por, actualizado_en').in('trabajo_id', ids).eq('anulado', false),
      cliente.from('v_trabajos_progreso').select('trabajo_id, alcance_vigente').in('trabajo_id', ids),
    ])
    if (eq.error || !Array.isArray(eq.data)) return m
    const previstos = new Map(((Array.isArray(pr.data) && !pr.error ? pr.data : []) as { trabajo_id: number; alcance_vigente: number | null }[])
      .map((x) => [Number(x.trabajo_id), x.alcance_vigente]))
    for (const id of ids) m.set(id, { recogidos: 0, entregados: 0, por_entregar: 0, en_taller: 0, previstos: previstos.get(id) ?? null })
    const masTarde = (a: string | null | undefined, b: string | null | undefined) => (!a ? b ?? null : !b ? a : a >= b ? a : b)
    // «Otro» solo si la fila dice quién la cambió y no es el técnico de la ruta (sin el dato no se supone nada).
    const deOtro = (por: string | null | undefined) => typeof por === 'string' && por !== '' && tecnicoId != null && por !== tecnicoId
    for (const f of eq.data as { trabajo_id: number; cantidad: number | null; situacion: string; actualizado_por?: string | null; actualizado_en?: string | null }[]) {
      const p = m.get(Number(f.trabajo_id)); if (!p) continue
      const n = Number(f.cantidad ?? 1)
      if (f.situacion !== 'EN_CLIENTE') p.recogidos += n
      if (f.situacion === 'ENTREGADO') {
        p.entregados += n
        p.entregado_en = masTarde(p.entregado_en, f.actualizado_en)
        if (deOtro(f.actualizado_por)) p.entregado_por_otro = true
      }
      if (f.situacion === 'RECOGIDO') {
        p.recogido_en = masTarde(p.recogido_en, f.actualizado_en)
        if (deOtro(f.actualizado_por)) p.recogido_por_otro = true
      }
      // Por entregar = lo que la pantalla de entrega deja elegir (TERMINADO); lo demás del taller, aparte (#362).
      if (f.situacion === 'TERMINADO') p.por_entregar += n
      if (f.situacion === 'RECOGIDO' || f.situacion === 'EN_TALLER' || f.situacion === 'PARCIAL') p.en_taller = (p.en_taller ?? 0) + n
    }
  } catch { /* sin el progreso, la parada sale como antes */ }
  return m
}

// ----------------------------------------------------------------- copia en el móvil (sin cobertura)

const CLAVE = 'ko-mto-ruta'

export function guardarCopia(usuarioId: string, ruta: Ruta) {
  try { localStorage.setItem(CLAVE, JSON.stringify({ usuarioId, ruta })) } catch { /* sin espacio: no pasa nada */ }
}

/** La copia solo vale para el mismo técnico y la misma fecha. */
export function leerCopia(usuarioId: string, fecha: string): Ruta | null {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as { usuarioId: string; ruta: Ruta } | null
    return x && x.usuarioId === usuarioId && x.ruta.fecha === fecha ? x.ruta : null
  } catch {
    return null
  }
}

export function borrarCopia() {
  try { localStorage.removeItem(CLAVE) } catch { /* nada */ }
}
