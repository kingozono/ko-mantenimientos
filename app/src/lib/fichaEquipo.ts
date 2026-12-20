// Ficha del equipo con su historial (Encargo 2, apartado 2.3). Solo LEE: el equipo, sus filas en los trabajos, la situación
// que ya calcula `v_equipos_situacion` y los eventos que las políticas dejan ver (la oficina, todos; el técnico, los suyos).
// De ahí salen las cuentas (mantenimientos, reparaciones, días fuera del cliente), las sustituciones y la línea de tiempo.
// Lo que la base no da con una consulta razonable no se inventa: se dice como hueco. Repositorio público: sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'
import { hoyEnEspana } from './fechas'
import type { FilaEquipo } from './paneles'

const PAGINA = 1000

type Respuesta = { data: unknown; error: { message: string } | null }
type ConsultaPaginable = { range: (desde: number, hasta: number) => PromiseLike<Respuesta> }

/** Lee todas las filas, de 1000 en 1000 (límite de la API): lanza si una página falla. */
export async function todasLasPaginas<T>(consulta: () => ConsultaPaginable): Promise<T[]> {
  const filas: T[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const r = await consulta().range(desde, desde + PAGINA - 1)
    if (r.error) throw new Error(r.error.message)
    const lote = (Array.isArray(r.data) ? r.data : []) as T[]
    filas.push(...lote)
    if (lote.length < PAGINA) return filas
  }
}

export type EquipoFicha = {
  id: number; modelo: string | null; numero_serie: string | null; activo: boolean | null
  creado_en: string | null; alta_desde: string | null
  cliente: string | null; centro: string | null
}

export type TrabajoDelEquipo = {
  fila_id: number; trabajo_id: number; tipo: string | null; estado: string | null; plan_id: string | null
  donde_se_hace: string | null; abierto_en: string | null
  situacion: string; terminado_en: string | null; entregado_en: string | null
}

export type ToneEvento = 'info' | 'ok' | 'aviso' | 'neutra'
export type EventoFicha = {
  clave: string
  /** Instante (ISO) o día (AAAA-MM-DD) en que ocurrió. */
  cuando: string
  titulo: string
  /** Lo que se sabe además: trabajo, cantidad, notas… (sin datos que no lleguen). */
  detalle: string
  trabajo_id: number | null
  /** «Trabajo T-00013 · Mantenimiento»; vacío si el evento no es de un trabajo. */
  trabajo_texto: string
  /** Nombre de quien lo anotó; null si el evento no lo trae o no se ha podido leer. */
  autor: string | null
  tono: ToneEvento
}

export type Sustitucion = { otro_id: number | null; otro: string; dia: string; tipo: 'intercambio' | 'sustitucion'; trabajo_id: number | null }

export type FichaEquipo = {
  equipo: EquipoFicha
  /** La fila de `v_equipos_situacion` de este equipo; null si no sale o no se ha podido leer. */
  situacion: FilaEquipo | null
  trabajos: TrabajoDelEquipo[]
  cuenta: { mantenimientos: number; reparaciones: number; otros: number }
  /** Días fuera del cliente (salidas al taller). `sinFecha`: salidas que no se cuentan porque no consta cuándo salió. */
  fuera: { dias: number; sinFecha: number }
  /** Le sustituyó (entró otro en su lugar) y ha sustituido a (entró él en lugar de otro). */
  sustituciones: { leSustituyo: Sustitucion[]; haSustituidoA: Sustitucion[] }
  eventos: EventoFicha[]
  /** Lecturas parciales que han fallado: la ficha sale igual, pero se dice qué falta. */
  avisos: string[]
}

type Evento = { id: number; tipo: string; tabla: string | null; registro_id: string | null; datos: Record<string, unknown> | null
  autor: string | null; ocurrido_en: string }
type FilaTe = { id: number; trabajo_id: number; situacion: string; terminado_en: string | null; entregado_en: string | null; anulado: boolean | null
  trabajos: { id: number; tipo: string | null; estado: string | null; plan_id: string | null; donde_se_hace: string | null; abierto_en: string | null } | null }
type CentroLeido = { numero: string | null; nombre: string | null; poblacion: string | null; clientes: { codigo_erp: string | null; nombre: string | null } | null }

