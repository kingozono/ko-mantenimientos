// Equipos (#36): dónde está cada equipo, sin llamar al taller. Solo lee `v_equipos_situacion` (#131). Si el perfil no
// puede ver el trabajo (trabajo_visible = false), solo se dice si el equipo está en el taller o en el cliente, sin enlace.
// PC (Encargo 2, 2.2): columnas equipo · dónde está · desde cuándo · cliente y centro · último movimiento; los bloques sin
// identificar de un mismo trabajo, en una línea; cada equipo lleva a su ficha con el historial.
// Móvil V1.2 · 1C (23/12/2026): el técnico en el móvil ve EquiposMovil (buscador, cifras que filtran y lista por trabajo); la
// oficina en el móvil y el tablero siguen como estaban.
// Baja de equipos (21/12/2026): los equipos de baja que aún salen en la lista llevan la marca «De baja» (y su motivo), y la
// búsqueda de la oficina enseña aparte los equipos de baja que coinciden (ya no salen en la lista: no tienen plan ni trabajo).
import { useActualizarEnCabecera } from '../componentes/ActualizarCabecera'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { esOficina, haceDeTecnico, type Perfil } from '../lib/sesion'
import { useCola } from '../lib/cola/ProveedorCola'
import { hoyEnEspana } from '../lib/fechas'
import { usePc } from '../lib/pantalla'
import { CabeceraEquipos } from '../componentes/equipos/CabeceraEquipos'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import { TableroTaller } from './TableroTaller'
import { EquiposMovil } from './EquiposMovil'
import { nombreTipo, useCatalogoTipos, type CatalogoNombres } from '../lib/tiposTrabajo'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { TEXTO_SIN_PLAN, claseEstado, fechaCorta } from '../lib/vencimientos'
import { useTerminarConCheck } from '../componentes/TerminarConCheck'
import { buscarEquiposDeBaja, leerMarcasBaja, leerMotivosBaja, type EquipoDeBaja, type MotivoBaja } from '../lib/bajaEquipos'
import { leerMovimientos, textosMovimiento, type MovimientoEquipo, type Movimientos } from '../lib/movimientosEquipos'
import {
  POR_ENTREGAR, desdeCuando, filtrarEquipos, leerEquipos, ordenarEquipos, terminadoEnTaller, textoDonde, type FilaEquipo, type FiltroEquipos, type Situacion,
} from '../lib/paneles'

const TONO: Record<Situacion, TonoInsignia> = {
  EN_CLIENTE: 'neutra', RECOGIDO: 'info', EN_TALLER: 'info', PARCIAL: 'aviso', TERMINADO: 'ok', ENTREGADO: 'ok', TRASLADADO: 'neutra',
}
const SITUACIONES: { valor: string; texto: string }[] = [
  { valor: 'EN_CLIENTE', texto: 'En el cliente' }, { valor: 'RECOGIDO', texto: 'Recogidos' }, { valor: 'EN_TALLER', texto: 'En el taller' },
  { valor: 'PARCIAL', texto: 'A medias' }, { valor: POR_ENTREGAR, texto: 'Por entregar' },
  { valor: 'TERMINADO', texto: 'Terminados (taller o centro)' }, { valor: 'ENTREGADO', texto: 'Entregados' },
]
const MAX = 300

type MarcasBaja = Map<number, { baja_motivo: string | null; baja_en: string | null }>

/** Cuáles de los equipos que se ven están de baja. Si no se puede leer, la lista sale igual (sin marcas). */
function useMarcasBaja(cliente: SupabaseClient, ids: number[], intento: number): { marcas: MarcasBaja; motivos: MotivoBaja[]; error: string | null } {
  const [marcas, setMarcas] = useState<MarcasBaja>(new Map())
  const [motivos, setMotivos] = useState<MotivoBaja[]>([])
  const [error, setError] = useState<string | null>(null)
  const clave = ids.join(',')
  useEffect(() => {
    let vivo = true
    // Una base sin la migración no falla aquí (se lee sin el motivo); otro fallo se dice, no se pinta como «ninguno de baja».
    leerMarcasBaja(cliente, ids).then((m) => { if (vivo) { setMarcas(m); setError(null) } })
      .catch((e: Error) => { if (vivo) { setMarcas(new Map()); setError(e.message) } })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente, clave, intento])
  useEffect(() => {
    let vivo = true
    leerMotivosBaja(cliente).then((m) => { if (vivo) setMotivos(m ?? []) }).catch(() => { /* sin nombres: se dice solo «De baja» */ })
    return () => { vivo = false }
  }, [cliente])
  return { marcas, motivos, error }
}

