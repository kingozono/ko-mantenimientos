// Mantenimiento en el centro (#245, decisión de administración 07/12/2026). Desde la parada de la ruta:
// terminar los equipos uno a uno o con «Todo hecho», registrar el resultado (completo o parcial: la misma
// operación de siempre) o, si no se ha podido hacer, «No realizado» + posponer la parada con su motivo (#235).
// Todo va por la cola del móvil y funciona sin cobertura con la copia del trabajo. Repositorio público: sin datos.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useCola } from '../lib/cola/ProveedorCola'
import { TEXTO_ESTADO, type Anotacion } from '../lib/cola/tipos'
import { haceDeTecnico, useSesion } from '../lib/sesion'
import { hoyEnEspana } from '../lib/salidas'
import { TEXTO_SITUACION } from '../lib/recogida'
import { cargarEntrega, guardarCopiaEntrega, leerCopiaEntrega, nombreFilaEntrega, type TrabajoEntrega } from '../lib/entrega'
import { textoMotivo } from '../lib/posponer'
import { FormPosponer } from '../componentes/FormPosponer'
import { FirmaCliente, TEXTO_SERVICIO_CENTRO, type ResultadoFirma } from '../componentes/FirmaCliente'
import { useFirmaServicioDisponible } from '../lib/firmaDisponible'
import { JustificantesTrabajo } from '../componentes/JustificantesTrabajo'
import { RecuperarJustificante } from '../componentes/RecuperarJustificante'
import { marcarPendiente, quitarPendiente, textoFalloJustificante } from '../lib/cola/justificantePendiente'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia } from '../componentes/ui/Piezas'
import { textoParadaCancelada, useParadaCancelada } from '../lib/paradaCancelada'

const HECHAS = ['TERMINADO', 'ENTREGADO']
const OPERACIONES = ['trabajo_equipo_terminar', 'trabajo_registrar_resultado', 'trabajo_no_realizado']
const anotacionDelTrabajo = (a: Anotacion, trabajoId: number) =>
  OPERACIONES.includes(a.operacion) && Number(a.args.trabajo_id) === trabajoId
const CLASE: Record<Anotacion['estado'], string> = {
  PENDIENTE: 'estado-ambar', REGISTRADA: 'estado-verde', CONFLICTO: 'estado-azul', RECHAZADA: 'estado-rojo',
}
const esSinRed = (m: string) => /failed to fetch|networkerror|network request failed|load failed/i.test(m) || !navigator.onLine

type Estado = { tipo: 'cargando' } | { tipo: 'ok'; trabajo: TrabajoEntrega; copia: string | null } | { tipo: 'no_existe' }
  | { tipo: 'sin_datos'; mensaje: string }

export function MantenimientoCentro({ cliente }: { cliente: SupabaseClient }) {
  const { estado: sesion } = useSesion()
  const { trabajoId } = useParams()
  if (sesion.tipo !== 'dentro' || !haceDeTecnico(sesion.perfil.rol)) {
    return <section><h1>Solo para el técnico</h1><p>Esta pantalla es del técnico (y de administración).</p></section>
  }
  return <Pantalla key={`${sesion.perfil.id}:${trabajoId}`} cliente={cliente} trabajoId={Number(trabajoId)} usuarioId={sesion.perfil.id} />
}

