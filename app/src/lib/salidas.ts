// Preparar salida (#26). La oficina edita directamente salidas y paradas (datos de organización):
// crear la salida, añadir paradas, ordenarlas, poner técnico y confirmarla.
// Confirmar SOLO cambia el estado de la salida: no toca trabajos ni servicios (nada queda «realizado»).
import type { SupabaseClient } from '@supabase/supabase-js'

// (lib/ruta.ts la reexporta: una sola copia.)
export type Accion = 'RECOGIDA' | 'ENTREGA' | 'MANTENIMIENTO_CENTRO' | 'REPARACION' | 'PRESUPUESTO'

import { hoyEnEspana } from './fechas'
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
}

export type SalidaEdicion = {
  id: number | null
  fecha: string
  tecnico_id: string | null
  estado: EstadoSalida
  notas: string | null
  paradas: ParadaEdicion[]
}

export type ResumenSalida = { id: number; fecha: string; tecnico_id: string | null; estado: EstadoSalida; paradas: number }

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
  const salidas = comprobar(await q.order('fecha', { ascending: !descendente }).order('id', { ascending: !descendente })) as Omit<ResumenSalida, 'paradas'>[]
  if (salidas.length === 0) return []
  const paradas = comprobar(await cliente.from('paradas').select('salida_id').in('salida_id', salidas.map((s) => s.id))) as { salida_id: number }[]
  return salidas.map((s) => ({ ...s, paradas: paradas.filter((p) => p.salida_id === s.id).length }))
}

type FilaParada = {
  id: number; plan_id: string; trabajo_id: number | null; accion: Accion; cita_hora: string | null; notas: string | null
  confirmacion: string; orden: number
  planes: { centros: { nombre: string | null; clientes: { nombre: string } | null } | null } | null
}

export async function cargarSalida(cliente: SupabaseClient, id: number): Promise<SalidaEdicion | null> {
  const s = comprobar(await cliente.from('salidas').select('id, fecha, tecnico_id, estado, notas').eq('id', id).maybeSingle()) as
    Omit<SalidaEdicion, 'paradas'> | null
  if (!s) return null
  const filas = comprobar(await cliente.from('paradas')
    .select('id, plan_id, trabajo_id, accion, cita_hora, notas, confirmacion, orden, planes(centros(nombre, clientes(nombre)))')
    .eq('salida_id', id).order('orden')) as unknown as FilaParada[]
  return {
    ...s,
    paradas: filas.sort((a, b) => a.orden - b.orden).map((f) => ({
      id: f.id, plan_id: f.plan_id, trabajo_id: f.trabajo_id, accion: f.accion, cita_hora: f.cita_hora?.slice(0, 5) ?? null,
      notas: f.notas, confirmacion: f.confirmacion,
      etiqueta: [f.planes?.centros?.clientes?.nombre, f.planes?.centros?.nombre].filter(Boolean).join(' · '),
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
      const r = await cliente.from('paradas').insert({ ...valores, salida_id: id }).select('id').single()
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
    if (p.id === undefined || p.confirmacion === 'APLAZADA') return false
    if (p.trabajo_id == null) return true
    const suyas = equipos.filter((f) => f.trabajo_id === p.trabajo_id && !f.anulado)
    if (p.accion === 'RECOGIDA') return suyas.length === 0 || suyas.some((f) => f.situacion === 'EN_CLIENTE')
    if (p.accion === 'ENTREGA') return suyas.some((f) => f.situacion === 'TERMINADO' || f.situacion === 'PARCIAL')
    return !servicios.some((s) => s.trabajo_id === p.trabajo_id && !s.anulado)
  })
}

/** Qué falta en una parada sin registrar, para el aviso. */
export function faltaEnParada(p: Pick<ParadaEdicion, 'accion' | 'trabajo_id'>): string {
  if (p.trabajo_id == null) return 'sin trabajo enlazado: no consta nada registrado'
  if (p.accion === 'RECOGIDA') return 'recogida sin registrar'
  if (p.accion === 'ENTREGA') return 'entrega sin registrar'
  return 'resultado sin registrar'
}

/** Lee la situación de los equipos y los servicios de los trabajos de las paradas y devuelve las que siguen
 *  sin registrar. Si no se puede leer, null: la pantalla pide confirmar igualmente, sin lista. */
export async function leerParadasSinRegistrar(cliente: SupabaseClient, paradas: ParadaEdicion[]): Promise<ParadaEdicion[] | null> {
  const ids = [...new Set(paradas.map((p) => p.trabajo_id).filter((x): x is number => x != null))]
  if (ids.length === 0) return paradasSinRegistrar(paradas, [], [])
  const [e, sv] = await Promise.all([
    cliente.from('trabajo_equipos').select('trabajo_id, situacion, anulado').in('trabajo_id', ids),
    cliente.from('servicios').select('trabajo_id, anulado').in('trabajo_id', ids),
  ])
  if (e.error || sv.error || !Array.isArray(e.data) || !Array.isArray(sv.data)) return null
  return paradasSinRegistrar(paradas, e.data as FilaEquipo[], sv.data as FilaServicio[])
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
