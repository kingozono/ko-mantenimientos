// Ficha de consulta de un trabajo (/trabajos/:id), solo lectura. #408 [C-PC]
// Se abre por el identificador exacto del trabajo (el de «T-00009»), no por el plan: dos trabajos del mismo plan
// son dos fichas. Solo se muestra lo que la base ya da; lo que no se puede leer se omite o se dice, nunca se inventa.
// No escribe nada: solo `select`. Sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'
import { eventoDelPlan, ORDEN_SITUACION, TEXTO_CENTRO, type Evento } from './ficha'
import { lineasDondeEstan, resumirEquipos, type EquiposDelTrabajo } from './trabajoEquipos'

export type TrabajoFicha = {
  id: number; plan_id: string | null; tipo: string; estado: 'ABIERTO' | 'CERRADO' | 'ANULADO'; donde_se_hace: 'TALLER' | 'CENTRO'
  tecnico: string | null; abierto_en: string; cerrado_en: string | null; notas: string | null
  cliente: string; centro: string; centro_id: number | null
}

export type FichaTrabajo = {
  trabajo: TrabajoFicha
  /** Cantidades por situación; ausente si no se han podido leer los equipos. */
  equipos?: EquiposDelTrabajo
  /** Cronología; ausente si no se ha podido leer. De más reciente a más antigua. */
  eventos?: Evento[]
  /** Avance y cierre según v_trabajos_progreso (siguiente paso y «Cerrar trabajo»); ausente si no se ha podido leer. */
  progreso?: ProgresoFicha
}

export type ProgresoFicha = {
  alcance_vigente: number | null; pendientes: number | null; completo?: boolean | null; fecha_ultimo_terminado?: string | null
  se_puede_cerrar?: boolean | null; motivo_no_cerrable?: string | null
}

type FilaTrabajo = {
  id: number; plan_id: string | null; tipo: string; estado: TrabajoFicha['estado']; donde_se_hace: TrabajoFicha['donde_se_hace']
  tecnico_id: string | null; abierto_en: string; cerrado_en: string | null; notas: string | null
  planes?: { centro_id?: number | null; centros: { id?: number; nombre: string | null; clientes: { nombre: string | null } | null } | null } | null
}

const CLAVE: Record<string, keyof EquiposDelTrabajo> = {
  EN_CLIENTE: 'enCliente', RECOGIDO: 'recogidos', EN_TALLER: 'enTaller', PARCIAL: 'aMedias', TERMINADO: 'terminados', ENTREGADO: 'entregados', TRASLADADO: 'trasladados',
}

/**
 * Dónde están los equipos, según dónde se hace el trabajo. En un trabajo de taller, «terminado» es «por entregar».
 * En uno del centro del cliente el equipo no se mueve: «terminado» es «mantenido allí», sin entrega pendiente (mismas frases que la ficha del plan).
 */
export function lineasEquiposTrabajo(e: EquiposDelTrabajo, dondeSeHace: 'TALLER' | 'CENTRO'): string[] {
  if (dondeSeHace === 'TALLER') return lineasDondeEstan(e)
  return ORDEN_SITUACION.filter((s) => Number(e[CLAVE[s]]) > 0).map((s) => TEXTO_CENTRO[s](Number(e[CLAVE[s]])))
}

export type AccionFicha = 'recogida' | 'entrega' | 'centro'

/**
 * Qué pantallas de trabajo tiene sentido ofrecer desde la ficha, según el trabajo y quién mira (P2 de #409). Son las
 * reglas que ya aplican esas pantallas; aquí solo se evita enseñar un enlace que acabaría en «Solo para el técnico» o
 * en «este trabajo no se hace en el centro».
 *  · Trabajo de taller: Recogida y Entrega (oficina y administración entran en las dos).
 *  · Mantenimiento en el centro del cliente: Centro, y solo para administración (la oficina no entra en esa pantalla).
 *  · Lo demás (p. ej. reparación en el centro): ninguna.
 */
