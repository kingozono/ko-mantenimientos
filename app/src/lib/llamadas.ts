// Avisar y confirmar visitas: lectura de las visitas, respuesta del cliente y aplazamientos (#27; avisos, 23/12/2026: lib/avisoVisita.ts).
// La oficina llama el día anterior a cada parada y la marca:
// CONFIRMADA, SIN_RESPUESTA o APLAZADA. Al aplazar, la visita se reprograma en otra fecha como una
// parada NUEVA enlazada a la original (parada_origen_id); la original queda visible como aplazada y
// las demás paradas no se tocan. La oficina edita directamente salidas y paradas (datos maestros).
import type { SupabaseClient } from '@supabase/supabase-js'
import { leerComentariosAdmin } from './notasCentro'

export type Confirmacion = 'PENDIENTE' | 'CONFIRMADA' | 'SIN_RESPUESTA' | 'APLAZADA'

export type ParadaLlamada = {
  id: number
  salida_id: number
  orden: number
  plan_id: string
  trabajo_id: number | null
  accion: string
  confirmacion: Confirmacion
  cita_hora: string | null
  notas: string | null
  parada_origen_id: number | null
  /** Aplazamiento con motivo (#235). */
  aplazada_motivo?: string | null
  aplazada_notas?: string | null
  posponerDisponible?: boolean
  cliente: string
  centro: string
  telefono: string | null
  /** Móvil del centro (#170). */
  telefono_movil: string | null
  contacto: string | null
  /** Horario y comentarios del centro (#188). El de administración solo lo devuelve la base de datos a oficina y administración. */
  horario: string | null
  comentario_tecnico: string | null
  comentario_administracion: string | null
  /** Si viene de un aplazamiento: fecha de la visita original. */
  viene_de: string | null
  /** Si se aplazó: fecha (y salida) de la visita nueva. */
  aplazada_a: { fecha: string; salida_id: number } | null
  /** Más visitas enlazadas a esta (no debería haberlas): se muestran para revisarlas, no se ocultan. */
  otras_aplazadas: { fecha: string; salida_id: number }[]
  centro_id: number | null
  correo: string | null
  /** Cancelada (o su salida anulada). En la lista solo sale si se había avisado y falta decir que no se hará. */
  cancelada: boolean
  cancelada_motivo?: string | null
  /** Ya resuelta sola: hecha, o no hace falta (22/12). */
  resuelta_como?: string | null
  /** «3 equipos · descripción del plan»; nulo si no consta. */
  equipos: string | null
  /** El trabajo enlazado no es un mantenimiento (reparación, diagnóstico…). */
  otroTrabajo: boolean
}

export type SalidaLlamadas = { id: number; fecha: string; tecnico_id: string | null; estado: string; paradas: ParadaLlamada[] }

type FilaParada = Pick<ParadaLlamada, 'id' | 'salida_id' | 'orden' | 'plan_id' | 'trabajo_id' | 'accion' | 'confirmacion' | 'cita_hora' | 'notas'
  | 'parada_origen_id' | 'aplazada_motivo' | 'aplazada_notas' | 'cancelada_motivo' | 'resuelta_como'> & {
  cancelada_en?: string | null
  planes: { cantidad_prevista?: number | null; descripcion_equipos?: string | null
    centros: { id: number; nombre: string | null; telefono: string | null; telefono_movil?: string | null; email?: string | null; contacto: string | null
      horario?: string | null; comentario_tecnico?: string | null; clientes: { nombre: string } | null } | null } | null
}
type FilaSalida = Omit<SalidaLlamadas, 'paradas'>

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as T
}

