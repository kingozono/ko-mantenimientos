// Pantalla del técnico: entrega (#31). Entregar al cliente los equipos terminados y registrar el
// resultado del trabajo. Las dos cosas van por la cola del móvil y funcionan sin cobertura: sin
// cobertura se usa la copia del trabajo guardada en el móvil la última vez que se leyó, para que el
// técnico elija QUÉ equipos entrega (la entrega siempre lleva sus id: nunca «todo lo terminado»).
// 25/12/2026 (administración: «algún botón que haga 2 pasos»): con todo terminado y entregándolo todo, un solo botón entrega,
// registra el resultado y, si es oficina o administración, cierra el trabajo. Son las mismas operaciones, una detrás de otra: cada
// quien solo hace las que ya podía (el técnico no cierra; la oficina no registra el resultado). «Solo entregar» sigue estando.
// El ajuste de alcance (con motivo) necesita cobertura: no está en la cola; va directo, pero con la
// misma comprobación de cuenta y el mismo token fijado que la cola.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { FirmaCliente, textoAcreditado, type ResultadoFirma } from '../componentes/FirmaCliente'
import { useFirmaDisponible } from '../lib/firmaDisponible'
import { JustificantesTrabajo } from '../componentes/JustificantesTrabajo'
import { RecuperarJustificante } from '../componentes/RecuperarJustificante'
import { AYUDA_FOTO_EQUIPO, FotosRegistro, TEXTO_FOTO_EQUIPO } from '../componentes/FotosRegistro'
import { marcarPendiente, quitarPendiente, textoFalloJustificante } from '../lib/cola/justificantePendiente'
import { useCola } from '../lib/cola/ProveedorCola'
import { textoParadaCancelada, useParadaCancelada } from '../lib/paradaCancelada'
import { SaltoTrasConfirmar } from '../componentes/SiguienteParada'
import { TEXTO_ESTADO, type Anotacion } from '../lib/cola/tipos'
import { haceDeTecnico, useSesion } from '../lib/sesion'
import { hoyEnEspana } from '../lib/salidas'
import { sumarDias } from '../lib/fechas'
import { CambiarEquipo } from '../componentes/CambiarEquipo'
import { AvisosDelCliente } from '../componentes/AvisoDelCliente'
import { sinContestar, useAvisosDeTrabajos } from '../lib/avisosTrabajo'
import { useHayTabla } from '../lib/tablaNueva'
import { leerPrestamos, TABLA_PRESTAMOS, type Prestamo } from '../lib/prestamos'
import { TEXTO_SITUACION, cargarAyudaIdentificar, type Modelo, resumenDetalle, TEXTO_NIVEL, filaEntregable, mantenidoEnCentro } from '../lib/recogida'
import { cargarEntrega, errorEnvio, guardarCopiaEntrega, guardarPrestamosEnCopia, leerCopiaEntrega, medioPorDefecto, nombreFilaEntrega, textoEnvio, textoResultado,
  TEXTO_MEDIO, useMedioEntregaDisponible, type MedioEntrega, type TrabajoEntrega } from '../lib/entrega'
import { llevaResultado } from '../lib/pasoTrabajo'
import { cerrarTrabajo } from '../lib/cerrarTrabajo'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { CODIGO_OTRA_CUENTA, rpcComoUsuario } from '../lib/cola/envio'
import { CabeceraTrabajo } from '../componentes/CabeceraTrabajo'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import { CasillaTodo, conMayus, estadoTodas, marcarTodas, pulsarConRango, sinSeleccionarTexto } from '../componentes/ui/Casillas'

const TONO_SITUACION: Record<string, TonoInsignia> = {
  EN_CLIENTE: 'neutra', RECOGIDO: 'info', EN_TALLER: 'info', PARCIAL: 'aviso', TERMINADO: 'ok', ENTREGADO: 'ok',
}

type Estado =
  | { tipo: 'cargando' }
  | { tipo: 'ok'; trabajo: TrabajoEntrega; copia: string | null }   // copia: hora de la lectura guardada
  | { tipo: 'no_existe' }
  | { tipo: 'sin_datos'; sinRed: boolean; mensaje: string }

const CLASE: Record<Anotacion['estado'], string> = {
  PENDIENTE: 'estado-ambar', REGISTRADA: 'estado-verde', CONFLICTO: 'estado-azul', RECHAZADA: 'estado-rojo',
}
const esSinRed = (m: string) => /failed to fetch|networkerror|network request failed|load failed/i.test(m) || !navigator.onLine

export function Entrega({ cliente }: { cliente: SupabaseClient }) {
  const { estado: sesion } = useSesion()
  const { trabajoId } = useParams()
  // La oficina también registra entregas (decisión 07/12/2026, #247): solo la entrega, no el resultado.
  if (sesion.tipo !== 'dentro' || !(haceDeTecnico(sesion.perfil.rol) || sesion.perfil.rol === 'oficina')) {
    return <section><h1>Solo para el técnico</h1><p>Esta pantalla es del técnico (y de administración).</p></section>
  }
  const deOficina = sesion.perfil.rol === 'administracion' || sesion.perfil.rol === 'oficina'
  // Una pantalla por usuario y trabajo: al cambiar de trabajo o de cuenta se monta otra, sin borradores.
  return <PantallaEntrega key={`${sesion.perfil.id}:${trabajoId}`} cliente={cliente}
    trabajoId={Number(trabajoId)} usuarioId={sesion.perfil.id}
    soloEntregar={!haceDeTecnico(sesion.perfil.rol)} admin={sesion.perfil.rol === 'administracion'}
    puedeMensajeria={deOficina} puedeCerrar={deOficina} />
}