export function accionesFicha(t: Pick<TrabajoFicha, 'estado' | 'tipo' | 'donde_se_hace'>, rol: string, terminadosEnTaller = 0): AccionFicha[] {
  if (t.estado !== 'ABIERTO') return []
  if (t.donde_se_hace === 'TALLER') return ['recogida', 'entrega']
  // BD-16 (P1-1 del dictamen sobre #554): un trabajo del centro con equipos terminados que siguen en el taller se puede entregar.
  const entrega: AccionFicha[] = terminadosEnTaller > 0 ? ['entrega'] : []
  if (t.tipo === 'MANTENIMIENTO' && rol === 'administracion') return ['centro', ...entrega]
  return entrega
}

/** Texto de «T-00009», «t-9» o «9» → número de trabajo; null si no es un identificador válido (entonces ni se consulta). */
export function idDeRuta(texto: string): number | null {
  const m = /^(?:t-?)?(\d{1,15})$/i.exec(texto.trim())
  const n = m ? Number(m[1]) : NaN
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

/**
 * Lee la ficha. Devuelve null si el trabajo no existe o la base no lo deja ver: es lo mismo para quien consulta,
 * así no se filtra si un identificador existe. Un fallo de red o de la base lanza error (eso sí se dice).
 */
export async function cargarFichaTrabajo(cliente: SupabaseClient, id: number): Promise<FichaTrabajo | null> {
  const r = await cliente.from('trabajos')
    .select('id, plan_id, tipo, estado, donde_se_hace, tecnico_id, abierto_en, cerrado_en, notas, planes(centros(id, nombre, clientes(nombre)))')
    .eq('id', id).maybeSingle()
  if (r.error) throw new Error(r.error.message)
  const f = r.data as unknown as FilaTrabajo | null
  if (!f) return null

  const [tec, eqs, evT, evD, prog] = await Promise.all([
    f.tecnico_id ? cliente.from('usuarios').select('id, nombre').eq('id', f.tecnico_id) : Promise.resolve({ data: [], error: null }),
    // '*' y no la lista: así trae recibido_en (BD-16) si la base ya lo tiene, y no falla si aún no.
    cliente.from('trabajo_equipos').select('*').eq('trabajo_id', id).eq('anulado', false),
    cliente.from('eventos').select('*').eq('tabla', 'trabajos').eq('registro_id', String(id)).order('ocurrido_en', { ascending: false }).limit(200),
    cliente.from('eventos').select('*').eq('datos->>trabajo_id', String(id)).order('ocurrido_en', { ascending: false }).limit(200),
    // '*': las columnas del cierre llegan cuando la base las tenga, sin romper antes (como la lista de Trabajos).
    cliente.from('v_trabajos_progreso').select('*').eq('trabajo_id', id),
  ])
  const nombre = !tec.error && Array.isArray(tec.data) ? (tec.data as { nombre: string }[])[0]?.nombre : undefined
  const centro = f.planes?.centros ?? null
  const trabajo: TrabajoFicha = {
    id: f.id, plan_id: f.plan_id, tipo: f.tipo, estado: f.estado, donde_se_hace: f.donde_se_hace,
    tecnico: f.tecnico_id ? nombre ?? 'Técnico asignado' : null, abierto_en: f.abierto_en, cerrado_en: f.cerrado_en, notas: f.notas,
    cliente: centro?.clientes?.nombre ?? '', centro: centro?.nombre ?? '', centro_id: centro?.id ?? null,
  }
  const ficha: FichaTrabajo = { trabajo }
  if (!eqs.error && Array.isArray(eqs.data)) ficha.equipos = resumirEquipos(eqs.data as { cantidad: number | null; situacion: string; recibido_en?: string | null }[])
  const filaProg = !prog.error && Array.isArray(prog.data) ? (prog.data as (ProgresoFicha & { trabajo_id: number })[]).find((x) => Number(x.trabajo_id) === id) : undefined
  if (filaProg) ficha.progreso = filaProg
  if (!evT.error && !evD.error && Array.isArray(evT.data) && Array.isArray(evD.data)) {
    const porId = new Map<number, Evento>()
    for (const e of [...(evT.data as Evento[]), ...(evD.data as Evento[])]) {
      if (eventoDelPlan(e, f.plan_id ?? '', [id])) porId.set(e.id, e)
    }
    ficha.eventos = [...porId.values()].sort((a, b) => b.ocurrido_en.localeCompare(a.ocurrido_en))
  }
  return ficha
}
