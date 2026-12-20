// Trabajos abiertos (detalle de las cifras de trabajos del panel, #49). Solo oficina y administración.
// Se leen de `trabajos`: también salen los que no tienen equipos (sin cantidad) o comparten equipos
// con otro trabajo abierto, que la vista de equipos no muestra.
// Rediseño [C-PC]: cada trabajo se identifica por su propio código (T-00009, derivado de su id), no por su plan: el
// plan es solo una referencia (lleva a su ficha) y un trabajo puede no ser de mantenimiento. Se busca también por código.
import { nombreTipo, useCatalogoTipos } from '../lib/tiposTrabajo'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Taller } from './Taller'
import { MarcaUrgencia, claseUrgencia } from '../componentes/Urgencia'
import { compararUrgencia, hoyMadrid, urgenciaVigente, useNivelesUrgencia } from '../lib/urgencia'
import { Insignia } from '../componentes/ui/Piezas'
import { filtrarTrabajos, leerTrabajosAbiertos, leerTrabajosCerrados, TOPE_CERRADOS, TOPE_CERRADOS_BUSCANDO, type TrabajoAbierto } from '../lib/paneles'
import { antiguedad, avanceDe, codigoTrabajo, coincideBusqueda } from '../lib/trabajoCodigo'
import { lineasDondeEstan, porDarEntrada, TEXTO_DONDE_SE_HACE } from '../lib/trabajoEquipos'
import { textoModalidadSat } from '../lib/modalidadSat'
import { CerrarTrabajo } from '../componentes/CerrarTrabajo'
import { useSesion } from '../lib/sesion'
import { AsignarTecnico } from '../componentes/Tecnicos'
import { leerPredeterminado, leerTecnicosActivos, type Tecnico } from '../lib/tecnicos'

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Madrid' })

/** Qué lleva hecho el trabajo: «1 de 3 terminados», una barra y, si los hay, «2 por entregar». */
function Avance({ t }: { t: TrabajoAbierto }) {
  const a = avanceDe(t)
  if (a.tipo === 'sin_cantidad') return <span className="suave">Sin cantidad prevista</span>
  const pct = a.total > 0 ? Math.round((a.terminados / a.total) * 100) : 0
  return (
    <div className="trab-avance">
      <span className="trab-avance-texto">{a.completo ? 'Todo terminado' : `${a.terminados} de ${a.total} terminados`}</span>
      <div className="trab-barra" role="progressbar" aria-valuemin={0} aria-valuemax={a.total} aria-valuenow={a.terminados}
        aria-label={`Terminados del trabajo ${codigoTrabajo(t.id)}`}><span style={{ width: `${pct}%` }} /></div>
      {a.porEntregar > 0 && <span className="suave pequeno">{a.porEntregar} por entregar</span>}
    </div>
  )
}

/** El plan es una referencia, no la identidad del trabajo: va con su tipo de SAT (SAT Ruta Taller, SAT Taller…) si la base ya lo da. */
function Plan({ t }: { t: TrabajoAbierto }) {
  if (!t.plan_id) return <span className="suave pequeno">Sin plan de mantenimiento</span>
  return (
    <span className="suave pequeno">
      {t.tipo === 'MANTENIMIENTO' ? 'Plan' : 'Plan asociado'} <Link to={`/planes/${t.plan_id}`} className="mono">{t.plan_id}</Link>
      {'modalidad_sat' in t && <> · <span className="trab-sat">{textoModalidadSat(t.modalidad_sat)}</span></>}
    </span>
  )
}

/** Dónde están los equipos y, en un trabajo de taller con equipos sin entrar, el acceso a darles entrada. */
function Equipos({ t }: { t: TrabajoAbierto }) {
  if (!t.equipos) return <span className="suave">No se ha podido leer</span>
  if (t.equipos.total === 0) return <span className="suave">Sin equipos contados</span>
  const lineas = lineasDondeEstan(t.equipos)
  const faltan = porDarEntrada(t.equipos, t.donde_se_hace)
  return (
    <div className="trab-equipos">
      <ul>{lineas.map((l) => <li key={l}>{l}</li>)}</ul>
      {faltan > 0 && (
        <Link className="boton secundario trab-entrada" to={`/trabajos/${t.id}/recogida`}>
          Dar entrada al taller ({faltan})
        </Link>
      )}
    </div>
  )
}

