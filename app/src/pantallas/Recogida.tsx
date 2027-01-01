// Pantalla del técnico: recogida e identificación (#29). Pensada para el móvil: botones grandes y
// lo importante arriba. Funciona sin cobertura: la recogida se anota en la cola y sale sola.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CampoSerie } from '../componentes/CampoSerie'
import { esPegatina, serieAEnviar, textoSerie } from '../lib/pegatina'
import { useCola } from '../lib/cola/ProveedorCola'
import { textoParadaCancelada, useParadaCancelada } from '../lib/paradaCancelada'
import { SaltoTrasConfirmar } from '../componentes/SiguienteParada'
import { TEXTO_ESTADO, type Anotacion } from '../lib/cola/tipos'
import { haceDeTecnico, useSesion } from '../lib/sesion'
import { hoyEnEspana } from '../lib/salidas'
import { AvisosDelCliente } from '../componentes/AvisoDelCliente'
import { useAvisosDeTrabajos } from '../lib/avisosTrabajo'
import { CambiarEquipo } from '../componentes/CambiarEquipo'
import { IntervencionEquipo } from '../componentes/ConfiguracionEquipo'
import { AYUDA_FOTO_EQUIPO, FotosRegistro, TEXTO_FOTO_EQUIPO } from '../componentes/FotosRegistro'
import { FirmaCliente, TEXTO_RECOGIDA_MANTENIMIENTO, textoAcreditado, type LineaJustificante, type ResultadoFirma } from '../componentes/FirmaCliente'
import { useFirmaDisponible } from '../lib/firmaDisponible'
import { JustificantesTrabajo } from '../componentes/JustificantesTrabajo'
import { RecuperarJustificante } from '../componentes/RecuperarJustificante'
import { marcarPendiente, quitarPendiente, textoFalloJustificante } from '../lib/cola/justificantePendiente'
import { CabeceraTrabajo } from '../componentes/CabeceraTrabajo'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import {
  admiteRecepcionAmpliada, cargarAyudaIdentificar, cargarTrabajo, COMO_LLEGA, notaRecepcion, guardarCopiaRecogida, leerCopiaRecogida, modeloDe, normalizar, ORIGENES_ENTRADA_LECTURA, resumenDetalle,
  seOfreceRecibir, TEXTO_NIVEL, TEXTO_SITUACION, yaRecogido,
  type AyudaIdentificar, type ComoLlega, type EquipoConocido, type FilaEquipos, type OrigenEntradaLeido, type TrabajoRecogida,
} from '../lib/recogida'

type Estado =
  | { tipo: 'cargando' }
  | { tipo: 'ok'; trabajo: TrabajoRecogida; copia: string | null; recepcionAmpliada: boolean | null }   // copia: hora de la lectura guardada
  | { tipo: 'no_existe' }
  | { tipo: 'sin_datos'; sinRed: boolean; mensaje: string }

const TONO_SITUACION: Record<string, TonoInsignia> = {
  EN_CLIENTE: 'neutra', RECOGIDO: 'info', EN_TALLER: 'info', PARCIAL: 'aviso', TERMINADO: 'ok', ENTREGADO: 'ok',
}

const CLASE: Record<Anotacion['estado'], string> = {
  PENDIENTE: 'estado-ambar',
  REGISTRADA: 'estado-verde',
  CONFLICTO: 'estado-azul',
  RECHAZADA: 'estado-rojo',
}

export function Recogida({ cliente }: { cliente: SupabaseClient }) {
  const { estado: sesion } = useSesion()
  const { trabajoId } = useParams()
  // La oficina también entra, pero solo para recibir equipos en el taller (decisión 07/12/2026, #238).
  if (sesion.tipo !== 'dentro' || !(haceDeTecnico(sesion.perfil.rol) || sesion.perfil.rol === 'oficina')) {
    return <section><h1>Solo para el técnico</h1><p>Esta pantalla es del técnico (y de administración).</p></section>
  }
  // Una pantalla por usuario y trabajo: al cambiar de trabajo (o de cuenta) se monta otra, con el
  // borrador vacío, y las respuestas que lleguen de la anterior se descartan con ella.
  return <PantallaRecogida key={`${sesion.perfil.id}:${trabajoId}`} cliente={cliente} trabajoId={Number(trabajoId)} usuarioId={sesion.perfil.id}
    soloRecibir={!haceDeTecnico(sesion.perfil.rol)} />
}

const esSinRed = (m: string) => /failed to fetch|networkerror|network request failed|load failed/i.test(m) || !navigator.onLine

