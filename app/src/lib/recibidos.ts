// Equipos recibidos en el taller sin pasar por una salida (#238): cada «Recibir en taller» registrado en el servidor
// (evento `trabajo_recibir`), con su hora, cómo llegó (en persona, mensajería del cliente, agencia u otro), quién lo
// anotó y qué equipo. Solo lectura. [Rediseño App PC] Movimientos.
// Lo que llega con la furgoneta al cerrar una salida NO es un «recibido»: sale en «Recogidos». Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { ORIGENES_ENTRADA_LECTURA, type OrigenEntradaLeido } from './recogida'
import { diaEnEspana } from './recogidos'

export type Recibido = {
  id: number
  trabajo_id: number
  ocurrido_en: string
  registrado_en: string
  autor_nombre: string | null
  autor: string | null
  cantidad: number
  /** null: sin anotar o un valor que esta versión no conoce. */
  origen: OrigenEntradaLeido | null
  notas: string | null
  /** Equipo identificado, si la fila lo es; null si es un bloque sin identificar o no se ha podido leer. */
  equipo: { modelo: string | null; numero_serie: string | null } | null
  trabajo: { tipo: string; estado: 'ABIERTO' | 'CERRADO' | 'ANULADO'; plan_id: string | null; cliente: string; centro: string } | null
}

const PAGINA = 1000
const sumarDiasIso = (dia: string, n: number) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as T
}

export const TEXTO_ORIGEN: Record<OrigenEntradaLeido, string> = Object.fromEntries(ORIGENES_ENTRADA_LECTURA.map((o) => [o.valor, o.texto])) as Record<OrigenEntradaLeido, string>
const esOrigen = (x: unknown): x is OrigenEntradaLeido => typeof x === 'string' && Object.prototype.hasOwnProperty.call(TEXTO_ORIGEN, x)
/** Valor del filtro para las recepciones sin origen conocido. */
export const SIN_ANOTAR = 'SIN_ANOTAR'

type Evento = { id: number; registro_id: string; datos: { trabajo_id?: number; cantidad?: number; origen_entrada?: string; notas?: string | null } | null
  autor: string | null; ocurrido_en: string; registrado_en: string }

