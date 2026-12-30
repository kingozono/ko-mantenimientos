// Móvil V1.2 · 1C (diseño validado por administración el 23/12/2026): «Equipos» del técnico en el móvil. Solo lógica pura sobre
// las filas que ya lee la pantalla (`v_equipos_situacion` + marca de custodia BD-16): cifras, filtro, búsqueda, agrupación por
// trabajo y la acción de cada equipo. No lee ni escribe nada en la base y no cambia ninguna regla: usa las que ya existen
// (situación de trabajo_equipos, custodia por `recibido_en` vía `terminadoEnTaller`, sin identificar = fila sin equipo). [C-MÓVIL]
import { codigoTrabajo } from './trabajoCodigo'
import { codigoDeTipo, nombreTipo, type CatalogoNombres } from './tiposTrabajo'
import { tipoPorCodigo } from './nuevoTrabajo'
import { pegatinaBuscada, serieCompacta } from './pegatina'
import { TEXTO_SIN_PLAN } from './vencimientos'
import { ordenarEquipos, terminadoEnTaller, type FilaEquipo } from './paneles'

/** Las cuatro cifras de la pantalla. No se suman: «Sin identificar» puede solaparse con las otras tres. */
export type Cifra = 'por_recibir' | 'por_terminar' | 'por_entregar' | 'sin_identificar'
export const CIFRAS: Cifra[] = ['por_recibir', 'por_terminar', 'por_entregar', 'sin_identificar']

/** Equipo de un trabajo que este perfil ve (si no, no se sabe en qué está ni se puede hacer nada con él). */
const conTrabajo = (f: FilaEquipo) => f.trabajo_visible && f.trabajo_id != null

/** Terminado en un trabajo del centro y sin custodia en el taller: se mantuvo allí, no hay nada que entregar. */
export const mantenidoEnCentro = (f: FilaEquipo) => f.situacion === 'TERMINADO' && !terminadoEnTaller(f)

/** ¿Cuenta este equipo (o bloque) en la cifra? Las reglas son las de la app, no nuevas:
 *  · Por recibir: recogido en el cliente, aún sin entrada en el taller (situación RECOGIDO).
 *  · Por terminar: en el taller o a medias (EN_TALLER, PARCIAL).
 *  · Por entregar: terminado y bajo nuestra custodia (trabajo de taller, o del centro con `recibido_en`). Lo mantenido en el
 *    centro NO cuenta.
 *  · Sin identificar: bloque sin equipo (equipo_id vacío) de un trabajo abierto que aún no se ha entregado ni mantenido en el centro. */
export function enCifra(f: FilaEquipo, c: Cifra): boolean {
  if (!conTrabajo(f)) return false
  switch (c) {
    case 'por_recibir': return f.situacion === 'RECOGIDO'
    case 'por_terminar': return f.situacion === 'EN_TALLER' || f.situacion === 'PARCIAL'
    case 'por_entregar': return terminadoEnTaller(f)
    case 'sin_identificar': return f.equipo_id == null && f.situacion !== 'ENTREGADO' && !mantenidoEnCentro(f)
  }
}

/** Cifras por unidad (un bloque sin identificar de 3 cuenta 3). */
export function contarCifras(filas: FilaEquipo[]): Record<Cifra, number> {
  const n: Record<Cifra, number> = { por_recibir: 0, por_terminar: 0, por_entregar: 0, sin_identificar: 0 }
  for (const f of filas) for (const c of CIFRAS) if (enCifra(f, c)) n[c] += f.cantidad
  return n
}

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** «T-00281», «t281», «T 281» → 281. Solo con la T delante (unas cifras sueltas pueden ser parte de una serie). */
export function trabajoBuscado(texto: string): number | null {
  const m = /^t[\s-]*0*(\d{1,7})$/i.exec(texto.trim())
  return m ? Number(m[1]) : null
}

/** Búsqueda única: cliente, centro, población, modelo, número de serie, pegatina KO, plan o T-nnnnn. */
export function coincideBusqueda(f: FilaEquipo, texto: string): boolean {
  const t = normalizar(texto.trim())
  if (!t) return true
  const pegatina = pegatinaBuscada(texto)
  if (pegatina) return f.numero_serie === pegatina
  const trabajo = trabajoBuscado(texto)
  if (trabajo != null) return conTrabajo(f) && f.trabajo_id === trabajo
  const codigo = conTrabajo(f) ? codigoTrabajo(Number(f.trabajo_id)) : ''
  if (normalizar(`${f.cliente ?? ''} ${f.centro ?? ''} ${f.poblacion ?? ''} ${f.modelo ?? ''} ${f.numero_serie ?? ''} ${f.plan_id ?? ''} ${codigo}`).includes(t)) return true
  const compacta = serieCompacta(texto.trim())
  return compacta.length >= 3 && serieCompacta(f.numero_serie).includes(compacta)
}

