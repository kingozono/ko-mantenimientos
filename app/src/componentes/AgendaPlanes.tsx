// Agenda Planes (#337): tarjetas por mes o por trimestre con sus indicadores y, al pulsar una, la lista de planes
// del periodo. Solo lectura. Usa las filas que ya muestra la pantalla con sus filtros, así los indicadores y la lista
// coinciden. #345: administración puede mover la próxima visita de un plan a otro día («Mover a…») y ve
// sugerencias para juntar salidas de una zona en meses seguidos. Repositorio público: sin datos.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Fila } from '../lib/vencimientos'
import { fechaCorta } from '../lib/vencimientos'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { esCambioAjeno } from '../lib/datosMaestros'
import {
  NOMBRES_MES, TEXTO_TIPO, construirAgenda, indicadores, leerDatosAgenda, moverVisita, pasaDelVencimiento, sugerencias,
  textoImporte, visitasTrimestre, type DatosPlanAgenda, type FilaAgenda, type Sugerencia, type Visita,
} from '../lib/agendaPlanes'

/** Quién puede mover visitas (#345): solo administración; sin esto, la agenda es de solo lectura. */
export type Mover = { usuarioId: string; alMover: () => void }

type Props = {
  cliente: SupabaseClient
  filas: Fila[]
  anio: number
  hoy: string
  vista: 'meses' | 'trimestres'
  periodo: number | null
  alElegir: (p: number | null) => void
  mover?: Mover
}

