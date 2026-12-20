// Historial de recogidas (#324): cada recogida registrada en el servidor (evento `trabajo_recoger`), con su hora
// real, quién la registró y qué se recogió. Solo lectura. Los permisos de fila deciden qué ve cada perfil (el
// técnico, solo sus eventos). No se deduce nada de la situación actual: la hora es la del evento y el detalle,
// el que guardó el evento (desde la migración 20261211150000; los anteriores dicen que no tienen detalle).
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'

export type EquipoRecogido = { fila: number; equipo_id: number | null; cantidad: number }

export type Recogida = {
  id: number
  trabajo_id: number
  /** Hora en que se hizo en el móvil (o en la oficina). */
  ocurrido_en: string
  /** Hora en que llegó al servidor (distinta si se hizo sin cobertura). */
  registrado_en: string
  autor: string | null
  autor_nombre: string | null
  filas: number
  /**
   * null: evento anterior al detalle (#324). `situacion` es la de ahora de esa fila, solo si sigue entera (misma
   * cantidad y sin anular); si se dividió después (parte recibida en taller, parte identificada), es REPARTIDO:
   * no se atribuye la situación de una parte a todo lo recogido.
   */
  equipos: (EquipoRecogido & { modelo: string | null; numero_serie: string | null; situacion: string | null })[] | null
  trabajo: {
    tipo: string
    estado: 'ABIERTO' | 'CERRADO' | 'ANULADO'
    plan_id: string | null   // null: trabajo sin plan (#403)
    cliente: string
    centro: string
  } | null
}

const ZONA = 'Europe/Madrid'
/** La fila recogida se dividió después: sus partes están en situaciones distintas (ver «Equipos»). */
export const REPARTIDO = 'REPARTIDO'
const PAGINA = 1000

/** Día (AAAA-MM-DD) en España de un instante. */
export const diaEnEspana = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date(iso))
/** Hora (HH:MM) en España de un instante. */
export const horaEnEspana = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))

const sumarDiasIso = (dia: string, n: number) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as T
}

type Evento = { id: number; registro_id: string; datos: { filas?: number; equipos?: EquipoRecogido[] } | null; autor: string | null; ocurrido_en: string; registrado_en: string }