export function Trabajos({ cliente }: { cliente: SupabaseClient }) {
  const tipos = useCatalogoTipos(cliente)
  const [params, setParams] = useSearchParams()
  const { estado: sesion } = useSesion()
  const usuarioId = sesion.tipo === 'dentro' ? sesion.perfil.id : ''
  const verCerrados = params.get('estado') === 'cerrados'
  // Encargo 1 de la estructura: «Taller» deja de ser entrada del menú del PC y pasa a ser una pestaña de Trabajos
  // que monta la pantalla de siempre (sin tocarla). /taller sigue respondiendo.
  const verTaller = params.get('estado') === 'taller'
  const filtro = { tipo: params.get('tipo') ?? '', sinTecnico: params.get('sin_tecnico') === '1', texto: params.get('buscar') ?? '', listos: params.get('listos') === '1' }
  const poner = (k: string, v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v); else p.delete(k)
    setParams(p, { replace: true })
  }
  /** Cambiar de pestaña suelta «listos para cerrar»: ningún trabajo cerrado lo está, y el filtro
   *  arrastrado dejaba la lista vacía aunque hubiera trabajos que enseñar. */
  const verPestana = (v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set('estado', v); else p.delete('estado')
    p.delete('listos')
    setParams(p, { replace: true })
  }
  const [estado, setEstado] = useState<TrabajoAbierto[] | { error: string } | null>(null)
  const [recarga, setRecarga] = useState(0)
  // Con búsqueda se leen más cerrados: el buscador filtra sobre lo leído, y lo que se busca suele ser
  // antiguo. Depende de si hay texto o no, no del texto, para no releer con cada tecla.
  const buscando = filtro.texto.trim().length > 0
  const tope = buscando ? TOPE_CERRADOS_BUSCANDO : TOPE_CERRADOS
  useEffect(() => {
    let vivo = true
    setEstado(null)
    const leer = verCerrados ? leerTrabajosCerrados(cliente, buscando ? TOPE_CERRADOS_BUSCANDO : TOPE_CERRADOS) : leerTrabajosAbiertos(cliente)
    leer.then((l) => vivo && setEstado(l)).catch((e: Error) => vivo && setEstado({ error: e.message }))
    return () => { vivo = false }
  }, [cliente, recarga, verCerrados, buscando])
  // #306: asignar trabajos abiertos sin técnico (solo si la base ya lo admite).
  const [tecnicos, setTecnicos] = useState<Tecnico[] | null>(null)
  useEffect(() => {
    let vivo = true
    Promise.all([leerPredeterminado(cliente), leerTecnicosActivos(cliente)])
      .then(([pred, ts]) => { if (vivo && pred !== undefined) setTecnicos(ts) }).catch(() => undefined)
    return () => { vivo = false }
  }, [cliente])
  const lista = Array.isArray(estado) ? estado : []
  // El texto se aplica aquí (código, plan, cliente, centro o técnico); el resto de filtros, los de siempre.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  // #540: urgencia vigente de cada trabajo (con la fecha pasada, Normal). En los abiertos, lo urgente primero; el resto
  // conserva el orden de siempre (el sort es estable).
  const niveles = useNivelesUrgencia(cliente)
  const hoy = hoyMadrid()
  const urgenciaDe = (t: TrabajoAbierto) => (niveles && t.urgencia ? urgenciaVigente(t.urgencia, niveles, hoy) : null)
  const visibles = useMemo(() => {
    const l = filtrarTrabajos(lista, { ...filtro, texto: '', listos: filtro.listos && !verCerrados })
      .filter((t) => coincideBusqueda(t, filtro.texto))
    return verCerrados || !niveles ? l : [...l].sort((a, b) => compararUrgencia(urgenciaDe(a), urgenciaDe(b)))
  },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [estado, filtro.tipo, filtro.sinTecnico, filtro.texto, filtro.listos, verCerrados, niveles])
  // El cierre se ofrece solo cuando la base de datos ya da el dato (#151).
  const hayCierre = lista.some((t) => t.se_puede_cerrar !== undefined)
  // La lista se ha leído entera hasta el tope: puede haber más cerrados antiguos que no están aquí.
  const topada = verCerrados && lista.length >= tope
  // Opciones de «Tipo»: los tipos que hay en la lista, con el nombre del catálogo de la base (regla
  // de la casa: las listas de opciones no se escriben en el código). Se conserva el tipo ya filtrado
  // aunque no esté presente, para no perder el valor elegido al cambiar de pestaña.
  const opcionesTipo = useMemo(() => {
    const vistos = new Map<string, string>()
    for (const t of lista) vistos.set(t.tipo, nombreTipo(t.tipo, tipos))
    if (filtro.tipo && !vistos.has(filtro.tipo)) vistos.set(filtro.tipo, nombreTipo(filtro.tipo, tipos))
    return [...vistos].sort((a, b) => a[1].localeCompare(b[1], 'es'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, tipos, filtro.tipo])

  return (
    <section className="trabajos-abiertos">
      <p className="suave"><Link to="/">← Panel</Link></p>
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Seguir" titulo={verTaller ? 'Trabajos en el taller' : verCerrados ? 'Trabajos cerrados' : 'Trabajos abiertos'}
          sub={verCerrados
            ? 'Los últimos cerrados, los más recientes primero.'
            : 'Cada trabajo tiene su propio código; el plan es solo una referencia.'} />
        <Link className="boton" to="/trabajos/nuevo">Nuevo trabajo</Link>
      </div>
      <div className="pestanas" role="tablist" aria-label="Qué trabajos se ven">
        <button type="button" role="tab" aria-selected={!verCerrados && !verTaller} className={verCerrados || verTaller ? 'secundario' : ''}
          onClick={() => verPestana('')}>Abiertos</button>
        <button type="button" role="tab" aria-selected={verCerrados} className={verCerrados ? '' : 'secundario'}
          onClick={() => verPestana('cerrados')}>Cerrados</button>
        <button type="button" role="tab" aria-selected={verTaller} className={verTaller ? '' : 'secundario'}
          onClick={() => verPestana('taller')}>Taller</button>
      </div>
      {verTaller ? <Taller cliente={cliente} /> : <>
      <form className="filtros" onSubmit={(e) => e.preventDefault()} aria-label="Filtros">
        <label>Tipo
          <select value={filtro.tipo} onChange={(e) => poner('tipo', e.target.value)}>
            <option value="">Todos</option>
            {opcionesTipo.map(([valor, nombre]) => <option key={valor} value={valor}>{nombre}</option>)}
          </select>
        </label>
        <label className="filtro-casilla">
          <input type="checkbox" checked={filtro.sinTecnico} onChange={(e) => poner('sin_tecnico', e.target.checked ? '1' : '')} />
          Solo sin técnico
        </label>
        {hayCierre && !verCerrados && (
          <label className="filtro-casilla">
            <input type="checkbox" checked={filtro.listos} onChange={(e) => poner('listos', e.target.checked ? '1' : '')} />
            Listos para cerrar ({lista.filter((t) => t.se_puede_cerrar === true).length})
          </label>
        )}
        <label className="buscar">Buscar
          <input type="search" value={filtro.texto} placeholder="Código (T-00009), cliente, centro, plan o técnico" onChange={(e) => poner('buscar', e.target.value)} />
        </label>
      </form>
      {estado === null ? <p className="suave">Cargando…</p>
        : 'error' in estado ? <p className="error" role="alert">No se han podido leer los trabajos: {estado.error}</p>
        : (
          <>
            <p className="suave" aria-live="polite">{visibles.length === lista.length
              ? `${lista.length} ${verCerrados ? 'trabajos cerrados' : 'trabajos abiertos'}`
              : `${visibles.length} de ${lista.length} ${verCerrados ? 'trabajos cerrados' : 'trabajos abiertos'}`}</p>
            {topada && (
              <p className="aviso-linea" role="status">
                Solo se han leído los {tope} cerrados más recientes{buscando ? '' : '; al buscar se leen más'}. Puede haber otros
                más antiguos que no salen aquí ni en la búsqueda.
              </p>
            )}
            {visibles.length === 0 ? <p>{lista.length === 0
              ? (verCerrados ? 'Todavía no hay ningún trabajo cerrado.' : 'No hay trabajos abiertos.')
              : 'Ningún trabajo cumple los filtros.'}</p> : (
              <table className="lista trab-lista">
                <thead><tr><th>Trabajo</th><th>Cliente, centro y plan</th><th>Dónde están los equipos</th><th>Avance</th><th>Técnico</th><th>{verCerrados ? 'Cerrado' : 'Abierto'}</th>{hayCierre && !verCerrados && <th><span className="solo-lector">Cerrar</span></th>}</tr></thead>
                <tbody>
                  {visibles.map((t) => (
                    <tr key={t.id} className={verCerrados ? undefined : claseUrgencia(urgenciaDe(t), niveles).trim() || undefined}>
                      <td data-etiqueta="Trabajo"><div className="valor">
                        <Link className="trab-codigo mono" to={`/trabajos/${t.id}`} aria-label={`Abrir el trabajo ${codigoTrabajo(t.id)}`}>{codigoTrabajo(t.id)}</Link>
                        <div className="trab-etiquetas">
                          <Insignia tono={t.tipo === 'MANTENIMIENTO' ? 'info' : 'neutra'}>{nombreTipo(t.tipo, tipos)}</Insignia>
                          {!verCerrados && <MarcaUrgencia nivel={urgenciaDe(t)} catalogo={niveles} hasta={t.urgencia?.urgencia_hasta} />}
                          </div>
                        <div className="suave pequeno trab-donde-hace">{TEXTO_DONDE_SE_HACE[t.donde_se_hace]}
                        </div>
                      </div></td>
                      <td data-etiqueta="Cliente y centro"><div className="valor">
                        <strong className="trab-cliente">{t.cliente || (t.plan_id ? 'Cliente sin nombre' : 'Sin cliente asociado')}</strong>
                        {t.centro && <div>{t.centro}</div>}
                        <Plan t={t} />
                      </div></td>
                      <td data-etiqueta="Dónde están los equipos"><div className="valor"><Equipos t={t} /></div></td>
                      <td data-etiqueta="Avance"><div className="valor"><Avance t={t} /></div></td>
                      <td data-etiqueta="Técnico"><div className="valor">{t.tecnico ?? <>
                        <Insignia tono="aviso">Sin técnico</Insignia>
                        {!verCerrados && tecnicos && tecnicos.length > 0 && usuarioId && (
                          <AsignarTecnico cliente={cliente} usuarioId={usuarioId} trabajoId={t.id} tecnicos={tecnicos} alAsignar={() => setRecarga((n) => n + 1)} />
                        )}
                      </>}</div></td>
                      <td data-etiqueta={verCerrados ? 'Cerrado' : 'Abierto'}><div className="valor">
                        {verCerrados && !t.cerrado_en ? <span className="suave">—</span> : <>
                          {fecha(verCerrados ? t.cerrado_en! : t.abierto_en)}
                          <div className="suave pequeno">{antiguedad(verCerrados ? t.cerrado_en! : t.abierto_en)}</div>
                        </>}
                      </div></td>
                      {hayCierre && !verCerrados && (
                        <td className="acciones-trabajo">
                          {t.equipos && porDarEntrada(t.equipos, t.donde_se_hace) > 0 && <p className="suave pequeno trab-antes-cerrar">Antes hay que dar entrada de los equipos al taller.</p>}
                          <CerrarTrabajo cliente={cliente} usuarioId={usuarioId}
                            trabajo={{ trabajo_id: t.id, estado: 'ABIERTO', se_puede_cerrar: t.se_puede_cerrar, motivo_no_cerrable: t.motivo_no_cerrable }}
                            alCerrar={() => setRecarga((n) => n + 1)} />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </>}
    </section>
  )
}