export function AgendaPlanes({ cliente, filas, anio, hoy, vista, periodo, alElegir, mover }: Props) {
  const [datos, setDatos] = useState<Map<string, DatosPlanAgenda> | { error: string } | null>(null)
  const [lectura, setLectura] = useState(0)
  const [noOperativos, setNoOperativos] = useState(false)   // #363: BAJA, CANAL y TRASPASADO, solo si se piden
  useEffect(() => {
    let vivo = true
    leerDatosAgenda(cliente).then((d) => { if (vivo) setDatos(d) }).catch((e: Error) => { if (vivo) setDatos({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, lectura])
  // Tras mover: se vuelven a leer las fechas programadas y la pantalla recarga los vencimientos.
  const movido = mover ? { ...mover, alMover: () => { setLectura((n) => n + 1); mover.alMover() } } : undefined

  const agenda = useMemo(() => {
    if (!(datos instanceof Map)) return null
    const conDatos: FilaAgenda[] = filas.map((f) => ({ ...f, ...(datos.get(f.plan_id) ?? { fecha_programada: null, cantidad_prevista: null }) }))
    return construirAgenda(conDatos, anio, hoy, { incluirNoOperativos: noOperativos })
  }, [datos, filas, anio, hoy, noOperativos])

  if (datos === null) return <p className="suave">Preparando la agenda…</p>
  if (!(datos instanceof Map)) return <p className="error" role="alert">No se ha podido preparar la agenda: {datos.error}</p>
  if (!agenda) return null

  const periodos = vista === 'meses'
    ? NOMBRES_MES.map((n, i) => ({ nombre: `${n} ${anio}`, corto: n, visitas: agenda.meses[i] }))
    : [0, 1, 2, 3].map((t) => ({ nombre: `T${t + 1} ${anio}`, corto: `T${t + 1}`, visitas: visitasTrimestre(agenda, t) }))
  const elegido = periodo != null && periodo < periodos.length ? periodos[periodo] : null

  return (
    <div className="agenda-planes">
      <p className="suave pequeno">
        Previsión del trabajo recurrente (no es la agenda del técnico). Fecha: la programada o, si no hay, el vencimiento oficial;
        las siguientes visitas del año solo se proyectan si la periodicidad es conocida. <strong>Importe:</strong> sin IVA y no facturado;
        hoy no hay una tarifa fiable por servicio, por eso sale «Sin estimación» en vez de un precio inventado.
      </p>
      {(agenda.atrasados.length > 0 || agenda.sinFecha.length > 0) && (
        <p className="aviso-linea" role="note">
          {agenda.atrasados.length > 0 && <>{agenda.atrasados.length} {agenda.atrasados.length === 1 ? 'plan vencido o con la fecha programada pasada' : 'planes vencidos o con la fecha programada pasada'} (no se pasan a un mes futuro: están en «Lista»). </>}
          {agenda.sinFecha.length > 0 && <>{agenda.sinFecha.length} sin fecha.</>}
        </p>
      )}
      {agenda.vencidosConCita.length > 0 && (
        <p className="aviso-linea" role="note" aria-label="Vencidos con visita programada">
          {agenda.vencidosConCita.length === 1 ? '1 plan vencido tiene' : `${agenda.vencidosConCita.length} planes vencidos tienen`} una visita
          programada más adelante: sigue{agenda.vencidosConCita.length === 1 ? '' : 'n'} vencido{agenda.vencidosConCita.length === 1 ? '' : 's'} hasta
          que se haga el servicio ({agenda.vencidosConCita.map((f) => f.plan_id).join(', ')}).
        </p>
      )}
      {(agenda.noOperativos > 0 || noOperativos) && (
        <label className="pequeno">
          <input type="checkbox" checked={noOperativos} onChange={(e) => setNoOperativos(e.target.checked)} />{' '}
          Incluir planes activos en BAJA, CANAL o TRASPASADO{!noOperativos ? ` (${agenda.noOperativos} fuera de la previsión)` : ''}
        </label>
      )}
      {agenda.inactivos > 0 && (
        <p className="suave pequeno">
          {agenda.inactivos === 1 ? '1 plan inactivo' : `${agenda.inactivos} planes inactivos`} (plan, centro o cliente de baja) no
          entra{agenda.inactivos === 1 ? '' : 'n'} en la previsión; se consulta{agenda.inactivos === 1 ? '' : 'n'} en «Lista».
        </p>
      )}
      {/* #403: no debería haber filas sin plan (la vista da una por plan); si llega alguna, no se pierde en silencio. */}
      {agenda.sinPlan > 0 && (
        <p className="suave pequeno">
          {agenda.sinPlan === 1 ? '1 fila sin plan de mantenimiento no entra' : `${agenda.sinPlan} filas sin plan de mantenimiento no entran`} en
          la previsión.
        </p>
      )}
      {movido && vista === 'meses' && <Sugerencias cliente={cliente} agenda={agenda} hoy={hoy} mover={movido} />}
      <ul className={`agenda-tarjetas ${vista}`} aria-label={vista === 'meses' ? `Meses de ${anio}` : `Trimestres de ${anio}`}>
        {periodos.map((p, i) => {
          const ind = indicadores(p.visitas)
          return (
            <li key={p.nombre}>
              <button type="button" className={`agenda-tarjeta${periodo === i ? ' elegida' : ''}`} aria-expanded={periodo === i}
                aria-controls="agenda-desglose" onClick={() => alElegir(periodo === i ? null : i)}>
                <span className="agenda-periodo">{p.corto}</span>
                {ind.visitas === 0 ? <span className="suave">Sin planes previstos</span> : (
                  <dl>
                    <div><dt>Visitas</dt><dd>{ind.visitas}</dd></div>
                    <div><dt>Centros</dt><dd>{ind.centros}</dd></div>
                    <div><dt>Equipos</dt><dd>{ind.equipos}{ind.equiposParcial ? ' (parcial)' : ''}</dd></div>
                    <div><dt>Zonas</dt><dd>{ind.zonas}{ind.centrosSinZona > 0 ? ` · ${ind.centrosSinZona} sin zona` : ''}</dd></div>
                    <div className="importe"><dt>Importe previsto</dt><dd>{textoImporte(ind)}</dd></div>
                  </dl>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      {elegido && <Desglose cliente={cliente} nombre={elegido.nombre} visitas={elegido.visitas} hoy={hoy} mover={movido} alCerrar={() => alElegir(null)} />}
    </div>
  )
}

type PropsDesglose = { cliente: SupabaseClient; nombre: string; visitas: Visita[]; hoy: string; mover?: Mover; alCerrar: () => void }

function Desglose({ cliente, nombre, visitas, hoy, mover, alCerrar }: PropsDesglose) {
  const [abierta, setAbierta] = useState<string | null>(null)
  const ind = indicadores(visitas)
  // En el móvil el desglose queda debajo de las 12 tarjetas: al abrirlo, se lleva a la vista.
  const ref = useRef<HTMLElement>(null)
  useEffect(() => { if (typeof ref.current?.scrollIntoView === 'function') ref.current.scrollIntoView({ block: 'nearest' }) }, [nombre])
  return (
    <section ref={ref} id="agenda-desglose" className="bloque agenda-desglose" aria-label={`Planes de ${nombre}`}>
      <div className="titulo-con-accion">
        <h2>Planes de {nombre}</h2>
        <button type="button" className="secundario" onClick={alCerrar}>Cerrar</button>
      </div>
      {visitas.length === 0 ? <p>Sin planes previstos.</p> : (
        <>
          <p className="suave pequeno">
            {visitas.length} {visitas.length === 1 ? 'visita' : 'visitas'} · {ind.centros} {ind.centros === 1 ? 'centro' : 'centros'} ·
            equipos {ind.equipos}{ind.equiposParcial ? ' (previsión parcial: hay planes sin unidades)' : ''} · importe: {textoImporte(ind)}
          </p>
          <table className="lista">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Plan</th><th>Cliente · centro</th><th>Zona</th><th className="num">Equipos</th><th>Importe</th>{mover && <th>Mover</th>}</tr></thead>
            <tbody>
              {visitas.map((v) => (
                <tr key={`${v.plan_id}-${v.fecha}`}>
                  <td data-etiqueta="Fecha"><span className="valor">{fechaCorta(v.fecha)}</span></td>
                  <td data-etiqueta="Tipo"><span className="valor">{TEXTO_TIPO[v.tipo]}</span></td>
                  <td data-etiqueta="Plan" className="mono"><span className="valor"><Link to={`/planes/${v.plan_id}`}>{v.plan_id}</Link></span></td>
                  <td data-etiqueta="Cliente · centro"><span className="valor">{v.cliente}{v.centro ? <span className="suave"> · {v.centro}</span> : null}</span></td>
                  <td data-etiqueta="Zona"><span className="valor">{v.zona || 'Sin zona'}</span></td>
                  <td data-etiqueta="Equipos" className="num"><span className="valor">{v.equipos ?? '—'}</span></td>
                  <td data-etiqueta="Importe"><span className="valor suave">{v.importe == null ? 'Sin importe' : v.importe}</span></td>
                  {mover && (
                    <td data-etiqueta="Mover">
                      <span className="valor">
                        {!v.movible ? <span className="suave pequeno">Va con la visita anterior</span>
                          : abierta === `${v.plan_id}-${v.fecha}` ? (
                            <MoverVisita cliente={cliente} visita={v} hoy={hoy} mover={mover} alTerminar={() => setAbierta(null)} />
                          ) : (
                            <button type="button" className="secundario" aria-label={`Mover ${v.plan_id} a otro día`}
                              onClick={() => setAbierta(`${v.plan_id}-${v.fecha}`)}>Mover a…</button>
                          )}
                      </span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  )
}

/** Mover la próxima visita de un plan a otro día: guarda la fecha programada. Aviso en rojo si pasa del vencimiento. */
function MoverVisita({ cliente, visita, hoy, mover, alTerminar }: { cliente: SupabaseClient; visita: Visita; hoy: string; mover: Mover; alTerminar: () => void }) {
  const [fecha, setFecha] = useState(visita.fecha)
  const { guardar, ocupado, error } = useMover(cliente, mover)
  const tarde = pasaDelVencimiento(visita, fecha)
  const valida = /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha >= hoy
  return (
    <span className="mover-visita" role="group" aria-label={`Mover ${visita.plan_id}`}>
      <label>Nueva fecha <input type="date" value={fecha} min={hoy} onChange={(e) => setFecha(e.target.value)} /></label>
      {fecha < hoy && <span className="error pequeno">No puede ser anterior a hoy.</span>}
      {tarde && valida && (
        <span className="error pequeno" role="alert">Pasa del vencimiento ({fechaCorta(visita.vencimiento!)}): el plan quedará fuera de plazo.</span>
      )}
      <span className="botones">
        <button type="button" disabled={ocupado || !valida || fecha === visita.fecha}
          onClick={async () => { if (await guardar([visita], fecha)) alTerminar() }}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" className="secundario" disabled={ocupado} onClick={alTerminar}>Cancelar</button>
      </span>
      {error && <span className="error pequeno" role="alert">{error}</span>}
    </span>
  )
}

/**
 * Guarda una o varias visitas en la misma fecha, una a una; para en el primer error. Si ya se movió alguna
 * (P1 de revisión sobre 4ee8e7d), la agenda se recarga, el aviso separa lo movido de lo pendiente y el
 * reintento salta lo ya movido (no se vuelve a mandar con su fecha anterior).
 */
function useMover(cliente: SupabaseClient, mover: Mover) {
  const claves = useRef(new Map<string, ClaveGuardado>())
  const hechas = useRef(new Set<string>())        // plan|fecha ya guardados por este control
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function guardar(visitas: Visita[], fecha: string): Promise<boolean> {
    setOcupado(true); setError(null)
    const movidas = visitas.filter((v) => hechas.current.has(`${v.plan_id}|${fecha}`) || v.programada === fecha).map((v) => v.plan_id)
    const parcial = (fallo: Visita, motivo: string) => {
      const pendientes = visitas.filter((v) => !movidas.includes(v.plan_id)).map((v) => v.plan_id)
      setError(movidas.length === 0 ? `${fallo.plan_id}: ${motivo}`
        : `Movidas: ${movidas.join(', ')}. Sin mover: ${pendientes.join(', ')}. ${fallo.plan_id}: ${motivo} Al volver a pulsar, solo se reintenta lo pendiente.`)
      if (movidas.length > 0) mover.alMover()   // la agenda refleja lo que sí se movió
    }
    try {
      for (const v of visitas) {
        if (movidas.includes(v.plan_id)) continue
        const clave = claves.current.get(v.plan_id) ?? new ClaveGuardado()
        claves.current.set(v.plan_id, clave)
        const r = await moverVisita(cliente, mover.usuarioId, clave.para(JSON.stringify([v.plan_id, fecha, v.programada])), v, fecha)
        if (!r.error) { clave.olvidar(); hechas.current.add(`${v.plan_id}|${fecha}`); movidas.push(v.plan_id); continue }
        if (esCambioAjeno(r)) {
          clave.olvidar()
          parcial(v, 'otra persona ha cambiado su fecha; se ha vuelto a cargar, revisa y vuelve a moverla')
          mover.alMover()
          return false
        }
        if (esRechazoDefinitivo(r)) clave.olvidar()
        parcial(v, textoError(r))
        return false
      }
      mover.alMover()
      return true
    } finally {
      setOcupado(false)
    }
  }
  return { guardar, ocupado, error }
}

/** Sugerencias para juntar salidas de una zona en meses seguidos: administración decide; nada se mueve solo. */
function Sugerencias({ cliente, agenda, hoy, mover }: { cliente: SupabaseClient; agenda: ReturnType<typeof construirAgenda>; hoy: string; mover: Mover }) {
  const lista = useMemo(() => sugerencias(agenda, hoy), [agenda, hoy])
  const [ignoradas, setIgnoradas] = useState<Set<string>>(new Set())
  const visibles = lista.filter((s) => !ignoradas.has(claveSugerencia(s)))
  if (visibles.length === 0) return null
  return (
    <details className="bloque agenda-sugerencias">
      <summary>Sugerencias para juntar salidas por zona ({visibles.length})</summary>
      <p className="suave pequeno">Propuestas para hacer una sola salida por zona en meses seguidos. Solo la próxima visita de cada plan se puede mover. Nada se mueve sin pulsar «Mover».</p>
      <ul className="lista-sugerencias" aria-label="Sugerencias por zona">
        {visibles.map((s) => (
          <FilaSugerencia key={claveSugerencia(s)} cliente={cliente} s={s} mover={mover}
            alIgnorar={() => setIgnoradas((x) => new Set(x).add(claveSugerencia(s)))} />
        ))}
      </ul>
    </details>
  )
}

// Sin la lista de planes: tras un guardado parcial la sugerencia se recalcula con lo pendiente y conserva su aviso.
const claveSugerencia = (s: Sugerencia) => `${s.zona}|${s.desde}|${s.a}`

function FilaSugerencia({ cliente, s, mover, alIgnorar }: { cliente: SupabaseClient; s: Sugerencia; mover: Mover; alIgnorar: () => void }) {
  const { guardar, ocupado, error } = useMover(cliente, mover)
  const tarde = s.visitas.filter((v) => pasaDelVencimiento(v, s.fecha))
  const n = s.visitas.length
  return (
    <li>
      <p>
        <strong>Zona {s.zona}{s.zonaNombre ? ` · ${s.zonaNombre}` : ''}:</strong>{' '}
        mover {n} {n === 1 ? 'visita' : 'visitas'} de {NOMBRES_MES[s.desde].toLowerCase()} a {NOMBRES_MES[s.a].toLowerCase()} (allí ya hay {s.enDestino}),
        el {fechaCorta(s.fecha)}. Planes: {s.visitas.map((v) => v.plan_id).join(', ')}.
      </p>
      {tarde.length > 0 && (
        <p className="error pequeno" role="alert">Pasa del vencimiento: {tarde.map((v) => `${v.plan_id} (${fechaCorta(v.vencimiento!)})`).join(', ')}.</p>
      )}
      <span className="botones">
        <button type="button" disabled={ocupado} onClick={() => void guardar(s.visitas, s.fecha)}>{ocupado ? 'Moviendo…' : 'Mover'}</button>
        <button type="button" className="secundario" disabled={ocupado} onClick={alIgnorar}>Ignorar</button>
      </span>
      {error && <p className="error pequeno" role="alert">{error}</p>}
    </li>
  )
}
