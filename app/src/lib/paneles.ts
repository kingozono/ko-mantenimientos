// Paneles (#49 y #36). Solo leen las vistas de la base de datos (#131), que ya calculan todo:
//   · v_panel_oficina      una fila con las cifras clave (cada número respeta lo que el perfil ve)
//   · v_equipos_situacion  una fila por equipo: dónde está, qué le queda a su trabajo y cuándo vence
// Aquí no se recalcula nada: solo se filtra y se dice adónde lleva cada cifra.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { todas } from './vencimientos'

export type Panel = {
  p1: number; p2: number; p3: number; p4: number
  vencidos: number; proximos: number; falta_fecha: number; por_resolver: number; reclaman: number; planes_activos: number
  trabajos_abiertos: number; mantenimientos_abiertos: number; reparaciones_abiertas: number; trabajos_sin_tecnico: number
  equipos_recogidos: number; equipos_en_taller: number; equipos_parciales: number; equipos_por_entregar: number
  avisos_abiertos: number; ficheros_sin_importar: number; pedidos_afectados: number; conflictos_abiertos: number; centros_revisar: number
}

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

/** La fila del panel (o null si la vista no devuelve ninguna). */
export async function leerPanel(cliente: SupabaseClient): Promise<Panel | null> {
  const filas = (comprobar(await cliente.from('v_panel_oficina').select('*').limit(1)) ?? []) as Panel[]
  return filas[0] ?? null
}

/** Planes con un conflicto por decidir (para ir a su ficha desde el panel). */
export async function leerConflictos(cliente: SupabaseClient): Promise<{ plan_id: string; n: number }[]> {
  const filas = (comprobar(await cliente.from('v_conflictos_abiertos').select('plan_id').order('plan_id')) ?? []) as { plan_id: string }[]
  const n = new Map<string, number>()
  for (const f of filas) n.set(f.plan_id, (n.get(f.plan_id) ?? 0) + 1)
  return [...n.entries()].map(([plan_id, k]) => ({ plan_id, n: k }))
}

// ----------------------------------------------------------------------------- situación de los equipos

export type Situacion = 'EN_CLIENTE' | 'RECOGIDO' | 'EN_TALLER' | 'PARCIAL' | 'TERMINADO' | 'ENTREGADO'

export type FilaEquipo = {
  fila_id: number | null
  equipo_id: number | null
  modelo: string | null
  numero_serie: string | null
  cantidad: number
  situacion: Situacion
  situacion_desde: string | null
  dias_en_situacion: number | null
  terminado_en: string | null
  entregado_en: string | null
  trabajos_abiertos: number | null
  trabajo_id: number | null
  /** false: el perfil no puede ver ese trabajo; solo se sabe si el equipo está en el taller o en el cliente. */
  trabajo_visible: boolean
  trabajo_tipo: 'MANTENIMIENTO' | 'REPARACION' | null
  donde_se_hace: 'TALLER' | 'CENTRO' | null
  tecnico_id: string | null
  plan_id: string
  centro_id: number
  cliente_codigo: string
  cliente: string
  centro_numero: string
  centro: string | null
  poblacion: string | null
  zona_codigo: string | null
  alcance_vigente: number | null
  trabajo_terminados: number | null
  trabajo_pendientes: number | null
  trabajo_pendientes_entrega: number | null
  vencimiento: string | null
  dias_vencimiento: number | null
  estado_plan: string | null
  prioridad: string | null
}

export function leerEquipos(cliente: SupabaseClient): Promise<FilaEquipo[]> {
  return todas<FilaEquipo>(cliente, 'v_equipos_situacion', '*', 'plan_id')
}

/** Dónde está, dicho para la oficina. Sin acceso al trabajo, solo «En el taller» o «En el cliente». */
export function textoDonde(f: Pick<FilaEquipo, 'situacion' | 'donde_se_hace' | 'trabajo_visible'>): string {
  if (!f.trabajo_visible) return f.situacion === 'EN_CLIENTE' ? 'En el cliente' : 'En el taller'
  switch (f.situacion) {
    case 'EN_CLIENTE': return 'En el cliente'
    case 'RECOGIDO': return 'Recogido, de camino al taller'
    case 'EN_TALLER': return 'En el taller'
    case 'PARCIAL': return 'En el taller, a medias'
    case 'TERMINADO': return f.donde_se_hace === 'CENTRO' ? 'Mantenido en el centro' : 'Terminado en el taller, por entregar'
    case 'ENTREGADO': return 'Entregado'
  }
}

/** Filtros de la pantalla (van en la dirección, para que el panel pueda llevar a cada cifra). */
export type FiltroEquipos = {
  /** situación o «POR_ENTREGAR» (terminado en el taller) */
  situacion: string
  tipo: string
  sinTecnico: boolean
  conTrabajo: boolean
  texto: string
}
export const POR_ENTREGAR = 'POR_ENTREGAR'

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function filtrarEquipos(filas: FilaEquipo[], f: FiltroEquipos): FilaEquipo[] {
  const t = normalizar(f.texto.trim())
  return filas.filter((x) =>
    (!f.situacion || (f.situacion === POR_ENTREGAR
      ? x.trabajo_visible && x.situacion === 'TERMINADO' && x.donde_se_hace === 'TALLER'
      : x.situacion === f.situacion)) &&
    (!f.tipo || (x.trabajo_visible && x.trabajo_tipo === f.tipo)) &&
    (!f.sinTecnico || (x.trabajo_visible && x.trabajo_id != null && x.tecnico_id == null)) &&
    (!f.conTrabajo || (x.trabajo_visible && x.trabajo_id != null)) &&
    (!t || normalizar(`${x.plan_id} ${x.cliente} ${x.centro ?? ''} ${x.poblacion ?? ''} ${x.modelo ?? ''} ${x.numero_serie ?? ''}`).includes(t)),
  )
}

/** Orden: primero lo que está fuera del cliente (lo que más se pregunta), después por prioridad y plan. */
export function ordenarEquipos(filas: FilaEquipo[]): FilaEquipo[] {
  const peso: Record<Situacion, number> = { RECOGIDO: 0, EN_TALLER: 1, PARCIAL: 2, TERMINADO: 3, EN_CLIENTE: 4, ENTREGADO: 5 }
  const p = (x: FilaEquipo) => (x.prioridad ? Number(x.prioridad.slice(1)) : 9)
  return [...filas].sort((a, b) => peso[a.situacion] - peso[b.situacion] || p(a) - p(b) || a.plan_id.localeCompare(b.plan_id)
    || (a.equipo_id ?? 0) - (b.equipo_id ?? 0))
}