function PantallaRecogida({ cliente, trabajoId, usuarioId, soloRecibir = false }: {
  cliente: SupabaseClient; trabajoId: number; usuarioId: string
  /** Oficina: solo ve los equipos y «Recibir en taller» (no recoge, no identifica, no cambia equipos). */
  soloRecibir?: boolean
}) {
  const [params] = useSearchParams()
  const paradaId = Number(params.get('parada')) || null   // #310: visita de la ruta desde la que se entra
  const avisosCliente = useAvisosDeTrabajos(cliente, usuarioId, Number.isInteger(trabajoId) && trabajoId > 0 ? [trabajoId] : [])
  const paradaCancelada = useParadaCancelada(cliente, usuarioId, paradaId)   // F1: la oficina la canceló
  const { anotaciones, anotar, anotarJustificante } = useCola()
  const firmaDisponible = useFirmaDisponible(cliente)   // #322: sin servidor compatible no se ofrece la firma
  const [firmando, setFirmando] = useState(false)
  // P1 de «Revisión Firma 322» sobre b0d5438: lo que firma el cliente es una instantánea fijada al empezar la firma.
  // Se enseña y se guarda exactamente esa. Administración (12/12): la firma es para dar buena imagen, no debe bloquear:
  // si mientras firma cambia lo que se recogería, se avisa y se puede confirmar igual (queda lo que vio el cliente)
  // o pedir una firma nueva. Las diferencias con el registro se ven después en «Justificantes».
  const [foto, setFoto] = useState<{ lineas: LineaJustificante[]; unidades: number; filas: number[]; huella: string; vez: number; texto?: string
    seleccion?: { fila: number; cantidad: number; equipo: number | null }[] } | null>(null)
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  const [aviso, setAviso] = useState<string | null>(null)
  const [saltoOk, setSaltoOk] = useState(false)   // #301: solo tras confirmar la recogida (no al identificar, recibir, etc.)
  const [error, setError] = useState<string | null>(null)
  const [modelo, setModelo] = useState('')
  const [serie, setSerie] = useState('')
  const [pegatina, setPegatina] = useState(false)   // #282
  const [filaElegida, setFilaElegida] = useState<number | null>(null)   // #361 (P0-02)
  const [ocupado, setOcupado] = useState(false)

  // Anotaciones de este trabajo ya confirmadas por el servidor cuando se leyó el trabajo: esas ya
  // están en los datos leídos. Las confirmadas DESPUÉS aún no: se descuentan y se vuelve a leer.
  const anotacionesRef = useRef(anotaciones)
  anotacionesRef.current = anotaciones
  const [reflejadas, setReflejadas] = useState<ReadonlySet<string>>(new Set())

  const leer = useCallback((silencioso = false) => {
    let vivo = true
    const vistas = new Set(anotacionesRef.current
      .filter((a) => Number(a.args.trabajo_id) === trabajoId && a.estado === 'REGISTRADA').map((a) => a.clave))
    if (!silencioso) setEstado({ tipo: 'cargando' })
    const admite = admiteRecepcionAmpliada(cliente)
    cargarTrabajo(cliente, trabajoId)
      .then((t) => {
        if (!vivo) return
        setReflejadas(vistas)
        if (!t) {
          setEstado({ tipo: 'no_existe' })
          return
        }
        const leida = new Date()
        // El resto de Recogida no espera a la comprobación de la capacidad nueva.
        guardarCopiaRecogida(usuarioId, t, vistas, leida)
        setEstado((prev) => ({
          tipo: 'ok', trabajo: t, copia: null,
          recepcionAmpliada: silencioso && prev.tipo === 'ok' ? prev.recepcionAmpliada : null,
        }))
        void admite.then((recepcionAmpliada) => {
          if (!vivo) return
          guardarCopiaRecogida(usuarioId, t, vistas, leida, recepcionAmpliada)
          setEstado((prev) => prev.tipo === 'ok' && prev.trabajo === t ? { ...prev, recepcionAmpliada } : prev)
        })
      })
      .catch((e: Error) => {
        if (!vivo || silencioso) return     // una relectura que falla deja lo que había
        const m = String(e?.message ?? e)
        // Sin cobertura se usa la copia del trabajo leída antes en este móvil: permite anotar intercambios y
        // sustituciones. Lo que esa lectura ya incluía sigue contando como reflejado.
        const c = esSinRed(m) ? leerCopiaRecogida(usuarioId, trabajoId) : null
        if (c) { setReflejadas(new Set(c.reflejadas)); setEstado({ tipo: 'ok', trabajo: c.trabajo, copia: c.leida_en, recepcionAmpliada: c.recepcionAmpliada === true }) }
        else setEstado({ tipo: 'sin_datos', sinRed: esSinRed(m), mensaje: m })
      })
    return () => { vivo = false }
  }, [cliente, trabajoId, usuarioId])
  useEffect(() => leer(), [leer])

  // Equipos conocidos y catálogo (#152): se releen con cada lectura del trabajo; si fallan, se teclea.
  const [ayuda, setAyuda] = useState<AyudaIdentificar>({ conocidos: [], modelos: [] })
  const lecturaTrabajo = estado.tipo === 'ok' ? estado.trabajo : null
  useEffect(() => {
    if (!lecturaTrabajo) return
    let vivo = true
    cargarAyudaIdentificar(cliente, trabajoId).then((a) => { if (vivo) setAyuda(a) }).catch(() => { /* se teclea */ })
    return () => { vivo = false }
  }, [cliente, trabajoId, lecturaTrabajo])

  const delTrabajo = anotaciones.filter((a) => Number(a.args.trabajo_id) === trabajoId)
  // Confirmada por el servidor después de la última lectura: se vuelve a leer el trabajo.
  const nuevasConfirmadas = delTrabajo.filter((a) => a.estado === 'REGISTRADA' && !reflejadas.has(a.clave))
  const claveNuevas = nuevasConfirmadas.map((a) => a.clave).join(',')
  const hayDatos = estado.tipo === 'ok'
  useEffect(() => {
    if (claveNuevas && hayDatos) return leer(true)
  }, [claveNuevas, hayDatos, leer])

  if (!Number.isInteger(trabajoId) || trabajoId <= 0) return <section><h1>Trabajo no válido</h1></section>
  if (estado.tipo === 'cargando') return <p className="suave">Cargando el trabajo…</p>
  if (estado.tipo === 'no_existe') {
    return <section><h1>Trabajo {trabajoId}</h1><p>No existe o no es tuyo.</p></section>
  }

  if (soloRecibir && estado.tipo === 'ok' && estado.recepcionAmpliada === null) return <p className="suave">Comprobando la recepción en taller…</p>

  if (soloRecibir && (estado.tipo !== 'ok' || !estado.recepcionAmpliada)) {
    return <section><h1>Recepción en taller no disponible</h1>
      <p>La recepción por oficina requiere que la base de datos admita la nueva operación.</p>
      <button type="button" onClick={() => { leer() }}>Reintentar</button>
    </section>
  }

  const trabajo = estado.tipo === 'ok' ? estado.trabajo : null
  const copia = estado.tipo === 'ok' ? estado.copia : null
  const recepcionAmpliada = estado.tipo === 'ok' ? estado.recepcionAmpliada : null
  // #362 (P1-04): una recogida ya registrada y reflejada en los datos leídos no impide otra (quedan equipos en el
  // cliente: una segunda recogida legítima). Solo la que aún está en camino (pendiente, en conflicto o confirmada
  // pero sin releer) deja de ofrecer el botón, para no anotarla dos veces.
  const recogidas = delTrabajo.filter((a) => a.operacion === 'trabajo_recoger' && a.estado !== 'RECHAZADA')
  const recogida = recogidas.find((a) => a.estado === 'PENDIENTE' || a.estado === 'CONFLICTO' || (a.estado === 'REGISTRADA' && !reflejadas.has(a.clave)))
    ?? (trabajo && !yaRecogido(trabajo) && trabajo.filas.some((f) => f.situacion === 'EN_CLIENTE') ? undefined : recogidas[0])
  const identificaciones = delTrabajo.filter((a) => a.operacion === 'trabajo_identificar')
  // Intercambio / sustitución anotados en este móvil (#177). Hasta que el servidor los confirma y se
  // relee el trabajo, la fila no se vuelve a ofrecer. Una rechazada sí: se explica y se puede repetir.
  const cambios = delTrabajo.filter((a) => a.operacion === 'trabajo_equipo_intercambiar' || a.operacion === 'trabajo_equipo_sustituir')
  const cambioDe = (filaId: number) => cambios.find((a) => Number(a.args.trabajo_equipo_id) === filaId && a.estado !== 'RECHAZADA')
  const rechazoDe = (filaId: number) => cambios.find((a) => Number(a.args.trabajo_equipo_id) === filaId && a.estado === 'RECHAZADA')
  // Recepciones en el taller (#238) anotadas en este móvil: mientras no estén en los datos leídos, la fila
  // no se vuelve a ofrecer. Una rechazada se explica y se puede repetir.
  const recepciones = delTrabajo.filter((a) => a.operacion === 'trabajo_recibir'
    || (a.operacion === 'trabajo_equipo_situacion' && a.args.situacion === 'EN_TALLER'))
  const recepcionDe = (filaId: number) => recepciones.find((a) => Number(a.args.trabajo_equipo_id) === filaId
    && (a.estado === 'PENDIENTE' || a.estado === 'CONFLICTO' || (a.estado === 'REGISTRADA' && !reflejadas.has(a.clave))))
  const recepcionRechazada = (filaId: number) => recepciones.find((a) => Number(a.args.trabajo_equipo_id) === filaId && a.estado === 'RECHAZADA')
  // Se descuentan las que aún no están en los datos leídos: las pendientes de enviar y las confirmadas
  // después de leer (hasta que llega la relectura). Las de conflicto o rechazadas no identificaron nada.
  const sinReflejar = identificaciones.filter((a) => a.estado === 'PENDIENTE' || (a.estado === 'REGISTRADA' && !reflejadas.has(a.clave)))
  const porIdentificar = trabajo ? Math.max(trabajo.sin_identificar - sinReflejar.length, 0) : 0
  // El resumen de arriba, con lo que se acaba de identificar en este móvil (30/12: decía «1 sin identificar» ya identificado).
  const alDia = { nivel_detalle: trabajo?.nivel_detalle ?? 'SIN_CANTIDAD' as const, alcance: trabajo?.alcance ?? null, sin_identificar: porIdentificar,
    identificados: (trabajo?.identificados ?? 0) + (trabajo?.sin_identificar ?? 0) - porIdentificar }
  // #361 (P0-02): la identificación va a la fila física que tiene el técnico delante. Con un solo bloque sin
  // identificar es ese; con varios (p. ej. uno en el cliente y otro ya en el taller) hay que elegir.
  // Las identificaciones de este móvil que aún no están en los datos leídos ya «gastan» unidades de su fila: una fila
  // consumida no se vuelve a ofrecer (sin cobertura, dos anotaciones no pueden ir a la misma unidad).
  const usadas = new Map<number, number>()
  for (const a of sinReflejar) {
    const id = Number(a.args.trabajo_equipo_id)
    if (Number.isFinite(id) && id > 0) usadas.set(id, (usadas.get(id) ?? 0) + 1)
  }
  const bloques = trabajo ? trabajo.filas
    .filter((f) => f.equipo_id == null && f.situacion !== 'ENTREGADO')
    .map((f) => ({ ...f, cantidad: f.cantidad - (usadas.get(f.id) ?? 0) }))
    .filter((f) => f.cantidad > 0) : []
  // #361 (revisión de Astra sobre 86e30ee): con una recepción en el taller de un bloque sin identificar aún pendiente
  // (sin enviar, en conflicto o enviada pero sin releer), la lista de bloques puede haber cambiado: no se identifica
  // hasta que se envíe y se actualice. La recepción anotada no se toca.
  const recepcionIncierta = trabajo ? trabajo.filas.some((f) => f.equipo_id == null && recepcionDe(f.id) != null) : false
  const filaIdentificar = bloques.length === 1 ? bloques[0].id
    : bloques.some((f) => f.id === filaElegida) ? filaElegida : null
  // #361 (corrección defensiva): con la fila va lo que el técnico ve de ella (situación y unidades que quedan por
  // identificar, ya descontadas las suyas en camino). Si al llegar al servidor ya no está así, no se identifica.
  const bloqueElegido = bloques.find((f) => f.id === filaIdentificar)
  const conFila = bloqueElegido ? { trabajo_equipo_id: bloqueElegido.id, situacion: bloqueElegido.situacion, cantidad: bloqueElegido.cantidad } : {}
  const faltaFila = bloques.length > 1 && filaIdentificar == null
  const etiqueta = trabajo ? `${trabajo.plan_id} · trabajo ${trabajoId}` : `trabajo ${trabajoId}`

  /** Entrada en el taller de varias filas: la misma operación de cada equipo, una por una. */
  async function darEntrada(filas: FilaEquipos[], origen: OrigenEntradaLeido, notas: string) {
    for (const f of filas) {
      await anotar('trabajo_recibir',
        { trabajo_id: trabajoId, trabajo_equipo_id: f.id, cantidad: null, origen_entrada: origen, notas: notas || null },
        `Recibido en taller · ${f.equipo_id != null ? texto(f.modelo, f.numero_serie) : `${f.cantidad} sin identificar`} · ${etiqueta}`)
    }
  }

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

  // #310 (postura B): si se llega desde una parada de la ruta, la operación dice desde qué visita se hizo, y la
  // base de datos enlaza exactamente esa (con dos citas del mismo plan, protege la registrada y deja la otra libre).
  const conParada = paradaId ? { parada_id: paradaId } : {}
  // 21/12: sin parada de la ruta y con equipos que pueden entrar en el taller → han llegado solos (ver el bloque «Recogida»).
  const pendientesRecibir = trabajo ? trabajo.filas.filter((f) => seOfreceRecibir(trabajo, f) && !recepcionDe(f.id) && !cambioDe(f.id)) : []
  const llegaSinRecogida = !paradaId && pendientesRecibir.length > 0
  // 30/12 (administración): los que ya constan recogidos entran todos de una pulsación. Los recogió el técnico: no hay que decir cómo
  // han llegado. Desde la parada de la ruta no sale: ahí se está en el cliente, no en el taller.
  const recogidosPorEntrar = llegaSinRecogida ? pendientesRecibir.filter((f) => f.situacion === 'RECOGIDO') : []
  const sinRecoger = pendientesRecibir.filter((f) => f.situacion !== 'RECOGIDO')
  const nPorEntrar = recogidosPorEntrar.reduce((n, f) => n + f.cantidad, 0)
  // P0-04 (auditoría 13/12, #358): la recogida dice qué filas vio el técnico en el cliente (y con qué cantidad). El
  // servidor recoge solo esas; si al llegar ya no coinciden (ampliación, reducción, división), queda para la oficina.
  // Sin datos del trabajo (sin cobertura y sin copia) va como antes, sin selección.
  const seleccionRecogida = trabajo
    ? { filas: trabajo.filas.filter((f) => f.situacion === 'EN_CLIENTE').map((f) => ({ fila: f.id, cantidad: f.cantidad, equipo: f.equipo_id ?? null })) }
    : {}
  const texto = (m: string | null, s: string | null) => `${m ?? 'Equipo'}${s ? ` · ${esPegatina(s) ? textoSerie(s) : `nº ${s}`}` : ''}`

  const recoger = () => hacer(
    () => anotar('trabajo_recoger', { trabajo_id: trabajoId, fecha: hoyEnEspana(), ...seleccionRecogida, ...conParada }, `Recogida · ${etiqueta}`),
    'Recogida anotada. Se envía sola en cuanto haya cobertura.',
    true,
  )

  // Justificante (#320): lo que ve el cliente al firmar. Los identificados (también los anotados ahora en este
  // móvil) y, si quedan, los sin identificar. Total: las unidades del trabajo (o el alcance si no hay filas); si
  // no se sabe (sin cantidad prevista), lo escribe el técnico. Sin datos del trabajo (sin cobertura y sin copia)
  // no hay nada que enseñar al cliente: la recogida se anota como antes, sin justificante.
  // #322 (dictamen R13 sobre f517ffe, P0): el cliente firma SOLO lo que se lleva esta recogida, lo que sigue en el
  // cliente (las mismas filas que la selección). Lo ya recogido en una recogida anterior no se vuelve a acreditar.
  // Sin filas en el trabajo (alcance sin desglosar): como antes, el alcance y los sin identificar.
  const conFilas = trabajo != null && trabajo.filas.length > 0
  const enCliente = trabajo ? trabajo.filas.filter((f) => f.situacion === 'EN_CLIENTE') : []
  const anonimosEnCliente = enCliente.filter((f) => f.equipo_id == null).reduce((n, f) => n + f.cantidad, 0)
  // Las identificaciones de este móvil aún no reflejadas son de unidades sin identificar que siguen en el cliente.
  const identificadasAqui = conFilas ? sinReflejar.slice(0, anonimosEnCliente) : sinReflejar
  const sinIdentificarRecogida = conFilas ? anonimosEnCliente - identificadasAqui.length : porIdentificar
  const lineasRecogida: LineaJustificante[] = trabajo ? [
    ...enCliente.filter((f) => f.equipo_id != null).map((f) => ({ texto: texto(f.modelo, f.numero_serie), cantidad: f.cantidad, equipo_id: f.equipo_id })),
    ...identificadasAqui.map((a) => ({ texto: texto(a.args.modelo as string | null, (a.args.numero_serie as string | null) ?? null), cantidad: 1,
      equipo_id: a.args.equipo_id != null ? Number(a.args.equipo_id) : null })),
    ...(sinIdentificarRecogida > 0 ? [{ texto: 'Sin identificar', cantidad: sinIdentificarRecogida }] : []),
  ] : []
  const unidadesRecogida = trabajo ? (conFilas ? enCliente.reduce((n, f) => n + f.cantidad, 0) : trabajo.alcance || 0) : 0
  const filasRecogida = enCliente.map((f) => f.id)
  const huellaRecogida = JSON.stringify([lineasRecogida, unidadesRecogida, filasRecogida])
  // El texto que se enseña también queda fijado en la instantánea (y en el pendiente, si falla guardar el justificante).
  const textoRecogida = trabajo?.tipo === 'MANTENIMIENTO' ? TEXTO_RECOGIDA_MANTENIMIENTO : undefined
  const fijarFoto = () => setFoto((f) => ({ lineas: lineasRecogida, unidades: unidadesRecogida, filas: filasRecogida, huella: huellaRecogida,
    vez: (f?.vez ?? 0) + 1, texto: textoRecogida, ...('filas' in seleccionRecogida ? { seleccion: seleccionRecogida.filas } : {}) }))
  const fotoCaducada = firmando && foto != null && foto.huella !== huellaRecogida
  const recogerConJustificante = ({ firma, motivo, cantidad }: ResultadoFirma) => hacer(async () => {
    if (!foto) throw new Error('No hay lista fijada para la firma: vuelve a pulsar «Registrar recogida».')
    // P0-04 (#358): la selección es la de la instantánea que vio el cliente, la misma que lista el justificante.
    const op = await anotar('trabajo_recoger', { trabajo_id: trabajoId, fecha: hoyEnEspana(), ...(foto.seleccion ? { filas: foto.seleccion } : {}), ...conParada },
      `Recogida · ${etiqueta}`)
    setFirmando(false)
    const datos = { operacion: op, trabajo_id: trabajoId, tipo: 'RECOGIDA' as const, filas: foto.filas, cantidad }
    // #322: si falla solo el guardado del justificante, queda constancia para volver a firmar sin repetir la recogida.
    marcarPendiente({ datos, lineas: foto.lineas, etiqueta, ...(foto.texto ? { texto: foto.texto } : {}) })
    try {
      await anotarJustificante({ ...datos, motivo, vistos: foto.lineas, texto: textoAcreditado('Justificante de recogida', foto.texto) }, firma, `Justificante de recogida (${firma ? 'firmado' : 'sin firma'}) · ${etiqueta}`)
    } catch (e) { throw new Error(textoFalloJustificante('RECOGIDA', e)) }
    quitarPendiente(op)
  }, `Recogida anotada${firma ? ' con la firma del cliente' : ' sin firma'}. Se envía sola en cuanto haya cobertura.`, true)

  // Lo ya elegido en este móvil y aún no reflejado no se vuelve a ofrecer.
  const elegidos = new Set(identificaciones.filter((a) => a.estado !== 'RECHAZADA' && a.estado !== 'CONFLICTO' && a.args.equipo_id != null)
    .map((a) => Number(a.args.equipo_id)))
  const disponibles = ayuda.conocidos.filter((e) => !elegidos.has(e.equipo_id))
  const modelos = ayuda.modelos
  const modeloElegido = modeloDe(modelos, modelo)
  // Lo tecleado coincide con un equipo de la lista: se identifica ese, sin duplicar.
  const serieFinal = serieAEnviar(serie, pegatina)
  const serieValor = 'valor' in serieFinal ? serieFinal.valor : ''
  // Una pegatina del taller (KO-nnnnn) es ÚNICA en toda la empresa (#282): su identidad es la pegatina sola, sin el
  // modelo. Un número de fábrica, en cambio, solo identifica junto con su modelo.
  const yaConocido = esPegatina(serieValor)
    ? disponibles.find((e) => e.numero_serie === serieValor)
    : modeloElegido && normalizar(serieValor)
      ? disponibles.find((e) => e.modelo_id === modeloElegido.id && normalizar(e.numero_serie) === normalizar(serieValor))
      : undefined

  /** Avisa de que no se ha anotado: el aviso de éxito anterior se retira, para que no se lean juntos. */
  const fallo = (texto: string) => { setError(texto); setAviso(null) }

  /** Por qué no se puede anotar ahora, con palabras; null si se puede (#F-18). */
  const porQueNoSePuede = (): string | null => {
    if (recepcionIncierta) return 'Hay una recepción en el taller sin enviar: se podrá identificar en cuanto se envíe y se actualice la lista.'
    if (faltaFila) return 'Elige primero cuáles estás identificando, ahí arriba.'
    return null
  }

  const esEste = (e: EquipoConocido) => {
    const no = porQueNoSePuede()
    if (no) { fallo(no); return Promise.resolve() }
    return hacer(
    () => anotar('trabajo_identificar',
      { trabajo_id: trabajoId, equipo_id: e.equipo_id, modelo: e.modelo, numero_serie: e.numero_serie, ...conFila, ...conParada },
      `Equipo identificado · ${texto(e.modelo, e.numero_serie)} · ${etiqueta}`),
      'Equipo anotado.',
    )
  }

  const identificar = (ev: FormEvent) => {
    ev.preventDefault()
    const m = modelo.trim()
    setError(null)
    if ('error' in serieFinal) { fallo(serieFinal.error); return }
    // Con una pegatina ya conocida basta con ella: se anota ese equipo aunque el modelo elegido sea otro o esté vacío.
    if (!m && !yaConocido) { fallo('Escribe el modelo del equipo. Si es uno de los de arriba, pulsa «Es este».'); return }
    const no = porQueNoSePuede()
    if (no) { fallo(no); return }
    if (yaConocido) { void esEste(yaConocido); setModelo(''); setSerie(''); setPegatina(false); setFilaElegida(null); return }
    const s = serieValor
    const nombre = modeloElegido?.nombre ?? m
    void hacer(async () => {
      await anotar('trabajo_identificar',
        { trabajo_id: trabajoId, modelo: nombre, numero_serie: s || null, ...(modeloElegido ? { modelo_id: modeloElegido.id } : {}), ...conFila, ...conParada },
        `Equipo identificado · ${texto(nombre, s || null)} · ${etiqueta}`)
      setModelo('')
      setSerie('')
      setPegatina(false)
      setFilaElegida(null)   // #361: la siguiente identificación vuelve a elegir (la fila puede estar ya consumida)
    }, 'Equipo anotado.')
  }

  /** El técnico está en el cliente (o no hay nada por entrar en el taller): lo que toca es la recogida. */
  const recogeEnCliente = !(llegaSinRecogida && recepcionAmpliada && sinRecoger.length > 0) && !(recepcionAmpliada && nPorEntrar > 0)
    && !(trabajo && yaRecogido(trabajo))
  return (
    <section className="recogida">
      <CabeceraTrabajo etiqueta="Recogida" trabajoId={trabajoId} tipo={trabajo?.tipo} supabase={cliente}
        cliente={trabajo?.cliente} centro={trabajo?.centro} planId={trabajo ? trabajo.plan_id : undefined}
        accion={<Link className="cab-trabajo-enlace" to="/anotaciones">Ver anotaciones</Link>} />
      <AvisosDelCliente avisos={avisosCliente} />
      {estado.tipo === 'sin_datos' && (
        <p className="aviso-linea" role="status">
          {estado.sinRed
            ? 'Sin conexión no se pueden leer los equipos del trabajo.'
            : `No se han podido leer los equipos del trabajo (${estado.mensaje}).`}
          {' '}Puedes anotar la recogida igualmente: se envía sola en cuanto se pueda.
          {' '}<button className="secundario" onClick={() => { leer() }}>Reintentar</button>
        </p>
      )}
      {copia && (
        <p className="aviso-linea" role="status">
          Sin conexión: equipos según la lectura de las {new Date(copia).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}.
          {' '}Puedes anotar igualmente: se envía sola en cuanto se pueda.
          {' '}<button className="secundario" onClick={() => { leer() }}>Reintentar</button>
        </p>
      )}
      {aviso && <p className="aviso-linea" role="status">{aviso}</p>}
      {saltoOk && <SaltoTrasConfirmar usuarioId={usuarioId} confirmadaId={paradaId} anotaciones={anotaciones} />}
      {error && <p className="error" role="alert">{error}</p>}

      {trabajo && (
        <div className="bloque">
          <h2>Equipos</h2>
          <p className="resumen-detalle">{!(alDia.sin_identificar === 0 && alDia.identificados > 0) && <><Insignia tono="marca">{TEXTO_NIVEL[trabajo.nivel_detalle]}</Insignia>{' '}</>}<span>{resumenDetalle(alDia)}</span></p>
          {trabajo.filas.length > 0 && (
            <ul className="lista-equipos">
              {trabajo.filas.map((f) => (
                <li key={f.id}>
                  <div className="equipo-cabeza">
                    {f.equipo_id != null
                      ? <span>{f.modelo ?? 'Equipo'}{f.numero_serie ? ` · nº ${f.numero_serie}` : ''}</span>
                      : <span>{f.cantidad} sin identificar</span>}
                    <Insignia tono={TONO_SITUACION[f.situacion] ?? 'neutra'}>{TEXTO_SITUACION[f.situacion]}</Insignia>
                  </div>
                  {/* 21/12: también la oficina al dar entrada (fn_foto_permitida deja a la oficina en cualquier fila de trabajo_equipos). */}
                  <FotosRegistro tabla="trabajo_equipos" registroId={f.id} texto={TEXTO_FOTO_EQUIPO} ayuda={AYUDA_FOTO_EQUIPO}
                    descripcion={`Foto · ${f.equipo_id != null ? (f.modelo ?? 'Equipo') : `${f.cantidad} sin identificar`} · ${etiqueta}`} />
                  {f.retirado_equipo_id != null && (
                    <p className="pequeno" data-testid="equipo-retirado">
                      Intercambiado: retirado {texto(f.retirado_modelo ?? null, f.retirado_numero_serie ?? null)}, que va al almacén.
                    </p>
                  )}
                  {cambioDe(f.id) && (
                    <p className="pequeno">
                      {cambioDe(f.id)!.descripcion.split(' · ')[0]}{' '}
                      <span className={`estado ${CLASE[cambioDe(f.id)!.estado]}`}>{TEXTO_ESTADO[cambioDe(f.id)!.estado]}</span>
                    </p>
                  )}
                  {rechazoDe(f.id) && !cambioDe(f.id) && (
                    <p className="error pequeno">No se aplicó «{rechazoDe(f.id)!.descripcion.split(' · ')[0]}»: {rechazoDe(f.id)!.ultimo_error}</p>
                  )}
                  {!soloRecibir && f.equipo_id != null && trabajo.estado === 'ABIERTO' && !cambioDe(f.id) && f.retirado_equipo_id == null
                    && f.situacion === 'EN_CLIENTE' && (
                    <CambiarEquipo tipo={trabajo.tipo === 'REPARACION' ? 'sustituir' : 'intercambiar'}
                      trabajoId={trabajoId} filaId={f.id} retiradoId={f.equipo_id}
                      nombre={texto(f.modelo, f.numero_serie)} etiqueta={etiqueta} modelos={modelos} desactivado={ocupado} />
                  )}
                  {recepcionDe(f.id) && (
                    <p className="pequeno">
                      Recibido en taller{' '}
                      <span className={`estado ${CLASE[recepcionDe(f.id)!.estado]}`}>{TEXTO_ESTADO[recepcionDe(f.id)!.estado]}</span>
                    </p>
                  )}
                  {recepcionRechazada(f.id) && !recepcionDe(f.id) && (
                    <p className="error pequeno">No se aplicó «Recibido en taller»: {recepcionRechazada(f.id)!.ultimo_error}</p>
                  )}
                  {recepcionAmpliada !== null && seOfreceRecibir(trabajo, f) && !recepcionDe(f.id) && !cambioDe(f.id) && (
                    recepcionAmpliada ? <RecibirEnTaller nombre={f.equipo_id != null ? texto(f.modelo, f.numero_serie) : `${f.cantidad} sin identificar`}
                      bloque={f.equipo_id == null && f.cantidad > 1 ? f.cantidad : null} recogido={f.situacion === 'RECOGIDO'}
                      desactivado={ocupado}
                      alRecibir={(origen, cantidad, notas) => hacer(
                        () => anotar('trabajo_recibir',
                          { trabajo_id: trabajoId, trabajo_equipo_id: f.id, cantidad, origen_entrada: origen, notas: notas || null },
                          `Recibido en taller${cantidad != null && cantidad < f.cantidad ? ` (${cantidad} de ${f.cantidad})` : ''} · ${f.equipo_id != null ? texto(f.modelo, f.numero_serie) : `${f.cantidad} sin identificar`} · ${etiqueta}`),
                        'Recepción anotada. Se envía sola en cuanto haya cobertura.')} />
                      : <RecibirEnTallerAnterior nombre={f.equipo_id != null ? texto(f.modelo, f.numero_serie) : `${f.cantidad} sin identificar`}
                          bloque={f.equipo_id == null && f.cantidad > 1 ? f.cantidad : null} recogido={f.situacion === 'RECOGIDO'}
                          desactivado={ocupado} alRecibir={(como, notas) => hacer(
                            () => anotar('trabajo_equipo_situacion',
                              { trabajo_id: trabajoId, trabajo_equipo_id: f.id, situacion: 'EN_TALLER', nota: notaRecepcion(como, notas) },
                              `Recibido en taller · ${f.equipo_id != null ? texto(f.modelo, f.numero_serie) : `${f.cantidad} sin identificar`} · ${etiqueta}`),
                            'Recepción anotada. Se envía sola en cuanto haya cobertura.')} />
                  )}
                  {!soloRecibir && f.equipo_id != null && trabajo.estado === 'ABIERTO' && (
                    <IntervencionEquipo cliente={cliente} equipoId={f.equipo_id} trabajoEquipoId={f.id}
                      nombre={`${f.modelo ?? 'Equipo'}${f.numero_serie ? ` · nº ${f.numero_serie}` : ''}`} />
                  )}
                </li>
              ))}
            </ul>
          )}
          {trabajo.estado !== 'ABIERTO' && <p className="error">El trabajo está {trabajo.estado.toLowerCase()}: no admite anotaciones.</p>}
          {paradaCancelada && <p className="error" role="alert">{textoParadaCancelada('no se puede registrar la recogida')}</p>}
        </div>
      )}

      {!soloRecibir && (<>
      <div className="bloque">
        <h2>Identificar equipos <span className="suave">(opcional)</span></h2>
        {!trabajo ? (
          <p className="suave">Sin los datos del trabajo no se sabe si quedan equipos por identificar. Hazlo al volver la cobertura.</p>
        ) : porIdentificar > 0 && trabajo.estado === 'ABIERTO' && recepcionIncierta ? (
          <p className="aviso-linea" role="status">
            Hay una recepción en el taller de equipos sin identificar que aún no se ha enviado o actualizado. Para no identificar
            sobre una lista que puede haber cambiado, podrás identificar en cuanto se envíe y se actualice la lista.
          </p>
        ) : porIdentificar > 0 && trabajo.estado === 'ABIERTO' ? (
          <>
            <p className="suave">Quedan {porIdentificar} sin identificar. El número de serie es opcional.</p>
            {bloques.length > 1 && (
              <fieldset className="campo">
                <legend>¿Cuáles estás identificando?</legend>
                {bloques.map((f) => (
                  <label key={f.id}>
                    <input type="radio" name="fila-identificar" checked={filaIdentificar === f.id} onChange={() => setFilaElegida(f.id)} />
                    {' '}{f.cantidad === 1 ? '1 equipo' : `${f.cantidad} equipos`} · {SITUACION_IDENTIFICAR[f.situacion] ?? f.situacion}
                  </label>
                ))}
              </fieldset>
            )}
            {disponibles.length > 0 && (
              <div className="conocidos">
                <h3>¿Es uno de estos?</h3>
                <ul className="lista-conocidos" aria-label="Equipos conocidos del centro">
                  {disponibles.map((e) => (
                    <li key={e.equipo_id}>
                      <span>{texto(e.modelo, e.numero_serie)}{' '}
                        {e.del_plan ? <Insignia tono="info">Del plan</Insignia> : <span className="suave pequeno">en el centro</span>}</span>
                      <button type="button" className="secundario" disabled={ocupado}
                        aria-label={`Es este: ${texto(e.modelo, e.numero_serie)}`} onClick={() => { void esEste(e); setFilaElegida(null) }}>Es este</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <form onSubmit={identificar} aria-label="Identificar equipo">
              <h3>{disponibles.length > 0 ? 'Otro equipo' : 'Equipo'}</h3>
              <label className="campo">Modelo
                <input value={modelo} onChange={(e) => setModelo(e.target.value)} autoComplete="off"
                  list={modelos.length > 0 ? 'modelos-recogida' : undefined} />
              </label>
              {modelos.length > 0 && (
                <datalist id="modelos-recogida">{modelos.map((m) => <option key={m.id} value={m.nombre} />)}</datalist>
              )}
              <CampoSerie etiqueta="Número de serie" serie={serie} alCambiarSerie={setSerie} pegatina={pegatina} alCambiarPegatina={setPegatina} />
              {yaConocido ? (
                <p className="aviso-linea" role="status">Es {texto(yaConocido.modelo, yaConocido.numero_serie)}, de la lista: se anota ese, sin duplicarlo.</p>
              ) : modelo.trim() && (
                <>
                  {modelos.length > 0 && !modeloElegido && (
                    <p className="aviso-linea" role="status">Ese modelo no está en la lista: se dará de alta y lo revisará administración. Si es uno de la lista, elígelo.</p>
                  )}
                  {!serie.trim() && (
                    <p className="suave pequeno">Sin número de serie, administración lo revisará para no duplicarlo.</p>
                  )}
                </>
              )}
              <div className="botones">
                <button type="submit" className="boton-grande secundario" disabled={ocupado}>Registrar equipo (alta)</button>
              </div>
            </form>
          </>
        ) : (
          <p className="suave">
            No quedan equipos sin identificar en este trabajo.
            {(trabajo.nivel_detalle === 'IDENTIFICADOS' || trabajo.nivel_detalle === 'SIN_CANTIDAD') &&
              ' Si hay un equipo de más, avisa a la oficina para que ajuste el alcance.'}
          </p>
        )}
        {identificaciones.length > 0 && (
          <ul className="lista-anotaciones">
            {identificaciones.map((a) => (
              <li key={a.clave}>
                <div className="anotacion-cabeza">
                  <span>{String(a.args.modelo ?? 'Equipo')}{a.args.numero_serie ? ` · nº ${String(a.args.numero_serie)}` : ''}</span>
                  <span className={`estado ${CLASE[a.estado]}`}>{TEXTO_ESTADO[a.estado]}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {/* #288: al final y fijo abajo en el móvil, para tenerlo a mano mientras se identifican equipos. */}
      <div className={`bloque bloque-registrar${firmando ? ' firmando' : ''}`}>
        <h2>{recogeEnCliente ? 'Recogida de equipos' : 'Recepción de equipos'}</h2>
        {!firmando && recepcionAmpliada && nPorEntrar > 0 && (
          <button type="button" className="boton-grande" disabled={ocupado}
            onClick={() => void hacer(() => darEntrada(recogidosPorEntrar, 'TECNICO', ''), nPorEntrar === 1 ? 'Entrada anotada. Se envía sola en cuanto haya cobertura.' : `Entrada anotada de los ${nPorEntrar} equipos. Se envía sola en cuanto haya cobertura.`)}>
            {nPorEntrar === 1 ? 'Dar entrada en el taller al equipo recogido' : `Dar entrada en el taller a los ${nPorEntrar} equipos recogidos`}</button>
        )}
        {firmando && !recogida && trabajo && foto ? (
          <>
            {fotoCaducada && (
              <div className="aviso-linea" role="status">
                <p>La lista de equipos ha cambiado mientras el cliente firmaba. Si confirmas, el justificante guarda lo que vio el cliente; si prefieres, pide una firma nueva con la lista actual.</p>
                <button type="button" className="secundario" onClick={fijarFoto}>Pedir firma nueva con la lista actual</button>
              </div>
            )}
            <FirmaCliente key={foto.vez} titulo="Justificante de recogida" lineas={foto.lineas} cantidad={foto.unidades}
              botonConfirmar="Confirmar recogida" desactivado={ocupado || paradaCancelada}
              texto={foto.texto}
              alConfirmar={recogerConJustificante} alCancelar={() => { setFirmando(false); setFoto(null) }} />
          </>
        ) : recogida ? (
          <p>Recogida anotada <span className={`estado ${CLASE[recogida.estado]}`}>{TEXTO_ESTADO[recogida.estado]}</span></p>
        ) : trabajo && yaRecogido(trabajo) ? (
          <p>Ya está recogido.</p>
        ) : (
          <>
            {/* 01/01/2027 (administración): el técnico en el cliente pulsa «Registrar recogida», el mismo nombre que el botón de la
                ruta que le trae aquí. «Dar recepción de equipos» (21/12) queda para cuando llegan solos al taller (mensajería, el
                cliente, el técnico): es la entrada en el taller de todo lo que falta por llegar, con cómo ha llegado. */}
            {llegaSinRecogida && recepcionAmpliada && sinRecoger.length > 0 ? (
              <RecepcionEquipos unidades={sinRecoger.reduce((n, f) => n + f.cantidad, 0)}
                desactivado={ocupado || trabajo?.estado !== 'ABIERTO'}
                alRecibir={(origen, notas) => hacer(() => darEntrada(sinRecoger, origen, notas), 'Recepción anotada. Se envía sola en cuanto haya cobertura.')}
                recoger={soloRecibir ? null : (
                  <button type="button" className="secundario" disabled={ocupado || paradaCancelada || trabajo?.estado !== 'ABIERTO'}
                          onClick={() => { if (trabajo && firmaDisponible) { fijarFoto(); setFirmando(true) } else void recoger() }}>Los he recogido yo en el cliente</button>
                )} />
            ) : (
              <button className="boton-grande" disabled={ocupado || paradaCancelada || (trabajo != null && trabajo.estado !== 'ABIERTO')}
                      onClick={() => { if (trabajo && firmaDisponible) { fijarFoto(); setFirmando(true) } else void recoger() }}>Registrar recogida</button>
            )}
          </>
        )}
      </div>
      <RecuperarJustificante trabajoId={trabajoId} />
      {trabajo && <JustificantesTrabajo cliente={cliente} trabajoId={trabajoId} />}

      </>)}
    </section>
  )
}

const SITUACION_IDENTIFICAR: Record<string, string> = {
  EN_CLIENTE: 'en el cliente', RECOGIDO: 'recogidos, de camino', EN_TALLER: 'en el taller', PARCIAL: 'en el taller, a medias',
  TERMINADO: 'terminados en el taller',
}

function RecibirEnTallerAnterior({ nombre, bloque, recogido, desactivado, alRecibir }: {
  nombre: string; bloque: number | null; recogido: boolean; desactivado: boolean
  alRecibir: (como: ComoLlega, notas: string) => Promise<unknown>
}) {
  const id = useId()
  const [abierto, setAbierto] = useState(false)
  const [como, setComo] = useState<ComoLlega>(recogido ? 'Lo trae el técnico' : 'Lo trae el cliente')
  const [notas, setNotas] = useState('')
  if (!abierto) {
    return <button type="button" className="secundario" disabled={desactivado} onClick={() => setAbierto(true)}
                   aria-label={`Dar entrada en el taller: ${nombre}`}>Dar entrada en el taller…</button>
  }
  return (
    <form className="form-recibir" aria-label={`Dar entrada en el taller: ${nombre}`}
          onSubmit={(e) => { e.preventDefault(); void alRecibir(como, notas).then(() => setAbierto(false)) }}>
      <fieldset className="campo">
        <legend>¿Cómo ha llegado?</legend>
        {COMO_LLEGA.map((c) => (
          <label key={c}><input type="radio" name={id} checked={como === c} onChange={() => setComo(c)} /> {c}</label>
        ))}
      </fieldset>
      <label className="campo">Notas (opcional)
        <input value={notas} onChange={(e) => setNotas(e.target.value)} />
      </label>
      {bloque != null && (
        <p className="suave pequeno">Se reciben los {bloque} a la vez. Si solo llega una parte, identifica antes los que llegan y recíbelos uno a uno.</p>
      )}
      <div className="botones">
        <button type="submit" className="boton-grande" disabled={desactivado}>Dar entrada en el taller…</button>
        <button type="button" className="secundario" onClick={() => setAbierto(false)}>Cancelar</button>
      </div>
    </form>
  )
}

/** «Recibir en taller» (#238): el equipo llega al taller sin esperar al cierre de la salida, o sin salida.
 *  Origen de la entrada (dato propio; «Otro» con nota) y, en un bloque, cuántos llegan. */
function RecibirEnTaller({ nombre, bloque, recogido, desactivado, alRecibir }: {
  /** Ya consta recogido por el técnico (30/12): lo trae él, no se pregunta cómo ha llegado. */
  recogido: boolean
  nombre: string; bloque: number | null; desactivado: boolean
  alRecibir: (origen: OrigenEntradaLeido, cantidad: number | null, notas: string) => Promise<unknown>
}) {
  const [abierto, setAbierto] = useState(false)
  const id = useId()
  const [elegido, setOrigen] = useState<OrigenEntradaLeido | ''>('')
  // Se deduce en cada pintado: el bloque puede pasar a «recogido» con esta misma fila en pantalla.
  const origen: OrigenEntradaLeido | '' = recogido ? 'TECNICO' : elegido
  const [cantidad, setCantidad] = useState(bloque != null ? String(bloque) : '')
  const [notas, setNotas] = useState('')
  const n = bloque != null ? Number(cantidad) : null
  const cantidadMal = bloque != null && (!Number.isInteger(n) || n! < 1 || n! > bloque)
  const falta = !origen ? 'Elige cómo ha llegado.' : origen === 'OTRO' && !notas.trim() ? 'Con «Otro» hay que escribir una nota.'
    : cantidadMal ? `La cantidad tiene que estar entre 1 y ${bloque}.` : null
  if (!abierto) {
    // Un equipo ya recogido entra de una pulsación. En un bloque sin identificar hay que decir cuántos han llegado.
    return <button type="button" className="secundario" disabled={desactivado} onClick={() => { if (recogido && bloque == null) void alRecibir('TECNICO', null, ''); else setAbierto(true) }}
                   aria-label={`Dar entrada en el taller: ${nombre}`}>Dar entrada en el taller{recogido && bloque == null ? '' : '…'}</button>
  }
  return (
    <form className="form-recibir" aria-label={`Dar entrada en el taller: ${nombre}`}
          onSubmit={(e) => { e.preventDefault(); if (falta || !origen) return; void alRecibir(origen, bloque != null && n! < bloque ? n : null, notas.trim()).then(() => setAbierto(false)) }}>
      {!recogido && <fieldset className="campo">
        <legend>¿Cómo ha llegado?</legend>
        {ORIGENES_ENTRADA_LECTURA.map((o) => (
          <label key={o.valor}><input type="radio" name={id} checked={origen === o.valor} onChange={() => setOrigen(o.valor)} /> {o.texto}</label>
        ))}
      </fieldset>}
      {bloque != null && (
        <label className="campo">¿Cuántos han llegado? (de {bloque})
          <input type="number" inputMode="numeric" min={1} max={bloque} value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
        </label>
      )}
      <label className="campo">Notas{origen === 'OTRO' ? ' (obligatorias)' : ' (opcional)'}
        <input value={notas} onChange={(e) => setNotas(e.target.value)} />
      </label>
      {origen && falta && <p className="suave pequeno" role="status">{falta}</p>}
      <div className="botones">
        <button type="submit" className="boton-grande" disabled={desactivado || !!falta}>Dar entrada en el taller…</button>
        <button type="button" className="secundario" onClick={() => setAbierto(false)}>Cancelar</button>
      </div>
    </form>
  )
}

/** «Dar recepción de equipos» cuando llegan solos al taller (21/12): cómo han llegado y notas; da entrada a todo lo que
 *  falta por llegar. Para una llegada parcial de un bloque, «Dar entrada en el taller…» de cada equipo, arriba. */
function RecepcionEquipos({ unidades, desactivado, alRecibir, recoger }: {
  unidades: number; desactivado: boolean; alRecibir: (origen: OrigenEntradaLeido, notas: string) => Promise<unknown>
  /** Técnico o administración sin venir de la ruta: si los ha recogido él en el cliente, es una recogida (con su firma). */
  recoger: ReactNode
}) {
  const id = useId()
  const [origen, setOrigen] = useState<OrigenEntradaLeido | ''>('')
  const [notas, setNotas] = useState('')
  const falta = !origen ? 'Elige cómo han llegado.' : origen === 'OTRO' && !notas.trim() ? 'Con «Otro» hay que escribir una nota.' : null
  return (
    <form className="form-recibir recepcion-equipos" aria-label="Dar recepción de equipos"
          onSubmit={(e) => { e.preventDefault(); if (falta || !origen) return; void alRecibir(origen, notas.trim()) }}>
      <p className="suave pequeno">Entran en el taller {unidades === 1 ? 'el equipo que falta' : `los ${unidades} equipos que faltan`}.
        Si solo ha llegado una parte, usa «Dar entrada en el taller…» en cada equipo, arriba.</p>
      <fieldset className="campo">
        <legend>¿Cómo han llegado?</legend>
        {ORIGENES_ENTRADA_LECTURA.map((o) => (
          <label key={o.valor}><input type="radio" name={id} checked={origen === o.valor} onChange={() => setOrigen(o.valor)} /> {o.texto}</label>
        ))}
      </fieldset>
      <label className="campo">Notas{origen === 'OTRO' ? ' (obligatorias)' : ' (opcional)'}
        <input value={notas} onChange={(e) => setNotas(e.target.value)} />
      </label>
      {origen && falta && <p className="suave pequeno" role="status">{falta}</p>}
      <button type="submit" className="boton-grande" disabled={desactivado || !!falta}>Dar recepción de equipos ({unidades})</button>
      {recoger && <div className="botones"><span className="suave pequeno">¿Los has recogido tú en el cliente?</span> {recoger}</div>}
    </form>
  )
}