function Pantalla({ cliente, trabajoId, usuarioId }: { cliente: SupabaseClient; trabajoId: number; usuarioId: string }) {
  const { anotaciones, anotar, anotarJustificante } = useCola()
  // F-17: sin servidor que admita el justificante de SERVICIO no se ofrece la firma; el resultado se anota
  // como siempre. Se pregunta por esa capacidad concreta, no por la general de recogidas y entregas: si no,
  // una app publicada antes que la migración encolaría una firma que el servidor rechaza para siempre.
  const firmaDisponible = useFirmaServicioDisponible(cliente)
  const [firmando, setFirmando] = useState(false)
  const [params] = useSearchParams()
  const paradaId = Number(params.get('parada')) || null
  const paradaCancelada = useParadaCancelada(cliente, usuarioId, paradaId)   // F1 (#310): la oficina la canceló
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [noRealizado, setNoRealizado] = useState(false)
  useEffect(() => { setNoRealizado(false) }, [paradaId])   // F1e: el formulario abierto para una parada no pasa a la siguiente
  const [completoManual, setCompletoManual] = useState<'si' | 'no' | ''>('')
  const anotacionesRef = useRef(anotaciones)
  anotacionesRef.current = anotaciones
  const [reflejadas, setReflejadas] = useState<ReadonlySet<string>>(new Set())

  // El frontend puede adelantarse a la migración. No se debe encolar una operación que la BD
  // todavía no conoce. Si ya la confirmó, conserva esa confirmación para trabajar sin cobertura.
  const [noRealizadoDisponible, setNoRealizadoDisponible] = useState(false)
  const desdeRuta = paradaId !== null
  useEffect(() => {
    let activa = true
    const clave = `komto:capacidad:no-realizado:${usuarioId}:${desdeRuta ? 'ruta' : 'trabajo'}`
    const antesConfirmada = () => {
      try { return localStorage.getItem(clave) === '1' } catch { return false }
    }
    const comprobar = async () => {
      try {
        const { data, error } = await cliente.rpc('fn_mantenimiento_centro_disponible', { p_desde_ruta: desdeRuta })
        if (!activa) return
        const disponible = error ? esSinRed(error.message) && antesConfirmada() : data === true
        if (!error || !esSinRed(error.message)) {
          try { if (disponible) localStorage.setItem(clave, '1'); else localStorage.removeItem(clave) } catch { /* sin almacenamiento */ }
        }
        setNoRealizadoDisponible(disponible)
      } catch (e) {
        if (activa) setNoRealizadoDisponible(esSinRed(String(e)) && antesConfirmada())
      }
    }
    void comprobar()
    window.addEventListener('online', comprobar)
    return () => { activa = false; window.removeEventListener('online', comprobar) }
  }, [cliente, usuarioId, desdeRuta])

  const leer = useCallback((silencioso = false) => {
    let vivo = true
    const vistas = new Set(anotacionesRef.current.filter((a) => anotacionDelTrabajo(a, trabajoId) && a.estado === 'REGISTRADA').map((a) => a.clave))
    if (!silencioso) setEstado({ tipo: 'cargando' })
    cargarEntrega(cliente, trabajoId).then((t) => {
      if (!vivo) return
      setReflejadas(vistas)
      if (t) guardarCopiaEntrega(usuarioId, t, vistas)
      setEstado(t ? { tipo: 'ok', trabajo: t, copia: null } : { tipo: 'no_existe' })
    }).catch((e: Error) => {
      if (!vivo || silencioso) return
      const m = String(e?.message ?? e)
      const c = esSinRed(m) ? leerCopiaEntrega(usuarioId, trabajoId) : null
      if (c) { setReflejadas(new Set(c.reflejadas)); setEstado({ tipo: 'ok', trabajo: c.trabajo, copia: c.leida_en }) }
      else setEstado({ tipo: 'sin_datos', mensaje: m })
    })
    return () => { vivo = false }
  }, [cliente, trabajoId, usuarioId])
  useEffect(() => leer(), [leer])

  // Las anotaciones de este trabajo (las que llevan trabajo_id en sus datos).
  const delTrabajo = anotaciones.filter((a) => anotacionDelTrabajo(a, trabajoId))
  const aplazamientos = anotaciones.filter((a) => paradaId != null && a.operacion === 'parada_posponer' && Number(a.args.parada_id) === paradaId)
  const nuevas = delTrabajo.filter((a) => a.estado === 'REGISTRADA' && !reflejadas.has(a.clave)).map((a) => a.clave).join(',')
  const hayDatos = estado.tipo === 'ok'
  useEffect(() => { if (nuevas && hayDatos) return leer(true) }, [nuevas, hayDatos, leer])

  if (!Number.isInteger(trabajoId) || trabajoId <= 0) return <section><h1>Trabajo no válido</h1></section>
  if (estado.tipo === 'cargando') return <p className="suave">Cargando el trabajo…</p>
  if (estado.tipo === 'no_existe') return <section><h1>Trabajo {trabajoId}</h1><p>No existe o no es tuyo.</p></section>
  if (estado.tipo === 'sin_datos') {
    return <section><h1>Trabajo {trabajoId}</h1><p className="aviso-linea" role="status">No se ha podido leer el trabajo ({estado.mensaje}). <button className="secundario" onClick={() => { leer() }}>Reintentar</button></p></section>
  }
  const { trabajo, copia } = estado
  // Solo «Mantenimiento en el centro» (#245): una reparación o un trabajo de taller abierto por URL no ofrece
  // nada aquí (el servidor también lo rechaza). Sin el dato del lugar, tampoco.
  if (trabajo.tipo !== 'MANTENIMIENTO' || trabajo.donde_se_hace !== 'CENTRO') {
    return (
      <section>
        <h1>Trabajo {trabajoId}</h1>
        <p role="alert">Este trabajo no es un mantenimiento en el centro: aquí no se registra nada.</p>
        <Link to="/ruta" className="boton secundario">Volver a la ruta</Link>
      </section>
    )
  }
  const abierto = trabajo.estado === 'ABIERTO'
  const puede = abierto && !paradaCancelada   // una parada cancelada por la oficina no se registra desde la app
  const etiqueta = `${trabajo.plan_id} · trabajo ${trabajoId}`
  // Una fila con «Hecho» ya anotado (y no rechazado) no se ofrece otra vez hasta releer.
  const terminadaAqui = (filaId: number) => delTrabajo.find((a) => a.operacion === 'trabajo_equipo_terminar'
    && Number(a.args.trabajo_equipo_id) === filaId && a.estado !== 'RECHAZADA' && !(a.estado === 'REGISTRADA' && reflejadas.has(a.clave)))
  const pendientes = trabajo.filas.filter((f) => !HECHAS.includes(f.situacion) && !terminadaAqui(f.id))
  const resultadoAqui = delTrabajo.find((a) => a.operacion === 'trabajo_registrar_resultado'
    && a.estado !== 'RECHAZADA' && !(a.estado === 'REGISTRADA' && reflejadas.has(a.clave)))
  const sinCantidad = trabajo.nivel_detalle === 'SIN_CANTIDAD'
  const esCompleto = sinCantidad ? completoManual === 'si' : pendientes.length === 0
  const noRealizadoAqui = delTrabajo.find((a) => a.operacion === 'trabajo_no_realizado' && a.estado !== 'RECHAZADA')
  const rechazadas = [...delTrabajo, ...aplazamientos].filter((a) => a.estado === 'RECHAZADA')
  const paradaAplazadaAqui = aplazamientos.find((a) => a.estado !== 'RECHAZADA')
  // Un rechazo es terminal en la cola. La recuperación crea una anotación nueva solo
  // para el paso rechazado, conservando sus argumentos y sin reenviar el paso registrado.
  const ultimaRechazada = (filas: Anotacion[]) =>
    filas.filter((a) => a.estado === 'RECHAZADA').reduce<Anotacion | undefined>(
      (ultima, a) => !ultima || a.orden > ultima.orden ? a : ultima, undefined)
  const recuperarAplazamiento = noRealizadoAqui?.estado === 'REGISTRADA' && !paradaAplazadaAqui
    ? ultimaRechazada(aplazamientos) : undefined
  const recuperarNoRealizado = paradaAplazadaAqui?.estado === 'REGISTRADA' && !noRealizadoAqui
    ? ultimaRechazada(delTrabajo.filter((a) => a.operacion === 'trabajo_no_realizado')) : undefined

  async function hacer(f: () => Promise<unknown>, ok: string) {
    setOcupado(true); setError(null); setAviso(null)
    try { await f(); setAviso(ok) } catch (e) { setError((e as Error).message) } finally { setOcupado(false) }
  }
  // Lo que se le enseña al cliente al firmar: SOLO los equipos atendidos, no todos los del trabajo.
  // (P1 del dictamen de #525: en un resultado parcial se le enseñaban también los pendientes, y el cliente
  // podía firmar que se habían atendido equipos que no se terminaron.)
  // Un trabajo «sin cantidad» no tiene lista, así que la cantidad la escribe el técnico en el propio
  // formulario de firma (cantidad 0 la pide).
  const pendienteId = new Set(pendientes.map((f) => f.id))
  const filasFirmadas = trabajo.filas.filter((f) => !pendienteId.has(f.id))
  const lineasFirma = filasFirmadas.map((f) => ({ texto: nombreFilaEntrega(f), cantidad: f.cantidad, equipo_id: f.equipo_id }))
  const cantidadFirma = filasFirmadas.reduce((s, f) => s + f.cantidad, 0)
  // Con los equipos contados y ninguno atendido no hay nada que acreditar: no se pide firma.
  // La cantidad a mano del formulario está reservada a los trabajos «sin cantidad», que no tienen lista
  // posible; aquí dejaría al cliente firmar un servicio del que no consta que se hiciera nada.
  const nadaQueAcreditar = !sinCantidad && filasFirmadas.length === 0
  const argsResultado = { trabajo_id: trabajoId, fecha: hoyEnEspana(), notas: null,
    ...(sinCantidad ? { completo: esCompleto } : {}) }

  // F-17: el servicio se hace delante del cliente y no sale nada del centro, así que el justificante es
  // la única prueba de la visita. Va detrás del resultado (si el resultado no se aplica, el justificante tampoco).
  const registrarConJustificante = ({ firma, motivo, cantidad }: ResultadoFirma) => hacer(async () => {
    const op = await anotar('trabajo_registrar_resultado', argsResultado, `Resultado · ${etiqueta}`)
    setFirmando(false)
    const filas = filasFirmadas.map((f) => f.id)
    const datos = { operacion: op, trabajo_id: trabajoId, tipo: 'SERVICIO' as const, filas, cantidad }
    // Si falla solo el guardado del justificante, queda constancia para volver a firmar sin repetir el resultado.
    marcarPendiente({ datos, lineas: lineasFirma, etiqueta, texto: TEXTO_SERVICIO_CENTRO })
    try {
      await anotarJustificante({ ...datos, motivo, vistos: lineasFirma, texto: TEXTO_SERVICIO_CENTRO }, firma,
        `Justificante de servicio (${firma ? 'firmado' : 'sin firma'}) · ${etiqueta}`)
    } catch (e) { throw new Error(textoFalloJustificante('SERVICIO', e)) }
    quitarPendiente(op)
    setCompletoManual('')
  }, `Resultado anotado ${firma ? 'con la firma del cliente' : 'sin firma'}. Se envía solo en cuanto haya cobertura.`)

  const registrarSinJustificante = () => hacer(async () => {
    await anotar('trabajo_registrar_resultado', argsResultado, `Resultado · ${etiqueta}`)
    setCompletoManual('')
  }, 'Resultado anotado. Se envía solo en cuanto haya cobertura.')

  const terminar = (filas: typeof pendientes) => hacer(async () => {
    for (const f of filas) {
      await anotar('trabajo_equipo_terminar', { trabajo_id: trabajoId, trabajo_equipo_id: f.id, fecha: hoyEnEspana() },
        `Hecho · ${nombreFilaEntrega(f)} · ${etiqueta}`)
    }
  }, filas.length === 1 ? 'Anotado como hecho.' : `Anotados ${filas.length} como hechos.`)

  return (
    <section className="centro">
      <TituloSeccion etiqueta="Mantenimiento en el centro" titulo={`Trabajo ${trabajoId}`}
        sub={<><span className="mono">{trabajo.plan_id}</span> · {trabajo.cliente}{trabajo.centro ? ` · ${trabajo.centro}` : ''}</>} />
      {copia && <p className="aviso-linea" role="status">Sin conexión: según la lectura de las {new Date(copia).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}. Lo que anotes se envía solo.</p>}
      {aviso && <p className="aviso-linea" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {rechazadas.map((a) => <p key={a.clave} className="error pequeno">No se aplicó «{a.descripcion.split(' · ')[0]}»: {a.ultimo_error}</p>)}
      {!abierto && <p className="error">El trabajo está {trabajo.estado.toLowerCase()}: no admite anotaciones.</p>}
      {paradaCancelada && <p className="error" role="alert">{textoParadaCancelada('no se pueden registrar los equipos, el resultado ni «No realizado» de este mantenimiento')}</p>}

      <div className="bloque">
        <h2>Equipos</h2>
        {trabajo.filas.length === 0 && <p className="suave">El trabajo no tiene equipos contados: registra el resultado diciendo si está completo.</p>}
        <ul className="lista-equipos">
          {trabajo.filas.map((f) => {
            const anotada = terminadaAqui(f.id)
            return (
              <li key={f.id} aria-label={nombreFilaEntrega(f)}>
                <div className="equipo-cabeza">
                  <span>{nombreFilaEntrega(f)}</span>
                  {anotada
                    ? <span className={`estado ${CLASE[anotada.estado]}`}>Hecho · {TEXTO_ESTADO[anotada.estado]}</span>
                    : <Insignia tono={HECHAS.includes(f.situacion) ? 'ok' : 'neutra'}>{TEXTO_SITUACION[f.situacion]}</Insignia>}
                </div>
                {puede && !anotada && !HECHAS.includes(f.situacion) && (
                  <button className="secundario" disabled={ocupado} onClick={() => void terminar([f])}
                          aria-label={`Equipo hecho: ${nombreFilaEntrega(f)}`}>Equipo hecho</button>
                )}
              </li>
            )
          })}
        </ul>
        {puede && pendientes.length > 1 && (
          <button className="boton-grande" disabled={ocupado} onClick={() => void terminar(pendientes)}>{`Todo hecho (${pendientes.length})`}</button>
        )}
      </div>

      <div className="bloque">
        <h2>Resultado</h2>
        {resultadoAqui ? (
          <p>Resultado anotado <span className={`estado ${CLASE[resultadoAqui.estado]}`}>{TEXTO_ESTADO[resultadoAqui.estado]}</span></p>
        ) : trabajo.resultado === 'REALIZADO' ? (
          <p>Ya está registrado como realizado.</p>
        ) : (
          <>
            {sinCantidad && (
              <fieldset disabled={ocupado || !puede}>
                <legend>¿Está completo el servicio?</legend>
                <label><input type="radio" name="completo-centro" checked={completoManual === 'si'}
                  onChange={() => setCompletoManual('si')} /> Sí, completo</label>
                {' '}
                <label><input type="radio" name="completo-centro" checked={completoManual === 'no'}
                  onChange={() => setCompletoManual('no')} /> No, queda parte</label>
              </fieldset>
            )}
            <p className="suave pequeno">{sinCantidad && !completoManual
              ? 'Indica si el servicio está completo.'
              : esCompleto
                ? 'Todo hecho: el servicio queda realizado y renueva el vencimiento del plan.'
                : sinCantidad ? 'El servicio quedará como parcial.' : `Quedan ${pendientes.length} por hacer: el servicio quedará como parcial.`}</p>
            {firmando ? (
              // F-17: antes de dar el servicio por registrado, el cliente firma lo que se le ha hecho (o «Sin firma» con motivo).
              <FirmaCliente titulo="Justificante de servicio" lineas={lineasFirma} cantidad={cantidadFirma}
                botonConfirmar="Guardar el justificante" desactivado={ocupado} texto={TEXTO_SERVICIO_CENTRO}
                alConfirmar={registrarConJustificante} alCancelar={() => setFirmando(false)} />
            ) : (
              <>
              {nadaQueAcreditar && firmaDisponible && (
                <p className="aviso-linea" role="status">
                  No hay ningún equipo hecho todavía, así que no hay nada que el cliente pueda firmar.
                  Marca al menos uno como terminado si quieres su firma.
                </p>
              )}
              <button className="boton-grande" disabled={ocupado || !puede || (sinCantidad && !completoManual)}
                onClick={() => { if (firmaDisponible && !nadaQueAcreditar) { setAviso(null); setError(null); setFirmando(true) } else void registrarSinJustificante() }}>
                {sinCantidad && !completoManual ? 'Registrar el resultado del servicio' : esCompleto ? 'Mantenimiento hecho' : 'Anotar servicio parcial'}
              </button>
              </>
            )}
          </>
        )}
      </div>

      <div className="bloque">
        <h2>No se ha podido hacer</h2>
        {recuperarNoRealizado ? (
          <>
            <p>Aplazamiento registrado. Falta anotar «No realizado».</p>
            <button type="button" className="secundario"
              disabled={ocupado || !puede || !noRealizadoDisponible || !!resultadoAqui || trabajo.resultado === 'REALIZADO'}
              onClick={() => void hacer(() => anotar(recuperarNoRealizado.operacion, recuperarNoRealizado.args,
                recuperarNoRealizado.descripcion), '«No realizado» anotado de nuevo; no se ha repetido el aplazamiento.')}>
              Reintentar solo «No realizado»
            </button>
          </>
        ) : noRealizadoAqui ? (
          <>
            <p>«No realizado» anotado <span className={`estado ${CLASE[noRealizadoAqui.estado]}`}>{TEXTO_ESTADO[noRealizadoAqui.estado]}</span></p>
            {paradaAplazadaAqui && <p>Aplazamiento <span className={`estado ${CLASE[paradaAplazadaAqui.estado]}`}>{TEXTO_ESTADO[paradaAplazadaAqui.estado]}</span></p>}
            {recuperarAplazamiento && (
              <button type="button" className="secundario" disabled={ocupado || !puede || !noRealizadoDisponible}
                onClick={() => void hacer(() => anotar(recuperarAplazamiento.operacion, recuperarAplazamiento.args,
                  recuperarAplazamiento.descripcion), 'Aplazamiento anotado de nuevo; no se ha repetido «No realizado».')}>
                Reintentar solo el aplazamiento
              </button>
            )}
          </>
        ) : !noRealizadoDisponible ? (
          <p className="suave pequeno">«No realizado» aún no está disponible. Con cobertura, vuelve a abrir esta pantalla para comprobarlo.</p>
        ) : !noRealizado || !puede ? (
          // Con la parada cancelada (también si llega con el formulario ya abierto) no hay formulario: solo el botón, desactivado.
          <button className="secundario" disabled={ocupado || !puede || !!resultadoAqui || trabajo.resultado === 'REALIZADO'} onClick={() => setNoRealizado(true)}>No realizado</button>
        ) : (
          <FormPosponer etiqueta="No realizado" textoBoton="Anotar «No realizado»" onCancelar={() => setNoRealizado(false)}
            onPosponer={(motivo, notas) => hacer(async () => {
              const texto = `${textoMotivo(motivo)}${notas ? ` · ${notas}` : ''}`
              await anotar('trabajo_no_realizado', { trabajo_id: trabajoId, fecha: hoyEnEspana(), notas: texto }, `No realizado · ${etiqueta}`)
              // Y además se pospone la parada de la ruta, con el mismo motivo (#235).
              if (paradaId && !paradaAplazadaAqui) await anotar('parada_posponer', { parada_id: paradaId, motivo, notas: notas || null }, `Pospuesta · ${trabajo.plan_id}`)
              setNoRealizado(false)
            }, paradaId && !paradaAplazadaAqui ? '«No realizado» y aplazamiento anotados. La oficina pondrá la nueva fecha cuando se apliquen.' : '«No realizado» anotado.')} />
        )}
      </div>

      {/* F-17: si el resultado se anotó pero su justificante no, aquí se vuelve a firmar sin repetir el resultado. */}
      <RecuperarJustificante trabajoId={trabajoId} />
      <JustificantesTrabajo cliente={cliente} trabajoId={trabajoId} />
    </section>
  )
}
