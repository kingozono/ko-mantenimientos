// «Mis trabajos» (técnico): sus trabajos abiertos de los tipos que se terminan desde el móvil (INC, DIA, REM, FAB, ALQ, INT), tengan o no
// parada geográfica o equipos en el taller (P1-3 sobre #508). Solo lee; el cierre es la pantalla de siempre (`trabajos/:id/cerrar`). [C-MÓVIL]
import type { SupabaseClient } from '@supabase/supabase-js'
import { seCierraEnMovil, type TrabajoACerrar } from './cerrarTipoNuevo'
import { todas } from './vencimientos'

type Fila = { id: number; tipo: string; estado: string; plan_id: string | null; centro_id: number | null; tecnico_id: string | null }

export async function cargarMisTrabajos(cliente: SupabaseClient, usuarioId: string): Promise<TrabajoACerrar[]> {
  const filas = (await todas<Fila>(cliente, 'trabajos', 'id, tipo, estado, plan_id, centro_id, tecnico_id', 'id'))
    // P1-1 del dictamen del 20/12: también los SIN técnico (la base deja que cualquier técnico los consulte y termine); nunca los de
    // otro técnico. Primero los suyos.
    .filter((t) => t.estado === 'ABIERTO' && (t.tecnico_id === usuarioId || t.tecnico_id == null) && seCierraEnMovil(t.tipo))
    .sort((a, b) => Number(a.tecnico_id == null) - Number(b.tecnico_id == null) || a.id - b.id)
  const centros = [...new Set(filas.map((t) => t.centro_id).filter((x): x is number => x != null))]
  const nombres = new Map<number, { centro: string; cliente: string }>()
  if (centros.length > 0) {
    try {
      const r = await cliente.from('centros').select('id, nombre, clientes(nombre)').in('id', centros)
      for (const c of (r.data ?? []) as unknown as { id: number; nombre: string | null; clientes: { nombre: string | null } | null }[]) {
        nombres.set(c.id, { centro: c.nombre ?? '', cliente: c.clientes?.nombre ?? '' })
      }
    } catch { /* sin nombres: los trabajos se ven igual */ }
  }
  return filas.map((t) => ({ id: Number(t.id), tipo: t.tipo, estado: t.estado, plan_id: t.plan_id, sinTecnico: t.tecnico_id == null,
    cliente: t.centro_id != null ? nombres.get(t.centro_id)?.cliente ?? '' : '', centro: t.centro_id != null ? nombres.get(t.centro_id)?.centro ?? '' : '' }))
}
