// Llamadas y aplazamientos (#27). La oficina llama el día anterior a cada parada y la marca:
// CONFIRMADA, SIN_RESPUESTA o APLAZADA. Al aplazar, la visita se reprograma en otra fecha como una
// parada NUEVA enlazada a la original (parada_origen_id); la original queda visible como aplazada y
// las demás paradas no se tocan. La oficina edita directamente salidas y paradas (datos maestros).
import type { SupabaseClient } from '@supabase/supabase-js'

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
  cliente: string
  centro: string
  telefono: string | null
  contacto: string | null
  /** Si viene de un aplazamiento: fecha de la visita original. */
  viene_de: string | null
  /** Si se aplazó: fecha (y salida) de la visita nueva. */
  aplazada_a: { fecha: string; salida_id: number } | null
}

export type SalidaLlamadas = { id: number; fecha: string; tecnico_id: string | null; estado: string; paradas: ParadaLlamada[] }

type FilaParada = Omit<ParadaLlamada, 'cliente' | 'centro' | 'telefono' | 'contacto' | 'viene_de' | 'aplazada_a'> & {
  planes: { centros: { id: number; nombre: string | null; telefono: string | null; contacto: string | null; clientes: { nombre: string } | null } | null } | null
}

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as T
}

const COLUMNAS = 'id, salida_id, orden, plan_id, trabajo_id, accion, confirmacion, cita_hora, notas, parada_origen_id, ' +
  'planes(centros(id, nombre, telefono, contacto, clientes(nombre)))'

export async function cargarLlamadas(cliente: SupabaseClient, fecha: string): Promise<SalidaLlamadas[]> {
  const salidas = comprobar(await cliente.from('salidas').select('id, fecha, tecnico_id, estado')
    .eq('fecha', fecha).neq('estado', 'ANULADA').order('id')) as Omit<SalidaLlamadas, 'paradas'>[]
  if (salidas.length === 0) return []
  const filas = comprobar(await cliente.from('paradas').select(COLUMNAS)
    .in('salida_id', salidas.map((s) => s.id)).order('orden')) as unknown as FilaParada[]
  const ids = filas.map((f) => f.id)

  // Enlaces: de dónde viene cada parada aplazada y a dónde se aplazó cada una.
  const origenes = [...new Set(filas.map((f) => f.parada_origen_id).filter((x): x is number => x != null))]
  const [hijas, madres] = await Promise.all([
    ids.length ? cliente.from('paradas').select('id, salida_id, parada_origen_id').in('parada_origen_id', ids).then(comprobar) : [],
    origenes.length ? cliente.from('paradas').select('id, salida_id').in('id', origenes).then(comprobar) : [],
  ]) as [{ id: number; salida_id: number; parada_origen_id: number }[], { id: number; salida_id: number }[]]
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

  const paradas = filas.map((f): ParadaLlamada => {
    const c = f.planes?.centros
    const hija = hijas.find((h) => h.parada_origen_id === f.id)
    const madre = madres.find((m) => m.id === f.parada_origen_id)
    const { planes: _p, ...resto } = f
    return {
      ...resto,
      cliente: c?.clientes?.nombre ?? '', centro: c?.nombre ?? '',
      telefono: corregido(c?.id, 'telefono') ?? c?.telefono ?? null,
      contacto: corregido(c?.id, 'contacto') ?? c?.contacto ?? null,
      viene_de: madre ? fechas.get(madre.salida_id) ?? null : null,
      aplazada_a: hija ? { fecha: fechas.get(hija.salida_id) ?? '', salida_id: hija.salida_id } : null,
    }
  })
  return salidas.map((s) => ({ ...s, paradas: paradas.filter((p) => p.salida_id === s.id).sort((a, b) => a.orden - b.orden) }))
}

/** Confirmada o sin respuesta: solo esa parada. */
export async function marcar(cliente: SupabaseClient, paradaId: number, confirmacion: 'CONFIRMADA' | 'SIN_RESPUESTA' | 'PENDIENTE'): Promise<void> {
  comprobar(await cliente.from('paradas').update({ confirmacion }).eq('id', paradaId).neq('confirmacion', 'APLAZADA'))
}

/**
 * Aplazar una parada a otra fecha. Pasos (repetibles sin duplicar si algo falla a mitad):
 *  1. Salida de destino: la del mismo técnico en esa fecha (preparada o confirmada) o una nueva.
 *  2. Parada nueva enlazada (parada_origen_id = la original), al final de esa salida; si ya existe
 *     una enlazada a la original (reintento), se reutiliza y se deja con la fecha, hora y notas
 *     pedidas ahora (si cambió de día, pasa a la salida de la nueva fecha).
 *  3. La original pasa a APLAZADA. Ninguna otra parada cambia.
 */
export async function aplazar(
  cliente: SupabaseClient,
  original: ParadaLlamada,
  tecnicoId: string | null,
  nueva: { fecha: string; cita_hora: string | null; notas: string | null },
): Promise<{ salida_id: number; parada_id: number }> {
  if (!nueva.fecha) throw new Error('Falta la nueva fecha')

  let consulta = cliente.from('salidas').select('id').eq('fecha', nueva.fecha).in('estado', ['PREPARADA', 'CONFIRMADA'])
  consulta = tecnicoId ? consulta.eq('tecnico_id', tecnicoId) : consulta.is('tecnico_id', null)
  const existentes = comprobar(await consulta.order('id').limit(1)) as { id: number }[]
  let salidaId = existentes[0]?.id
  if (!salidaId) {
    const r = await cliente.from('salidas').insert({ fecha: nueva.fecha, tecnico_id: tecnicoId, estado: 'PREPARADA',
      notas: null }).select('id').single()
    salidaId = (comprobar(r) as { id: number }).id
  }

  const yaEnlazada = comprobar(await cliente.from('paradas').select('id, salida_id').eq('parada_origen_id', original.id).limit(1)) as
    { id: number; salida_id: number }[]
  const cita = { cita_hora: nueva.cita_hora || null, notas: nueva.notas?.trim() || null }
  const alFinal = async () => {
    const ordenes = comprobar(await cliente.from('paradas').select('orden').eq('salida_id', salidaId).order('orden', { ascending: false }).limit(1)) as
      { orden: number }[]
    return (ordenes[0]?.orden ?? 0) + 1
  }
  let paradaId = yaEnlazada[0]?.id
  if (paradaId) {
    // Reintento: la parada enlazada ya existe, pero la fecha, la hora o las notas pueden haber cambiado
    // en el formulario. Se deja con lo que se pide AHORA (lo que se comunica al cliente); si cambia
    // de día, pasa al final de la salida de la nueva fecha.
    const cambios: Record<string, unknown> = { ...cita }
    if (yaEnlazada[0].salida_id !== salidaId) Object.assign(cambios, { salida_id: salidaId, orden: await alFinal() })
    comprobar(await cliente.from('paradas').update(cambios).eq('id', paradaId))
  } else {
    const r = await cliente.from('paradas').insert({
      salida_id: salidaId, plan_id: original.plan_id, trabajo_id: original.trabajo_id, accion: original.accion,
      orden: await alFinal(), ...cita, confirmacion: 'PENDIENTE', parada_origen_id: original.id,
    }).select('id').single()
    paradaId = (comprobar(r) as { id: number }).id
  }

  comprobar(await cliente.from('paradas').update({ confirmacion: 'APLAZADA' }).eq('id', original.id))
  return { salida_id: salidaId, parada_id: paradaId }
}