/** Columnas de migraciones que podrían faltar en una base anterior: si falta alguna, se lee sin ella (y sin nada más). */
const OPCIONALES = [['aplazada_motivo', 'aplazada_notas'], ['cancelada_en', 'cancelada_motivo'], ['resuelta_como']]
const COLUMNAS = 'id, salida_id, orden, plan_id, trabajo_id, accion, confirmacion, cita_hora, notas, parada_origen_id'
const DEL_PLAN = 'planes(cantidad_prevista, descripcion_equipos, centros(id, nombre, telefono, telefono_movil, email, contacto, horario, comentario_tecnico, clientes(nombre)))'

type Lectura = PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>
async function leerFilas(leer: (columnas: string) => Lectura): Promise<{ filas: FilaParada[]; conMotivo: boolean }> {
  let grupos = OPCIONALES
  for (;;) {
    const r = await leer([COLUMNAS, ...grupos.flat(), DEL_PLAN].join(', '))
    const falta = r.error?.code === '42703' ? grupos.find((g) => g.some((c) => new RegExp(`\\b${c}\\b`).test(r.error!.message))) : undefined
    if (falta) { grupos = grupos.filter((g) => g !== falta); continue }
    return { filas: comprobar(r) as FilaParada[], conMotivo: grupos.includes(OPCIONALES[0]) }
  }
}

const SALIDA = 'id, fecha, tecnico_id, estado'
const TROZO = 25

/** Visitas de las salidas entre esas fechas (o de un día), con sus paradas en orden. Las salidas anuladas también se leen: sus visitas cuentan como canceladas. */
export async function cargarLlamadas(cliente: SupabaseClient, desde: string, hasta: string = desde, conAnuladas = false): Promise<SalidaLlamadas[]> {
  let q = cliente.from('salidas').select(SALIDA).gte('fecha', desde).lte('fecha', hasta)
  if (!conAnuladas) q = q.neq('estado', 'ANULADA')
  const salidas = comprobar(await q.order('fecha').order('id')) as FilaSalida[]
  const todas: ParadaLlamada[] = []
  for (let i = 0; i < salidas.length; i += TROZO) {
    const trozo = salidas.slice(i, i + TROZO)
    const { filas, conMotivo } = await leerFilas((c) => cliente.from('paradas').select(c).in('salida_id', trozo.map((s) => s.id)).order('orden'))
    todas.push(...await completar(cliente, filas, conMotivo, trozo))
  }
  return salidas.map((s) => ({ ...s, paradas: todas.filter((p) => p.salida_id === s.id).sort((a, b) => a.orden - b.orden) }))
}

/** Las mismas visitas, buscadas por salida o por trabajo (la ficha del trabajo, la salida y su ruta). */
export async function cargarVisitasDe(cliente: SupabaseClient, de: { salidaId: number } | { trabajoId: number; planId: string | null }): Promise<SalidaLlamadas[]> {
  const { filas, conMotivo } = await leerFilas((c) => {
    const q = cliente.from('paradas').select(c)
    if ('salidaId' in de) return q.eq('salida_id', de.salidaId).order('orden')
    // Muchas visitas se guardan sin su trabajo (#236): entonces se buscan por el plan.
    return q.or([`trabajo_id.in.(${de.trabajoId})`, ...(de.planId ? [`and(trabajo_id.is.null,plan_id.in.("${de.planId}"))`] : [])].join(',')).order('id', { ascending: false }).limit(100)
  })
  if (filas.length === 0) return []
  const salidas = comprobar(await cliente.from('salidas').select(SALIDA).in('id', [...new Set(filas.map((f) => f.salida_id))]).order('fecha').order('id')) as FilaSalida[]
  const paradas = await completar(cliente, filas, conMotivo, salidas)
  return salidas.map((s) => ({ ...s, paradas: paradas.filter((p) => p.salida_id === s.id).sort((a, b) => a.orden - b.orden) }))
}