const COLUMNAS_EVENTO = 'id, tipo, tabla, registro_id, datos, autor, ocurrido_en'
const entero = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null }
const dia = (x: string) => (x.length > 10 ? hoyEnEspana(new Date(x)) : x)
const ms = (d: string) => { const [a, m, dd] = d.split('-').map(Number); return Date.UTC(a, m - 1, dd) }
const diasEntre = (a: string, b: string) => Math.max(0, Math.round((ms(b) - ms(a)) / 86_400_000))
const nombreEquipo = (q: { modelo: string | null; numero_serie: string | null } | undefined, id: number | null) =>
  q ? `${q.modelo ?? 'Equipo'}${q.numero_serie ? ` · nº ${q.numero_serie}` : ''}` : id != null ? `equipo ${id}` : 'otro equipo'

/** ¿La recogida (evento `trabajo_recoger`) incluye esta fila? Sin selección, recogió todo lo que quedaba en el cliente. */
function recogeFila(e: Evento, filaId: number): boolean {
  const sel = e.datos?.seleccion
  if (!Array.isArray(sel)) return true
  return sel.some((x) => entero((x as Record<string, unknown> | null)?.fila ?? x) === filaId)
}

/** Qué pasó, dicho para la oficina. Un tipo que esta versión no conoce se dice tal cual (no se esconde). */
const TITULOS: Record<string, { titulo: string; tono: ToneEvento }> = {
  trabajo_abrir: { titulo: 'Trabajo abierto', tono: 'neutra' },
  trabajo_asignar: { titulo: 'Trabajo asignado', tono: 'neutra' },
  trabajo_recoger: { titulo: 'Recogido en el cliente', tono: 'info' },
  trabajo_recibir: { titulo: 'Entrada en el taller', tono: 'info' },
  trabajo_equipo_situacion: { titulo: 'Cambio de situación', tono: 'info' },
  trabajo_equipo_terminar: { titulo: 'Terminado', tono: 'ok' },
  trabajo_entregar: { titulo: 'Entregado al cliente', tono: 'ok' },
  trabajo_terminar: { titulo: 'Trabajo terminado', tono: 'ok' },
  trabajo_cerrar: { titulo: 'Trabajo cerrado', tono: 'neutra' },
  trabajo_identificar: { titulo: 'Identificado', tono: 'neutra' },
  trabajo_equipo_intercambiar: { titulo: 'Intercambio de equipo', tono: 'aviso' },
  trabajo_equipo_sustituir: { titulo: 'Sustitución por avería', tono: 'aviso' },
  trabajo_alcance: { titulo: 'Cambio de equipos del trabajo', tono: 'neutra' },
}
const textoSituacion: Record<string, string> = {
  EN_CLIENTE: 'en el cliente', RECOGIDO: 'recogido', EN_TALLER: 'en el taller', PARCIAL: 'a medias', TERMINADO: 'terminado', ENTREGADO: 'entregado',
}

/**
 * Lee la ficha de un equipo. Lanza solo si no se puede leer el propio equipo (la pantalla lo dice); el resto, si falla,
 * se anota en `avisos` y la ficha sale con lo demás. `null`: el equipo no existe o este perfil no lo puede ver.
 */
