// Móvil · Equipos (petición de administración del 23/12/2026): resumen del plan que el técnico despliega en la propia lista,
// sin ir a las pantallas de la oficina. Solo LEE, con la sesión del técnico: lo que los permisos por fila (RLS) no dejan leer
// no sale, y no es un error. Vencimiento, días, estado y último servicio salen de `v_vencimientos` (no se recalcula nada);
// los datos del centro, de `planes → centros` con las correcciones vigentes (lo mismo que usa la Ruta del día); los equipos
// del plan y su trabajo abierto, de `leerDetallePlanes` (ficha del centro). Repositorio público: sin datos. [C-MÓVIL]
import type { SupabaseClient } from '@supabase/supabase-js'
import { leerDetallePlanes, textoEquiposPlan, type TrabajoAbiertoPlan, type VencPlan } from './planesCentro'
import { lineaDireccion } from './ruta'
import { leerTiposServicio, textoTipoServicio } from './tiposServicio'

export type ResumenPlan = {
  planId: string
  /** null = no se ha podido leer el plan (permisos o red): no salen tipo de SAT, periodicidad del plan ni datos del centro. */
  tipoSat: string | null
  periodicidadMeses: number | null
  vencimiento: VencPlan | null
  centro: { nombre: string | null; direccion: string | null; telefono: string | null; telefono_movil: string | null; contacto: string | null } | null
  equipos: string | null
  trabajos: TrabajoAbiertoPlan[] | null
}

type CentroLeido = {
  id: number | null; nombre: string | null; direccion: string | null; codigo_postal: string | null; poblacion: string | null
  provincia: string | null; telefono: string | null; telefono_movil: string | null; contacto: string | null
}
type PlanLeido = {
  id: string; modalidad_sat?: string | null; periodicidad_meses: number | null; nivel_detalle: string | null
  cantidad_prevista: number | null; centros: CentroLeido | CentroLeido[] | null
}

const sinRed = () => ({ data: null, error: { message: 'sin red' } })

export async function leerResumenPlan(cliente: SupabaseClient, planId: string): Promise<ResumenPlan> {
  const [p, detalle, tipos] = await Promise.all([
    cliente.from('planes')
      .select('id, modalidad_sat, periodicidad_meses, nivel_detalle, cantidad_prevista, centros(id, nombre, direccion, codigo_postal, poblacion, provincia, telefono, telefono_movil, contacto)')
      .eq('id', planId).maybeSingle().then((r) => r, sinRed),
    leerDetallePlanes(cliente, [planId]).catch(() => ({ venc: null, equipos: null, trabajos: null })),
    leerTiposServicio(cliente),
  ])
  const plan = !p.error && p.data ? p.data as unknown as PlanLeido : null
  const c = plan ? (Array.isArray(plan.centros) ? plan.centros[0] : plan.centros) ?? null : null

  // Correcciones vigentes de la dirección y el teléfono (como en la Ruta del día). Si no se pueden leer, valen los de la ficha.
  let correcciones: { campo: string; valor: string }[] = []
  if (c?.id != null) {
    const r = await cliente.from('correcciones_centro').select('centro_id, campo, valor').eq('centro_id', c.id).eq('estado', 'VIGENTE')
      .then((x) => x, sinRed)
    if (!r.error && Array.isArray(r.data)) correcciones = r.data as { campo: string; valor: string }[]
  }
  const valor = (campo: keyof CentroLeido) => {
    const v = correcciones.find((x) => x.campo === campo)?.valor ?? (c ? c[campo] : null)
    return v == null || v === '' ? null : String(v)
  }
  const direccion = c ? lineaDireccion({ direccion: valor('direccion'), codigo_postal: valor('codigo_postal'), poblacion: valor('poblacion'), provincia: valor('provincia') }) : ''

  const venc = detalle.venc?.get(planId) ?? null
  const vigentes = detalle.equipos ? detalle.equipos.get(planId) ?? 0 : null
  return {
    planId,
    tipoSat: plan ? textoTipoServicio(tipos, plan.modalidad_sat) : null,
    periodicidadMeses: venc?.periodicidad_aplicada ?? plan?.periodicidad_meses ?? null,
    vencimiento: venc,
    centro: c ? { nombre: valor('nombre'), direccion: direccion || null, telefono: valor('telefono'), telefono_movil: valor('telefono_movil'), contacto: valor('contacto') } : null,
    // Con el plan leído, la cantidad dice de dónde sale (identificados o por cantidad); sin él, solo los vigentes que se ven.
    equipos: plan ? textoEquiposPlan(plan.nivel_detalle, plan.cantidad_prevista, vigentes)
      : vigentes != null && vigentes > 0 ? `${vigentes} ${vigentes === 1 ? 'equipo' : 'equipos'} en el plan` : null,
    trabajos: detalle.trabajos ? detalle.trabajos.get(planId) ?? [] : null,
  }
}

/** «2026-12-20» → «20/12/2026». */
export const fechaCorta = (iso: string | null | undefined): string | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null
}

/** «Cada mes», «Cada 6 meses». */
export const textoPeriodicidad = (meses: number | null | undefined): string | null =>
  meses == null || !(Number(meses) > 0) ? null : Number(meses) === 1 ? 'Cada mes' : `Cada ${Number(meses)} meses`

/** Vencimiento con los días que da la vista: «20/12/2026 · quedan 19 días», «… · vence hoy», «… · vencido hace 3 días».
 *  Sin fecha (FALTA FECHA, baja…), el estado de la vista. */
export function textoVencimiento(v: VencPlan | null): { texto: string; vencido: boolean } | null {
  if (!v) return null
  const fecha = fechaCorta(v.vencimiento)
  if (!fecha) return v.estado ? { texto: v.estado, vencido: false } : null
  const d = v.dias
  if (d == null) return { texto: fecha, vencido: false }
  const n = Math.abs(d)
  const dias = `${n} ${n === 1 ? 'día' : 'días'}`
  if (d < 0) return { texto: `${fecha} · vencido hace ${dias}`, vencido: true }
  return { texto: `${fecha} · ${d === 0 ? 'vence hoy' : `${n === 1 ? 'queda' : 'quedan'} ${dias}`}`, vencido: false }
}