/** Lo que se ve sin buscar ni filtrar: lo pendiente de los trabajos que ve el técnico (sin lo entregado ni lo mantenido en el
 *  centro). Buscando, todo lo que coincide (también lo entregado, lo que no tiene trabajo abierto y lo de trabajos que no ve):
 *  es el «historial» de la búsqueda. Con una cifra elegida, los trabajos que tienen algo de esa cifra, enteros. */
export function filtrarMovil(filas: FilaEquipo[], cifra: Cifra | null, texto: string): FilaEquipo[] {
  const pendiente = (f: FilaEquipo) => conTrabajo(f) && f.situacion !== 'ENTREGADO' && !mantenidoEnCentro(f)
  // 30/12 (administración): una cifra elige los trabajos, y de cada uno se ven todos sus equipos pendientes, no solo los de la cifra.
  const deLaCifra = cifra ? new Set(filas.filter((f) => enCifra(f, cifra)).map((f) => f.trabajo_id)) : null
  const lista = texto.trim() ? filas.filter((f) => coincideBusqueda(f, texto))
    : filas.filter((f) => pendiente(f) && (!deLaCifra || deLaCifra.has(f.trabajo_id)))
  return ordenarEquipos(lista)
}

/** Un grupo de la lista: un trabajo (o, buscando, los equipos sin trabajo a la vista). */
export type GrupoTrabajo = {
  clave: string
  trabajoId: number | null
  /** Lo que va delante: el cliente; en un trabajo interno, «Trabajo interno» (sin inventar cliente). */
  titulo: string
  centros: string[]
  /** «T-00281 · Reparación»; null si no hay trabajo a la vista. */
  trabajo: string | null
  /** Planes del trabajo, «Sin plan de mantenimiento» o, si el trabajo no se ve, null. */
  plan: string | null
  /** Los ID de plan que se pueden desplegar (resumen del plan). Vacío si no hay plan a la vista. */
  planes: string[]
  /** Cliente de los equipos (o null): va debajo del centro en la cabecera. */
  cliente: string | null
  unidades: number
  filas: FilaEquipo[]
}

/** Tipo sin cliente ni centro obligatorio (fabricación, trabajo interno…): lo dice el catálogo, no una lista escrita aquí. */
const esInterno = (tipo: string | null) => tipoPorCodigo(codigoDeTipo(tipo))?.centro_regla === 'NO_REQUERIDO'

const unicos = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))]

/** Agrupa por trabajo sin cambiar el orden (el grupo sale donde sale su primer equipo). Sin trabajo a la vista: por cliente y centro. */
export function agruparPorTrabajo(filas: FilaEquipo[], catalogo?: CatalogoNombres): GrupoTrabajo[] {
  const grupos = new Map<string, FilaEquipo[]>()
  for (const f of filas) {
    const clave = conTrabajo(f) ? `t${f.trabajo_id}` : `${f.trabajo_visible ? 's' : 'n'}:${f.cliente ?? ''}:${f.centro ?? ''}`
    const g = grupos.get(clave)
    if (g) g.push(f); else grupos.set(clave, [f])
  }
  return [...grupos].map(([clave, fs]) => {
    const f = fs[0]
    const visible = conTrabajo(f)
    const clientes = unicos(fs.map((x) => x.cliente))
    const titulo = clientes[0] ?? (visible && esInterno(f.trabajo_tipo) ? 'Trabajo interno' : 'Cliente no indicado')
    const planes = unicos(fs.map((x) => x.plan_id))
    return {
      clave,
      trabajoId: visible ? Number(f.trabajo_id) : null,
      titulo,
      centros: unicos(fs.map((x) => x.centro)),
      trabajo: visible ? `${codigoTrabajo(Number(f.trabajo_id))} · ${nombreTipo(f.trabajo_tipo, catalogo)}` : null,
      plan: visible ? (planes.length ? planes.join(' · ') : TEXTO_SIN_PLAN) : f.trabajo_visible ? (planes.join(' · ') || null) : null,
      planes: visible || f.trabajo_visible ? planes : [],
      cliente: clientes[0] ?? null,
      unidades: fs.reduce((n, x) => n + x.cantidad, 0),
      filas: fs,
    }
  })
}

/** Cabecera del grupo (petición del 23/12): primero el centro y debajo el cliente. Con varios centros, los dos nombres o «N centros».
 *  Sin centro (trabajo interno o fila sin centro), delante lo que había (cliente o «Trabajo interno») y nada debajo. */
export function cabeceraGrupo(g: GrupoTrabajo): { principal: string; secundario: string | null } {
  if (g.centros.length === 0) return { principal: g.titulo, secundario: null }
  const principal = g.centros.length > 2 ? `${g.centros.length} centros` : g.centros.join(' · ')
  return { principal, secundario: g.cliente ?? (g.titulo !== principal ? g.titulo : null) }
}

