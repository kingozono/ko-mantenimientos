// Movimientos de equipos por intercambio en la visita y sustitución en incidencia (#177): qué equipo
// entra, cuál sale, qué día y quién lo hizo. Solo LEE eventos (por RLS, la oficina ve todos y el técnico
// los suyos). Si no se pueden leer, la pantalla de Equipos sigue funcionando sin esta información.
// Repositorio público: sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'
import { hoyEnEspana } from './fechas'
import { fechaCorta } from './vencimientos'

export type MovimientoEquipo = {
  tipo: 'intercambio' | 'sustitucion'
  fecha: string                  // dd/mm/aaaa
  entra: number | null           // equipo dejado en el centro
  sale: number | null            // equipo retirado (al almacén) o averiado (a reparación)
  autor: string | null           // id de usuario
}
export type Movimientos = {
  porEquipo: Map<number, MovimientoEquipo[]>
  nombres: Record<number, string>
  autores: Record<string, string>
  /** La lectura de los eventos falló: la pantalla lo dice (no es lo mismo que «sin movimientos»). */
  error?: string
}

type EventoBD = { tipo: string; datos: Record<string, unknown> | null; ocurrido_en: string; autor: string | null }
const entero = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null }

export async function leerMovimientos(cliente: SupabaseClient): Promise<Movimientos> {
  const vacio: Movimientos = { porEquipo: new Map(), nombres: {}, autores: {} }
  try {
    const r = await cliente.from('eventos').select('tipo, datos, ocurrido_en, autor')
      .in('tipo', ['trabajo_equipo_intercambiar', 'trabajo_equipo_sustituir'])
      .order('ocurrido_en', { ascending: false }).limit(500)
    if (r.error) return { ...vacio, error: r.error.message }
    if (!Array.isArray(r.data) || r.data.length === 0) return vacio
    const porEquipo = new Map<number, MovimientoEquipo[]>()
    const ids = new Set<number>()
    const autoresIds = new Set<string>()
    for (const e of r.data as EventoBD[]) {
      const intercambio = e.tipo === 'trabajo_equipo_intercambiar'
      const entra = entero(e.datos?.equipo_dejado_id)
      const sale = entero(intercambio ? e.datos?.retirado_equipo_id : e.datos?.equipo_averiado_id)
      const dia = intercambio && typeof e.datos?.fecha_visita === 'string' ? e.datos.fecha_visita : hoyEnEspana(new Date(e.ocurrido_en))
      const m: MovimientoEquipo = { tipo: intercambio ? 'intercambio' : 'sustitucion', fecha: fechaCorta(dia), entra, sale, autor: e.autor }
      for (const id of [entra, sale]) {
        if (id == null) continue
        ids.add(id)
        porEquipo.set(id, [...(porEquipo.get(id) ?? []), m])
      }
      if (e.autor) autoresIds.add(e.autor)
    }
    const [eq, us] = await Promise.all([
      cliente.from('equipos').select('id, modelo, numero_serie').in('id', [...ids]),
      autoresIds.size ? cliente.from('usuarios').select('id, nombre').in('id', [...autoresIds]) : Promise.resolve({ data: [], error: null }),
    ])
    const nombres = eq.error || !Array.isArray(eq.data) ? {} : Object.fromEntries(
      (eq.data as { id: number; modelo: string | null; numero_serie: string | null }[])
        .map((q) => [q.id, `${q.modelo ?? 'Equipo'}${q.numero_serie ? ` · nº ${q.numero_serie}` : ''}`]))
    const autores = us.error || !Array.isArray(us.data) ? {} : Object.fromEntries(
      (us.data as { id: string; nombre: string }[]).map((u) => [u.id, u.nombre]))
    return { porEquipo, nombres, autores }
  } catch (e) {
    return { ...vacio, error: (e as Error).message }
  }
}

/** Frases de los movimientos de un equipo, del más reciente al más antiguo. */
export function textosMovimiento(equipoId: number, mov: Movimientos): string[] {
  const nombre = (id: number | null) => (id == null ? '—' : mov.nombres[id] ?? `equipo ${id}`)
  return (mov.porEquipo.get(equipoId) ?? []).map((m) => {
    const quien = ` · por ${(m.autor && mov.autores[m.autor]) || 'usuario no identificado'}`
    if (m.entra === equipoId) {
      return m.tipo === 'intercambio'
        ? `Entró en el intercambio del ${m.fecha}: sale ${nombre(m.sale)}, que va al almacén${quien}`
        : `Entró en la sustitución del ${m.fecha}: sale ${nombre(m.sale)}, a reparación${quien}`
    }
    return m.tipo === 'intercambio'
      ? `Retirado en el intercambio del ${m.fecha}, al almacén: entró ${nombre(m.entra)}${quien}`
      : `Retirado por avería el ${m.fecha}, a reparación: entró ${nombre(m.entra)}${quien}`
  })
}
