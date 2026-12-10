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
  /** Visita cancelada por la oficina (#297): sigue en la ruta, en gris, con su motivo. */
  cancelada_en?: string | null
  cancelada_motivo?: string | null
}

export type TrabajoParada = { id: number; tipo: 'MANTENIMIENTO' | 'REPARACION'; progreso?: ProgresoParada }

/** Lo ya registrado del trabajo, en unidades (#283), leído con la ruta: recogidos (fuera del cliente),
 *  entregados, por entregar (terminados sin entregar) y previstos (alcance; null si no se sabe). */
export type ProgresoParada = { recogidos: number; entregados: number; por_entregar: number; previstos: number | null }

/** Qué muestra una parada de recogida o entrega (#283, decisión de administración 10/12/2026: opción B).
 *  Nada registrado → el botón de siempre. Algo registrado → «Recogida registrada (N de M)» y «Registrar más»;
 *  todo registrado → «Ver o corregir». Una anotación en la cola sin enviar → «anotada · pendiente de enviar»;
 *  si además ya había algo confirmado, se ven las dos cosas: lo confirmado (sin contar lo pendiente) y el aviso. */
export type EstadoRegistroParada =
  | { tipo: 'nada' }
  | { tipo: 'anotada' }
  | { tipo: 'registrada'; hechos: number; de: number | null; completa: boolean; pendiente: boolean }

export function estadoRegistroParada(accion: 'RECOGIDA' | 'ENTREGA', progreso: ProgresoParada | undefined, anotadaSinEnviar: boolean): EstadoRegistroParada {
  const hechos = progreso ? (accion === 'RECOGIDA' ? progreso.recogidos : progreso.entregados) : 0
  if (hechos === 0) return anotadaSinEnviar ? { tipo: 'anotada' } : { tipo: 'nada' }
  const de = accion === 'RECOGIDA'
    ? (progreso!.previstos != null ? Math.max(progreso!.previstos, hechos) : null)
    : hechos + progreso!.por_entregar
  // Lo pendiente de enviar NO se cuenta como confirmado: solo se avisa (P1 de #291).
  return { tipo: 'registrada', hechos, de, completa: !anotadaSinEnviar && de != null && hechos >= de, pendiente: anotadaSinEnviar }
}

export function textoRegistroParada(accion: 'RECOGIDA' | 'ENTREGA', e: Extract<EstadoRegistroParada, { tipo: 'registrada' | 'anotada' }>): string {
  const que = accion === 'RECOGIDA' ? 'Recogida' : 'Entrega'
  if (e.tipo === 'anotada') return `${que} anotada · pendiente de enviar`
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
  /** #297: paradas que el servidor deja mover en cada salida en curso, en su orden actual (fn_salida_movibles).
   *  Sin el campo (versión anterior o sin permiso) no se ofrece «Reordenar». */
  movibles?: Record<number, number[]>
}