/** Un modelo dentro de un grupo: el modelo una vez y debajo sus equipos (una fila por número de serie) y, si los hay, el bloque
 *  «Sin identificar». `modelo` null = filas sin modelo (bloques sin identificar sin modelo): van al final. */
export type GrupoModelo = { clave: string; modelo: string | null; unidades: number; identificados: FilaEquipo[]; sinIdentificar: FilaEquipo[] }

/** Agrupa por modelo sin cambiar el orden (el modelo sale donde sale su primer equipo); lo que no tiene modelo, al final. */
export function agruparPorModelo(filas: FilaEquipo[]): GrupoModelo[] {
  const m = new Map<string, GrupoModelo>()
  for (const f of filas) {
    const modelo = f.modelo?.trim() || null
    const clave = modelo ? `m:${normalizar(modelo)}` : 'sin-modelo'
    const g = m.get(clave) ?? { clave, modelo, unidades: 0, identificados: [], sinIdentificar: [] }
    g.unidades += f.cantidad
    if (f.equipo_id != null) g.identificados.push(f); else g.sinIdentificar.push(f)
    m.set(clave, g)
  }
  const lista = [...m.values()]
  return [...lista.filter((g) => g.modelo), ...lista.filter((g) => !g.modelo)]
}

/** La acción de un equipo: UNA, a la pantalla que ya existe para ese momento (no se rehace nada aquí). */
export type AccionEquipo = { texto: string; a: string }

/** Identificar (si se está mirando «Sin identificar»), dar entrada, seguir en el taller, preparar la entrega o abrir el trabajo.
 *  Sin trabajo a la vista no hay acción: la ficha del equipo es hoy de la oficina. */
export function accionEquipo(f: FilaEquipo, cifra: Cifra | null): AccionEquipo | null {
  if (!conTrabajo(f)) return null
  const t = Number(f.trabajo_id)
  if (cifra === 'sin_identificar' && f.equipo_id == null) return { texto: 'Identificar', a: `/trabajos/${t}/recogida` }
  switch (f.situacion) {
    case 'RECOGIDO': return { texto: 'Dar entrada en el taller', a: `/trabajos/${t}/recogida` }
    case 'EN_TALLER':
    case 'PARCIAL': return { texto: 'Seguir en el taller', a: `/taller?trabajo=${t}` }
    case 'TERMINADO':
      return terminadoEnTaller(f) ? { texto: 'Preparar entrega', a: `/trabajos/${t}/entrega` }
        // Mantenido en el centro: el resultado del trabajo se registra en la entrega (como hasta ahora).
        : { texto: 'Abrir el trabajo', a: `/trabajos/${t}/entrega` }
    case 'ENTREGADO': return { texto: 'Abrir el trabajo', a: `/trabajos/${t}/entrega` }
    // 2A (#585): la fila de origen de un traslado (el equipo pasó a otro trabajo sin entregarse aquí). Se abre el trabajo.
    case 'TRASLADADO': return { texto: 'Abrir el trabajo', a: `/trabajos/${t}/entrega` }
    case 'EN_CLIENTE':
      if (f.donde_se_hace === 'CENTRO' && f.trabajo_tipo === 'MANTENIMIENTO') return { texto: 'Mantenimiento en el centro', a: `/trabajos/${t}/centro` }
      if (f.equipo_id == null) return { texto: 'Identificar', a: `/trabajos/${t}/recogida` }
      return { texto: f.donde_se_hace === 'TALLER' ? 'Recoger' : 'Abrir el trabajo', a: `/trabajos/${t}/recogida` }
  }
}

/** Lo que se puede hacer con un trabajo de la lista (30/12): cada acción una vez, no repetida en cada equipo. Primero lo que hay que hacer
 *  antes. «Dar entrada» no va aquí: es un botón que la anota (`porEntrar`). */
export function accionesGrupo(filas: FilaEquipo[], cifra: Cifra | null): { porEntrar: number; acciones: AccionEquipo[] } {
  const acciones = new Map<string, AccionEquipo>()
  const recogidos = filas.filter((f) => conTrabajo(f) && f.situacion === 'RECOGIDO')
  for (const f of filas) {
    const a = accionEquipo(f, cifra)
    if (a && a.texto !== 'Dar entrada en el taller') acciones.set(a.texto, a)
  }
  const orden = ['Preparar entrega', 'Seguir en el taller']
  const puesto = (a: AccionEquipo) => { const i = orden.indexOf(a.texto); return i < 0 ? orden.length : i }
  return { porEntrar: recogidos.reduce((n, f) => n + f.cantidad, 0), acciones: [...acciones.values()].sort((a, b) => puesto(a) - puesto(b)) }
}

/** Valor de la cifra en la dirección (?cifra=…); cualquier otra cosa, ninguna. */
export const cifraDe = (v: string | null): Cifra | null => (CIFRAS as string[]).includes(v ?? '') ? v as Cifra : null
