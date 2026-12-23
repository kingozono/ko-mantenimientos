// Planes SAT › Borradores › uno: revisar, editar, marcar y (solo administración) autorizar o deshacer (23/12/2026).
// Los avisos y lo que ha cambiado los da la base (v_planes_borradores_filas). Repositorio público: sin datos.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../../lib/escritura'
import {
  TEXTO_ESTADO, TEXTO_NO_DEVUELVE, antesYDespues, autorizarBorrador, avisosFila, cambiarFilas, descartarBorrador, deshacerBorrador,
  leerFilas, nombreMes, plural, quitarFilas, textoCambio, textoDesplazamiento, vistas, type Borrador, type FilaBorrador,
} from '../../lib/borradorPlanes'
import { fechaCorta, type Fila } from '../../lib/vencimientos'
import { CabeceraFicha, DatoFicha, FichaV2, FilaFicha, TarjetaFicha } from '../ficha/PiezasFicha'
import { CasillaTodo } from '../ui/Casillas'
import { Insignia } from '../ui/Piezas'
import { useMovilAdmin } from '../../lib/movilAdmin'
import { AlBorrador, AvisoAnadido, Dialogo, rutaBorrador, type Borradores } from './AlBorrador'
import { TONO_ESTADO, ultimoPaso } from './BorradoresFechas'

type Vista = 'todos' | 'avisos' | 'cambiados'
type Respuesta = Awaited<ReturnType<typeof cambiarFilas>>

const RESULTADO = {
  MOVIDA: ['ok', 'Movido'], NO_AUTORIZADA: ['neutra', 'No se autorizó'], DEVUELTA: ['aviso', 'Devuelto a su fecha'], NO_DEVUELTA: ['error', 'No se devolvió'],
} as const