export async function leerFichaEquipo(cliente: SupabaseClient, equipoId: number, nombreTipo: (t: string | null) => string): Promise<FichaEquipo | null> {
  const avisos: string[] = []
  const r = await cliente.from('equipos')
    .select('id, modelo, numero_serie, activo, creado_en, alta_desde, centros(numero, nombre, poblacion, clientes(codigo_erp, nombre))')
    .eq('id', equipoId).maybeSingle()
  if (r.error) throw new Error(r.error.message)
  if (!r.data) return null
  const q = r.data as unknown as { id: number; modelo: string | null; numero_serie: string | null; activo?: boolean | null; creado_en?: string | null
    alta_desde?: string | null; centros?: CentroLeido | null }
  const c = q.centros ?? null

  // Situación (la vista ya la calcula) y filas del equipo en los trabajos, a la vez.
  const [vista, filas] = await Promise.all([
    cliente.from('v_equipos_situacion').select('*').eq('equipo_id', equipoId).limit(1)
      .then((x) => { if (x.error) { avisos.push(`dónde está ahora (${x.error.message})`); return null } return ((x.data ?? []) as FilaEquipo[])[0] ?? null }),
    todasLasPaginas<FilaTe>(() => cliente.from('trabajo_equipos')
      .select('id, trabajo_id, situacion, terminado_en, entregado_en, anulado, trabajos(id, tipo, estado, plan_id, donde_se_hace, abierto_en)')
      .eq('equipo_id', equipoId).order('id'))
      .catch((e: Error) => { avisos.push(`sus trabajos (${e.message})`); return [] as FilaTe[] }),
  ])
  const vigentes = filas.filter((f) => !f.anulado)
  const trabajos: TrabajoDelEquipo[] = vigentes.map((f) => ({
    fila_id: f.id, trabajo_id: f.trabajo_id, tipo: f.trabajos?.tipo ?? null, estado: f.trabajos?.estado ?? null, plan_id: f.trabajos?.plan_id || null,
    donde_se_hace: f.trabajos?.donde_se_hace ?? null, abierto_en: f.trabajos?.abierto_en ?? null,
    situacion: f.situacion, terminado_en: f.terminado_en, entregado_en: f.entregado_en,
  }))
  const filaIds = vigentes.map((f) => String(f.id))
  const trabajoIds = [...new Set(vigentes.map((f) => String(f.trabajo_id)))]

  // Eventos: los de sus filas, los de sus trabajos (recogida, apertura, cierre), sus entregas, los del propio equipo y los
  // intercambios o sustituciones en que entra o sale. Cada lectura que falla se dice; las que funcionan se enseñan.
  const leer = (que: string, f: () => ConsultaPaginable) => todasLasPaginas<Evento>(f).catch((e: Error) => { avisos.push(`${que} (${e.message})`); return [] as Evento[] })
  const base = () => cliente.from('eventos').select(COLUMNAS_EVENTO)
  const id = String(equipoId)
  const lotes = await Promise.all([
    filaIds.length ? leer('el historial de sus trabajos', () => base().eq('tabla', 'trabajo_equipos').in('registro_id', filaIds).order('id')) : Promise.resolve([]),
    trabajoIds.length ? leer('las recogidas', () => base().eq('tabla', 'trabajos').in('registro_id', trabajoIds)
      .in('tipo', ['trabajo_abrir', 'trabajo_recoger', 'trabajo_cerrar']).order('id')) : Promise.resolve([]),
    trabajoIds.length ? leer('las entregas', () => base().eq('tipo', 'trabajo_entregar').in('datos->>trabajo_id', trabajoIds).order('id')) : Promise.resolve([]),
    leer('el historial del equipo', () => base().eq('tabla', 'equipos').eq('registro_id', id).order('id')),
    leer('las sustituciones (entra)', () => base().in('tipo', ['trabajo_equipo_intercambiar', 'trabajo_equipo_sustituir']).eq('datos->>equipo_dejado_id', id).order('id')),
    leer('las sustituciones (sale)', () => base().eq('tipo', 'trabajo_equipo_intercambiar').eq('datos->>retirado_equipo_id', id).order('id')),
    leer('las sustituciones (avería)', () => base().eq('tipo', 'trabajo_equipo_sustituir').eq('datos->>equipo_averiado_id', id).order('id')),
  ])
  const porId = new Map<number, Evento>()
  for (const e of lotes.flat()) porId.set(e.id, e)
  const filaPorId = new Map(vigentes.map((f) => [f.id, f]))
  const filasDe = (trabajo: number) => vigentes.filter((f) => f.trabajo_id === trabajo)
  // Solo los eventos que son de este equipo: una recogida o entrega del trabajo que no incluyó su fila no cuenta.
  const eventos = [...porId.values()].filter((e) => {
    if (e.tipo === 'trabajo_recoger') return filasDe(Number(e.registro_id)).some((f) => recogeFila(e, f.id))
    if (e.tipo === 'trabajo_entregar') {
      const ids = Array.isArray(e.datos?.ids) ? (e.datos!.ids as unknown[]).map(entero) : null
      return !ids || filasDe(Number(e.datos?.trabajo_id)).some((f) => ids.includes(f.id))
    }
    return true
  })

  // Nombres de quien lo anotó y de los otros equipos de las sustituciones (si no se pueden leer, se dice el número).
  const autores = [...new Set(eventos.map((e) => e.autor).filter((a): a is string => !!a))]
  const otros = new Set<number>()
  for (const e of eventos) for (const k of ['equipo_dejado_id', 'retirado_equipo_id', 'equipo_averiado_id']) {
    const o = entero(e.datos?.[k]); if (o != null && o !== equipoId) otros.add(o)
  }
  const [us, eqs] = await Promise.all([
    autores.length ? cliente.from('usuarios').select('id, nombre').in('id', autores) : Promise.resolve({ data: [], error: null }),
    otros.size ? cliente.from('equipos').select('id, modelo, numero_serie').in('id', [...otros]) : Promise.resolve({ data: [], error: null }),
  ])
  const nombres = new Map(((us.error ? [] : us.data ?? []) as { id: string; nombre: string }[]).map((u) => [u.id, u.nombre]))
  const equipos = new Map(((eqs.error ? [] : eqs.data ?? []) as { id: number; modelo: string | null; numero_serie: string | null }[]).map((x) => [x.id, x]))

  // Trabajo de cada evento: en los de filas, el de la fila; en los de trabajos, el propio; si no, el que diga el evento.
  const trabajoDe = (e: Evento): number | null => {
    if (e.tabla === 'trabajo_equipos') { const f = filaPorId.get(Number(e.registro_id)); if (f) return f.trabajo_id }
    if (e.tabla === 'trabajos' && e.tipo !== 'trabajo_entregar') return entero(e.registro_id)
    return entero(e.datos?.trabajo_id)
  }
  const tipoDe = new Map(trabajos.map((t) => [t.trabajo_id, t.tipo]))

  const leSustituyo: Sustitucion[] = []
  const haSustituidoA: Sustitucion[] = []
  const lineas: EventoFicha[] = eventos.map((e) => {
    const t = trabajoDe(e)
    const partes: string[] = []
    const trabajoTexto = t != null ? `Trabajo T-${String(t).padStart(5, '0')}${tipoDe.has(t) ? ` · ${nombreTipo(tipoDe.get(t) ?? null)}` : ''}` : ''
    const conocido = TITULOS[e.tipo]
    let titulo = conocido?.titulo ?? e.tipo
    const cuando = e.tipo === 'trabajo_recoger' && typeof e.datos?.fecha === 'string' ? e.datos.fecha
      : e.tipo === 'trabajo_entregar' && typeof e.datos?.fecha === 'string' ? e.datos.fecha
      : e.tipo === 'trabajo_equipo_terminar' && typeof e.datos?.fecha === 'string' ? e.datos.fecha
      : e.tipo === 'trabajo_equipo_intercambiar' && typeof e.datos?.fecha_visita === 'string' ? e.datos.fecha_visita
      : e.ocurrido_en
    if (e.tipo === 'trabajo_equipo_intercambiar' || e.tipo === 'trabajo_equipo_sustituir') {
      const sust = e.tipo === 'trabajo_equipo_sustituir'
      const entra = entero(e.datos?.equipo_dejado_id)
      const sale = entero(sust ? e.datos?.equipo_averiado_id : e.datos?.retirado_equipo_id)
      if (entra === equipoId) {
        const s = { otro_id: sale, otro: nombreEquipo(sale != null ? equipos.get(sale) : undefined, sale), dia: dia(cuando), tipo: sust ? 'sustitucion' as const : 'intercambio' as const, trabajo_id: t }
        haSustituidoA.push(s)
        titulo = sust ? 'Deja de sustituto' : 'Entra en un intercambio'
        partes.push(`en lugar de ${s.otro}`)
      } else if (sale === equipoId) {
        const s = { otro_id: entra, otro: nombreEquipo(entra != null ? equipos.get(entra) : undefined, entra), dia: dia(cuando), tipo: sust ? 'sustitucion' as const : 'intercambio' as const, trabajo_id: t }
        leSustituyo.push(s)
        titulo = sust ? 'Retirado por avería, a reparación' : 'Retirado en un intercambio, al almacén'
        partes.push(`entra ${s.otro}`)
      }
    }
    if (e.tipo === 'trabajo_recibir') {
      const n = entero(e.datos?.cantidad); if (n && n > 1) partes.push(`${n} equipos`)
      if (typeof e.datos?.notas === 'string' && e.datos.notas) partes.push(e.datos.notas)
    }
    if (e.tipo === 'trabajo_equipo_situacion' && typeof e.datos?.situacion === 'string') partes.push(`pasa a ${textoSituacion[e.datos.situacion] ?? e.datos.situacion}`)
    if (e.tipo === 'trabajo_identificar' && typeof e.datos?.numero_serie === 'string' && e.datos.numero_serie) partes.push(`nº ${e.datos.numero_serie}`)
    return { clave: `e${e.id}`, cuando, titulo, detalle: partes.join(' · '), trabajo_id: t, trabajo_texto: trabajoTexto, autor: e.autor ? nombres.get(e.autor) ?? null : null, tono: conocido?.tono ?? 'neutra' }
  })
  // El alta del equipo (no es un evento: es el propio registro).
  if (q.creado_en) {
    lineas.push({ clave: 'alta', cuando: q.creado_en, titulo: 'Alta del equipo', trabajo_id: null, trabajo_texto: '', autor: null, tono: 'neutra',
      detalle: q.alta_desde === 'MIGRACION' ? 'Importado del histórico' : q.alta_desde === 'MOVIL' ? 'Dado de alta desde el móvil' : 'Dado de alta en la oficina' })
  }
  lineas.sort((a, b) => (Date.parse(b.cuando.length > 10 ? b.cuando : `${b.cuando}T23:59:59Z`) - Date.parse(a.cuando.length > 10 ? a.cuando : `${a.cuando}T23:59:59Z`)) || b.clave.localeCompare(a.clave))

  // Mantenimientos y reparaciones: trabajos (no anulados) en los que ha estado este equipo.
  const cuenta = { mantenimientos: 0, reparaciones: 0, otros: 0 }
  for (const t of new Map(trabajos.map((x) => [x.trabajo_id, x])).values()) {
    if (t.estado === 'ANULADO') continue
    if (t.tipo === 'MANTENIMIENTO') cuenta.mantenimientos++
    else if (t.tipo === 'REPARACION') cuenta.reparaciones++
    else cuenta.otros++
  }

  // Días fuera del cliente: de la recogida (o, si no hubo, de la entrada en el taller) a la entrega, o a hoy si sigue fuera.
  const hoy = hoyEnEspana()
  const fuera = { dias: 0, sinFecha: 0 }
  for (const f of vigentes) {
    if (f.situacion === 'EN_CLIENTE') continue
    if (f.trabajos?.donde_se_hace === 'CENTRO') continue
    const salidas = eventos.filter((e) => (e.tipo === 'trabajo_recoger' && Number(e.registro_id) === f.trabajo_id && recogeFila(e, f.id))
      || (e.tipo === 'trabajo_recibir' && Number(e.registro_id) === f.id))
      .map((e) => dia(e.tipo === 'trabajo_recoger' && typeof e.datos?.fecha === 'string' ? e.datos.fecha : e.ocurrido_en)).sort()
    const fin = f.situacion === 'ENTREGADO' ? f.entregado_en : hoy
    if (!salidas.length || !fin) { fuera.sinFecha++; continue }
    fuera.dias += diasEntre(salidas[0], fin)
  }

  return {
    equipo: { id: q.id, modelo: q.modelo, numero_serie: q.numero_serie, activo: q.activo ?? null, creado_en: q.creado_en ?? null, alta_desde: q.alta_desde ?? null,
      cliente: c?.clientes ? [c.clientes.codigo_erp, c.clientes.nombre].filter(Boolean).join(' ') : null,
      centro: c ? [c.numero ? `centro ${c.numero}` : null, c.nombre, c.poblacion].filter(Boolean).join(' · ') : null },
    situacion: vista, trabajos, cuenta, fuera, sustituciones: { leSustituyo, haSustituidoA }, eventos: lineas, avisos,
  }
}