type FilaParada = {
  id: number; salida_id: number; orden: number; plan_id: string; trabajo_id: number | null; accion: Accion
  confirmacion: Parada['confirmacion']; cita_hora: string | null; notas: string | null
  aplazada_motivo?: string | null; aplazada_notas?: string | null
  cancelada_en?: string | null; cancelada_motivo?: string | null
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

/** Enlace de «Cómo llegar» de Google Maps (URL pública, sin API ni clave). Solo lleva la dirección. */
export function enlaceMapas(direccion: string): string | null {
  const d = direccion.trim()
  return d ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(d)}` : null
}

export function enlaceTelefono(telefono: string | null): string | null {
  const t = (telefono ?? '').replace(/[^\d+]/g, '')
  return t.length >= 6 ? `tel:${t}` : null
}

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as T
}

export async function cargarRuta(cliente: SupabaseClient, tecnicoId: string, fecha: string): Promise<Ruta> {
  const salidas = comprobar(await cliente.from('salidas').select('id, estado, notas')
    .eq('tecnico_id', tecnicoId).eq('fecha', fecha).neq('estado', 'ANULADA').order('id')) as Ruta['salidas']
  if (salidas.length === 0) return { fecha, salidas, paradas: [], leida_en: new Date().toISOString() }

  const leerParadas = (conMotivo: boolean, conCancelada = false) => cliente.from('paradas')
    .select('id, salida_id, orden, plan_id, trabajo_id, accion, confirmacion, cita_hora, notas, ' +
      (conMotivo ? 'aplazada_motivo, aplazada_notas, ' : '') +
      (conCancelada ? 'cancelada_en, cancelada_motivo, ' : '') +
      'planes(descripcion_equipos, centros(id, nombre, direccion, codigo_postal, poblacion, provincia, telefono, telefono_movil, contacto, ubicacion_equipos, horario, comentario_tecnico, clientes(nombre)))')
    .in('salida_id', salidas.map((s) => s.id)).order('salida_id').order('orden')
  // #297: con las columnas de cancelación; si la base aún no las tiene, como antes (y lo mismo con #235).
  const completa = await leerParadas(true, true)
  const conMotivo = faltanColumnasCancelacion(completa.error) ? await leerParadas(true) : completa
  const posponerDisponible = !faltanColumnasPosponer(conMotivo.error)
  const filas = comprobar(posponerDisponible ? conMotivo : await leerParadas(false)) as unknown as FilaParada[]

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
  // Lo ya registrado de cada trabajo (#283). Es una ayuda: si no se puede leer, la parada sale como antes.
  const progresos = await leerProgresos(cliente, abiertos.map((t) => Number(t.id)))
  const trabajosDe = (plan: string): TrabajoParada[] =>
    abiertos.filter((t) => t.plan_id === plan).map((t) => {
      const progreso = progresos.get(Number(t.id))
      return { id: Number(t.id), tipo: t.tipo, ...(progreso ? { progreso } : {}) }
    })

  const ordenSalida = new Map(salidas.map((s, i) => [s.id, i]))
  const paradas = filas
    .map((f): Parada => {
      const c = f.planes?.centros
      const valor = (campo: 'direccion' | 'codigo_postal' | 'poblacion' | 'provincia' | 'telefono' | 'telefono_movil' | 'contacto') =>
        corregido(c?.id, campo) ?? c?.[campo] ?? null
      return {
        id: f.id, salida_id: f.salida_id, orden: f.orden, plan_id: f.plan_id, trabajo_id: f.trabajo_id, accion: f.accion,
        confirmacion: f.confirmacion, cita_hora: f.cita_hora, notas: f.notas,
        aplazada_motivo: f.aplazada_motivo ?? null, aplazada_notas: f.aplazada_notas ?? null,
        cancelada_en: f.cancelada_en ?? null, cancelada_motivo: f.cancelada_motivo ?? null,
        cliente: c?.clientes?.nombre ?? '', centro: c?.nombre ?? '',
        direccion: lineaDireccion({ direccion: valor('direccion'), codigo_postal: valor('codigo_postal'),
          poblacion: valor('poblacion'), provincia: valor('provincia') }),
        telefono: valor('telefono'), telefono_movil: valor('telefono_movil'), contacto: valor('contacto'),
        centro_id: c?.id ?? null, ubicacion_equipos: c?.ubicacion_equipos ?? null,
        horario: c?.horario ?? null, comentario_tecnico: c?.comentario_tecnico ?? null, equipos: f.planes?.descripcion_equipos ?? null,
        ...(CON_TRABAJO.includes(f.accion) ? { trabajos: trabajosDe(f.plan_id) } : {}),
      }
    })
    .sort((a, b) => (ordenSalida.get(a.salida_id)! - ordenSalida.get(b.salida_id)!) || a.orden - b.orden)

  const movibles = await leerMovibles(cliente, salidas)
  return { fecha, salidas, paradas, leida_en: new Date().toISOString(), posponerDisponible, ...(movibles ? { movibles } : {}) }
}

/** Solo la ausencia de las columnas de #297 indica la versión anterior; no oculta otros errores. */
export function faltanColumnasCancelacion(error: { code?: string; message: string } | null): boolean {
  return error?.code === '42703' && /\bcancelada_(en|motivo)\b/.test(error.message)
}

/** #297: qué paradas deja mover el servidor en cada salida en curso. Es una ayuda: si falla (función aún no
 *  aplicada, sin cobertura…), no se ofrece «Reordenar» y la ruta sale como antes. */
async function leerMovibles(cliente: SupabaseClient, salidas: Ruta['salidas']): Promise<Record<number, number[]> | null> {
  const enCurso = salidas.filter((s) => s.estado === 'CONFIRMADA' || s.estado === 'EN_CURSO')
  if (enCurso.length === 0) return null
  try {
    const m: Record<number, number[]> = {}
    for (const s of enCurso) {
      const r = await cliente.rpc('fn_salida_movibles', { p_salida_id: s.id })
      if (r.error || !Array.isArray(r.data)) return null
      m[s.id] = (r.data as (number | string)[]).map(Number)
    }
    return m
  } catch {
    return null
  }
}

async function leerProgresos(cliente: SupabaseClient, ids: number[]): Promise<Map<number, ProgresoParada>> {
  const m = new Map<number, ProgresoParada>()
  if (ids.length === 0) return m
  try {
    const [eq, pr] = await Promise.all([
      cliente.from('trabajo_equipos').select('trabajo_id, cantidad, situacion').in('trabajo_id', ids).eq('anulado', false),
      cliente.from('v_trabajos_progreso').select('trabajo_id, alcance_vigente').in('trabajo_id', ids),
    ])
    if (eq.error || !Array.isArray(eq.data)) return m
    const previstos = new Map(((Array.isArray(pr.data) && !pr.error ? pr.data : []) as { trabajo_id: number; alcance_vigente: number | null }[])
      .map((x) => [Number(x.trabajo_id), x.alcance_vigente]))
    for (const id of ids) m.set(id, { recogidos: 0, entregados: 0, por_entregar: 0, previstos: previstos.get(id) ?? null })
    for (const f of eq.data as { trabajo_id: number; cantidad: number | null; situacion: string }[]) {
      const p = m.get(Number(f.trabajo_id)); if (!p) continue
      const n = Number(f.cantidad ?? 1)
      if (f.situacion !== 'EN_CLIENTE') p.recogidos += n
      if (f.situacion === 'ENTREGADO') p.entregados += n
      if (f.situacion === 'TERMINADO' || f.situacion === 'PARCIAL') p.por_entregar += n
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