async function completar(cliente: SupabaseClient, filas: FilaParada[], posponerDisponible: boolean, salidas: FilaSalida[]): Promise<ParadaLlamada[]> {
  const ids = filas.map((f) => f.id)

  // Enlaces: de dónde viene cada parada aplazada y a dónde se aplazó cada una.
  const origenes = [...new Set(filas.map((f) => f.parada_origen_id).filter((x): x is number => x != null))]
  const [hijas, madres, deTrabajos] = await Promise.all([
    ids.length ? cliente.from('paradas').select('id, salida_id, parada_origen_id').in('parada_origen_id', ids).then(comprobar) : [],
    origenes.length ? cliente.from('paradas').select('id, salida_id').in('id', origenes).then(comprobar) : [],
    leerTrabajos(cliente, [...new Set(filas.map((f) => f.trabajo_id).filter((x): x is number => x != null))]),
  ]) as [{ id: number; salida_id: number; parada_origen_id: number }[], { id: number; salida_id: number }[], Map<number, DatosTrabajo>]
  const otrasSalidas = [...new Set([...hijas, ...madres].map((p) => p.salida_id))]
  const fechas = otrasSalidas.length
    ? new Map((comprobar(await cliente.from('salidas').select('id, fecha').in('id', otrasSalidas)) as { id: number; fecha: string }[])
        .map((s) => [s.id, s.fecha]))
    : new Map<number, string>()

  const centros = [...new Set(filas.map((f) => f.planes?.centros?.id).filter((x): x is number => x != null))]
  const correcciones = centros.length
    ? comprobar(await cliente.from('correcciones_centro').select('centro_id, campo, valor').in('centro_id', centros).eq('estado', 'VIGENTE')) as
        { centro_id: number; campo: string; valor: string }[]
    : []
  const corregido = (c: number | undefined, campo: string) => correcciones.find((x) => x.centro_id === c && x.campo === campo)?.valor
  const comentariosAdmin = await leerComentariosAdmin(cliente, centros)
  const anulada = new Set(salidas.filter((s) => s.estado === 'ANULADA').map((s) => s.id))

  return filas.map((f): ParadaLlamada => {
    const c = f.planes?.centros
    const suyas = hijas.filter((h) => h.parada_origen_id === f.id).sort((a, b) => a.id - b.id)
      .map((h) => ({ fecha: fechas.get(h.salida_id) ?? '', salida_id: h.salida_id }))
    const madre = madres.find((m) => m.id === f.parada_origen_id)
    const trabajo = f.trabajo_id == null ? undefined : deTrabajos.get(f.trabajo_id)
    const { planes: _p, cancelada_en, ...resto } = f
    return {
      ...resto,
      posponerDisponible,
      cliente: c?.clientes?.nombre ?? '', centro: c?.nombre ?? '',
      telefono: corregido(c?.id, 'telefono') ?? c?.telefono ?? null,
      telefono_movil: corregido(c?.id, 'telefono_movil') ?? c?.telefono_movil ?? null,
      correo: corregido(c?.id, 'email') ?? c?.email ?? null,
      contacto: corregido(c?.id, 'contacto') ?? c?.contacto ?? null,
      centro_id: c?.id ?? null,
      horario: c?.horario ?? null, comentario_tecnico: c?.comentario_tecnico ?? null,
      comentario_administracion: c?.id != null ? comentariosAdmin.get(c.id) ?? null : null,
      cancelada: !!cancelada_en || anulada.has(f.salida_id),
      equipos: textoEquipos(f, trabajo),
      otroTrabajo: trabajo?.tipo != null && trabajo.tipo !== 'MANTENIMIENTO' && trabajo.tipo !== 'MTP',
      viene_de: madre ? fechas.get(madre.salida_id) ?? null : null,
      aplazada_a: suyas[0] ?? null,
      otras_aplazadas: suyas.slice(1),
    }
  })
}