export function RevisionBorrador({ borradores: b, borrador, filasPlanes, hoy, alMover }: {
  borradores: Borradores; borrador: Borrador; filasPlanes: Fila[]; hoy: string; alMover: () => void
}) {
  const navegar = useNavigate()
  // 23/12: en el móvil de administración, el botón de autorizar va abajo, siempre a la vista mientras se repasan los planes.
  const movilAdmin = useMovilAdmin()
  const { quien, esAdmin, recargar } = b
  const [filas, setFilas] = useState<FilaBorrador[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  const [ocupados, setOcupados] = useState(0)          // operaciones en marcha: mientras las haya, no se autoriza
  const [vista, setVista] = useState<Vista>('todos')
  const [dialogo, setDialogo] = useState<'autorizar' | 'deshacer' | 'descartar' | 'pasar' | null>(null)
  const clave = useRef(new ClaveGuardado())
  const lectura = useRef(0)
  const abierto = borrador.estado === 'BORRADOR'

  const leer = useCallback(async () => {
    const n = ++lectura.current
    try {
      const f = await leerFilas(quien.cliente, borrador.id)
      if (n === lectura.current) setFilas(f)
    } catch (e) { if (n === lectura.current) setError(`No se han podido leer los planes del borrador: ${(e as Error).message}`) }
  }, [quien.cliente, borrador.id])
  useEffect(() => { void leer(); return () => { lectura.current++ } }, [leer, borrador.estado])

  /** Cambios pequeños (marcar, fecha, quitar): repetirlos deja lo mismo, así que cada uno lleva su clave. */
  async function cambiar(hacer: (clave: string) => Promise<Respuesta>, releer = true) {
    setOcupados((n) => n + 1); setError(null); setHecho(null)
    try {
      const r = await hacer(crypto.randomUUID())
      if (r.error) { setError(textoError(r)); await leer() } else { if (releer) await leer(); recargar() }
      return !r.error
    } finally { setOcupados((n) => n - 1) }
  }
  function marcar(planes: string[], marcada: boolean) {
    setFilas((x) => x && x.map((f) => (planes.includes(f.plan_id) ? { ...f, marcada } : f)))
    void cambiar((k) => cambiarFilas(quien, k, borrador.id, planes, { marcada }), false)
  }
  /** Autorizar, deshacer y descartar: la misma clave mientras no se sepa el resultado. */
  async function decidir(huella: string, hacer: (clave: string) => Promise<Respuesta>, alAcabar: (datos: unknown) => void) {
    setOcupados((n) => n + 1); setError(null); setHecho(null)
    try {
      const r = await hacer(clave.current.para(huella))
      if (!r.error) { clave.current.olvidar(); setDialogo(null); alAcabar(r.data); recargar(); await leer(); return }
      // 40001: algo ha cambiado y la base no ha tocado nada (PostgREST lo da como 5xx, pero es una respuesta segura).
      if (esRechazoDefinitivo(r) || r.error.code === '40001') clave.current.olvidar()
      setDialogo(null); setError(r.error.code === '40001' ? r.error.message ?? 'Algo ha cambiado: no se ha movido nada.' : textoError(r))
      recargar(); await leer()
    } finally { setOcupados((n) => n - 1) }
  }

  const lista = filas ?? []
  const marcadas = lista.filter((f) => f.marcada)
  const mueven = abierto ? marcadas : lista.filter((f) => f.resultado === 'MOVIDA')
  const paradas = lista.filter((f) => textoCambio(f) != null)
  const paradasMarcadas = paradas.filter((f) => f.marcada)
  const conAvisos = lista.filter((f) => conAvisosVivos(f) && avisosFila(f).length > 0)
  const visibles = vista === 'avisos' ? conAvisos : vista === 'cambiados' ? paradas : lista
  const devolver = mueven.filter((f) => f.no_se_devuelve == null)
  const noDevolver = mueven.filter((f) => f.no_se_devuelve != null)
  const sinAutorizar = lista.filter((f) => f.resultado === 'NO_AUTORIZADA' && f.fecha_propuesta >= hoy && f.fecha_actual !== f.fecha_propuesta)
  const meses = useMemo(() => (abierto && marcadas.length > 0 && filasPlanes.length > 0 ? antesYDespues(filasPlanes, marcadas, hoy) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [abierto, filas, filasPlanes, hoy])

  const botonAutorizar = (
    <button type="button" disabled={ocupados > 0 || marcadas.length === 0 || paradasMarcadas.length > 0} onClick={() => setDialogo('autorizar')}>
      Autorizar y mover {plural(marcadas.length, 'plan', 'planes')}
    </button>
  )
  return (
    <FichaV2>
      <CabeceraFicha volver={<Link to={rutaBorrador()}>← Borradores</Link>} etiqueta="Borrador de fechas" titulo={borrador.nombre}
        insignias={<Insignia tono={TONO_ESTADO[borrador.estado]}>{TEXTO_ESTADO[borrador.estado]}</Insignia>}
        secundaria={ultimoPaso(borrador)}
        accion={filas && (abierto || (borrador.estado === 'AUTORIZADO' && esAdmin)) ? (
          <section className="fv-tarjeta fv-ahora" aria-label="Qué toca ahora">
            {abierto ? <>
              {esAdmin ? (movilAdmin ? <p>Repasa los planes y autoriza con el botón de abajo.</p> : <div className="fv-ahora-acciones">{botonAutorizar}</div>) : <FilaFicha tono="info">Lo autoriza administración. Aquí puedes prepararlo.</FilaFicha>}
              {paradasMarcadas.length > 0
                ? <FilaFicha tono="error">{plural(paradasMarcadas.length, 'plan marcado ha cambiado o tiene', 'planes marcados han cambiado o tienen')} la fecha pasada: revísalo{paradasMarcadas.length === 1 ? '' : 's'}, desmárcalo{paradasMarcadas.length === 1 ? '' : 's'} o quítalo{paradasMarcadas.length === 1 ? '' : 's'}.</FilaFicha>
                : <p className="suave pequeno">Hasta entonces ningún plan cambia de fecha.</p>}
            </> : <>
              <p>{devolver.length > 0 ? 'Si te has equivocado, puedes devolver los planes a la fecha que tenían.' : 'Ya no se puede deshacer: todos los planes han cambiado después.'}</p>
              {devolver.length > 0 && <button type="button" className="secundario" disabled={ocupados > 0} onClick={() => setDialogo('deshacer')}>Deshacer este lote</button>}
            </>}
          </section>
        ) : undefined}
        datos={filas && <>
          <DatoFicha etiqueta="Planes" valor={lista.length}>{abierto ? 'en el borrador' : 'en el lote'}</DatoFicha>
          <DatoFicha etiqueta={abierto ? 'Marcados para autorizar' : 'Se movieron'} valor={abierto ? marcadas.length : borrador.movidos}>
            {abierto ? (lista.length > marcadas.length ? `${lista.length - marcadas.length} sin marcar` : 'todos') : borrador.estado === 'DESCARTADO' ? 'se descartó sin mover nada' : `de ${lista.length}`}</DatoFicha>
          <DatoFicha etiqueta="Con avisos" valor={conAvisos.length}>{conAvisos.length > 0 ? 'conviene mirarlos' : 'nada que mirar'}</DatoFicha>
          {borrador.estado === 'DESHECHO'
            ? <DatoFicha etiqueta="Devueltos" valor={borrador.devueltos}>{borrador.no_devueltos > 0 ? `${borrador.no_devueltos} no se pudieron devolver` : 'todos'}</DatoFicha>
            : borrador.estado === 'AUTORIZADO'
              ? <DatoFicha etiqueta="Cambiados después" valor={noDevolver.length}>{noDevolver.length > 0 ? 'no se podrán devolver' : 'ninguno'}</DatoFicha>
              : <DatoFicha etiqueta="Han cambiado" valor={paradas.length}>desde que se añadieron</DatoFicha>}
        </>} />
      <AvisoAnadido borradores={b} />
      {error && <p className="error" role="alert">{error}</p>}
      {hecho && <FilaFicha tono="info" rol="status">{hecho}</FilaFicha>}
      {!filas ? !error && <p className="suave">Leyendo los planes…</p> : lista.length === 0 ? (
        <TarjetaFicha titulo="Planes"><p className="suave">Este borrador está vacío.{abierto ? ' Añade planes desde Planes SAT.' : ''}</p></TarjetaFicha>
      ) : <>
        {meses.length > 0 && (
          <TarjetaFicha titulo="Antes y después" dato="Visitas de toda la cartera en cada mes, con los planes marcados">
            <ul className="fv-bf-meses">
              {meses.map((m) => (
                <li key={m.mes}>
                  <h3>{nombreMes(m.mes)}</h3>
                  <p className="fv-bf-mes-cifras"><span className="solo-lector">Antes </span>{m.antes}<span aria-hidden="true"> → </span><span className="solo-lector">, después </span><strong>{m.despues}</strong></p>
                  <p>{m.llegan > 0 ? `Llegan ${m.llegan}` : ''}{m.llegan > 0 && m.salen > 0 ? ' · ' : ''}{m.salen > 0 ? `Salen ${m.salen}` : ''}{m.llegan + m.salen === 0 ? 'Cambian de día' : ''}</p>
                </li>
              ))}
            </ul>
          </TarjetaFicha>
        )}
        <TarjetaFicha titulo="Planes" clase="fv-bf-planes" dato={abierto ? undefined : plural(lista.length, 'plan', 'planes')}>
          <div className="fv-bf-vistas" role="group" aria-label="Qué planes se ven">
            {(abierto || conAvisos.length > 0) && ([['todos', 'Todos', lista.length], ['avisos', 'Con avisos', conAvisos.length], ['cambiados', 'Han cambiado', paradas.length]] as const)
              .filter(([v]) => v !== 'cambiados' || abierto).map(([v, t, n]) => (
                <button key={v} type="button" className="secundario" aria-pressed={vista === v} onClick={() => setVista(v)}>{t} ({n})</button>
              ))}
          </div>
          {visibles.length === 0 ? <p className="suave">Ninguno.</p> : (
            <table className="fv-bf-tabla">
              <thead><tr>
                {abierto && <th className="fv-bf-c-marca"><CasillaTodo etiqueta="Marcar todos los que se ven" todas={visibles.every((f) => f.marcada)} algunas={visibles.some((f) => f.marcada) && !visibles.every((f) => f.marcada)}
                  alCambiar={(m) => marcar(visibles.filter((f) => f.marcada !== m).map((f) => f.plan_id), m)} /></th>}
                <th>Plan</th><th>Zona</th><th>Vence</th><th>Fecha de visita</th><th>{abierto ? 'Avisos' : 'Resultado y avisos'}</th>
                {abierto && <th><span className="solo-lector">Quitar</span></th>}
              </tr></thead>
              <tbody>
                {visibles.map((f) => (
                  <FilaPlan key={f.id} f={f} abierto={abierto} hoy={hoy} ocupado={ocupados > 0} alMarcar={(m) => marcar([f.plan_id], m)}
                    alCambiar={(c) => cambiar((k) => cambiarFilas(quien, k, borrador.id, [f.plan_id], c))}
                    alQuitar={() => void cambiar((k) => quitarFilas(quien, k, borrador.id, [f.plan_id]))} />
                ))}
              </tbody>
            </table>
          )}
        </TarjetaFicha>
      </>}
      {sinAutorizar.length > 0 && !abierto && (
        <FilaFicha tono="neutra" accion={<button type="button" className="secundario" onClick={() => setDialogo('pasar')}>Llevarlos a otro borrador</button>}>
          {plural(sinAutorizar.length, 'plan se quedó', 'planes se quedaron')} sin autorizar.
        </FilaFicha>
      )}
      {abierto && (esAdmin || borrador.creado_por === quien.usuarioId) && (
        <div className="fv-anular"><button type="button" className="secundario peligro" disabled={ocupados > 0} onClick={() => setDialogo('descartar')}>Descartar el borrador</button></div>
      )}
      {movilAdmin && abierto && esAdmin && lista.length > 0 && <div className="ma-autorizar">{botonAutorizar}</div>}

      {dialogo === 'autorizar' && (
        <Dialogo titulo={`¿Mover ${plural(marcadas.length, 'plan', 'planes')} de fecha?`} ancho ocupado={ocupados > 0} alCerrar={() => setDialogo(null)}>
          <Resumen filas={marcadas} />
          <ul className="borrador-lista-corta" aria-label="Planes que se mueven">
            {marcadas.map((f) => <li key={f.id}><span><strong className="mono">{f.plan_id}</strong> {f.cliente}</span><span>{fechaCorta(f.fecha_partida)} → <strong>{fechaCorta(f.fecha_propuesta)}</strong></span></li>)}
          </ul>
          <p className="suave pequeno">Se mueven todos a la vez o ninguno. El vencimiento no cambia. Queda anotado que lo autorizas tú, y después se puede deshacer.</p>
          <div className="botones">
            <button type="button" disabled={ocupados > 0} onClick={() => void decidir(JSON.stringify(['autorizar', borrador.id, vistas(marcadas)]),
              (k) => autorizarBorrador(quien, k, borrador.id, marcadas), (d) => { setHecho(`Hecho: ${plural((d as { movidos: number }).movidos, 'plan movido', 'planes movidos')} de fecha.`); alMover() })}>
              {ocupados > 0 ? 'Moviendo…' : `Autorizar y mover ${plural(marcadas.length, 'plan', 'planes')}`}
            </button>
            <button type="button" className="secundario" disabled={ocupados > 0} onClick={() => setDialogo(null)}>Cancelar</button>
          </div>
        </Dialogo>
      )}
      {dialogo === 'deshacer' && (
        <Dialogo titulo="¿Deshacer este lote?" ancho ocupado={ocupados > 0} alCerrar={() => setDialogo(null)}>
          <p>{plural(devolver.length, 'plan vuelve', 'planes vuelven')} a la fecha que {devolver.length === 1 ? 'tenía' : 'tenían'} antes de autorizar.</p>
          <ul className="borrador-lista-corta" aria-label="Planes que vuelven a su fecha">
            {devolver.map((f) => <li key={f.id}><span><strong className="mono">{f.plan_id}</strong> {f.cliente}</span><span>{fechaCorta(f.fecha_propuesta)} → <strong>{f.fecha_anterior ? fechaCorta(f.fecha_anterior) : 'sin fecha puesta'}</strong></span></li>)}
          </ul>
          {noDevolver.length > 0 && <>
            <p className="error pequeno">No se {noDevolver.length === 1 ? 'puede' : 'pueden'} devolver y se {noDevolver.length === 1 ? 'queda como está' : 'quedan como están'}:</p>
            <ul className="borrador-lista-corta" aria-label="Planes que no se devuelven">
              {noDevolver.map((f) => <li key={f.id}><strong className="mono">{f.plan_id}</strong><span>{TEXTO_NO_DEVUELVE[f.no_se_devuelve!]}</span></li>)}
            </ul>
          </>}
          <div className="botones">
            <button type="button" className="peligro" disabled={ocupados > 0} onClick={() => void decidir(JSON.stringify(['deshacer', borrador.id]),
              (k) => deshacerBorrador(quien, k, borrador.id), (d) => {
                const x = d as { devueltos: number; no_devueltos: { plan_id: string }[] }
                setHecho(`Deshecho: ${plural(x.devueltos, 'plan ha vuelto', 'planes han vuelto')} a su fecha.${x.no_devueltos.length > 0 ? ` No se han devuelto: ${x.no_devueltos.map((p) => p.plan_id).join(', ')}.` : ''}`)
                alMover()
              })}>{ocupados > 0 ? 'Deshaciendo…' : 'Deshacer el lote'}</button>
            <button type="button" className="secundario" disabled={ocupados > 0} onClick={() => setDialogo(null)}>Cancelar</button>
          </div>
        </Dialogo>
      )}
      {dialogo === 'descartar' && (
        <Dialogo titulo="¿Descartar el borrador?" ocupado={ocupados > 0} alCerrar={() => setDialogo(null)}>
          <p>Ningún plan cambia. El borrador queda en el historial y ya no se podrá autorizar.</p>
          <div className="botones">
            <button type="button" className="peligro" disabled={ocupados > 0} onClick={() => void decidir(JSON.stringify(['descartar', borrador.id]),
              (k) => descartarBorrador(quien, k, borrador.id), () => navegar(rutaBorrador()))}>Descartar</button>
            <button type="button" className="secundario" disabled={ocupados > 0} onClick={() => setDialogo(null)}>Cancelar</button>
          </div>
        </Dialogo>
      )}
      {dialogo === 'pasar' && (
        <Dialogo titulo={`Llevar ${plural(sinAutorizar.length, 'plan', 'planes')} a otro borrador`} alCerrar={() => setDialogo(null)}>
          <AlBorrador borradores={b} filas={sinAutorizar.map((f) => ({ plan_id: f.plan_id, antes: f.fecha_actual, fecha: f.fecha_propuesta }))} alTerminar={() => setDialogo(null)}
            otras={<button type="button" className="secundario" onClick={() => setDialogo(null)}>Cancelar</button>} />
        </Dialogo>
      )}
    </FichaV2>
  )
}

/** Los avisos (salida, trabajo, llamar al cliente…) son los de ahora: en un borrador ya deshecho o descartado no dicen nada. */
const conAvisosVivos = (f: FilaBorrador) => f.borrador_estado === 'BORRADOR' || (f.borrador_estado === 'AUTORIZADO' && f.resultado === 'MOVIDA')

/** Lo que hay que saber antes de confirmar, en cifras. */
function Resumen({ filas }: { filas: FilaBorrador[] }) {
  const n = (c: (f: FilaBorrador) => boolean) => filas.filter(c).length
  const lineas = ([
    [n((f) => f.visita_confirmada), 'con la visita ya confirmada: hay que llamar al cliente', 'con la visita ya confirmada: hay que llamar a los clientes'],
    [n((f) => f.fuera_de_margen), 'fuera del margen de su vencimiento'],
    [n((f) => f.pasa_del_vencimiento), 'después de su vencimiento'],
    [n((f) => f.salidas.length > 0), 'en una salida ya preparada: hay que cambiarla también allí'],
    [n((f) => f.trabajos_abiertos.length > 0), 'con un trabajo abierto'],
  ] as [number, string, string?][]).filter(([x]) => x > 0)
  return lineas.length === 0 ? <p>Sin avisos importantes.</p> : (
    <ul className="borrador-resumen" aria-label="Avisos del lote">{lineas.map(([x, uno, varios]) => <li key={uno}><strong>{x}</strong> {x === 1 ? uno : varios ?? uno}</li>)}</ul>
  )
}

function FilaPlan({ f, abierto, hoy, ocupado, alMarcar, alCambiar, alQuitar }: {
  f: FilaBorrador; abierto: boolean; hoy: string; ocupado: boolean; alMarcar: (m: boolean) => void
  alCambiar: (c: { fecha?: string; revisada?: true }) => Promise<boolean>; alQuitar: () => void
}) {
  const [fecha, setFecha] = useState(f.fecha_propuesta)
  // Si al releer llega otra fecha propuesta, manda esa. Sin efecto: así no pisa lo que se acaba de escribir.
  const [leida, setLeida] = useState(f.fecha_propuesta)
  if (leida !== f.fecha_propuesta) { setLeida(f.fecha_propuesta); setFecha(f.fecha_propuesta) }
  const parada = textoCambio(f)
  const valida = /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha >= hoy && fecha < '2100'
  const avisos = conAvisosVivos(f) ? avisosFila(f) : []
  return (
    <tr className={parada ? 'fv-bf-cambiada' : abierto && !f.marcada ? 'fv-bf-sin-marcar' : undefined}>
      {abierto && <td className="fv-bf-c-marca"><input type="checkbox" checked={f.marcada} aria-label={`Autorizar ${f.plan_id}`} onChange={(e) => alMarcar(e.target.checked)} /></td>}
      <td className="fv-bf-c-plan">
        <Link to={`/planes/${f.plan_id}`}>{f.plan_id}</Link>
        <span>{f.cliente}</span>
        <span className="suave">{f.centro || '—'}{f.poblacion ? ` · ${f.poblacion}` : ''}</span>
      </td>
      <td className="fv-bf-c-zona" data-etiqueta="Zona">{f.zona_codigo ? <>{f.zona_codigo}{f.zona_nombre && <span className="suave">{f.zona_nombre}</span>}</> : '—'}</td>
      <td className="fv-bf-c-vence" data-etiqueta="Vence">{fechaCorta(f.vencimiento)}</td>
      <td className="fv-bf-c-fecha" data-etiqueta="Fecha de visita">
        <span className="fv-bf-cambio">
          <span>{f.fecha_partida ? fechaCorta(f.fecha_partida) : 'Sin fecha'}</span>
          <span aria-hidden="true">→</span>
          {abierto
            ? <input type="date" aria-label={`Fecha propuesta de ${f.plan_id}`} value={fecha} min={hoy} onChange={(e) => setFecha(e.target.value)} />
            : <strong>{fechaCorta(f.fecha_propuesta)}</strong>}
        </span>
        <span className="suave">{textoDesplazamiento(f.desplazamiento)}{f.fecha_anterior ? '' : f.fecha_partida ? ' del vencimiento' : ''}</span>
        {abierto && fecha !== f.fecha_propuesta && (
          <span className="fv-bf-guardar">
            <button type="button" disabled={ocupado || !valida} onClick={() => void alCambiar({ fecha })}>Guardar fecha</button>
            <button type="button" className="secundario" onClick={() => setFecha(f.fecha_propuesta)}>Dejarla</button>
          </span>
        )}
        {f.motivo && <span className="fv-bf-motivo">{f.motivo}</span>}
      </td>
      <td className="fv-bf-c-avisos">
        {parada && (
          <div className="fv-bf-parada">
            <strong>{parada}</strong>
            {!f.cambios.includes('BAJA') && f.cambios.length > 0 && f.fecha_actual !== f.fecha_propuesta && (
              <button type="button" className="secundario" disabled={ocupado} onClick={() => void alCambiar({ revisada: true })}>Lo he visto: mantener la propuesta</button>
            )}
            {f.fecha_actual === f.fecha_propuesta && <span>Ya tiene la fecha propuesta: quítalo.</span>}
          </div>
        )}
        {f.resultado && <Insignia tono={RESULTADO[f.resultado][0]}>{RESULTADO[f.resultado][1]}</Insignia>}
        {f.resultado === 'NO_DEVUELTA' && f.resultado_motivo && <span className="suave">{TEXTO_NO_DEVUELVE[f.resultado_motivo]}</span>}
        {f.no_se_devuelve && <span className="suave">No se podrá devolver: {TEXTO_NO_DEVUELVE[f.no_se_devuelve]}</span>}
        {avisos.length > 0 && <ul aria-label={`Avisos de ${f.plan_id}`}>{avisos.map((a) => <li key={a.clave} className={`fv-bf-aviso tono-${a.tono}`} title={a.detalle}>{a.texto}</li>)}</ul>}
        {!parada && !f.resultado && avisos.length === 0 && <span className="suave">Sin avisos</span>}
      </td>
      {abierto && <td className="fv-bf-c-quitar"><button type="button" className="secundario" disabled={ocupado} aria-label={`Quitar ${f.plan_id} del borrador`} onClick={alQuitar}>Quitar</button></td>}
    </tr>
  )
}