/** Recogidas hechas entre dos días de España (ambos incluidos), de la más reciente a la más antigua. */
export async function leerRecogidos(cliente: SupabaseClient, desde: string, hasta: string): Promise<Recogida[]> {
  // Margen de un día por cada lado en UTC; el corte exacto se hace con el día en España.
  const eventos: Evento[] = []
  for (let i = 0; ; i += PAGINA) {
    const lote = comprobar(await cliente.from('eventos').select('id, registro_id, datos, autor, ocurrido_en, registrado_en')
      .eq('tipo', 'trabajo_recoger').gte('ocurrido_en', `${sumarDiasIso(desde, -1)}T00:00:00Z`).lte('ocurrido_en', `${sumarDiasIso(hasta, 1)}T23:59:59.999Z`)
      .order('ocurrido_en', { ascending: false }).order('id', { ascending: false }).range(i, i + PAGINA - 1)) as Evento[]
    eventos.push(...lote)
    if (lote.length < PAGINA) break
  }
  const enRango = eventos.filter((e) => { const d = diaEnEspana(e.ocurrido_en); return d >= desde && d <= hasta })
    .sort((a, b) => (Date.parse(b.ocurrido_en) - Date.parse(a.ocurrido_en)) || (b.id - a.id))
  if (!enRango.length) return []

  const trabajoIds = [...new Set(enRango.map((e) => Number(e.registro_id)).filter(Number.isFinite))]
  const autores = [...new Set(enRango.map((e) => e.autor).filter((a): a is string => !!a))]
  const filasIds = [...new Set(enRango.flatMap((e) => e.datos?.equipos?.map((q) => q.fila) ?? []))]
  const equipoIds = [...new Set(enRango.flatMap((e) => e.datos?.equipos?.map((q) => q.equipo_id) ?? []).filter((x): x is number => x != null))]

  const [trabajos, usuarios, filas, equipos] = await Promise.all([
    cliente.from('trabajos').select('id, tipo, estado, plan_id, centro_id, centros(numero, nombre, poblacion, clientes(codigo_erp, nombre)), planes(centros(numero, nombre, poblacion, clientes(codigo_erp, nombre)))').in('id', trabajoIds).then(comprobar),
    autores.length ? cliente.from('usuarios').select('id, nombre').in('id', autores).then(comprobar) : Promise.resolve([]),
    filasIds.length ? cliente.from('trabajo_equipos').select('id, situacion, cantidad, anulado').in('id', filasIds).then(comprobar) : Promise.resolve([]),
    equipoIds.length ? cliente.from('equipos').select('id, modelo, numero_serie').in('id', equipoIds).then(comprobar) : Promise.resolve([]),
  ])
  type CentroLeido = { numero: string; nombre: string | null; poblacion: string | null; clientes: { codigo_erp: string; nombre: string } | null }
  type T = { id: number; tipo: string; estado: 'ABIERTO' | 'CERRADO' | 'ANULADO'; plan_id: string | null
    planes: { centros: CentroLeido | null } | null
    /** Centro propio del trabajo (migración 190000): el único que tiene un trabajo sin plan. */
    centros?: CentroLeido | null }
  const porTrabajo = new Map((trabajos as unknown as T[]).map((t) => [t.id, t]))
  const nombres = new Map((usuarios as { id: string; nombre: string }[]).map((u) => [u.id, u.nombre]))
  const filaAhora = new Map((filas as { id: number; situacion: string; cantidad: number; anulado: boolean }[]).map((f) => [f.id, f]))
  const situacionAhora = (q: EquipoRecogido): string | null => {
    const f = filaAhora.get(q.fila)
    if (!f || f.anulado) return null
    return f.cantidad === q.cantidad ? f.situacion : REPARTIDO
  }
  const porEquipo = new Map((equipos as { id: number; modelo: string | null; numero_serie: string | null }[]).map((q) => [q.id, q]))

  return enRango.map((e): Recogida => {
    const t = porTrabajo.get(Number(e.registro_id))
    const c = t?.centros ?? t?.planes?.centros
    return {
      id: e.id, trabajo_id: Number(e.registro_id), ocurrido_en: e.ocurrido_en, registrado_en: e.registrado_en,
      autor: e.autor, autor_nombre: e.autor ? nombres.get(e.autor) ?? null : null,
      filas: e.datos?.filas ?? 0,
      equipos: Array.isArray(e.datos?.equipos)
        ? e.datos!.equipos!.map((q) => ({ ...q, modelo: q.equipo_id != null ? porEquipo.get(q.equipo_id)?.modelo ?? null : null,
          numero_serie: q.equipo_id != null ? porEquipo.get(q.equipo_id)?.numero_serie ?? null : null, situacion: situacionAhora(q) }))
        : null,
      trabajo: t ? {
        tipo: t.tipo, estado: t.estado, plan_id: t.plan_id,
        cliente: c?.clientes ? `${c.clientes.codigo_erp} ${c.clientes.nombre}` : '',
        centro: c ? [`centro ${c.numero}`, c.nombre, c.poblacion].filter(Boolean).join(' · ') : '',
      } : null,
    }
  })
}

/** Equipos de una recogida (los bloques cuentan por su cantidad); null si el evento no guardó el detalle. */
export const totalRecogido = (r: Recogida) => (r.equipos ? r.equipos.reduce((n, q) => n + q.cantidad, 0) : null)

/** La hora de llegada al servidor se dice aparte si difiere más de 2 minutos (se hizo sin cobertura). */
export const llegoMasTarde = (r: Recogida) => new Date(r.registrado_en).getTime() - new Date(r.ocurrido_en).getTime() > 2 * 60_000

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Búsqueda por plan, cliente, centro, población, modelo, nº de serie o técnico. */
export function filtrarRecogidos(rs: Recogida[], texto: string): Recogida[] {
  const t = sinTildes(texto.trim())
  if (!t) return rs
  return rs.filter((r) => sinTildes([r.trabajo?.plan_id, r.trabajo?.cliente, r.trabajo?.centro, r.autor_nombre,
    ...(r.equipos ?? []).flatMap((q) => [q.modelo, q.numero_serie])].filter(Boolean).join(' ')).includes(t))
}