type DatosTrabajo = { tipo: string | null; equipos: number | null; porEntregar: number | null }
/** Tipo y equipos de los trabajos enlazados. Es una ayuda: si no se puede leer, la visita sale sin ese dato. */
async function leerTrabajos(cliente: SupabaseClient, ids: number[]): Promise<Map<number, DatosTrabajo>> {
  const m = new Map<number, DatosTrabajo>()
  if (ids.length === 0) return m
  const [t, p] = await Promise.all([
    cliente.from('trabajos').select('id, tipo').in('id', ids),
    cliente.from('v_trabajos_progreso').select('trabajo_id, alcance_vigente, pendientes_entrega').in('trabajo_id', ids),
  ])
  const progreso = new Map(((p.error ? [] : p.data ?? []) as { trabajo_id: number; alcance_vigente: number | null; pendientes_entrega: number | null }[])
    .map((x) => [Number(x.trabajo_id), x]))
  for (const x of (t.error ? [] : t.data ?? []) as { id: number; tipo?: string | null }[]) {
    const g = progreso.get(Number(x.id))
    m.set(Number(x.id), { tipo: x.tipo ?? null, equipos: g?.alcance_vigente ?? null, porEntregar: g?.pendientes_entrega ?? null })
  }
  return m
}

function textoEquipos(f: FilaParada, t: DatosTrabajo | undefined): string | null {
  const n = (f.accion === 'ENTREGA' && t?.porEntregar) || t?.equipos || f.planes?.cantidad_prevista || null
  const cuantos = n ? `${n} ${n === 1 ? 'equipo' : 'equipos'}` : null
  return [cuantos, f.planes?.descripcion_equipos?.trim()].filter(Boolean).join(' · ') || null
}

/** Confirmada o sin respuesta: solo esa parada. */
export async function marcar(cliente: SupabaseClient, paradaId: number, confirmacion: 'CONFIRMADA' | 'SIN_RESPUESTA' | 'PENDIENTE'): Promise<void> {
  comprobar(await cliente.from('paradas').update({ confirmacion }).eq('id', paradaId).neq('confirmacion', 'APLAZADA'))
}

/**
 * Aplazar una parada a otra fecha. Pasos:
 *  1. Reservar la original: `UPDATE … SET confirmacion = 'APLAZADA' WHERE id = … AND confirmacion <> 'APLAZADA'`.
 *     Es atómico en la base de datos: si dos personas aplazan a la vez, solo una la reserva.
 *  2. Si no se ha reservado (ya estaba aplazada):
 *     - con parada enlazada (otra persona terminó, o un intento anterior se cortó después de crearla),
 *       se reutiliza esa;
 *     - sin parada enlazada, es que otra persona la está aplazando ahora: se para con aviso, sin crear nada.
 *     Excepción: si la lista ya la mostraba aplazada SIN visita nueva (un intento anterior falló sin poder
 *     deshacerse), se completa ahora.
 *  3. Salida de destino: la del mismo técnico en esa fecha (preparada o confirmada) o una nueva.
 *  4. Parada nueva enlazada (parada_origen_id = la original) al final de esa salida. Si se reutiliza una,
 *     se deja con la fecha, hora y notas pedidas ahora; si cambia de día, pasa a la salida de la nueva fecha.
 *  Si falla tras reservar y no ha quedado parada enlazada, la original vuelve a su estado anterior.
 *  Ninguna otra parada cambia. La base de datos garantiza una sola parada por origen (índice único
 *  parcial en paradas(parada_origen_id), #94): si el alta choca con él (23505), la visita ya existe y se
 *  reutiliza como en el paso 4.
 */
const INDICE_ORIGEN = 'paradas_parada_origen_unica_idx'

export const YA_REAPLAZADA =
  'Esta visita ya se había aplazado y la nueva también se ha aplazado después. Recarga la lista y aplaza la última.'

/** «09:00:00» (base de datos) y «09:00» (formulario) son la misma hora. */
function horaCorta(h: string | null | undefined): string | null {
  return h ? h.slice(0, 5) : null
}

