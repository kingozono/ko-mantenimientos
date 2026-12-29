// Pantalla del técnico: ruta del día. Pensada para el móvil y una mano: tarjetas grandes, botones
// de 48 px abajo de cada tarjeta y lo importante arriba (orden, acción, hora y cliente).
import { AvisoFicharEntradaAqui } from '../componentes/AvisoFicharEntrada'
import { AvisoUrgencia, MarcaUrgencia, claseUrgencia } from '../componentes/Urgencia'
import { compararUrgencia, seDestaca, useUrgenciaDe, type MarcasUrgencia, type NivelUrgencia } from '../lib/urgencia'
import { useActualizarEnCabecera } from '../componentes/ActualizarCabecera'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { sumarDias } from '../lib/fechas'
import { cargarRuta, enlaceMapas, enlaceTelefono, enlaceVerMapa, estadoRegistroParada, guardarCopia, hoyEnEspana, leerCopia, textoRegistroParada, trabajoDeParada, type Accion, type Parada, type Ruta, type TrabajoParada } from '../lib/ruta'
import { fechaCorta } from '../lib/vencimientos'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import { Icono } from '../componentes/ui/Icono'
import { descargarPdf, modeloHoja, nombreHoja, pdfHoja } from '../lib/hojaRuta'
import { leerPlanosVigentes, type Plano } from '../lib/planos'
import { VerPlano } from '../componentes/PlanosCentro'
import { useColaSiHay } from '../lib/cola/ProveedorCola'
import { TEXTO_ESTADO } from '../lib/cola/tipos'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { nombreTipo } from '../lib/tiposTrabajo'
import { seCierraEnMovil } from '../lib/cerrarTipoNuevo'
import { EnlaceTerminar } from '../componentes/EnlaceTerminar'
import { FormPosponer } from '../componentes/FormPosponer'
import { OrdenarParadas, salidasOrdenables } from '../componentes/OrdenarParadas'
import { paradasConOrdenPendiente, reordenesPendientes, textoOrdenRechazado } from '../lib/reordenar'
import { lineaAplazamiento } from '../lib/posponer'
import { anotadaEnCola, situacionSig, type SituacionSig } from '../lib/siguienteParada'
import { horaCorta, resolucionParada, textoErrorQuitar, textoResolucion, type ResolucionParada } from '../lib/paradaResuelta'