const textoBaja = (m: { baja_motivo: string | null }, motivos: MotivoBaja[]) => {
  const n = m.baja_motivo ? motivos.find((x) => x.codigo === m.baja_motivo)?.nombre ?? null : null
  return n ? `De baja · ${n}` : 'De baja'
}

/** Marca «De baja» junto al nombre del equipo. */
function MarcaBaja({ id, marcas, motivos }: { id: number | null; marcas: MarcasBaja; motivos: MotivoBaja[] }) {
  const m = id != null ? marcas.get(id) : undefined
  return m ? <> <Insignia tono="aviso">{textoBaja(m, motivos)}</Insignia></> : null
}

/** Búsqueda de la oficina: equipos de baja que coinciden con el texto (ya no salen en la lista de situación). */
function EquiposDeBajaBuscados({ cliente, texto, excluir, motivos }: { cliente: SupabaseClient; texto: string; excluir: Set<number>; motivos: MotivoBaja[] }) {
  const [res, setRes] = useState<EquipoDeBaja[] | { error: string } | null>(null)
  useEffect(() => {
    let vivo = true
    if (texto.trim().length < 3) { setRes(null); return }
    const t = setTimeout(() => {
      buscarEquiposDeBaja(cliente, texto).then((r) => { if (vivo) setRes(r) }).catch((e: Error) => { if (vivo) setRes({ error: e.message }) })
    }, 250)
    return () => { vivo = false; clearTimeout(t) }
  }, [cliente, texto])
  if (!res) return null
  if (!Array.isArray(res)) return <p className="error" role="alert">No se han podido buscar los equipos de baja: {res.error}</p>
  const lista = res.filter((x) => !excluir.has(x.id))
  if (lista.length === 0) return null
  return (
    <section className="equipos-de-baja" aria-label="Equipos de baja que coinciden">
      <h2>Equipos de baja que coinciden <span className="suave">({lista.length})</span></h2>
      <ul>
        {lista.map((x) => (
          <li key={x.id}>
            <Link className="valor fuerte" to={`/equipos/${x.id}`}>{x.modelo ?? 'Equipo'}</Link>
            <span className="suave pequeno">{x.numero_serie ? ` · Nº ${x.numero_serie}` : ' · Sin número de serie'}</span>
            {' '}<Insignia tono="aviso">{textoBaja(x, motivos)}</Insignia>
            <br /><span className="suave pequeno">
              {[x.cliente, x.centro, x.baja_en ? `de baja desde el ${fechaCorta(hoyEnEspana(new Date(x.baja_en)))}` : null].filter(Boolean).join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

const nombreEquipo = (f: FilaEquipo) => (f.equipo_id != null
  ? `${f.modelo ?? 'Equipo'}${f.numero_serie ? ` · nº ${f.numero_serie}` : ''}`
  : `${f.cantidad} ${f.cantidad === 1 ? 'equipo sin identificar' : 'equipos sin identificar'}`)

/** Equipos que se pueden terminar desde aquí: en camino, en el taller o a medias, con trabajo visible. */
const SE_TERMINA: Situacion[] = ['RECOGIDO', 'EN_TALLER', 'PARCIAL']
export const sePuedeTerminar = (f: FilaEquipo) => f.trabajo_visible && f.trabajo_id != null && (f.fila_id != null || f.equipo_id != null) && SE_TERMINA.includes(f.situacion)

const SIN_FILAS: number[] = []

/** «Terminado»: termina toda la fila con la fecha elegida (hoy por defecto) por la cola de anotaciones. */
function AccionTerminar({ cliente, usuarioId, fila: f }: { cliente: SupabaseClient; usuarioId: string; fila: FilaEquipo }) {
  const { anotar } = useCola()
  // 24/12: su check se lee al confirmar (aquí hay muchos equipos y se termina alguno suelto).
  const conCheck = useTerminarConCheck(cliente, usuarioId, SIN_FILAS)
  const [abierto, setAbierto] = useState(false)
  const [fecha, setFecha] = useState(hoyEnEspana())
  const [ocupado, setOcupado] = useState(false)
  const [hecho, setHecho] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (hecho) return <span className="suave pequeno" role="status">Anotado: terminado el {fechaCorta(fecha)}</span>
  if (!abierto) return <button type="button" className="secundario" onClick={() => setAbierto(true)}>Terminado</button>
  const confirmar = async () => {
    if (!fecha || fecha > hoyEnEspana()) { setError('La fecha no puede ser futura.'); return }
    setOcupado(true); setError(null)
    try {
      // La vista da fila_id solo en los bloques sin identificar; en un equipo identificado se busca su fila en el trabajo.
      let filaId = f.fila_id
      if (filaId == null) {
        const r = await cliente.from('trabajo_equipos').select('id').eq('trabajo_id', f.trabajo_id).eq('equipo_id', f.equipo_id).eq('anulado', false)
        const filas = (r.data ?? []) as { id: number }[]
        if (r.error || filas.length !== 1) throw new Error('No se encuentra la fila de este equipo en su trabajo. Vuelve a intentarlo o termínalo en Taller.')
        filaId = filas[0].id
      }
      const id = filaId
      const hechos = await conCheck.terminar([{ id, nombre: nombreEquipo(f), enviar: (check) => anotar('trabajo_equipo_terminar', { trabajo_equipo_id: id, fecha, ...(check && { check }) },
        `Terminado · ${nombreEquipo(f)} · ${f.plan_id ?? TEXTO_SIN_PLAN} · trabajo ${f.trabajo_id}`) }])
      if (hechos > 0) setHecho(true)
    } catch (e) { setError((e as Error).message) } finally { setOcupado(false) }
  }
  return (
    <span className="acciones-fila">
      {conCheck.dialogo}
      <label>Terminado el <input type="date" value={fecha} max={hoyEnEspana()} onChange={(e) => setFecha(e.target.value)} /></label>
      {' '}<button type="button" disabled={ocupado} onClick={() => { void confirmar() }}>Confirmar</button>
      {' '}<button type="button" className="secundario" disabled={ocupado} onClick={() => setAbierto(false)}>Cancelar</button>
      {error && <span className="error pequeno" role="alert"> {error}</span>}
    </span>
  )
}

/** La oficina registra entregas pendientes de taller desde Equipos (#247). */
const entregaOficina = (f: FilaEquipo, oficina: boolean) => oficina && f.trabajo_visible && f.trabajo_id != null
  && terminadoEnTaller(f)   // BD-16: también un equipo de un trabajo del centro recibido en el taller

/** Adónde lleva el trabajo: el técnico, a su pantalla; la oficina, al plan (o a la ficha del trabajo si no tiene plan) salvo para entregar. */
function enlaceTrabajo(f: FilaEquipo, tecnico: boolean, entregar: boolean): string | null {
  if (!f.trabajo_visible || f.trabajo_id == null) return null
  if (entregar) return `/trabajos/${f.trabajo_id}/entrega`
  // #403: sin plan no hay ficha de plan a la que ir: la oficina va a la ficha del trabajo (#408). Nunca a `/planes/null`.
  if (!tecnico) return f.plan_id ? `/planes/${f.plan_id}` : `/trabajos/${f.trabajo_id}`
  if (f.situacion === 'EN_CLIENTE') return `/trabajos/${f.trabajo_id}/recogida`
  // Terminado (en el taller o en el centro) o ya entregado: en la pantalla de entrega se entrega lo que
  // falte y se registra el resultado del trabajo (el taller no muestra estos).
  if (f.situacion === 'TERMINADO' || f.situacion === 'ENTREGADO') return `/trabajos/${f.trabajo_id}/entrega`
  return '/taller'
}

/** Qué le queda al trabajo del equipo (lo calcula la base de datos). */
function queQueda(f: FilaEquipo): string {
  if (!f.trabajo_visible || f.trabajo_id == null) return '—'
  const partes: string[] = []
  if (f.trabajo_pendientes != null && f.alcance_vigente != null) partes.push(f.trabajo_pendientes === 0 ? 'Todo terminado' : `${f.trabajo_pendientes} por terminar`)
  if (f.trabajo_pendientes_entrega) partes.push(`${f.trabajo_pendientes_entrega} por entregar`)
  return partes.join(' · ') || 'Sin cantidad prevista'
}

// ----------------------------------------------------------------------------- lista del PC (Encargo 2, 2.2)

/** Una línea de la lista del PC: un equipo identificado, o los bloques sin identificar de un mismo trabajo sumados. */
export type LineaPc = { clave: string; fila: FilaEquipo; cantidad: number; filas: FilaEquipo[] }

/** Agrupa, sin cambiar el orden: los bloques sin identificar del mismo trabajo (visible) van en la línea del primero. */
export function lineasPc(filas: FilaEquipo[]): LineaPc[] {
  const lineas: LineaPc[] = []
  const bloques = new Map<number, LineaPc>()
  for (const f of filas) {
    if (f.equipo_id == null && f.trabajo_visible && f.trabajo_id != null) {
      const l = bloques.get(f.trabajo_id)
      if (l) { l.cantidad += f.cantidad; l.filas.push(f); continue }
      const n = { clave: `b${f.trabajo_id}`, fila: f, cantidad: f.cantidad, filas: [f] }
      bloques.set(f.trabajo_id, n); lineas.push(n); continue
    }
    lineas.push({ clave: f.equipo_id != null ? `e${f.equipo_id}` : `f${f.fila_id}`, fila: f, cantidad: f.cantidad, filas: [f] })
  }
  return lineas
}

const diaIso = (x: string | null) => (!x ? null : x.length > 10 ? hoyEnEspana(new Date(x)) : x)
const aIso = (ddmmaaaa: string) => { const [d, m, a] = ddmmaaaa.split('/'); return `${a}-${m}-${d}` }

/** El último movimiento del equipo: un intercambio o sustitución (eventos) o el último paso de su trabajo (vista). */
export function ultimoMovimiento(l: LineaPc, mov: MovimientoEquipo[] | undefined, nombres: Record<number, string>): { texto: string; dia: string } | null {
  const f = l.fila
  const candidatos: { texto: string; dia: string }[] = []
  for (const x of l.filas) {
    if (!x.trabajo_visible) continue
    if (x.entregado_en) candidatos.push({ texto: 'Entregado al cliente', dia: x.entregado_en })
    if (x.terminado_en) candidatos.push({ texto: x.donde_se_hace === 'CENTRO' ? 'Mantenido en el centro' : 'Terminado en el taller', dia: x.terminado_en })
    const desde = diaIso(x.situacion_desde)
    if (desde && x.situacion !== 'EN_CLIENTE') {
      const t = x.situacion === 'RECOGIDO' ? 'Recogido en el cliente' : x.situacion === 'EN_TALLER' || x.situacion === 'PARCIAL' ? 'Entrada en el taller'
        : x.situacion === 'ENTREGADO' ? 'Entregado al cliente' : x.situacion === 'TERMINADO' ? 'Terminado' : null
      if (t) candidatos.push({ texto: t, dia: desde })
    }
  }
  const m = mov?.[0]
  if (m && f.equipo_id != null) {
    const otro = m.entra === f.equipo_id ? m.sale : m.entra
    const nombre = otro == null ? 'otro equipo' : nombres[otro] ?? `equipo ${otro}`
    const texto = m.entra === f.equipo_id
      ? (m.tipo === 'intercambio' ? `Entró en un intercambio por ${nombre}` : `Entró como sustituto de ${nombre}`)
      : (m.tipo === 'intercambio' ? `Retirado en un intercambio: entró ${nombre}` : `Retirado por avería: entró ${nombre}`)
    candidatos.push({ texto, dia: aIso(m.fecha) })
  }
  candidatos.sort((a, b) => b.dia.localeCompare(a.dia))
  return candidatos[0] ?? null
}

/** Dónde están los bloques sumados, si no están todos igual («2 en el taller · 1 recogido»). */
function dondeBloques(l: LineaPc): string | null {
  const n = new Map<string, number>()
  for (const x of l.filas) n.set(textoDonde(x), (n.get(textoDonde(x)) ?? 0) + x.cantidad)
  return n.size > 1 ? [...n].map(([t, c]) => `${c} ${t.toLowerCase()}`).join(' · ') : null
}

function ListaPc({ lineas, movimientos, catalogo, oficina, hoy, marcas, motivos }: {
  lineas: LineaPc[]; movimientos: Movimientos | null; catalogo: CatalogoNombres; oficina: boolean; hoy: string
  marcas: MarcasBaja; motivos: MotivoBaja[]
}) {
  return (
    <table className="lista equipos-pc">
      <thead>
        <tr><th>Equipo</th><th>Dónde está</th><th>Desde cuándo</th><th>Cliente y centro</th><th>Último movimiento</th></tr>
      </thead>
      <tbody>
        {lineas.map((l) => {
          const f = l.fila
          const identificado = f.equipo_id != null
          const mezcla = identificado ? null : dondeBloques(l)
          // Desde cuándo: en los bloques, el más reciente (lo último que ha cambiado).
          const desdes = l.filas.filter((x) => x.trabajo_visible && x.situacion !== 'EN_CLIENTE').map((x) => desdeCuando(x, hoy)).filter((d): d is { dias: number; fecha: string } => !!d)
          const desde = desdes.sort((a, b) => a.dias - b.dias)[0] ?? null
          const ultimo = ultimoMovimiento(l, f.equipo_id != null ? movimientos?.porEquipo.get(f.equipo_id) : undefined, movimientos?.nombres ?? {})
          const trabajo = f.trabajo_visible && f.trabajo_id != null ? f.trabajo_id : null
          return (
            <tr key={l.clave}>
              <td data-etiqueta="Equipo">
                {identificado ? (
                  <>
                    {oficina ? <Link className="valor fuerte" to={`/equipos/${f.equipo_id}`}>{f.modelo ?? 'Equipo'}</Link>
                      : <span className="valor fuerte">{f.modelo ?? 'Equipo'}</span>}
                    <MarcaBaja id={f.equipo_id} marcas={marcas} motivos={motivos} />
                    <br /><span className="suave pequeno">{f.numero_serie ? `Nº ${f.numero_serie}` : 'Sin número de serie'}</span>
                  </>
                ) : (
                  <>
                    <span className="valor fuerte">{l.cantidad} {l.cantidad === 1 ? 'equipo sin identificar' : 'equipos sin identificar'}</span>
                    {l.filas.length > 1 && <><br /><span className="suave pequeno">{l.filas.length} bloques del mismo trabajo, sumados</span></>}
                  </>
                )}
              </td>
              <td data-etiqueta="Dónde está">
                <Insignia tono={f.trabajo_visible ? TONO[f.situacion] : 'neutra'}>{mezcla ?? textoDonde(f)}</Insignia>
                {trabajo != null && (
                  <><br /><span className="pequeno">
                    {oficina ? <Link to={`/trabajos/${trabajo}`}>{codigoTrabajo(trabajo)}</Link> : codigoTrabajo(trabajo)}
                    <span className="suave"> · {nombreTipo(f.trabajo_tipo, catalogo)}</span>
                  </span></>
                )}
              </td>
              <td data-etiqueta="Desde cuándo">
                {desde ? <>
                  <span className="valor">{desde.dias === 0 ? 'Hoy' : desde.dias === 1 ? '1 día' : `${desde.dias} días`}</span>
                  {desde.fecha && <><br /><span className="suave pequeno">desde el {fechaCorta(desde.fecha)}</span></>}
                </> : <span className="suave">—</span>}
              </td>
              <td data-etiqueta="Cliente y centro">
                {f.cliente ? <span className="valor">{f.cliente}</span> : <span className="suave">Cliente no indicado</span>}
                {f.centro && <><br /><span className="suave pequeno">{f.centro}{f.poblacion ? ` · ${f.poblacion}` : ''}</span></>}
              </td>
              <td data-etiqueta="Último movimiento">
                {ultimo ? <>
                  <span className="valor">{ultimo.texto}</span><br /><span className="suave pequeno">{fechaCorta(ultimo.dia)}</span>
                </> : <span className="suave">—</span>}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** Móvil V1.2 · 1C (23/12/2026): el técnico en el móvil ve la pantalla nueva (EquiposMovil); el tablero, el PC y la oficina,
 *  la de siempre. */
export function Equipos({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const pc = usePc()
  const [params] = useSearchParams()
  if (!pc && perfil.rol === 'tecnico' && params.get('vista') !== 'tablero') return <EquiposMovil cliente={cliente} perfil={perfil} />
  return <EquiposClasico cliente={cliente} perfil={perfil} />
}

function EquiposClasico({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [params, setParams] = useSearchParams()
  const filtro: FiltroEquipos = {
    situacion: params.get('situacion') ?? '', tipo: params.get('tipo') ?? '',
    sinTecnico: params.get('sin_tecnico') === '1', conTrabajo: params.get('con_trabajo') === '1', texto: params.get('buscar') ?? '',
  }
  const tablero = params.get('vista') === 'tablero'
  const zona = params.get('zona') ?? ''
  const poner = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }) }
  const [filas, setFilas] = useState<FilaEquipo[] | { error: string } | null>(null)
  const [intento, setIntento] = useState(0)
  const tecnico = perfil.rol === 'tecnico'
  const oficina = perfil.rol === 'oficina'
  const puedeAnotar = haceDeTecnico(perfil.rol)
  const { anotaciones } = useCola()
  // Cuando la cola confirma una anotación, se vuelve a leer: la fila cambia sola de situación.
  // También la entrada en el taller desde el tablero (trabajo_recibir): la tarjeta pasa sola de columna.
  const registradas = anotaciones.filter((a) => (a.operacion === 'trabajo_equipo_terminar' || a.operacion === 'trabajo_recibir') && a.estado === 'REGISTRADA').length
  const vistas = useRef(registradas)
  useEffect(() => { if (registradas !== vistas.current) { vistas.current = registradas; setIntento((i) => i + 1) } }, [registradas])
  const [movimientos, setMovimientos] = useState<Movimientos | null>(null)
  const catalogo = useCatalogoTipos(cliente)
  // 21/12 (encargo 3A): en el móvil del técnico, «Actualizar» va arriba a la derecha (cabecera común); aquí solo fuera de ella.
  const enCabecera = useActualizarEnCabecera(() => setIntento((n) => n + 1), filas === null)

  useEffect(() => {
    let vivo = true
    setFilas(null)
    leerEquipos(cliente).then((f) => { if (vivo) setFilas(f) }).catch((e: Error) => { if (vivo) setFilas({ error: e.message }) })
    leerMovimientos(cliente).then((m) => { if (vivo) setMovimientos(m) })
    return () => { vivo = false }
  }, [cliente, intento])

  const pc = usePc()   // #374: la búsqueda por serie o pegatina, solo en PC
  const hoy = hoyEnEspana()
  const visibles = useMemo(() => (Array.isArray(filas) ? ordenarEquipos(filtrarEquipos(filas, filtro, pc)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filas, pc, filtro.situacion, filtro.tipo, filtro.sinTecnico, filtro.conTrabajo, filtro.texto])
  const lineas = useMemo(() => lineasPc(visibles), [visibles])
  const totalLineas = useMemo(() => (Array.isArray(filas) ? lineasPc(filas).length : 0), [filas])
  // Baja de equipos: marcas de los que se ven (como mucho MAX) y, en la búsqueda de la oficina, los de baja que coinciden.
  const idsVistos = useMemo(() => (pc ? lineas.slice(0, MAX).map((l) => l.fila.equipo_id) : visibles.slice(0, MAX).map((f) => f.equipo_id))
    .filter((x): x is number => x != null), [pc, lineas, visibles])
  const { marcas, motivos, error: errorMarcas } = useMarcasBaja(cliente, idsVistos, intento)
  const enLista = useMemo(() => new Set((Array.isArray(filas) ? filas : []).map((f) => f.equipo_id).filter((x): x is number => x != null)), [filas])
  const hayFiltros = !!(zona || filtro.situacion || filtro.tipo || filtro.sinTecnico || filtro.conTrabajo || filtro.texto)

  return (
    <section className={pc ? 'equipos-situacion fv eq-pantalla' : 'equipos-situacion'}>
      {pc ? (
        <CabeceraEquipos filas={Array.isArray(filas) ? filas : null} elegida={filtro.situacion}
          a={(s) => { const n = new URLSearchParams(params); n.set('situacion', s); return `?${n.toString()}` }}
          acciones={<>
            <span className="eq-vista">
              <button type="button" aria-pressed={!tablero} onClick={() => poner('vista', '')}>Lista</button>
              <button type="button" aria-pressed={tablero} onClick={() => poner('vista', 'tablero')}>Tablero</button>
            </span>
            {!enCabecera && <button type="button" className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={filas === null}>Actualizar</button>}
          </>} />
      ) : (
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Las tres preguntas" titulo="Equipos"
          sub="Dónde está cada equipo, qué le queda a su trabajo y cuándo vence su plan." />
        <span className="acciones-titulo">
          <button type="button" className={tablero ? 'secundario' : ''} aria-pressed={!tablero} onClick={() => poner('vista', '')}>Lista</button>
          {' '}<button type="button" className={tablero ? '' : 'secundario'} aria-pressed={tablero} onClick={() => poner('vista', 'tablero')}>Tablero</button>
          {!enCabecera && <>{' '}<button className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={filas === null}>Actualizar</button></>}
        </span>
      </div>
      )}
      <form className="filtros" role="search" onSubmit={(e) => e.preventDefault()}>
        <label>Dónde está
          <select value={filtro.situacion} onChange={(e) => poner('situacion', e.target.value)}>
            <option value="">Todos</option>
            {SITUACIONES.map((s) => <option key={s.valor} value={s.valor}>{s.texto}</option>)}
          </select>
        </label>
        <label>Trabajo
          <select value={filtro.tipo} onChange={(e) => poner('tipo', e.target.value)}>
            <option value="">Todos</option>
            {/* R6: los tipos salen del catálogo (`trabajo_tipos`, con el respaldo de la app), no de una lista escrita aquí. */}
            {[...catalogo].map(([valor, nombre]) => <option key={valor} value={valor}>{nombre}</option>)}
          </select>
        </label>
        {tablero && Array.isArray(filas) && (
          <label>Zona
            <select value={zona} onChange={(e) => poner('zona', e.target.value)}>
              <option value="">Todas</option>
              {[...new Set(filas.map((x) => x.zona_codigo).filter((z): z is string => !!z))].sort().map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
          </label>
        )}
        <label className="buscar">Buscar
          <input type="search" value={filtro.texto}
            // #374: solo el PC anuncia (y hace) la búsqueda por serie o pegatina; en el móvil, el texto de siempre.
            placeholder={pc ? 'Nº de serie, pegatina KO, plan, cliente, centro o modelo' : 'Plan, cliente, centro, población, modelo o nº de serie'}
            onChange={(e) => poner('buscar', e.target.value)} />
        </label>
        {filtro.sinTecnico && <Insignia tono="marca">Solo trabajos sin técnico</Insignia>}
        {filtro.conTrabajo && <Insignia tono="marca">Solo con trabajo abierto</Insignia>}
        {hayFiltros && <button type="button" className="secundario" onClick={() => setParams(new URLSearchParams(), { replace: true })}>Quitar filtros</button>}
      </form>

      {errorMarcas && Array.isArray(filas) && (
        <p className="error" role="alert">No se ha podido comprobar qué equipos están de baja: {errorMarcas}.
          {' '}<button type="button" className="secundario" onClick={() => setIntento((n) => n + 1)}>Reintentar</button></p>
      )}
      {filas === null ? <p className="suave">Cargando los equipos…</p>
        : !Array.isArray(filas) ? <p className="error" role="alert">No se han podido leer los equipos: {filas.error}</p>
        : tablero ? (
          <>
            {/* 2.4 c): quien mira dónde están los equipos suele querer saber después qué vence. */}
            {esOficina(perfil.rol) && <p className="tablero-agenda"><Link className="enlace-ver" to="/vencimientos">Ver qué vence en Planes SAT</Link></p>}
            {/* 2.4 b): «Dar entrada en el taller» en cada tarjeta de «Recogido, de camino». 21/12: también en el móvil (lo que llega
                al taller se recibe con el móvil en la mano), y en «En el cliente» para lo que llega sin recogida. */}
            <TableroTaller filas={visibles} zona={zona} tecnico={tecnico} oficina={oficina} cliente={cliente} veTodasLasSalidas={!tecnico}
              darEntrada />
          </>
        )
        : pc ? (
          <>
            <p className="suave" aria-live="polite">
              {visibles.length === filas.length ? `${lineas.length} ${lineas.length === 1 ? 'línea' : 'líneas'}` : `${lineas.length} de ${totalLineas} líneas`}
              {lineas.length > MAX ? ` (se muestran ${MAX}: afina los filtros)` : ''}
            </p>
            {movimientos?.error && (
              <p className="error" role="alert">No se han podido leer los intercambios y sustituciones: {movimientos.error}. El último movimiento puede no ser el más reciente.</p>
            )}
            {lineas.length === 0 ? <p>{filas.length === 0 ? 'No hay equipos que puedas ver.' : 'Ningún equipo cumple los filtros.'}</p>
              : <ListaPc lineas={lineas.slice(0, MAX)} movimientos={movimientos} catalogo={catalogo} oficina={esOficina(perfil.rol)} hoy={hoy}
                  marcas={marcas} motivos={motivos} />}
            {esOficina(perfil.rol) && <EquiposDeBajaBuscados cliente={cliente} texto={filtro.texto} excluir={enLista} motivos={motivos} />}
          </>
        )
        : (
          <>
            <p className="suave" aria-live="polite">
              {visibles.length === filas.length ? `${filas.length} filas` : `${visibles.length} de ${filas.length} filas`}
              {visibles.length > MAX ? ` (se muestran ${MAX}: afina los filtros)` : ''}
            </p>
            {visibles.length === 0 ? <p>{filas.length === 0 ? 'No hay equipos que puedas ver.' : 'Ningún equipo cumple los filtros.'}</p> : (
              <table className="lista equipos-movil">
                <thead>
                  <tr><th>Equipo</th><th>Dónde está</th><th>Qué queda</th><th>Cuándo vence</th><th>Plan · cliente</th>{puedeAnotar && <th><span className="solo-lector">Acción</span></th>}</tr>
                </thead>
                <tbody>
                  {visibles.slice(0, MAX).map((f) => {
                    const entregar = entregaOficina(f, oficina)
                    const enlace = enlaceTrabajo(f, tecnico, entregar)
                    return (
                      <tr key={f.equipo_id != null ? `e${f.equipo_id}` : `f${f.fila_id}`}>
                        {/* Puesta al día del móvil (22/12): nombre, «De baja · motivo» y movimientos en UN solo bloque. Sueltos, cada uno
                            era una columna de la fila de la tarjeta y la marca de baja se estiraba hasta tapar el nombre. */}
                        <td data-etiqueta="Equipo">
                          <span className="equipo-valor">
                            <span className="valor">{nombreEquipo(f)}</span>
                            <MarcaBaja id={f.equipo_id} marcas={marcas} motivos={motivos} />
                            {f.equipo_id != null && movimientos && textosMovimiento(f.equipo_id, movimientos).map((t) => (
                              <span key={t} className="suave pequeno movimiento-equipo">{t}</span>
                            ))}
                          </span>
                        </td>
                        <td data-etiqueta="Dónde está">
                          <span className="valor">
                            {(() => {
                              const desde = f.trabajo_visible && f.situacion !== 'EN_CLIENTE' ? desdeCuando(f, hoy) : null
                              const sinEnlace = !enlace && f.trabajo_visible && f.trabajo_id != null && !f.plan_id
                              return (
                                <>
                                  {enlace ? <Link to={enlace}>{entregar ? 'Entregar trabajo' : nombreTipo(f.trabajo_tipo, catalogo)} {f.trabajo_id}</Link>
                                    // #403: trabajo sin plan visto por la oficina: no hay adónde enlazar, pero se dice cuál es.
                                    : sinEnlace ? <span>{nombreTipo(f.trabajo_tipo, catalogo)} {f.trabajo_id}</span> : null}
                                  {desde && <span className="suave pequeno"> desde hace {desde.dias === 1 ? '1 día' : `${desde.dias} días`}{desde.fecha ? ` (${fechaCorta(desde.fecha)})` : ''}</span>}
                                  {(enlace || sinEnlace || desde) && <br />}
                                </>
                              )
                            })()}
                            <Insignia tono={f.trabajo_visible ? TONO[f.situacion] : 'neutra'}>{textoDonde(f)}</Insignia>
                          </span>
                        </td>
                        <td data-etiqueta="Qué queda"><span className="valor">{queQueda(f)}</span></td>
                        <td data-etiqueta="Cuándo vence">
                          <span className="valor">
                            {f.prioridad && <span className={`prioridad p${f.prioridad.slice(1)}`}>{f.prioridad}</span>}
                            {f.estado_plan && <span className={`estado ${claseEstado(f.estado_plan)}`}>{f.estado_plan}</span>}
                            {' '}{f.vencimiento ? fechaCorta(f.vencimiento) : '—'}
                          </span>
                        </td>
                        <td data-etiqueta="Plan · cliente">
                          <span className="valor">
                            {/* Sin plan Y con el trabajo a la vista: de verdad no tiene plan. Si el equipo está en un trabajo que este
                                perfil no ve (#412, caso 29), su plan tampoco se ve: se dice eso, no que no tenga plan. */}
                            {!f.plan_id ? <span className="suave">{f.trabajo_visible ? TEXTO_SIN_PLAN : 'Plan no visible'}</span>
                              : tecnico ? <span className="mono">{f.plan_id}</span> : <Link className="mono" to={`/planes/${f.plan_id}`}>{f.plan_id}</Link>}
                            {' '}{f.cliente}{f.centro ? <span className="suave"> · {f.centro}</span> : null}
                          </span>
                        </td>
                        {puedeAnotar && <td data-etiqueta="Acción">{sePuedeTerminar(f) ? <AccionTerminar cliente={cliente} usuarioId={perfil.id} fila={f} /> : null}</td>}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
            {esOficina(perfil.rol) && <EquiposDeBajaBuscados cliente={cliente} texto={filtro.texto} excluir={enLista} motivos={motivos} />}
          </>
        )}
    </section>
  )
}