/** 23505 del índice de una sola parada por origen (no el de (salida_id, orden), que es otro caso). */
export function yaExisteEnlazada(error: { code?: string; message?: string; details?: string } | null): boolean {
  if (!error || error.code !== '23505') return false
  return `${error.message ?? ''} ${error.details ?? ''}`.includes(INDICE_ORIGEN)
}

export async function aplazar(
  cliente: SupabaseClient,
  original: ParadaLlamada,
  tecnicoId: string | null,
  nueva: { fecha: string; cita_hora: string | null; notas: string | null },
): Promise<{ salida_id: number; parada_id: number }> {
  if (!nueva.fecha) throw new Error('Falta la nueva fecha')

  type Enlazada = { id: number; salida_id: number; cita_hora: string | null; confirmacion: Confirmacion }
  const enlazadas = async () => comprobar(await cliente.from('paradas').select('id, salida_id, cita_hora, confirmacion')
    .eq('parada_origen_id', original.id).order('id').limit(1)) as Enlazada[]

  const completando = original.confirmacion === 'APLAZADA' && original.aplazada_a == null
  let reservada = false
  if (!completando) {
    const r = comprobar(await cliente.from('paradas').update({ confirmacion: 'APLAZADA' })
      .eq('id', original.id).neq('confirmacion', 'APLAZADA').select('id')) as { id: number }[]
    reservada = r.length > 0
  }
  const yaEnlazada = (await enlazadas())[0]
  // La visita nueva ya se aplazó a su vez (cadena): este formulario está obsoleto. No se reactiva
  // la visita intermedia ni se crea otra; hay que recargar y aplazar la última de la cadena.
  if (yaEnlazada?.confirmacion === 'APLAZADA') throw new Error(YA_REAPLAZADA)
  if (!reservada && !completando && !yaEnlazada) {
    throw new Error('Otra persona está aplazando esta visita ahora mismo. Recarga la lista en unos segundos.')
  }

  try {
    let consulta = cliente.from('salidas').select('id').eq('fecha', nueva.fecha).in('estado', ['PREPARADA', 'CONFIRMADA'])
    consulta = tecnicoId ? consulta.eq('tecnico_id', tecnicoId) : consulta.is('tecnico_id', null)
    const existentes = comprobar(await consulta.order('id').limit(1)) as { id: number }[]
    let salidaId = existentes[0]?.id
    if (!salidaId) {
      const r = await cliente.from('salidas').insert({ fecha: nueva.fecha, tecnico_id: tecnicoId, estado: 'PREPARADA',
        notas: null }).select('id').single()
      salidaId = (comprobar(r) as { id: number }).id
    }

    const cita = { cita_hora: nueva.cita_hora || null, notas: nueva.notas?.trim() || null }
    const alFinal = async () => {
      const ordenes = comprobar(await cliente.from('paradas').select('orden').eq('salida_id', salidaId).order('orden', { ascending: false }).limit(1)) as
        { orden: number }[]
      return (ordenes[0]?.orden ?? 0) + 1
    }
    // Reutilizar la visita enlazada que ya existe: queda con la fecha, hora y notas pedidas ahora; si
    // cambia de día, pasa al final de la salida de la nueva fecha. Si cambia la fecha o la hora, el
    // cliente aún no ha confirmado ESA cita: vuelve a PENDIENTE en la misma escritura. Un reintento
    // idéntico conserva la confirmación que tuviera.
    const actualizar = async (ex: Enlazada) => {
      const cambios: Record<string, unknown> = { ...cita }
      if (ex.salida_id !== salidaId) Object.assign(cambios, { salida_id: salidaId, orden: await alFinal() })
      const fechaAntes = ex.salida_id === salidaId
        ? nueva.fecha
        : (comprobar(await cliente.from('salidas').select('fecha').eq('id', ex.salida_id).maybeSingle()) as { fecha?: string } | null)?.fecha
      if (fechaAntes !== nueva.fecha || horaCorta(ex.cita_hora) !== horaCorta(cita.cita_hora)) cambios.confirmacion = 'PENDIENTE'
      if (ex.confirmacion === 'APLAZADA') throw new Error(YA_REAPLAZADA)
      // Solo si sigue sin aplazar en el momento de escribir (si otra persona la aplaza entre medias,
      // no se toca).
      const hechas = comprobar(await cliente.from('paradas').update(cambios).eq('id', ex.id)
        .neq('confirmacion', 'APLAZADA').select('id')) as { id: number }[]
      if (hechas.length === 0) throw new Error(YA_REAPLAZADA)
      return ex.id
    }
    let paradaId: number
    if (yaEnlazada) {
      paradaId = await actualizar(yaEnlazada)
    } else {
      const r = await cliente.from('paradas').insert({
        salida_id: salidaId, plan_id: original.plan_id, trabajo_id: original.trabajo_id, accion: original.accion,
        orden: await alFinal(), ...cita, confirmacion: 'PENDIENTE', parada_origen_id: original.id,
      }).select('id').single()
      if (yaExisteEnlazada(r.error)) {
        // El índice único de la base de datos (#94) dice que otra petición ya creó la visita nueva de
        // esta parada: es «ya existe», no un error. Se reutiliza esa.
        const ex = (await enlazadas())[0]
        if (!ex) throw new Error(r.error!.message)
        paradaId = await actualizar(ex)
      } else {
        paradaId = (comprobar(r) as { id: number }).id
      }
    }
    if (completando) comprobar(await cliente.from('paradas').update({ confirmacion: 'APLAZADA' }).eq('id', original.id))
    return { salida_id: salidaId, parada_id: paradaId }
  } catch (e) {
    // Deshacer la reserva solo si consta que no ha quedado parada enlazada (si la respuesta del alta se
    // perdió, la parada puede existir: entonces la original sigue aplazada y el reintento la reutiliza).
    if (reservada) {
      try {
        if ((await enlazadas()).length === 0) {
          await cliente.from('paradas').update({ confirmacion: original.confirmacion }).eq('id', original.id).eq('confirmacion', 'APLAZADA')
        }
      } catch { /* sin red: queda aplazada sin visita nueva y la pantalla ofrece completarla */ }
    }
    throw e
  }
}

