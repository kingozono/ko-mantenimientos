// Las tres preguntas (#36): dónde está cada equipo, qué le queda a su trabajo y cuándo vence su plan,
// sin llamar al taller. Solo lee `v_equipos_situacion` (#131). Si el perfil no puede ver el trabajo
// (trabajo_visible = false), solo se dice si el equipo está en el taller o en el cliente, sin enlace.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { haceDeTecnico, type Perfil } from '../lib/sesion'
import { useCola } from '../lib/cola/ProveedorCola'
import { hoyEnEspana } from '../lib/fechas'
import { usePc } from '../lib/pantalla'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import { TableroTaller } from './TableroTaller'
import { TEXTO_SIN_PLAN, claseEstado, fechaCorta } from '../lib/vencimientos'
import { leerMovimientos, textosMovimiento, type Movimientos } from '../lib/movimientosEquipos'
import {
  POR_ENTREGAR, desdeCuando, filtrarEquipos, leerEquipos, ordenarEquipos, terminadoEnTaller, textoDonde, type FilaEquipo, type FiltroEquipos, type Situacion,
} from '../lib/paneles'

const TONO: Record<Situacion, TonoInsignia> = {
  EN_CLIENTE: 'neutra', RECOGIDO: 'info', EN_TALLER: 'info', PARCIAL: 'aviso', TERMINADO: 'ok', ENTREGADO: 'ok',
}
const SITUACIONES: { valor: string; texto: string }[] = [
  { valor: 'EN_CLIENTE', texto: 'En el cliente' }, { valor: 'RECOGIDO', texto: 'Recogidos' }, { valor: 'EN_TALLER', texto: 'En el taller' },
  { valor: 'PARCIAL', texto: 'A medias' }, { valor: POR_ENTREGAR, texto: 'Por entregar' },
  { valor: 'TERMINADO', texto: 'Terminados (taller o centro)' }, { valor: 'ENTREGADO', texto: 'Entregados' },
]
const MAX = 300

const nombreEquipo = (f: FilaEquipo) => (f.equipo_id != null
  ? `${f.modelo ?? 'Equipo'}${f.numero_serie ? ` · nº ${f.numero_serie}` : ''}`
  : `${f.cantidad} ${f.cantidad === 1 ? 'equipo sin identificar' : 'equipos sin identificar'}`)

/** Equipos que se pueden terminar desde aquí: en camino, en el taller o a medias, con trabajo visible. */
const SE_TERMINA: Situacion[] = ['RECOGIDO', 'EN_TALLER', 'PARCIAL']
export const sePuedeTerminar = (f: FilaEquipo) => f.trabajo_visible && f.trabajo_id != null && (f.fila_id != null || f.equipo_id != null) && SE_TERMINA.includes(f.situacion)

/** «Terminado»: termina toda la fila con la fecha elegida (hoy por defecto) por la cola de anotaciones. */
function AccionTerminar({ cliente, fila: f }: { cliente: SupabaseClient; fila: FilaEquipo }) {
  const { anotar } = useCola()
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
      await anotar('trabajo_equipo_terminar', { trabajo_equipo_id: filaId, fecha },
        `Terminado · ${nombreEquipo(f)} · ${f.plan_id ?? TEXTO_SIN_PLAN} · trabajo ${f.trabajo_id}`)
      setHecho(true)
    } catch (e) { setError((e as Error).message) } finally { setOcupado(false) }
  }
  return (
    <span className="acciones-fila">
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

export function Equipos({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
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
  const registradas = anotaciones.filter((a) => a.operacion === 'trabajo_equipo_terminar' && a.estado === 'REGISTRADA').length
  const vistas = useRef(registradas)
  useEffect(() => { if (registradas !== vistas.current) { vistas.current = registradas; setIntento((i) => i + 1) } }, [registradas])
  const [movimientos, setMovimientos] = useState<Movimientos | null>(null)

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
  const hayFiltros = !!(zona || filtro.situacion || filtro.tipo || filtro.sinTecnico || filtro.conTrabajo || filtro.texto)

  return (
    <section className="equipos-situacion">
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Las tres preguntas" titulo="Equipos"
          sub="Dónde está cada equipo, qué le queda a su trabajo y cuándo vence su plan." />
        <span className="acciones-titulo">
          <button type="button" className={tablero ? 'secundario' : ''} aria-pressed={!tablero} onClick={() => poner('vista', '')}>Lista</button>
          {' '}<button type="button" className={tablero ? '' : 'secundario'} aria-pressed={tablero} onClick={() => poner('vista', 'tablero')}>Tablero</button>
          {' '}<button className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={filas === null}>Actualizar</button>
        </span>
      </div>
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
            <option value="MANTENIMIENTO">Mantenimiento</option>
            <option value="REPARACION">Reparación</option>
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

      {filas === null ? <p className="suave">Cargando los equipos…</p>
        : !Array.isArray(filas) ? <p className="error" role="alert">No se han podido leer los equipos: {filas.error}</p>
        : tablero ? <TableroTaller filas={visibles} zona={zona} tecnico={tecnico} oficina={oficina} cliente={cliente} veTodasLasSalidas={!tecnico} />
        : (
          <>
            <p className="suave" aria-live="polite">
              {visibles.length === filas.length ? `${filas.length} filas` : `${visibles.length} de ${filas.length} filas`}
              {visibles.length > MAX ? ` (se muestran ${MAX}: afina los filtros)` : ''}
            </p>
            {visibles.length === 0 ? <p>{filas.length === 0 ? 'No hay equipos que puedas ver.' : 'Ningún equipo cumple los filtros.'}</p> : (
              <table className="lista">
                <thead>
                  <tr><th>Equipo</th><th>Dónde está</th><th>Qué queda</th><th>Cuándo vence</th><th>Plan · cliente</th>{puedeAnotar && <th><span className="solo-lector">Acción</span></th>}</tr>
                </thead>
                <tbody>
                  {visibles.slice(0, MAX).map((f) => {
                    const entregar = entregaOficina(f, oficina)
                    const enlace = enlaceTrabajo(f, tecnico, entregar)
                    return (
                      <tr key={f.equipo_id != null ? `e${f.equipo_id}` : `f${f.fila_id}`}>
                        <td data-etiqueta="Equipo">
                          <span className="valor">{nombreEquipo(f)}</span>
                          {f.equipo_id != null && movimientos && textosMovimiento(f.equipo_id, movimientos).map((t) => (
                            <span key={t} className="suave pequeno movimiento-equipo"><br />{t}</span>
                          ))}
                        </td>
                        <td data-etiqueta="Dónde está">
                          <span className="valor">
                            {(() => {
                              const desde = f.trabajo_visible && f.situacion !== 'EN_CLIENTE' ? desdeCuando(f, hoy) : null
                              const sinEnlace = !enlace && f.trabajo_visible && f.trabajo_id != null && !f.plan_id
                              return (
                                <>
                                  {enlace ? <Link to={enlace}>{entregar ? 'Entregar trabajo' : f.trabajo_tipo === 'REPARACION' ? 'Reparación' : 'Trabajo'} {f.trabajo_id}</Link>
                                    // #403: trabajo sin plan visto por la oficina: no hay adónde enlazar, pero se dice cuál es.
                                    : sinEnlace ? <span>{f.trabajo_tipo === 'REPARACION' ? 'Reparación' : 'Trabajo'} {f.trabajo_id}</span> : null}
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
                        {puedeAnotar && <td data-etiqueta="Acción">{sePuedeTerminar(f) ? <AccionTerminar cliente={cliente} fila={f} /> : null}</td>}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </>
        )}
    </section>
  )
}