/** Recepciones en el taller entre dos días de España (ambos incluidos), de la más reciente a la más antigua. */
export async function leerRecibidos(cliente: SupabaseClient, desde: string, hasta: string): Promise<Recibido[]> {
  const eventos: Evento[] = []
  for (let i = 0; ; i += PAGINA) {
    const lote = comprobar(await cliente.from('eventos').select('id, registro_id, datos, autor, ocurrido_en, registrado_en')
      .eq('tipo', 'trabajo_recibir').gte('ocurrido_en', `${sumarDiasIso(desde, -1)}T00:00:00Z`).lte('ocurrido_en', `${sumarDiasIso(hasta, 1)}T23:59:59.999Z`)
      .order('ocurrido_en', { ascending: false }).order('id', { ascending: false }).range(i, i + PAGINA - 1)) as Evento[]
    eventos.push(...lote)
    if (lote.length < PAGINA) break
  }
  const enRango = eventos.filter((e) => { const d = diaEnEspana(e.ocurrido_en); return d >= desde && d <= hasta })
    .sort((a, b) => (Date.parse(b.ocurrido_en) - Date.parse(a.ocurrido_en)) || (b.id - a.id))
  if (!enRango.length) return []

  const trabajoIds = [...new Set(enRango.map((e) => Number(e.datos?.trabajo_id)).filter((x) => Number.isFinite(x) && x > 0))]
  const filasIds = [...new Set(enRango.map((e) => Number(e.registro_id)).filter(Number.isFinite))]
  const autores = [...new Set(enRango.map((e) => e.autor).filter((a): a is string => !!a))]
  const [trabajos, filas, usuarios] = await Promise.all([
    trabajoIds.length ? cliente.from('trabajos').select('id, tipo, estado, plan_id, centro_id, centros(numero, nombre, poblacion, clientes(codigo_erp, nombre)), planes(centros(numero, nombre, poblacion, clientes(codigo_erp, nombre)))')
      .in('id', trabajoIds).then(comprobar) : Promise.resolve([]),
    filasIds.length ? cliente.from('trabajo_equipos').select('id, equipo_id').in('id', filasIds).then(comprobar) : Promise.resolve([]),
    autores.length ? cliente.from('usuarios').select('id, nombre').in('id', autores).then(comprobar) : Promise.resolve([]),
  ])
  const equipoDeFila = new Map((filas as { id: number; equipo_id: number | null }[]).map((f) => [f.id, f.equipo_id]))
  const equipoIds = [...new Set([...equipoDeFila.values()].filter((x): x is number => x != null))]
  const equipos = equipoIds.length ? comprobar(await cliente.from('equipos').select('id, modelo, numero_serie').in('id', equipoIds)) as
    { id: number; modelo: string | null; numero_serie: string | null }[] : []
  type CentroLeido = { numero: string; nombre: string | null; poblacion: string | null; clientes: { codigo_erp: string; nombre: string } | null }
  type T = { id: number; tipo: string; estado: 'ABIERTO' | 'CERRADO' | 'ANULADO'; plan_id: string | null
    planes: { centros: CentroLeido | null } | null
    /** Centro propio del trabajo (migración 190000): el único que tiene un trabajo sin plan. */
    centros?: CentroLeido | null }
  const porTrabajo = new Map((trabajos as unknown as T[]).map((t) => [t.id, t]))
  const porEquipo = new Map(equipos.map((q) => [q.id, q]))
  const nombres = new Map((usuarios as { id: string; nombre: string }[]).map((u) => [u.id, u.nombre]))

  return enRango.map((e): Recibido => {
    const tid = Number(e.datos?.trabajo_id)
    const t = porTrabajo.get(tid)
    const c = t?.centros ?? t?.planes?.centros
    const eid = equipoDeFila.get(Number(e.registro_id))
    const q = eid != null ? porEquipo.get(eid) : undefined
    return {
      id: e.id, trabajo_id: tid, ocurrido_en: e.ocurrido_en, registrado_en: e.registrado_en,
      autor: e.autor, autor_nombre: e.autor ? nombres.get(e.autor) ?? null : null,
      cantidad: Number(e.datos?.cantidad) > 0 ? Number(e.datos?.cantidad) : 1,
      origen: esOrigen(e.datos?.origen_entrada) ? e.datos!.origen_entrada as OrigenEntradaLeido : null,
      notas: e.datos?.notas || null,
      equipo: q ? { modelo: q.modelo, numero_serie: q.numero_serie } : null,
      trabajo: t ? { tipo: t.tipo, estado: t.estado, plan_id: t.plan_id || null,
        cliente: c?.clientes ? `${c.clientes.codigo_erp} ${c.clientes.nombre}` : '',
        centro: c ? [`centro ${c.numero}`, c.nombre, c.poblacion].filter(Boolean).join(' · ') : '' } : null,
    }
  })
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Filtro por cómo llegó y búsqueda por plan, cliente, centro, modelo, nº de serie, nota o quién lo anotó. */
export function filtrarRecibidos(rs: Recibido[], texto: string, origen: string): Recibido[] {
  const t = sinTildes(texto.trim())
  return rs.filter((r) => (!origen || (origen === SIN_ANOTAR ? r.origen === null : r.origen === origen))
    && (!t || sinTildes([r.trabajo?.plan_id, r.trabajo?.cliente, r.trabajo?.centro, r.autor_nombre, r.notas, r.equipo?.modelo, r.equipo?.numero_serie]
      .filter(Boolean).join(' ')).includes(t)))
}

/** Recuento por origen (equipos) de una lista ya leída; incluye «Lo trae el técnico» aunque sea 0. */
export function recuentoPorOrigen(rs: Recibido[]): Record<OrigenEntradaLeido | typeof SIN_ANOTAR, number> {
  const n = Object.fromEntries([...ORIGENES_ENTRADA_LECTURA.map((o) => o.valor), SIN_ANOTAR].map((k) => [k, 0])) as Record<OrigenEntradaLeido | typeof SIN_ANOTAR, number>
  for (const r of rs) n[r.origen ?? SIN_ANOTAR] += r.cantidad
  return n
}