/**
 * Posponer con motivo desde el PC (#235): primero `fn_parada_posponer` (motivo, notas, autor y evento) y
 * después la reprogramación enlazada de siempre, que encuentra la parada ya aplazada y sin visita nueva y
 * la completa. Si la parada ya estaba aplazada (p. ej., la pospuso el técnico desde el móvil), solo se
 * pone la nueva fecha.
 */
export async function posponerYAplazar(
  cliente: SupabaseClient, original: ParadaLlamada, tecnicoId: string | null,
  motivo: { motivo: string; notas: string | null } | null,
  nueva: { fecha: string; cita_hora: string | null; notas: string | null },
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>,
  clave: string,
): Promise<{ salida_id: number; parada_id: number }> {
  if (!nueva.fecha) throw new Error('Falta la nueva fecha')
  if (original.posponerDisponible === false) return aplazar(cliente, original, tecnicoId, nueva)
  let base = original
  if (original.confirmacion !== 'APLAZADA') {
    if (!motivo) throw new Error('Elige el motivo')
    const r = await rpc('fn_parada_posponer', { p_clave: clave, p_parada_id: original.id, p_motivo: motivo.motivo, p_notas: motivo.notas })
    // Si la respuesta de un intento anterior se perdió, la parada ya está aplazada: se sigue con la fecha.
    if (r.error && !(r.error.message ?? '').includes('ya está aplazada')) throw new Error(r.error.message ?? 'No se ha podido posponer')
    base = { ...original, confirmacion: 'APLAZADA', aplazada_a: null, aplazada_motivo: motivo.motivo, aplazada_notas: motivo.notas }
  }
  return aplazar(cliente, base, tecnicoId, nueva)
}