const ACCION: Record<Accion, string> = {
  RECOGIDA: 'Recogida',
  ENTREGA: 'Entrega',
  MANTENIMIENTO_CENTRO: 'Mantenimiento en el centro',
  REPARACION: 'Reparación',
  PRESUPUESTO: 'Presupuesto',
}
// Fecha larga de la cabecera («Lunes 21 de diciembre»). Solo aspecto: la fecha que manda es la del selector.
function fechaLarga(f: string): string {
  const d = new Date(`${f}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return ''
  const t = d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
  return (t.charAt(0).toUpperCase() + t.slice(1)).replace(',', '')
}
const CONFIRMACION: Record<string, { texto: string; tono: TonoInsignia }> = {
  CONFIRMADA: { texto: 'Confirmada', tono: 'ok' },
  SIN_RESPUESTA: { texto: 'Sin respuesta', tono: 'aviso' },
  APLAZADA: { texto: 'Aplazada', tono: 'neutra' },
  PENDIENTE: { texto: 'Sin confirmar', tono: 'neutra' },
}

// Cada estado lleva de quién y de qué día es: solo se pinta si coincide con el usuario y la fecha
// actuales (al cambiar de cuenta o de día no queda a la vista la ruta anterior mientras carga).
type De = { usuarioId: string; fecha: string }
type Estado =
  | { tipo: 'cargando' }
  | { tipo: 'ok'; de: De; ruta: Ruta; copia: boolean }
  | { tipo: 'error'; de: De; mensaje: string }

/** 23/12 (administración): arriba, el aviso «No has fichado la entrada» (solo al técnico que ficha y aún no ha entrado). */
export function RutaDia(props: Parameters<typeof RutaDiaContenido>[0]) {
  return <>{!props.hojaParaImprimir && <AvisoFicharEntradaAqui cliente={props.cliente} />}<RutaDiaContenido {...props} /></>
}

function RutaDiaContenido({ cliente, usuarioId, tecnico = '', etiqueta = 'Tu ruta', hojaParaImprimir = false, telefonoOficina = null }: {
  /** Botón «Hoja de ruta para imprimir» (#48). Decisión de administración del 23/12: el técnico ya no lo tiene en su Ruta
   *  del día del móvil; solo lo conserva la vista de administración (RutaDeTecnico), que lo pide con esta marca. */
  hojaParaImprimir?: boolean
  cliente: SupabaseClient; usuarioId: string; tecnico?: string; etiqueta?: string
  /** 22/12: teléfono de la oficina para «Llamar a oficina». Hoy no hay ninguno configurado en la app: sin él, no se ofrece. */
  telefonoOficina?: string | null
}) {
  const [params, setParams] = useSearchParams()
  // Sin cola (pantalla montada sola) no se ofrece posponer.
  const cola = useColaSiHay()
  const [ordenando, setOrdenando] = useState(false)      // F3 (#297): lista para ordenar las paradas pendientes
  const anotaciones = cola?.anotaciones ?? []
  // Posponer (#235): qué parada tiene el formulario abierto y el error de la última anotación.
  const [posponiendo, setPosponiendo] = useState<number | null>(null)
  const [errorPosponer, setErrorPosponer] = useState<string | null>(null)
  // 22/12: «Quitar de mi ruta» (parada cuyo trabajo se cerró o anuló sin su acción). Necesita conexión.
  const [quitando, setQuitando] = useState<number | null>(null)
  const [errorQuitar, setErrorQuitar] = useState<{ id: number; texto: string } | null>(null)
  const fecha = params.get('fecha') ?? hoyEnEspana()
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  // Al cambiar de día se conserva lo demás de la dirección: administración sigue en «Hacer la ruta» y con el técnico elegido.
  const irA = (f: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return
    const p = new URLSearchParams(params)
    if (f === hoyEnEspana()) p.delete('fecha'); else p.set('fecha', f)
    setParams(p)
  }
  const selector = (
    <div className="ruta-dia-selector" role="group" aria-label="Día de la ruta">
      <button className="secundario ruta-dia-anterior" onClick={() => irA(sumarDias(fecha, -1))}>←<span className="ruta-dia-texto"> Día anterior</span></button>
      <input type="date" aria-label="Fecha de la ruta" value={fecha} onChange={(e) => irA(e.target.value)} />
      <button className="secundario ruta-dia-siguiente" onClick={() => irA(sumarDias(fecha, 1))}><span className="ruta-dia-texto">Día siguiente </span>→</button>
      {fecha !== hoyEnEspana() && <button className="secundario" onClick={() => irA(hoyEnEspana())}>Hoy</button>}
    </div>
  )

  // Cada lectura lleva su número. Al salir de la pantalla (p. ej. al cerrar sesión) se invalidan
  // todas: una respuesta que llegue tarde no vuelve a guardar la ruta en el móvil ni la pinta.
  const vigente = useRef(0)
  useEffect(() => () => { vigente.current++ }, [])

  const leer = useCallback(() => {
    const yo = ++vigente.current
    const sigue = () => vigente.current === yo
    const de = { usuarioId, fecha }
    // Al actualizar la MISMA ruta se deja a la vista mientras llega la nueva; si es otra, «cargando».
    setEstado((e) => (e.tipo === 'ok' && e.de.usuarioId === usuarioId && e.de.fecha === fecha ? e : { tipo: 'cargando' }))
    cargarRuta(cliente, usuarioId, fecha)
      .then((ruta) => {
        if (!sigue()) return
        guardarCopia(usuarioId, ruta)
        setEstado({ tipo: 'ok', de, ruta, copia: false })
      })
      .catch((e: Error) => {
        if (!sigue()) return
        const copia = leerCopia(usuarioId, fecha)
        setEstado(copia ? { tipo: 'ok', de, ruta: copia, copia: true } : { tipo: 'error', de, mensaje: e.message })
      })
  }, [cliente, usuarioId, fecha])
  useEffect(() => { leer() }, [leer])
  // 21/12 (encargo 3A): en el móvil del técnico, «Actualizar» va arriba a la derecha (cabecera común); aquí solo fuera de ella.
  const enCabecera = useActualizarEnCabecera(leer, estado.tipo === 'cargando')

  // #291: cuando una recogida o entrega anotada en este móvil queda registrada en el servidor, se vuelve a
  // leer la ruta: el progreso pasa a contarla (una sola vez) y desaparece el aviso de «pendiente de enviar».
  const enviadasRuta = anotaciones
    .filter((x) => (x.operacion === 'trabajo_recoger' || x.operacion === 'trabajo_entregar' || x.operacion === 'trabajo_identificar' || x.operacion === 'salida_reordenar')
      && (x.estado === 'REGISTRADA' || x.estado === 'CONFLICTO'))
    .map((x) => x.clave).sort().join(',')
  const enviadasAntes = useRef(enviadasRuta)
  useEffect(() => {
    if (enviadasAntes.current === enviadasRuta) return
    const nuevas = enviadasRuta.split(',').some((c) => c && !enviadasAntes.current.split(',').includes(c))
    enviadasAntes.current = enviadasRuta
    if (nuevas) leer()
  }, [enviadasRuta, leer])

  // Planos vigentes de los centros de la ruta (#153): necesitan conexión; si no, no se muestran.
  const [planos, setPlanos] = useState<Map<number, Plano[]>>(new Map())
  const centrosRuta = estado.tipo === 'ok' && !estado.copia
    ? [...new Set(estado.ruta.paradas.map((p) => p.centro_id).filter((c): c is number => c != null))].sort((a, b) => a - b).join(',')
    : ''
  useEffect(() => {
    if (!centrosRuta) return
    let vivo = true
    leerPlanosVigentes(cliente, centrosRuta.split(',').map(Number))
      .then((m) => { if (vivo) setPlanos(m) }).catch(() => { /* sin planos */ })
    return () => { vivo = false }
  }, [cliente, centrosRuta])

  // #540: urgencia de los trabajos de la ruta. Necesita conexión: sin ella (también con la copia guardada) no se marca,
  // pero se avisa de que no se ha podido comprobar. Sin esta parte en la base de datos, no se marca ni se avisa.
  // P1 de Codex (51e5dec): se leen los trabajos que resuelve `trabajoDeParada` (también los del plan si la parada no lleva
  // trabajo_id), los mismos que usan los botones de recogida, entrega y mantenimiento.
  const { marcas: urg, aviso: avisoUrg } = useUrgenciaDe(cliente, estado.tipo === 'ok'
    ? estado.ruta.paradas.flatMap(trabajosUrgenciaDeParada) : [],
    estado.tipo === 'ok' ? estado.ruta : null)

  // Hoja de ruta en PDF (#48): con lo que hay en pantalla, también si es la copia sin conexión. Solo con `hojaParaImprimir`
  // (vista de administración); el técnico ya no la tiene en su ruta (decisión de administración del 23/12).
  const [hoja, setHoja] = useState<{ tipo: 'libre' } | { tipo: 'generando' } | { tipo: 'error'; mensaje: string }>({ tipo: 'libre' })
  const sacarHoja = async (ruta: Ruta, copia: boolean) => {
    setHoja({ tipo: 'generando' })
    try {
      descargarPdf(await pdfHoja(modeloHoja(ruta, tecnico, copia, new Date(), new Set(ruta.paradas.filter(aplazadaEfectiva).map((p) => p.id)))), nombreHoja(ruta.fecha))
      setHoja({ tipo: 'libre' })
    } catch (e) {
      setHoja({ tipo: 'error', mensaje: e instanceof Error ? e.message : String(e) })
    }
  }

  const esActual = estado.tipo !== 'cargando' && estado.de.usuarioId === usuarioId && estado.de.fecha === fecha
  if (estado.tipo === 'cargando' || !esActual) return <p className="suave">Cargando la ruta…</p>
  if (estado.tipo === 'error') {
    return (
      <section>
        <TituloSeccion etiqueta={etiqueta} titulo={`Ruta del ${fechaCorta(fecha)}`} />
        {selector}
        <p className="error" role="alert">No se ha podido leer la ruta: {estado.mensaje}</p>
        <button onClick={leer}>Reintentar</button>
      </section>
    )
  }

  const { ruta, copia } = estado
  // La cola va de más reciente a más antigua: un rechazo posterior no se oculta por un intento anterior.
  const anotacionPosponer = (id: number) => anotaciones.find((x) => x.operacion === 'parada_posponer' && Number(x.args.parada_id) === id)
  // #283: recogida o entrega anotada en este móvil y aún sin enviar (la ruta leída no la refleja todavía).
  const anotadasDeTrabajo = (trabajoId: number, operacion: string) =>
    anotaciones.some((x) => x.operacion === operacion && Number(x.args.trabajo_id) === trabajoId && x.estado === 'PENDIENTE')
  const aplazadaEfectiva = (p: Parada) => {
    const a = anotacionPosponer(p.id)
    return p.confirmacion === 'APLAZADA' || (a != null && a.estado !== 'RECHAZADA')
  }
  // F1 (#310): una parada cancelada por la oficina no es una visita vigente: ni activa, ni aplazada, ni se puede registrar.
  const cancelada = (p: Parada) => p.cancelada_en != null
  // P2 de #441 (revisor): lo anotado en este móvil desde una parada que la oficina canceló después no se oculta, sea cual sea
  // su estado: sin enviar, ya registrada por el servidor (consta hecho aunque esté cancelada), en conflicto o rechazada.
  // Operaciones que NO llevan parada_id pero se registran desde una parada concreta, según su acción:
  //  · Mantenimiento en el centro: «Hecho» (trabajo_equipo_terminar), resultado y «No realizado».
  //  · Entrega: el resultado (se registra desde Entrega). La recogida, el presupuesto y la reparación no tienen ninguna.
  // El «Hecho» de Taller y de Equipos NO se relaciona: no lleva trabajo_id ni parada, no se sabe de qué parada viene.
  // Se relacionan por trabajo y fecha de la ruta, y solo si ninguna otra parada VIGENTE es de ese mismo trabajo (si la hubiera,
  // no se sabe a cuál de las dos pertenece y no se afirma nada).
  // Límite conocido: sin trabajo_id en la parada solo se conocen los trabajos ABIERTOS del plan (lib/ruta); si el trabajo ya se
  // cerró, no hay forma de relacionar la anotación sin leer también los cerrados (fuera de este PR) y el aviso no sale.
  const SIN_PARADA: Partial<Record<Accion, readonly string[]>> = {
    MANTENIMIENTO_CENTRO: ['trabajo_equipo_terminar', 'trabajo_registrar_resultado', 'trabajo_no_realizado'],
    ENTREGA: ['trabajo_registrar_resultado'],
  }
  const trabajosDe = (p: Parada) => p.trabajo_id != null ? [p.trabajo_id] : (p.trabajos ?? []).map((t) => t.id)
  // Una anotación sin parada_id avisa en UNA sola tarjeta cancelada (si avisara en varias contaría la misma anotación varias veces):
  // entre las canceladas cuya acción admite esa operación y que son de ese trabajo, y siempre que ninguna otra parada VIGENTE sea de
  // ese trabajo, gana la que tiene ese trabajo enlazado (trabajo_id) y, si ninguna lo tiene, la primera de la ruta. Esto vale también
  // entre acciones distintas (p. ej. una de Centro y otra de Entrega del mismo trabajo reciben el mismo resultado: avisa solo una).
  const paradaDeLaAnotacion = (x: { operacion: string; args: Record<string, unknown> }): Parada | undefined => {
    const t = Number(x.args.trabajo_id)
    if (x.args.fecha !== ruta.fecha || ruta.paradas.some((q) => !cancelada(q) && trabajosDe(q).includes(t))) return undefined
    const candidatas = ruta.paradas.filter((q) => cancelada(q) && (SIN_PARADA[q.accion] ?? []).includes(x.operacion) && trabajosDe(q).includes(t))
    return candidatas.find((q) => q.trabajo_id === t) ?? candidatas[0]
  }
  const anotadasDeParada = (p: Parada) => anotaciones.filter((x) => Number(x.args.parada_id) === p.id || paradaDeLaAnotacion(x)?.id === p.id)
  const avisoCancelada = (p: Parada): string | null => {
    const e = new Set(anotadasDeParada(p).map((x) => x.estado))
    if (e.has('PENDIENTE')) return 'Tienes algo anotado sin enviar en esta parada.'
    if (e.has('REGISTRADA')) return 'Consta algo anotado y enviado en esta parada aunque la oficina la haya cancelado.'
    if (e.has('CONFLICTO')) return 'Hay algo anotado en esta parada que quedó en conflicto con la oficina.'
    if (e.has('RECHAZADA')) return 'Algo anotado en esta parada fue rechazado.'
    return null
  }
  // F3 (#297): un orden anotado en este móvil y aún sin reflejar en la ruta leída se ve ya aplicado (y se dice).
  const paradasVistas = paradasConOrdenPendiente(ruta, anotaciones)
  // 22/12: la base quitó la parada porque su trabajo se cerró o anuló sin su acción: va aparte de las canceladas por la oficina.
  const quitada = (p: Parada) => p.resuelta_como === 'NO_HACE_FALTA' && cancelada(p)
  const activas = paradasVistas.filter((p) => !cancelada(p) && !aplazadaEfectiva(p))
  const aplazadas = paradasVistas.filter((p) => !cancelada(p) && aplazadaEfectiva(p))
  const canceladas = paradasVistas.filter((p) => cancelada(p) && !quitada(p))
  const quitadas = paradasVistas.filter(quitada)
  // Hecha desde la oficina, ya no hace falta o de otro técnico (lib/paradaResuelta): sin botones de ir ni posponer.
  const resoluciones = new Map<number, ResolucionParada | null>(paradasVistas.map((p) => [p.id, resolucionParada(p, usuarioId)]))
  const noSeHace = (p: Parada) => { const r = resoluciones.get(p.id); return r != null && r.tipo !== 'hecha' }
  const quitar = async (p: Parada) => {
    setErrorQuitar(null)
    setQuitando(p.id)
    try {
      const r = await cliente.rpc('fn_parada_quitar_de_ruta', { p_clave: crypto.randomUUID(), p_parada_id: p.id }) as { error: { code?: string; message?: string } | null }
      if (r.error) setErrorQuitar({ id: p.id, texto: textoErrorQuitar(r.error) })
      else leer()
    } catch (e) {
      setErrorQuitar({ id: p.id, texto: textoErrorQuitar({ message: e instanceof Error ? e.message : String(e) }) })
    } finally {
      setQuitando(null)
    }
  }
  const ordenPendiente = ruta.salidas.some((x) => reordenesPendientes(ruta, x.id, anotaciones).length > 0)
  // Rechazo del orden por el servidor (p. ej. «La ruta ha cambiado»): se dice mientras no haya un orden más nuevo de esa salida.
  const ordenRechazado = anotaciones.filter((a) => a.operacion === 'salida_reordenar' && a.estado === 'RECHAZADA' && ruta.salidas.some((x) => x.id === Number(a.args.salida_id)))
    .find((a) => !anotaciones.some((b) => b.operacion === 'salida_reordenar' && b.estado !== 'RECHAZADA' && Number(b.args.salida_id) === Number(a.args.salida_id) && b.orden > a.orden))
  const guardarOrden = async (cambios: { salida_id: number; antes: number[]; nuevo: number[] }[]) => {
    if (!cola) throw new Error('No hay cola de anotaciones')
    for (const c of cambios) await cola.anotar('salida_reordenar', { salida_id: c.salida_id, antes: c.antes, nuevo: c.nuevo }, `Orden de la ruta · ${c.nuevo.length} paradas`)
    setOrdenando(false)
  }
  // Las aplazadas no se hacen hoy: van al final, aparte, y no gastan número; después, las canceladas por la oficina.
  const ordenadas = [...activas, ...aplazadas, ...canceladas, ...quitadas]
  // Aspecto (encargo de pantallas del 20/12): avance de la ruta y «siguiente parada». Se calcula con la misma regla que el salto
  // tras confirmar (lib/siguienteParada): hecha = recogida o entrega registrada completa; lo anotado sin enviar cuenta como empezada.
  // No cambia qué se puede hacer en cada parada. La «siguiente» solo se marca hoy o en un día futuro (en uno pasado no hay siguiente).
  // 22/12: una parada hecha desde la oficina cuenta como hecha; una que ya no hace falta o es de otro técnico no cuenta en el avance.
  const situacion = new Map<number, SituacionSig>(activas.map((p) => [p.id,
    resoluciones.get(p.id)?.tipo === 'hecha' ? 'HECHA' : situacionSig(p, anotadaEnCola(anotaciones))]))
  const contables = activas.filter((p) => !noSeHace(p))
  const hechas = contables.filter((p) => situacion.get(p.id) === 'HECHA').length
  const siguienteId = fecha >= hoyEnEspana() ? contables.find((p) => situacion.get(p.id) !== 'HECHA')?.id ?? null : null
  return (
    <section className="ruta">
      <div className="titulo-con-accion">
        <div className="ruta-cabecera">
          <TituloSeccion etiqueta={etiqueta} titulo={`Ruta del ${fechaCorta(fecha)}`} sub={fechaLarga(fecha) || undefined} />
        </div>
        <div className="ruta-acciones">
          {hojaParaImprimir && ruta.paradas.length > 0 && (
            <button className="secundario" onClick={() => sacarHoja(ruta, copia)} disabled={hoja.tipo === 'generando'}>
              <Icono nombre="documento" />{hoja.tipo === 'generando' ? 'Preparando…' : 'Hoja de ruta para imprimir'}
            </button>
          )}
          {!ordenando && salidasOrdenables(ruta, anotaciones).length > 0 && (
            <button className="secundario" onClick={() => setOrdenando(true)}><Icono nombre="ruta" />Ordenar paradas</button>
          )}
          {!enCabecera && <button className="secundario" onClick={leer}>Actualizar</button>}
        </div>
      </div>
      {selector}
      {/* 23/12 (administración): sin el bloque «Listos para entregar»; lo terminado por entregar se ve en Mis trabajos
          (paso «Entregar») y en Equipos (cifra «Por entregar»). */}
      {hojaParaImprimir && hoja.tipo === 'error' && <p className="error" role="alert">No se ha podido preparar la hoja de ruta: {hoja.mensaje}</p>}
      {copia && (
        <p className="aviso-linea" role="status">
          Sin conexión: es la ruta guardada a las {new Date(ruta.leida_en).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}.
        </p>
      )}
      <AvisoUrgencia aviso={avisoUrg} />
      {ruta.salidas.length === 0 ? (
        <p>No tienes salida para este día.</p>
      ) : (
        <>
          {contables.length > 0 && (
            <div className="ruta-avance">
              <span className="ruta-avance-texto">{hechas === contables.length ? 'Ruta hecha: ' : ''}{hechas} de {contables.length} {contables.length === 1 ? 'hecha' : 'hechas'}</span>
              <span className="ruta-avance-barra" aria-hidden="true"><span style={{ width: `${Math.round((hechas / contables.length) * 100)}%` }} /></span>
            </div>
          )}
          <p className="suave ruta-recuento">{activas.length === 1 ? '1 parada' : `${activas.length} paradas`}{aplazadas.length ? ` (y ${aplazadas.length} aplazada${aplazadas.length > 1 ? 's' : ''})` : ''}{canceladas.length ? ` · ${canceladas.length} cancelada${canceladas.length > 1 ? 's' : ''} por la oficina` : ''}{quitadas.length ? ` · ${quitadas.length} ya no ${quitadas.length > 1 ? 'hacen' : 'hace'} falta` : ''}</p>
          {ordenRechazado && (
            <p className="error" role="alert">{textoOrdenRechazado(ordenRechazado.ultimo_error)} <Link to="/anotaciones">Ver anotaciones</Link></p>
          )}
          {ordenPendiente && <p className="aviso-linea" role="status">Orden de las paradas anotado en este móvil: pendiente de enviar.</p>}
          {ordenando ? (
            <OrdenarParadas ruta={ruta} activas={activas} anotaciones={anotaciones} ocultas={aplazadas.length + canceladas.length}
              onGuardar={guardarOrden} onCerrar={() => setOrdenando(false)} />
          ) : (
          <ol className="paradas">
            {ordenadas.map((p, i) => {
              const esCancelada = cancelada(p)
              const esQuitada = quitada(p)
              const aplazada = !esCancelada && aplazadaEfectiva(p)
              const fuera = aplazada || esCancelada
              const res = aplazada ? null : resoluciones.get(p.id) ?? null
              const salidaAbierta = !['CERRADA', 'ANULADA'].includes(ruta.salidas.find((s) => s.id === p.salida_id)?.estado ?? '')
              const mapa = enlaceMapas(p.direccion)
              const verMapa = enlaceVerMapa(p.direccion)
              const tel = enlaceTelefono(p.telefono)
              const movil = enlaceTelefono(p.telefono_movil)
              // 21/12 (administración): al técnico le sirve el CENTRO, que es a donde va; el cliente no sale en la tarjeta. Sin
              // centro, el cliente como respaldo.
              const lugar = p.centro || p.cliente || ''
              return (
                <Fragment key={p.id}>
                {aplazada && i === activas.length && <li className="paradas-separador" role="presentation">Aplazadas: hoy no se hacen</li>}
                {esCancelada && !esQuitada && i === activas.length + aplazadas.length && <li className="paradas-separador" role="presentation">Canceladas por la oficina: no se hacen</li>}
                {esQuitada && i === activas.length + aplazadas.length + canceladas.length && <li className="paradas-separador" role="presentation">Ya no hacen falta: fuera de la ruta</li>}
                <li className={`parada${fuera ? ' aplazada' : ''}${p.id === siguienteId ? ' siguiente' : ''}${situacion.get(p.id) === 'HECHA' ? ' hecha' : ''}${res ? (res.tipo === 'hecha' ? ' resuelta-hecha' : ' resuelta-aviso') : ''}${!fuera && !res && urg ? claseUrgencia(urgenciaDeParada(p, urg), urg.catalogo) : ''}`} aria-label={esQuitada ? `Parada que ya no hace falta: ${ACCION[p.accion]}${lugar ? ` · ${lugar}` : ''}` : esCancelada ? `Parada cancelada por la oficina: ${ACCION[p.accion]}${lugar ? ` · ${lugar}` : ''}` : aplazada ? `Parada aplazada: ${ACCION[p.accion]}${lugar ? ` · ${lugar}` : ''}` : `Parada ${i + 1}`}>
                  <div className="parada-cabeza">
                    <span className="parada-num" aria-hidden="true">{fuera ? '–' : i + 1}</span>
                    <div className="parada-titulos">
                      <div className="parada-lugar">{lugar}</div>
                      <div className="parada-accion">
                        <span>{ACCION[p.accion]}{p.cita_hora ? ` · ${p.cita_hora.slice(0, 5)}` : ''}</span>
                      </div>
                    </div>
                    <div className="parada-estado">
                      {p.id === siguienteId && <span className="parada-situacion parada-situacion--siguiente"><Insignia tono="info">{situacion.get(p.id) === 'EMPEZADA' ? 'En curso' : 'Siguiente'}</Insignia></span>}
                      {situacion.get(p.id) === 'HECHA' && <span className="parada-situacion"><Insignia tono="ok">Hecha</Insignia></span>}
                      {esQuitada ? <Insignia tono="neutra">Ya no hace falta</Insignia>
                        : esCancelada ? <Insignia tono="aviso">Cancelada por la oficina</Insignia>
                        : res?.tipo === 'otro_tecnico' ? <Insignia tono="aviso">De otro técnico</Insignia>
                        : res?.tipo === 'no_hace_falta' ? <Insignia tono="aviso">Ya no hace falta</Insignia>
                        : res ? null
                        // Ya hecha: «Sin confirmar» no dice nada (29/12).
                        : situacion.get(p.id) === 'HECHA' && p.confirmacion === 'PENDIENTE' ? null
                        : CONFIRMACION[p.confirmacion] && <Insignia tono={CONFIRMACION[p.confirmacion].tono}>{CONFIRMACION[p.confirmacion].texto}</Insignia>}
                    </div>
                  </div>
                  {p.trabajo_id != null && (
                    <div className="parada-trabajo">
                      <span className="mono">{codigoTrabajo(p.trabajo_id)}</span>{p.trabajo_tipo ? ` · ${nombreTipo(p.trabajo_tipo)}` : ''}
                      {urg && <> <MarcaUrgencia nivel={urgenciaDeParada(p, urg)} catalogo={urg.catalogo} /></>}
                      {/* Tipos nuevos que se cierran desde el móvil (INC, DIA, REM, FAB, ALQ, INT): nota y, en algunos, si quedó resuelto. */}
                      {!fuera && !res && seCierraEnMovil(p.trabajo_tipo) && <> · <EnlaceTerminar usuarioId={usuarioId} trabajo={{ id: p.trabajo_id, tipo: p.trabajo_tipo ?? '', cliente: p.cliente, centro: p.centro }} /></>}
                    </div>
                  )}
                  {/* Sin trabajo enlazado: la urgencia del trabajo (o de alguno de los trabajos) abierto del plan. */}
                  {p.trabajo_id == null && urg && seDestaca(urgenciaDeParada(p, urg), urg.catalogo) && (
                    <div className="parada-trabajo"><MarcaUrgencia nivel={urgenciaDeParada(p, urg)} catalogo={urg.catalogo} /></div>
                  )}
                  <div className="parada-direccion">{p.direccion || 'Sin dirección: llama a la oficina'}</div>
                  <div className="suave pequeno">
                    <span className="mono">{p.plan_id}</span>{p.equipos ? ` · ${p.equipos}` : ''}{p.contacto ? ` · ${p.contacto}` : ''}
                  </div>
                  {p.ubicacion_equipos && <div className="parada-ubicacion"><strong>Dónde están los equipos:</strong> {p.ubicacion_equipos}</div>}
                  {p.horario && <div className="parada-horario"><strong>Horario:</strong> {p.horario}</div>}
                  {p.comentario_tecnico && <div className="parada-comentario"><strong>Comentario:</strong> {p.comentario_tecnico}</div>}
                  {p.notas && <div className="parada-notas">{p.notas}</div>}
                  {lineaAplazamiento(p) && <div className="parada-aplazada">{lineaAplazamiento(p)}</div>}
                  {esCancelada && avisoCancelada(p) && (
                    <p className="aviso-linea" role="status">{avisoCancelada(p)} <Link to="/anotaciones">Ver anotaciones</Link> y avisa a la oficina.</p>
                  )}
                  <div className="parada-posponer">
                  {(() => {
                    // Posponer (#235): anotado en este móvil (también sin conexión) y aún no reflejado en la ruta leída.
                    const a = anotacionPosponer(p.id)
                    const rechazada = a?.estado === 'RECHAZADA' ? a : null
                    if (esCancelada || res) return null
                    if (a && aplazada && p.confirmacion !== 'APLAZADA') return <p className="pequeno">Pospuesta <span className="estado estado-ambar">{TEXTO_ESTADO[a.estado]}</span></p>
                    if (p.confirmacion === 'APLAZADA' || !salidaAbierta || !cola || !ruta.posponerDisponible) return null
                    if (posponiendo === p.id) {
                      return (
                        <FormPosponer etiqueta={`Posponer parada ${i + 1}`}
                          onCancelar={() => setPosponiendo(null)}
                          onPosponer={async (motivo, notas) => {
                            setErrorPosponer(null)
                            try {
                              await cola.anotar('parada_posponer', { parada_id: p.id, motivo, notas: notas || null }, `Pospuesta · ${p.plan_id}`)
                              setPosponiendo(null)
                            } catch (e) { setErrorPosponer((e as Error).message) }
                          }} />
                      )
                    }
                    return (
                      <>
                        {rechazada && <p className="error pequeno">No se aplicó «Pospuesta»: {rechazada.ultimo_error}</p>}
                        <button type="button" className="secundario" aria-label={`Posponer parada ${i + 1}`}
                                onClick={() => { setErrorPosponer(null); setPosponiendo(p.id) }}>Posponer esta parada</button>
                      </>
                    )
                  })()}
                  {posponiendo === p.id && errorPosponer && <p className="error pequeno" role="alert">{errorPosponer}</p>}
                  </div>
                  {p.centro_id != null && (planos.get(p.centro_id)?.length ?? 0) > 0 && (
                    <div className="parada-planos" aria-label={`Planos de la parada ${i + 1}`}>
                      <span className="suave pequeno">Planos:</span>{' '}
                      {planos.get(p.centro_id)!.map((pl) => <VerPlano key={pl.id} cliente={cliente} plano={pl} />)}
                    </div>
                  )}
                  {res && (
                    <BloqueResolucion r={res} parada={p} telefonoOficina={telefonoOficina}
                      puedeQuitar={!copia && salidaAbierta} quitando={quitando === p.id}
                      error={errorQuitar?.id === p.id ? errorQuitar.texto : null} onQuitar={() => void quitar(p)} />
                  )}
                  {!esCancelada && !res && <div className="parada-botones">
                    {(p.accion === 'RECOGIDA' || p.accion === 'ENTREGA' || p.accion === 'MANTENIMIENTO_CENTRO') && !aplazada && (
                      ruta.salidas.find((s) => s.id === p.salida_id)?.estado === 'CERRADA'
                        ? <p className="suave pequeno">Salida cerrada: no hay nada que registrar aquí.</p>
                        : <BotonesTrabajo parada={p} anotadas={anotadasDeTrabajo} />
                    )}
                    {/* F2: solo enlaces al mapa con la dirección; ni GPS, ni salida/llegada, ni cola. Nunca en canceladas (este bloque no sale). */}
                    {verMapa && <a className="boton secundario parada-mapa" href={verMapa} target="_blank" rel="noopener noreferrer"><Icono nombre="mapa" />Ver mapa</a>}
                    {mapa && <a className="boton secundario" href={mapa} target="_blank" rel="noopener noreferrer"><Icono nombre="navegar" />Navegar</a>}
                    {tel && <a className="boton secundario" href={tel}><Icono nombre="telefono" />Llamar</a>}
                    {movil && <a className="boton secundario" href={movil}><Icono nombre="telefono" />{tel ? 'Llamar al móvil' : 'Llamar'}</a>}
                  </div>}
                </li>
                </Fragment>
              )
            })}
          </ol>
          )}
        </>
      )}
    </section>
  )
}

/** #540 · Trabajos cuya urgencia cuenta para la parada: los que resuelve `trabajoDeParada` (el enlazado o, sin él, el único
 *  abierto del plan; con varios, todos). Un enlazado que ya no está abierto se sigue consultando, como antes. */
function trabajosUrgenciaDeParada(p: Pick<Parada, 'trabajo_id' | 'trabajos'>): number[] {
  const r = trabajoDeParada(p)
  if (r.tipo === 'uno') return [r.id]
  if (r.tipo === 'varios') return r.trabajos.map((t) => t.id)
  return p.trabajo_id != null ? [p.trabajo_id] : []
}

/** La urgencia que se marca en la parada: con varios trabajos posibles, la más alta (si alguno es urgente, la parada lo es). */
function urgenciaDeParada(p: Pick<Parada, 'trabajo_id' | 'trabajos'>, urg: Pick<MarcasUrgencia, 'de'>): NivelUrgencia | null {
  return trabajosUrgenciaDeParada(p).map((id) => urg.de(id)).sort(compararUrgencia)[0] ?? null
}

const TIPO_TRABAJO = (tipo: string) => nombreTipo(tipo).toLowerCase()

/** Botón «Registrar recogida/entrega» (#236). Si la parada no tiene trabajo enlazado se usa el trabajo
 *  abierto del plan; con varios, elige el técnico; con ninguno, o con el enlazado ya cerrado, solo un aviso.
 *  También «Registrar mantenimiento» en el centro (#245). #283 (opción B): si ya hay algo registrado, lo dice («Recogida registrada (2 de 3)») y ofrece
 *  «Registrar más» o, si está todo, «Ver o corregir»; una anotación sin enviar se dice «pendiente de enviar». */
function BotonesTrabajo({ parada: p, anotadas }: { parada: Parada; anotadas: (trabajoId: number, operacion: string) => boolean }) {
  const centro = p.accion === 'MANTENIMIENTO_CENTRO'
  const recogida = p.accion === 'RECOGIDA'
  const accion = recogida ? 'RECOGIDA' : 'ENTREGA'
  const texto = centro ? 'Registrar mantenimiento' : recogida ? 'Registrar recogida' : 'Registrar entrega'
  // #245: en el centro, la pantalla del mantenimiento sabe de qué parada viene (para posponerla si no se hace).
  const ruta = (id: number) => centro ? `/trabajos/${id}/centro?parada=${p.id}` : `/trabajos/${id}/${recogida ? 'recogida' : 'entrega'}?parada=${p.id}`
  const r = trabajoDeParada(p)
  const deTrabajo = (id: number) => p.trabajos?.find((t: TrabajoParada) => t.id === id)
  const boton = (id: number, etiqueta: string, sufijo = '') => {
    // El mantenimiento en el centro tiene su propia pantalla con su estado (#245): aquí, el botón de siempre.
    const e = centro ? { tipo: 'nada' as const } : estadoRegistroParada(accion, deTrabajo(id)?.progreso, anotadas(id, recogida ? 'trabajo_recoger' : 'trabajo_entregar'))
    if (e.tipo === 'nada') return <Link key={id} className="boton accion-visita" to={ruta(id)}><Icono nombre="furgoneta" />{etiqueta}</Link>
    return (
      <span key={id} className="parada-registrada">
        <Insignia tono={e.tipo === 'anotada' || e.pendiente ? 'aviso' : 'ok'}>{textoRegistroParada(accion, e)}{sufijo}</Insignia>
        {e.tipo === 'taller' || (e.tipo === 'registrada' && e.soloTaller) ? (
          <>
            {/* Con una entrega en camino se conserva el acceso a su estado, sin ofrecer registrar más (#362). */}
            {e.pendiente && <Link className="boton secundario" to={ruta(id)}>Ver la entrega anotada</Link>}
            <Link className="boton secundario" to="/taller">Lo que falta sigue en el taller</Link>
          </>
        ) : <Link className="boton secundario" to={ruta(id)}>{e.tipo === 'registrada' && e.completa ? 'Ver o corregir' : 'Registrar más'}</Link>}
      </span>
    )
  }
  switch (r.tipo) {
    case 'uno':
      return boton(r.id, texto)
    case 'varios':
      return (
        <div className="parada-elegir-trabajo" role="group" aria-label={`Elegir trabajo para ${texto.toLowerCase()}`}>
          <p className="aviso-linea">Hay {r.trabajos.length} trabajos abiertos de este plan: elige el correcto.</p>
          {r.trabajos.map((t) => boton(t.id, `${texto} · trabajo ${t.id} (${TIPO_TRABAJO(t.tipo)})`, ` · trabajo ${t.id}`))}
        </div>
      )
    case 'ninguno':
      return <p className="aviso-linea">No hay ningún trabajo abierto de este plan para ti: avisa a la oficina.</p>
    case 'enlazado_no_valido':
      return <p className="aviso-linea">El trabajo de esta parada ya no está abierto o no es tuyo: avisa a la oficina.</p>
    case 'sin_datos':
      return <p className="aviso-linea">Actualiza la ruta con cobertura para {texto.toLowerCase()}.</p>
  }
}

/** 22/12 (administración): lo que se ve en una parada que ya no hay que hacer, en lugar de la acción, «Ver mapa», «Navegar»,
 *  «Llamar» y «Posponer» (solo tienen sentido cuando todavía hay que ir). «Llamar a oficina» solo con un teléfono de la oficina
 *  configurado: no se inventa. */
function BloqueResolucion({ r, parada: p, telefonoOficina, puedeQuitar, quitando, error, onQuitar }: {
  r: ResolucionParada; parada: Parada; telefonoOficina: string | null
  puedeQuitar: boolean; quitando: boolean; error: string | null; onQuitar: () => void
}) {
  const telOficina = enlaceTelefono(telefonoOficina)
  const quitada = r.tipo === 'no_hace_falta' && r.quitada
  return (
    <div className={`parada-resolucion ${r.tipo === 'hecha' ? 'parada-resolucion--ok' : 'parada-resolucion--aviso'}`}>
      <p className="parada-resolucion-texto">{textoResolucion(r)}{quitada ? ' · ya no está en tu ruta' : ''}</p>
      {r.tipo === 'hecha' ? (
        <details className="parada-detalle">
          <summary>Ver detalle</summary>
          <dl>
            {r.trabajoId != null && <><dt>Trabajo</dt><dd className="mono">{codigoTrabajo(r.trabajoId)}</dd></>}
            <dt>Registrado por</dt><dd>{r.porOficina ? 'la oficina' : 'ti'}</dd>
            {horaCorta(r.hora) && <><dt>Hora</dt><dd>{horaCorta(r.hora)}</dd></>}
            {r.trabajoCerrado && <><dt>Trabajo</dt><dd>cerrado</dd></>}
            {p.equipos && <><dt>Equipos</dt><dd>{p.equipos}</dd></>}
          </dl>
        </details>
      ) : (
        (((r.tipo === 'no_hace_falta' && !r.quitada && puedeQuitar)) || (telOficina && !quitada)) && (
          <div className="parada-botones">
            {r.tipo === 'no_hace_falta' && !r.quitada && puedeQuitar && (
              <button type="button" className="secundario" disabled={quitando} onClick={onQuitar}>{quitando ? 'Quitando…' : 'Quitar de mi ruta'}</button>
            )}
            {telOficina && !quitada && <a className="boton secundario" href={telOficina}><Icono nombre="telefono" />Llamar a oficina</a>}
          </div>
        )
      )}
      {error && <p className="error pequeno" role="alert">{error}</p>}
    </div>
  )
}