function PantallaEntrega({ cliente, trabajoId, usuarioId, soloEntregar = false, admin = false, puedeMensajeria = false, puedeCerrar = false }: {
  /** Oficina y administración: pueden cerrar el trabajo (fn_trabajo_cerrar). */
  puedeCerrar?: boolean
  cliente: SupabaseClient; trabajoId: number; usuarioId: string
  /** Oficina y administración: pueden registrar un envío por mensajería (como el resto de los transportes). */
  puedeMensajeria?: boolean
  /** Oficina: solo entregar (sin resultado ni ajuste de alcance). */
  soloEntregar?: boolean
  /** Administración: sin límite de días hacia atrás en la fecha de entrega. */
  admin?: boolean
}) {
  const [params] = useSearchParams()
  const paradaId = Number(params.get('parada')) || null   // #310: visita de la ruta desde la que se entra
  const paradaCancelada = useParadaCancelada(cliente, usuarioId, paradaId)   // F1: la oficina la canceló
  const { anotaciones, anotar, anotarJustificante } = useCola()
  const firmaDisponible = useFirmaDisponible(cliente)   // #322: sin servidor compatible no se ofrece la firma
  // 22/12/2026: medio de la entrega (en mano, lo recoge el cliente, por mensajería). Sin servidor compatible no se ofrece.
  const medioDisponible = useMedioEntregaDisponible(cliente)
  const [medioElegido, setMedioElegido] = useState<MedioEntrega | null>(null)   // null = el propuesto
  const avisosCliente = useAvisosDeTrabajos(cliente, usuarioId, Number.isInteger(trabajoId) && trabajoId > 0 ? [trabajoId] : [])
  // 01/01/2027: dejar otro equipo en lugar del terminado, y recoger el prestado. Sin la migración en la base no se ofrece.
  const hayPrestamos = useHayTabla(cliente, TABLA_PRESTAMOS, 'id') === true
  const [prestamos, setPrestamos] = useState<Prestamo[]>([])
  const [modelos, setModelos] = useState<Modelo[]>([])
  const [agencia, setAgencia] = useState('')
  const [seguimiento, setSeguimiento] = useState('')
  const [firmando, setFirmando] = useState(false)
  // #322: lo que se enseña al cliente queda FIJO al abrir la firma: no se cambia la selección mientras firma.
  const [firmaSel, setFirmaSel] = useState<TrabajoEntrega['filas']>([])
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  const [aviso, setAviso] = useState<string | null>(null)
  const [saltoOk, setSaltoOk] = useState(false)   // #301: solo tras confirmar la entrega
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  // Filas terminadas que NO se entregan ahora (por defecto se entregan todas).
  const [seQuedan, setSeQuedan] = useState<ReadonlySet<number>>(new Set())
  const ultimaPulsada = useRef<number | null>(null)
  const [completo, setCompleto] = useState<'' | 'si' | 'no'>('')
  const [periodicidad, setPeriodicidad] = useState('')
  const [notas, setNotas] = useState('')
  // Fecha de entrega (#247): hoy por defecto; hasta 30 días atrás (administración sin límite); nunca futura.
  const [fechaEntrega, setFechaEntrega] = useState(hoyEnEspana)
  // Lo que va detrás de la entrega, fijado al pulsar el botón (null: solo entregar).
  const [seguido, setSeguido] = useState<Seguido | null>(null)
  // El cierre espera a que el servidor confirme la entrega, su justificante y el resultado (`claves`).
  const [cierre, setCierre] = useState<Cierre>(null)
  const claveCierre = useRef(new ClaveGuardado())
  const errorFecha = textoErrorFecha(fechaEntrega, hoyEnEspana(), admin)

  const anotacionesRef = useRef(anotaciones)
  anotacionesRef.current = anotaciones
  const [reflejadas, setReflejadas] = useState<ReadonlySet<string>>(new Set())
  const delTrabajo = anotaciones.filter((a) => Number(a.args.trabajo_id) === trabajoId)

  const leer = useCallback((silencioso = false) => {
    let vivo = true
    const vistas = new Set(anotacionesRef.current
      .filter((a) => Number(a.args.trabajo_id) === trabajoId && a.estado === 'REGISTRADA').map((a) => a.clave))
    if (!silencioso) setEstado({ tipo: 'cargando' })
    cargarEntrega(cliente, trabajoId)
      .then((t) => {
        if (!vivo) return
        setReflejadas(vistas)
        if (t) guardarCopiaEntrega(usuarioId, t, vistas)
        setEstado(t ? { tipo: 'ok', trabajo: t, copia: null } : { tipo: 'no_existe' })
      })
      .catch((e: Error) => {
        if (!vivo || silencioso) return
        const m = String(e?.message ?? e)
        const c = esSinRed(m) ? leerCopiaEntrega(usuarioId, trabajoId) : null
        // Con la copia, lo que esa lectura ya incluía sigue contando como reflejado (si no, una entrega
        // o un resultado ya confirmados se verían «en curso» y bloquearían la siguiente sin cobertura).
        if (c) { if (c.prestamos) setPrestamos(c.prestamos); setReflejadas(new Set(c.reflejadas)); setEstado({ tipo: 'ok', trabajo: c.trabajo, copia: c.leida_en }) }
        else setEstado({ tipo: 'sin_datos', sinRed: esSinRed(m), mensaje: m })
      })
    return () => { vivo = false }
  }, [cliente, trabajoId, usuarioId])
  useEffect(() => leer(), [leer])

  // Confirmada por el servidor después de leer: se vuelve a leer (sin «Cargando…»).
  const claveNuevas = delTrabajo.filter((a) => a.estado === 'REGISTRADA' && !reflejadas.has(a.clave)).map((a) => a.clave).join(',')
  const hayDatos = estado.tipo === 'ok'
  useEffect(() => { if (claveNuevas && hayDatos) return leer(true) }, [claveNuevas, hayDatos, leer])

  // Los prestados que siguen en el centro: se vuelven a leer con el trabajo (sin cobertura queda lo último leído).
  const leidoEn = estado.tipo === 'ok' ? estado.trabajo : null
  useEffect(() => {
    if (!hayPrestamos || !leidoEn) return
    let vivo = true
    leerPrestamos(cliente, trabajoId).then((p) => { if (vivo && p) { setPrestamos(p); guardarPrestamosEnCopia(usuarioId, trabajoId, p) } }).catch(() => { /* se queda lo último leído */ })
    return () => { vivo = false }
  }, [cliente, trabajoId, usuarioId, hayPrestamos, leidoEn])
  const conTerminados = !!leidoEn?.filas.some((f) => f.situacion === 'TERMINADO' && f.equipo_id != null)
  useEffect(() => {
    if (!hayPrestamos || !conTerminados) return
    let vivo = true
    cargarAyudaIdentificar(cliente, trabajoId).then((a) => { if (vivo) setModelos(a.modelos) }).catch(() => { /* se teclea */ })
    return () => { vivo = false }
  }, [cliente, trabajoId, hayPrestamos, conTerminados])

  const cerrar = useCallback(async () => {
    setCierre({ tipo: 'cerrando' })
    const k = claveCierre.current
    const r = await cerrarTrabajo(cliente, usuarioId, k.para(String(trabajoId)), trabajoId, '')
    if (!r.error) { k.olvidar(); setCierre({ tipo: 'cerrado' }); leer(true); return }
    if (esRechazoDefinitivo(r)) k.olvidar()
    setCierre({ tipo: 'fallo', texto: textoError(r), reintentar: true })
  }, [cliente, usuarioId, trabajoId, leer])
  useEffect(() => {
    if (cierre?.tipo !== 'esperando') return
    const suyas = cierre.claves.map((c) => anotaciones.find((a) => a.clave === c))
    if (suyas.some((a) => a?.estado === 'RECHAZADA' || a?.estado === 'CONFLICTO')) {
      setCierre({ tipo: 'fallo', texto: 'Alguna de las anotaciones no se ha aplicado.', reintentar: false })
    } else if (suyas.every((a) => a?.estado === 'REGISTRADA')) void cerrar()
  }, [cierre, anotaciones, cerrar])

  if (!Number.isInteger(trabajoId) || trabajoId <= 0) return <section><h1>Trabajo no válido</h1></section>
  if (estado.tipo === 'cargando') return <p className="suave">Cargando el trabajo…</p>
  if (estado.tipo === 'no_existe') return <section><h1>Trabajo {trabajoId}</h1><p>No existe o no es tuyo.</p></section>

  const trabajo = estado.tipo === 'ok' ? estado.trabajo : null
  const copia = estado.tipo === 'ok' ? estado.copia : null
  const abierto = trabajo == null || trabajo.estado === 'ABIERTO'
  const etiqueta = trabajo ? `${trabajo.plan_id} · trabajo ${trabajoId}` : `trabajo ${trabajoId}`
  const sinReflejar = (a: Anotacion) => a.estado === 'PENDIENTE' || (a.estado === 'REGISTRADA' && !reflejadas.has(a.clave))
  const entregas = delTrabajo.filter((a) => a.operacion === 'trabajo_entregar')
  const entregaEnCurso = entregas.find(sinReflejar)
  const resultados = delTrabajo.filter((a) => a.operacion === 'trabajo_registrar_resultado')
  const resultadoEnCurso = resultados.find(sinReflejar)
  const rechazadas = delTrabajo.filter((a) => a.estado === 'RECHAZADA'
    && ['trabajo_entregar', 'trabajo_registrar_resultado', 'trabajo_entregar_otro', 'prestamo_recoger'].includes(a.operacion))
  // Otro equipo anotado y aún sin reflejar: su fila no se entrega ni se vuelve a cambiar hasta que el servidor responda.
  const otrosEnCurso = new Set(delTrabajo.filter((a) => a.operacion === 'trabajo_entregar_otro' && sinReflejar(a)).map((a) => Number(a.args.trabajo_equipo_id)))
  const recogiendo = new Set(delTrabajo.filter((a) => a.operacion === 'prestamo_recoger' && sinReflejar(a)).map((a) => Number(a.args.prestamo_id)))

  // Lo que se entrega: lo terminado; en un trabajo del CENTRO, solo lo que sigue bajo custodia del taller (P1 sobre c7f7b3f, #554).
  // Lo mantenido en el cliente también queda TERMINADO, pero no se entrega: ya está allí.
  const terminadas = trabajo ? trabajo.filas.filter((f) => filaEntregable(trabajo, f) && !otrosEnCurso.has(f.id)) : []
  // Las casillas marcan lo que se entrega (= lo terminado que no «se queda»), con Mayús + clic y «todo».
  const idsTerminadas = terminadas.map((f) => f.id)
  const seEntregan = new Set(idsTerminadas.filter((id) => !seQuedan.has(id)))
  const ponerEntregan = (s: Set<number>) => setSeQuedan(new Set(idsTerminadas.filter((id) => !s.has(id))))
  const todasEntrega = estadoTodas(idsTerminadas, seEntregan)
  const aEntregar = terminadas.filter((f) => !seQuedan.has(f.id))
  // Si mientras se firma algún equipo de los enseñados deja de estar terminado (datos nuevos), no se confirma.
  const selCambiada = firmando && firmaSel.some((f) => !terminadas.some((t) => t.id === f.id))
  const sinCantidad = trabajo != null && trabajo.alcance == null
  // Medio de la entrega: el elegido o el propuesto (por mensajería si el plan es de mensajería y quien entrega puede registrarla).
  const medio: MedioEntrega | null = !medioDisponible ? null : medioElegido ?? medioPorDefecto(trabajo?.por_agencia, puedeMensajeria)
  const porMensajeria = medio === 'MENSAJERIA'
  const errorDelEnvio = porMensajeria ? errorEnvio(agencia, seguimiento) : null
  const conMedio = (args: Record<string, unknown>) => medio == null ? args
    : porMensajeria ? { ...args, medio, agencia: agencia.trim(), seguimiento: seguimiento.trim() || null } : { ...args, medio }

  // ¿Se puede hacer todo seguido? Todo terminado, se entrega todo y no queda nada más en el taller.
  const todoListo = !!trabajo && abierto && !sinCantidad && trabajo.completo && llevaResultado(trabajo.tipo) && !resultadoEnCurso && otrosEnCurso.size === 0
    && terminadas.length > 0 && aEntregar.length === terminadas.length
    && !trabajo.filas.some((f) => f.situacion === 'EN_CLIENTE' || f.situacion === 'RECOGIDO' || f.situacion === 'EN_TALLER' || f.situacion === 'PARCIAL')
  const conResultado = todoListo && !soloEntregar && trabajo.resultado !== 'REALIZADO'
  const ofrecido: Seguido | null = !todoListo || !(conResultado || (puedeCerrar && trabajo.resultado === 'REALIZADO')) ? null
    : { resultado: conResultado, cerrar: puedeCerrar }

  /** Periodicidad y notas del bloque de abajo, para el resultado. Devuelve el error, o los argumentos. */
  const argsDelResultado = (): { error: string } | { args: Record<string, unknown> } => {
    // #360 (P1-01): una reparación no confirma periodicidad; solo un mantenimiento realizado.
    const p = trabajo?.tipo !== 'MANTENIMIENTO' ? '' : periodicidad.trim()
    const meses = p ? Number(p) : null
    if (meses != null && (!Number.isInteger(meses) || meses < 1 || meses > 60)) return { error: 'La periodicidad va en meses, de 1 a 60.' }
    return { args: { trabajo_id: trabajoId, fecha: hoyEnEspana(), notas: notas.trim() || null, ...(meses != null ? { periodicidad_confirmada: meses } : {}) } }
  }
  /** Empieza la entrega; con `s`, seguida del resultado y del cierre. */
  const empezar = (s: Seguido | null, entregar: (s: Seguido | null) => Promise<unknown>) => {
    const r = s?.resultado ? argsDelResultado() : null
    if (r && 'error' in r) { setError(r.error); return }
    setError(null)
    const fijo = s && r ? { ...s, args: r.args } : s
    setSeguido(fijo)
    void entregar(fijo)
  }
  /**
   * Tras anotar la entrega: el resultado, a la cola detrás de ella. Un fallo aquí NUNCA interrumpe la entrega ni su justificante
   * (P1 de Codex sobre 276be89): se devuelve en `fallo` y se dice al final. `claves`: lo que el cierre tiene que esperar.
   */
  const anotarSeguido = async (s: Seguido | null, op: string): Promise<{ claves: string[]; fallo: string | null }> => {
    if (!s?.args) return { claves: [op], fallo: null }
    try {
      const res = await anotar('trabajo_registrar_resultado', s.args, `Resultado (según los equipos) · ${etiqueta}`)
      setNotas('')
      setPeriodicidad('')
      return { claves: [op, res], fallo: null }
    } catch (e) {
      return { claves: [op], fallo: `La entrega ha quedado anotada, pero el resultado no (${(e as Error)?.message ?? 'error desconocido'}). Regístralo abajo${s.cerrar ? '; el trabajo no se cierra solo' : ''}.` }
    }
  }
  /** Fin de la entrega: si el resultado falló, se dice; si no, el cierre espera a las claves. */
  const terminarSeguido = (s: Seguido | null, { claves, fallo }: { claves: string[]; fallo: string | null }) => {
    if (fallo) throw new Error(fallo)
    if (s?.cerrar) setCierre({ tipo: 'esperando', claves })
  }
  const textoSeguido = (s: Seguido | null) => (s?.resultado ? ' El resultado también queda anotado.' : '') + (s?.cerrar ? ' Al confirmarse, el trabajo se cierra solo: espera en esta pantalla.' : '')

  async function hacer(f: () => Promise<unknown>, ok: string, salto = false) {
    setOcupado(true)
    setError(null)
    setAviso(null)
    setSaltoOk(false)
    try {
      await f()
      setAviso(ok)
      if (salto) setSaltoOk(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  const recogerPrestado = (p: Prestamo) => hacer(
    () => anotar('prestamo_recoger', { trabajo_id: trabajoId, prestamo_id: p.id, fecha: fechaEntrega }, `Recogida del prestado · ${p.nombre} · ${etiqueta}`),
    'Recogida del equipo prestado anotada. Se envía sola en cuanto haya cobertura.')

  // Por el equipo original: al rectificar, su fila es otra y el préstamo sigue.
  const esSuPrestamo = (p: Prestamo, f: TrabajoEntrega['filas'][number]) => p.trabajo_equipo_id === f.id || (f.equipo_id != null && Number(p.equipo_original_id) === f.equipo_id)
  const filaPrestamo = (p: Prestamo) => (
    <div key={`p${p.id}`} className="prestamo-fila">
      <p className="pequeno"><Insignia tono="aviso">Prestado</Insignia> El cliente tiene {p.nombre} desde el {fechaCortaIso(p.dejado_en)}.</p>
      {recogiendo.has(p.id) ? <p className="suave pequeno">Recogida del prestado anotada.</p>
        : !firmando && !paradaCancelada && (
          <button type="button" className="secundario" disabled={ocupado || !!errorFecha} aria-label={`Recoger el prestado: ${p.nombre}`}
            onClick={() => void recogerPrestado(p)}>Recoger el prestado</button>
        )}
    </div>
  )

  // Justificante (#320): con firma o «Sin firma», de ESTA entrega (sus filas): una parcial tiene el suyo.
  const entregarConJustificante = ({ firma, motivo }: ResultadoFirma) => {
    // Exactamente lo que vio el cliente al firmar (firmaSel), no la selección o los datos de ahora.
    const sel = firmaSel
    if (!trabajo || sel.length === 0 || selCambiada) return Promise.resolve()
    const filas = sel.map((f) => f.id)
    const n = sel.reduce((s, f) => s + f.cantidad, 0)
    const s = seguido
    return hacer(async () => {
      const op = await anotar('trabajo_entregar', conMedio({ trabajo_id: trabajoId, fecha: fechaEntrega, filas, ...(paradaId ? { parada_id: paradaId } : {}) }),
        `Entrega${medio === 'RECOGE_CLIENTE' ? ' en el taller' : ''} (${n} ${n === 1 ? 'equipo' : 'equipos'}${fechaEntrega !== hoyEnEspana() ? `, ${fechaCortaIso(fechaEntrega)}` : ''}) · ${etiqueta}`)
      setFirmando(false)
      const datos = { operacion: op, trabajo_id: trabajoId, tipo: 'ENTREGA' as const, filas, cantidad: n }
      // #322: si falla solo el guardado del justificante, queda constancia para volver a firmar sin repetir la entrega.
      const vistos = sel.map((f) => ({ texto: nombreFilaEntrega(f), cantidad: 1, equipo_id: f.equipo_id }))
      marcarPendiente({ datos, lineas: vistos, etiqueta })
      const hecho = await anotarSeguido(s, op)
      try {
        hecho.claves.push(await anotarJustificante({ ...datos, motivo, vistos, texto: textoAcreditado('Justificante de entrega') }, firma, `Justificante de entrega (${firma ? 'firmado' : 'sin firma'}) · ${etiqueta}`))
      } catch (e) { throw new Error(textoFalloJustificante('ENTREGA', e)) }
      quitarPendiente(op)
      terminarSeguido(s, hecho)
    }, `Entrega anotada${firma ? ' con la firma del cliente' : ' sin firma'}. Se envía sola en cuanto haya cobertura.${textoSeguido(s)}`, true)
  }

  // #322: sin firma disponible en el servidor, la entrega se anota como siempre (siempre con las filas elegidas).
  const entregarSinJustificante = (s: Seguido | null = null) => {
    if (!trabajo || aEntregar.length === 0) return Promise.resolve()
    const n = aEntregar.reduce((t, f) => t + f.cantidad, 0)
    return hacer(
      async () => {
        const op = await anotar('trabajo_entregar', conMedio({ trabajo_id: trabajoId, fecha: fechaEntrega, filas: aEntregar.map((f) => f.id), ...(paradaId ? { parada_id: paradaId } : {}) }),
        `Entrega${medio === 'RECOGE_CLIENTE' ? ' en el taller' : ''} (${n} ${n === 1 ? 'equipo' : 'equipos'}${fechaEntrega !== hoyEnEspana() ? `, ${fechaCortaIso(fechaEntrega)}` : ''}) · ${etiqueta}`)
        terminarSeguido(s, await anotarSeguido(s, op))
      },
      `Entrega anotada. Se envía sola en cuanto haya cobertura.${textoSeguido(s)}`,
      true,
    )
  }

  // 22/12/2026: por mensajería no se pide firma ni hay justificante: consta el envío (agencia y nº de seguimiento) y la fecha
  // de envío es la de entrega (D-T3: entregado al dárselo a la agencia). El servidor crea el transporte «en camino».
  const entregarPorMensajeria = (s: Seguido | null = null) => {
    if (!trabajo || aEntregar.length === 0 || errorDelEnvio) return Promise.resolve()
    const n = aEntregar.reduce((s, f) => s + f.cantidad, 0)
    return hacer(
      async () => {
        const op = await anotar('trabajo_entregar', conMedio({ trabajo_id: trabajoId, fecha: fechaEntrega, filas: aEntregar.map((f) => f.id), ...(paradaId ? { parada_id: paradaId } : {}) }),
        `Envío por mensajería (${n} ${n === 1 ? 'equipo' : 'equipos'}${fechaEntrega !== hoyEnEspana() ? `, ${fechaCortaIso(fechaEntrega)}` : ''}) · ${textoEnvio(agencia, seguimiento).replace('Enviado por mensajería · ', '')} · ${etiqueta}`)
        terminarSeguido(s, await anotarSeguido(s, op))
      },
      `Envío por mensajería anotado, sin firma: ${textoEnvio(agencia, seguimiento)}. Se envía solo en cuanto haya cobertura.${textoSeguido(s)}`,
      true,
    )
  }

  const registrar = (ev: FormEvent) => {
    ev.preventDefault()
    if (sinCantidad && !completo) return
    const r = argsDelResultado()
    if ('error' in r) { setError(r.error); return }
    const args = r.args
    // Con cantidad lo calcula el servidor con los equipos terminados; sin cantidad lo dice el técnico.
    if (sinCantidad) args.completo = completo === 'si'
    const texto = sinCantidad ? (completo === 'si' ? 'completo' : 'parcial') : 'según los equipos'
    void hacer(async () => {
      await anotar('trabajo_registrar_resultado', args, `Resultado (${texto}) · ${etiqueta}`)
      setNotas('')
      setPeriodicidad('')
      setCompleto('')
    }, 'Resultado anotado. Se envía solo en cuanto haya cobertura.')
  }

  const efectoSeguido = !ofrecido || !trabajo ? null
    : [ofrecido.resultado ? `Registra también el resultado. ${textoResultado(trabajo, true).linea} La periodicidad y las notas de abajo, si las escribes, van con él.` : null,
      ofrecido.cerrar ? 'Cierra el trabajo: después el técnico ya no puede rectificarlo.' : null].filter(Boolean).join(' ')
  // Regla 11.7: una sola acción destacada. Mientras haya equipos terminados por entregar, la principal es «Entregar»;
  // registrar el resultado queda en segundo plano (mismo botón y misma operación, solo cambia su aspecto).
  const entregaPorHacer = !!trabajo && !entregaEnCurso && terminadas.length > 0 && abierto
  return (
    <section className="entrega">
      <CabeceraTrabajo etiqueta="Entrega" trabajoId={trabajoId} tipo={trabajo?.tipo} supabase={cliente}
        cliente={trabajo?.cliente} centro={trabajo?.centro} planId={trabajo ? trabajo.plan_id : undefined}
        accion={<Link className="cab-trabajo-enlace" to="/anotaciones">Ver anotaciones</Link>} />
      {estado.tipo === 'sin_datos' && (
        <p className="aviso-linea" role="status">
          {estado.sinRed ? 'Sin conexión no se pueden leer los equipos del trabajo.' : `No se han podido leer los equipos del trabajo (${estado.mensaje}).`}
          {' '}Para entregar hay que elegir los equipos: abre el trabajo una vez con cobertura y quedará guardado en este móvil.
          {' '}<button className="secundario" onClick={() => { leer() }}>Reintentar</button>
        </p>
      )}
      {copia && (
        <p className="aviso-linea" role="status">
          Sin conexión: equipos según la lectura de las {new Date(copia).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}.
          {' '}Elige lo que entregas; se envía sola en cuanto haya cobertura.
          {' '}<button className="secundario" onClick={() => { leer() }}>Reintentar</button>
        </p>
      )}
      {aviso && <p className="aviso-linea" role="status">{aviso}</p>}
      {saltoOk && <SaltoTrasConfirmar usuarioId={usuarioId} confirmadaId={paradaId} anotaciones={anotaciones} />}
      {error && <p className="error" role="alert">{error}</p>}
      {cierre && (
        <div className="aviso-linea" role="status">
          {cierre.tipo === 'esperando' ? <>El trabajo se cerrará al confirmarse lo anotado. Si sales antes, ciérralo después en <Link to="/trabajos">Trabajos</Link>.</>
            : cierre.tipo === 'cerrando' ? 'Cerrando el trabajo…'
            : cierre.tipo === 'cerrado' ? <>Trabajo cerrado. <Link to="/trabajos">Volver a Trabajos</Link></>
            : <>El trabajo sigue abierto: {cierre.texto}{' '}{cierre.reintentar && <button type="button" className="secundario" onClick={() => void cerrar()}>Reintentar el cierre</button>}</>}
        </div>
      )}
      {rechazadas.map((a) => (
        <p key={a.clave} className="error pequeno">No se aplicó «{a.descripcion.split(' · ')[0]}»: {a.ultimo_error}</p>
      ))}
      {trabajo && !abierto && cierre?.tipo !== 'cerrado' && <p className="error">El trabajo está {trabajo.estado.toLowerCase()}: no admite anotaciones.</p>}
      {paradaCancelada && <p className="error" role="alert">{textoParadaCancelada('no se pueden registrar ni la entrega ni su resultado')}</p>}

      <AvisosDelCliente avisos={avisosCliente} contestar desactivado={firmando || paradaCancelada} />
      <div className="bloque">
        <h2>Equipos</h2>
        {trabajo ? (
          <>
            <p className="resumen-detalle"><Insignia tono="marca">{TEXTO_NIVEL[trabajo.nivel_detalle]}</Insignia> <span>{resumenDetalle(trabajo)}</span></p>
            <p className="suave pequeno">{trabajo.terminados} terminados · {trabajo.entregados} entregados{trabajo.alcance != null ? ` · ${trabajo.pendientes} por terminar` : ''}</p>
            {terminadas.length > 1 && !entregaEnCurso && abierto && !firmando && (
              <label className="casilla-todo">
                <CasillaTodo todas={todasEntrega.todas} algunas={todasEntrega.algunas} etiqueta="Marcar todos los terminados"
                  alCambiar={(m) => { ultimaPulsada.current = null; ponerEntregan(marcarTodas(idsTerminadas, seEntregan, m)) }} />
                {' '}Todos los terminados
              </label>
            )}
            <ul className="lista-entrega">
              {trabajo.filas.map((f) => (
                <li key={f.id} className="fila-entrega">
                  {filaEntregable(trabajo, f) && !otrosEnCurso.has(f.id) && !entregaEnCurso && abierto && !firmando ? (
                    <label>
                      <input type="checkbox" checked={!seQuedan.has(f.id)} onMouseDown={sinSeleccionarTexto}
                        onChange={(e) => ponerEntregan(pulsarConRango(idsTerminadas, seEntregan, ultimaPulsada, f.id, e.target.checked, conMayus(e)))} />
                      {' '}{nombreFilaEntrega(f)}
                    </label>
                  ) : <span>{nombreFilaEntrega(f)}</span>}
                  <Insignia tono={TONO_SITUACION[f.situacion] ?? 'neutra'}>{mantenidoEnCentro(trabajo, f) ? 'Mantenido en el centro' : TEXTO_SITUACION[f.situacion]}</Insignia>
                  {/* 21/12: al entregar, con el equipo delante, la foto de dónde queda instalado y en qué estado (solo los identificados). */}
                  {abierto && f.equipo_id != null && (f.situacion === 'TERMINADO' || f.situacion === 'ENTREGADO') && (
                    <FotosRegistro tabla="trabajo_equipos" registroId={f.id} texto={TEXTO_FOTO_EQUIPO} ayuda={AYUDA_FOTO_EQUIPO}
                      descripcion={`Foto · ${nombreFilaEntrega(f)} · ${etiqueta}`} />
                  )}
                  {prestamos.filter((p) => esSuPrestamo(p, f)).map(filaPrestamo)}
                  {otrosEnCurso.has(f.id) ? <p className="suave pequeno">Has dejado otro en su lugar: anotado.</p>
                    : hayPrestamos && abierto && !paradaCancelada && !entregaEnCurso && !firmando && f.equipo_id != null && filaEntregable(trabajo, f)
                      && !prestamos.some((p) => esSuPrestamo(p, f)) && (
                      <CambiarEquipo tipo="entregar_otro" trabajoId={trabajoId} filaId={f.id} retiradoId={f.equipo_id} nombre={nombreFilaEntrega(f)}
                        etiqueta={etiqueta} modelos={modelos} fecha={fechaEntrega} desactivado={ocupado || !!errorFecha} />
                    )}
                </li>
              ))}
            </ul>
            {/* Un préstamo activo se ve siempre, aunque el original ya no salga en la lista. */}
            {prestamos.filter((p) => !trabajo.filas.some((f) => esSuPrestamo(p, f))).map(filaPrestamo)}
            {trabajo.filas.some((f) => f.situacion === 'RECOGIDO' || f.situacion === 'EN_TALLER' || f.situacion === 'PARCIAL') && (
              <p className="suave pequeno">Los que no están terminados se terminan en el <Link to="/taller">taller</Link>.</p>
            )}
          </>
        ) : <p className="suave">Sin los datos del trabajo no se ven los equipos.</p>}
      </div>

      <div className="bloque">
        <h2>Entregar</h2>
        {entregaPorHacer && !soloEntregar && sinContestar(avisosCliente, anotaciones).length > 0 && (
          <p className="aviso-linea" role="note">Falta decir arriba si lo que avisó el cliente está resuelto. Se puede entregar igual, pero el aviso quedará pendiente de la oficina.</p>
        )}
        {entregaEnCurso ? (
          <p>{entregaEnCurso.descripcion.split(' · ')[0]} <span className={`estado ${CLASE[entregaEnCurso.estado]}`}>{TEXTO_ESTADO[entregaEnCurso.estado]}</span></p>
        ) : !trabajo ? (
          <p className="suave">Sin los datos del trabajo no se puede elegir qué entregas.</p>
        ) : terminadas.length === 0 ? (
          <p className="suave">{trabajo.entregados > 0 ? 'Lo terminado ya está entregado.'
            : trabajo.filas.some((f) => mantenidoEnCentro(trabajo, f)) ? 'Lo terminado se ha mantenido en el centro: no hay equipos que entregar.'
            : 'No hay equipos terminados que entregar.'}</p>
        ) : (
          <>
          {medio && (
            <fieldset className="campo medio-entrega" disabled={firmando}>
              <legend>¿Cómo se entrega?</legend>
              {(['EN_MANO', 'RECOGE_CLIENTE', ...(puedeMensajeria ? ['MENSAJERIA' as const] : [])] as MedioEntrega[]).map((m) => (
                <label key={m}><input type="radio" name="medio-entrega" checked={medio === m} onChange={() => setMedioElegido(m)} /> {TEXTO_MEDIO[m]}</label>
              ))}
              {trabajo.por_agencia && (
                <p className="suave pequeno">{puedeMensajeria ? 'El plan es de mensajería: se propone «Por mensajería».'
                  : 'El plan es de mensajería: el envío por mensajería lo registra la oficina.'}</p>
              )}
            </fieldset>
          )}
          {porMensajeria && (
            <>
              <label className="campo">Agencia o mensajería (obligatoria)
                <input value={agencia} maxLength={100} autoComplete="off" onChange={(e) => setAgencia(e.target.value)} />
              </label>
              <label className="campo">Nº de seguimiento o expedición (recomendado)
                <input value={seguimiento} maxLength={100} autoComplete="off" onChange={(e) => setSeguimiento(e.target.value)} />
              </label>
              {!seguimiento.trim() && <p className="suave pequeno">Sin nº de seguimiento se puede registrar, pero conviene anotarlo para localizar el envío.</p>}
              <p className="suave pequeno">Por mensajería no se pide firma: el justificante será «{textoEnvio(agencia || 'agencia', seguimiento)}». Se da por entregado el día del envío.</p>
            </>
          )}
          <label className="campo">{porMensajeria ? 'Fecha de envío' : 'Fecha de entrega'}
            <input type="date" value={fechaEntrega} max={hoyEnEspana()} min={admin ? undefined : sumarDias(hoyEnEspana(), -30)}
                   disabled={firmando} onChange={(e) => setFechaEntrega(e.target.value)} />
          </label>
          {errorFecha && <p className="error pequeno" role="alert">{porMensajeria ? errorFecha.replace('fecha de entrega', 'fecha de envío').replace('una entrega', 'un envío') : errorFecha}</p>}
          {porMensajeria ? (
            <BotonesEntregar ofrecido={ofrecido} desactivado={ocupado || !abierto || paradaCancelada || aEntregar.length === 0 || !!errorFecha || !!errorDelEnvio}
              seguido={ofrecido && `Registrar envío ${ofrecido.cerrar ? 'y cerrar el trabajo' : 'y el resultado'}`} efecto={efectoSeguido}
              solo={`Registrar envío por mensajería (${aEntregar.reduce((s, f) => s + f.cantidad, 0)} de ${terminadas.reduce((s, f) => s + f.cantidad, 0)})`}
              alPulsar={(s) => empezar(s, entregarPorMensajeria)} />
          ) : firmando ? (
            <>
            <p className="suave pequeno">Mientras el cliente firma, la selección de equipos queda fija. Para cambiarla, «Cancelar».</p>
            {selCambiada && <p className="error" role="alert">Algún equipo de los que se enseñaron ha cambiado de situación. Cancela y vuelve a preparar la entrega.</p>}
            <FirmaCliente titulo={medio === 'RECOGE_CLIENTE' ? 'Justificante de entrega · lo recoge el cliente en el taller' : 'Justificante de entrega'} cantidad={firmaSel.reduce((s, f) => s + f.cantidad, 0)}
              lineas={firmaSel.map((f) => ({ texto: nombreFilaEntrega(f), cantidad: 1, equipo_id: f.equipo_id }))}
              botonConfirmar={seguido ? (seguido.cerrar ? 'Confirmar y cerrar' : 'Confirmar entrega y resultado') : 'Confirmar entrega'} desactivado={ocupado || !abierto || paradaCancelada || !!errorFecha || selCambiada}
              alConfirmar={entregarConJustificante} alCancelar={() => setFirmando(false)} />
            </>
          ) : (
          <BotonesEntregar ofrecido={ofrecido} desactivado={ocupado || !abierto || paradaCancelada || aEntregar.length === 0 || !!errorFecha}
            seguido={ofrecido && (ofrecido.cerrar ? 'Entregar y cerrar' : 'Entregar y registrar')} efecto={efectoSeguido}
            solo={`Entregar ${aEntregar.reduce((s, f) => s + f.cantidad, 0)} de ${terminadas.reduce((s, f) => s + f.cantidad, 0)}`}
            alPulsar={(s) => empezar(s, async (x) => { if (firmaDisponible) { setFirmaSel(aEntregar); setFirmando(true) } else await entregarSinJustificante(x) })} />
          )}
          </>
        )}
      </div>

      {!soloEntregar && (
      <div className="bloque">
        <h2>Resultado del trabajo</h2>
        {resultadoEnCurso ? (
          <p>{resultadoEnCurso.descripcion.split(' · ')[0]} <span className={`estado ${CLASE[resultadoEnCurso.estado]}`}>{TEXTO_ESTADO[resultadoEnCurso.estado]}</span></p>
        ) : trabajo?.resultado === 'REALIZADO' ? (
          <p>Ya está registrado como realizado.</p>
        ) : !trabajo ? (
          <p className="suave">Sin los datos del trabajo no se sabe si está completo. Regístralo al volver la cobertura.</p>
        ) : (
          <form onSubmit={registrar} aria-label="Registrar el resultado del servicio" className="form-entrega">
            {trabajo.resultado === 'PARCIAL' && <p className="suave pequeno">Ya hay un resultado parcial: si ahora está completo, regístralo de nuevo.</p>}
            {sinCantidad ? (
              <fieldset className="campo">
                <legend>¿Está completo? (obligatorio: el trabajo no tiene cantidad)</legend>
                <label><input type="radio" name="completo" checked={completo === 'si'} onChange={() => setCompleto('si')} /> Sí, completo</label>
                <label><input type="radio" name="completo" checked={completo === 'no'} onChange={() => setCompleto('no')} /> No, queda parte</label>
              </fieldset>
            ) : (
              <p>{trabajo.completo ? 'Completo: todos los equipos previstos están terminados.' : `Parcial: faltan ${trabajo.pendientes} por terminar.`}
                <span className="suave pequeno"> Lo calcula el sistema con los equipos terminados.</span></p>
            )}
            {trabajo.tipo === 'MANTENIMIENTO' && (
              <label className="campo">Periodicidad confirmada en meses (opcional)
                <input type="number" inputMode="numeric" min={1} max={60} disabled={firmando && !!seguido?.resultado} value={periodicidad} onChange={(e) => setPeriodicidad(e.target.value)} />
              </label>
            )}
            <label className="campo">Notas (opcional)
              <input value={notas} disabled={firmando && !!seguido?.resultado} onChange={(e) => setNotas(e.target.value)} />
            </label>
            {(() => {
              // #246: el botón dice lo que va a pasar (realizado y renovación, o parcial).
              const t = textoResultado(trabajo, sinCantidad ? (completo === 'si' ? true : completo === 'no' ? false : null) : trabajo.completo)
              return (
                <>
                  {(entregaEnCurso || (terminadas.length === 0 && trabajo.entregados > 0)) && (
                    <p className="pequeno" data-testid="entrega-anotada">La entrega ya está anotada. Falta registrar el resultado del servicio.</p>
                  )}
                  <p className="suave pequeno" data-testid="efecto-resultado">{t.linea}</p>
                  <div className="botones">
                    <button type="submit" className={`boton-grande${entregaPorHacer ? ' secundario' : ''}`} disabled={ocupado || !abierto || paradaCancelada || (sinCantidad && !completo)}>{t.boton}</button>
                  </div>
                </>
              )
            })()}
          </form>
        )}
      </div>
      )}

      {!soloEntregar && trabajo && abierto && !copia && (
        <AjusteAlcance cliente={cliente} trabajo={trabajo} usuarioId={usuarioId} alAjustar={() => { leer(true) }} />
      )}
      <RecuperarJustificante trabajoId={trabajoId} />
      {trabajo && <JustificantesTrabajo cliente={cliente} trabajoId={trabajoId} conEnvios />}
    </section>
  )
}

/** Lo que sigue a la entrega con el mismo botón. */
type Seguido = { resultado: boolean; cerrar: boolean
  /** El resultado, comprobado y FIJADO al pulsar: lo que se escriba mientras se firma ya no cambia nada. */
  args?: Record<string, unknown> }
type Cierre = null | { tipo: 'esperando'; claves: string[] } | { tipo: 'cerrando' } | { tipo: 'cerrado' } | { tipo: 'fallo'; texto: string; reintentar: boolean }

/** El botón de siempre o, si se puede hacer todo seguido, el que lo hace todo y debajo «Solo …». */
function BotonesEntregar({ ofrecido, seguido, efecto, solo, desactivado, alPulsar }: {
  ofrecido: Seguido | null; seguido: string | null; efecto: string | null; solo: string; desactivado: boolean; alPulsar: (s: Seguido | null) => void
}) {
  if (!ofrecido) return <button className="boton-grande" disabled={desactivado} onClick={() => alPulsar(null)}>{solo}</button>
  return (
    <div className="entregar-seguido">
      <p className="suave pequeno" data-testid="efecto-seguido">{efecto}</p>
      <button className="boton-grande" disabled={desactivado} onClick={() => alPulsar(ofrecido)}>{seguido}</button>
      <button className="boton-grande secundario" disabled={desactivado} onClick={() => alPulsar(null)}>{`Solo ${solo.charAt(0).toLowerCase()}${solo.slice(1)}`}</button>
    </div>
  )
}

/** Ajuste de alcance con motivo. Solo con cobertura: llamada directa, fuera de la cola. */
function AjusteAlcance({ cliente, trabajo, usuarioId, alAjustar }: {
  cliente: SupabaseClient; trabajo: TrabajoEntrega; usuarioId: string; alAjustar: () => void
}) {
  const [abierto, setAbierto] = useState(false)
  const [cantidad, setCantidad] = useState(String(trabajo.alcance ?? ''))
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  // La misma clave en los reintentos del mismo ajuste: el servidor no lo aplica dos veces.
  const clave = useRef<string | null>(null)

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    const n = Number(cantidad)
    if (cantidad.trim() === '' || !Number.isInteger(n) || n < 0) { setError('La cantidad tiene que ser 0 o más.'); return }
    if (!motivo.trim()) return
    if (!navigator.onLine) { setError('Sin conexión: el ajuste de alcance necesita cobertura.'); return }
    clave.current ??= crypto.randomUUID()
    setOcupado(true)
    setError(null)
    // Como la cola: solo con la sesión de quien abrió la pantalla y con su token fijado.
    const { error: e, status } = await rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_alcance_ajustar', {
      p_clave: clave.current, p_trabajo_id: trabajo.trabajo_id, p_cantidad: n, p_motivo: motivo.trim(),
      p_autor: usuarioId, p_origen: 'MOVIL',
    })
    setOcupado(false)
    if (e) {
      const m = e.message ?? ''
      setError(e.code === CODIGO_OTRA_CUENTA
        ? 'La sesión de este móvil es de otra cuenta: no se ha guardado el ajuste.'
        : status === 0 || esSinRed(m) ? 'Sin conexión: el ajuste de alcance necesita cobertura. Inténtalo de nuevo con cobertura.' : m)
      return
    }
    clave.current = null
    setHecho(`Alcance ajustado a ${n}.`)
    setAbierto(false)
    setMotivo('')
    alAjustar()
  }

  return (
    <div className="bloque">
      <h2>Alcance <span className="suave">(si hay equipos de más o de menos)</span></h2>
      <p className="suave pequeno">Previstos: {trabajo.alcance ?? 'sin cantidad'}. El ajuste necesita cobertura y queda con su motivo.</p>
      {hecho && <p className="aviso-linea" role="status">{hecho}</p>}
      {!abierto ? (
        <button className="secundario" onClick={() => { setAbierto(true); setHecho(null) }}>Ajustar alcance</button>
      ) : (
        <form onSubmit={(ev) => void enviar(ev)} aria-label="Ajustar alcance" className="form-entrega">
          <label className="campo">Cantidad de equipos
            <input type="number" inputMode="numeric" min={0} value={cantidad} onChange={(e) => { clave.current = null; setCantidad(e.target.value) }} />
          </label>
          <label className="campo">Motivo (obligatorio)
            <input value={motivo} onChange={(e) => { clave.current = null; setMotivo(e.target.value) }} />
          </label>
          <div className="botones">
            <button type="submit" disabled={ocupado || !motivo.trim()}>Guardar ajuste</button>
            <button type="button" className="secundario" onClick={() => { setAbierto(false); setError(null) }}>Cancelar</button>
          </div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

/** «08/12/2026» a partir de «2026-12-08». */
function fechaCortaIso(f: string): string {
  return `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`
}

/** Fecha de entrega válida (#247): no futura; hasta 30 días atrás salvo administración. null si vale. */
export function textoErrorFecha(fecha: string, hoy: string, admin: boolean): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return 'Pon la fecha de entrega.'
  if (fecha > hoy) return 'La fecha de entrega no puede ser posterior a hoy.'
  if (!admin && fecha < sumarDias(hoy, -30)) return 'Solo administración puede poner una entrega de hace más de 30 días.'
  return null
}
