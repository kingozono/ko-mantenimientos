// Pantalla del técnico: ruta del día. Pensada para el móvil y una mano: tarjetas grandes, botones
// de 48 px abajo de cada tarjeta y lo importante arriba (orden, acción, hora y cliente).
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { sumarDias } from '../lib/fechas'
import { cargarRuta, enlaceMapas, enlaceTelefono, estadoRegistroParada, guardarCopia, hoyEnEspana, leerCopia, textoRegistroParada, trabajoDeParada, type Accion, type Parada, type Ruta, type TrabajoParada } from '../lib/ruta'
import { fechaCorta } from '../lib/vencimientos'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import { Icono } from '../componentes/ui/Icono'
import { descargarPdf, modeloHoja, nombreHoja, pdfHoja } from '../lib/hojaRuta'
import { leerPlanosVigentes, type Plano } from '../lib/planos'
import { VerPlano } from '../componentes/PlanosCentro'
import { useColaSiHay } from '../lib/cola/ProveedorCola'
import { TEXTO_ESTADO } from '../lib/cola/tipos'
import { FormPosponer } from '../componentes/FormPosponer'
import { lineaAplazamiento } from '../lib/posponer'
import { aplicarOrden, cambiosEntreRutas, lineaActualizacion, mover, siguienteParada, situacionParada, textoCambio, type CambioRuta } from '../lib/cambiosRuta'
import type { Anotacion } from '../lib/cola/tipos'

const ACCION: Record<Accion, string> = {
  RECOGIDA: 'Recogida',
  ENTREGA: 'Entrega',
  MANTENIMIENTO_CENTRO: 'Mantenimiento en el centro',
  REPARACION: 'Reparación',
  PRESUPUESTO: 'Presupuesto',
}
const CONFIRMACION: Record<string, { texto: string; tono: TonoInsignia }> = {
  CONFIRMADA: { texto: 'Confirmada', tono: 'ok' },
  SIN_RESPUESTA: { texto: 'Sin respuesta', tono: 'aviso' },
  APLAZADA: { texto: 'Aplazada', tono: 'neutra' },
}

// Cada estado lleva de quién y de qué día es: solo se pinta si coincide con el usuario y la fecha
// actuales (al cambiar de cuenta o de día no queda a la vista la ruta anterior mientras carga).
type De = { usuarioId: string; fecha: string }
type Estado =
  | { tipo: 'cargando' }
  | { tipo: 'ok'; de: De; ruta: Ruta; copia: boolean }
  | { tipo: 'error'; de: De; mensaje: string }

export function RutaDia({ cliente, usuarioId, tecnico = '', etiqueta = 'Tu ruta' }: {
  cliente: SupabaseClient; usuarioId: string; tecnico?: string; etiqueta?: string
}) {
  const [params, setParams] = useSearchParams()
  // Sin cola (pantalla montada sola) no se ofrece posponer.
  const cola = useColaSiHay()
  const anotaciones = cola?.anotaciones ?? []
  // Posponer (#235): qué parada tiene el formulario abierto y el error de la última anotación.
  const [posponiendo, setPosponiendo] = useState<number | null>(null)
  const [errorPosponer, setErrorPosponer] = useState<string | null>(null)
  // Reordenar (#297): salida en edición, el orden que se vio al abrir y el que va quedando.
  const [reordenando, setReordenando] = useState<{ salida_id: number; antes: number[]; nuevo: number[] } | null>(null)
  const [errorOrden, setErrorOrden] = useState<string | null>(null)
  // Cambios de la oficina desde la ruta anterior que tenía este móvil (#297); se cierran al leerlos.
  const [cambios, setCambios] = useState<{ lista: CambioRuta[]; nombres: Record<number, string> } | null>(null)
  const [rechazosVistos, setRechazosVistos] = useState<string[]>([])
  const fecha = params.get('fecha') ?? hoyEnEspana()
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  const irA = (f: string) => { if (/^\d{4}-\d{2}-\d{2}$/.test(f)) setParams(f === hoyEnEspana() ? {} : { fecha: f }) }
  const selector = (
    <div className="ruta-dia-selector" role="group" aria-label="Día de la ruta">
      <button className="secundario" onClick={() => irA(sumarDias(fecha, -1))}>← Día anterior</button>
      <input type="date" aria-label="Fecha de la ruta" value={fecha} onChange={(e) => irA(e.target.value)} />
      <button className="secundario" onClick={() => irA(sumarDias(fecha, 1))}>Día siguiente →</button>
      {fecha !== hoyEnEspana() && <button className="secundario" onClick={() => irA(hoyEnEspana())}>Hoy</button>}
    </div>
  )

  // Cada lectura lleva su número. Al salir de la pantalla (p. ej. al cerrar sesión) se invalidan
  // todas: una respuesta que llegue tarde no vuelve a guardar la ruta en el móvil ni la pinta.
  const vigente = useRef(0)
  // Un orden nuevo enviado desde este móvil no se avisa como «cambio de la oficina».
  const ordenesPropias = useRef(false)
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
        // #297: qué cambió respecto a la última ruta que tenía este móvil (no en la primera lectura del día).
        const anterior = leerCopia(usuarioId, fecha)
        if (anterior) {
          const propios = ordenesPropias.current
          const lista = cambiosEntreRutas(anterior, ruta).filter((c) => c.tipo !== 'ORDEN' || !propios)
          if (lista.length > 0) {
            const pos = new Map(ruta.paradas.map((p, i) => [p.id, i + 1]))
            const nombres = Object.fromEntries([...anterior.paradas, ...ruta.paradas].map((p) =>
              [p.id, `Parada ${pos.get(p.id) ?? '—'}${p.cliente ? ` · ${p.cliente}` : ''}`]))
            setCambios({ lista, nombres })
          }
        }
        ordenesPropias.current = false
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

  // #291: cuando una recogida o entrega anotada en este móvil queda registrada en el servidor, se vuelve a
  // leer la ruta: el progreso pasa a contarla (una sola vez) y desaparece el aviso de «pendiente de enviar».
  const enviadasRuta = anotaciones
    .filter((x) => (x.operacion === 'trabajo_recoger' || x.operacion === 'trabajo_entregar' || x.operacion === 'trabajo_identificar'
      || x.operacion === 'salida_reordenar')
      && (x.estado === 'REGISTRADA' || x.estado === 'CONFLICTO'))
    .map((x) => x.clave).sort().join(',')
  const enviadasAntes = useRef(enviadasRuta)
  useEffect(() => {
    if (enviadasAntes.current === enviadasRuta) return
    const nuevas = enviadasRuta.split(',').some((c) => c && !enviadasAntes.current.split(',').includes(c))
    if (nuevas && anotaciones.some((x) => x.operacion === 'salida_reordenar' && x.estado === 'REGISTRADA'
      && !enviadasAntes.current.split(',').includes(x.clave))) ordenesPropias.current = true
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

  // Hoja de ruta en PDF (#48): con lo que hay en pantalla, también si es la copia sin conexión.
  const [hoja, setHoja] = useState<{ tipo: 'libre' } | { tipo: 'generando' } | { tipo: 'error'; mensaje: string }>({ tipo: 'libre' })
  const sacarHoja = async (ruta: Ruta, copia: boolean) => {
    setHoja({ tipo: 'generando' })
    try {
      descargarPdf(await pdfHoja(modeloHoja(ruta, tecnico, copia)), nombreHoja(ruta.fecha))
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
  const cancelada = (p: Parada) => Boolean(p.cancelada_en)
  // #297: un orden nuevo anotado en este móvil y aún sin enviar se ve ya aplicado (y se dice).
  const ordenPendiente = (salidaId: number): Anotacion | undefined =>
    anotaciones.find((x) => x.operacion === 'salida_reordenar' && Number(x.args.salida_id) === salidaId && x.estado === 'PENDIENTE')
  const ordenRechazado = (salidaId: number): Anotacion | undefined => {
    const a = anotaciones.find((x) => x.operacion === 'salida_reordenar' && Number(x.args.salida_id) === salidaId)
    return a?.estado === 'RECHAZADA' && !rechazosVistos.includes(a.clave) ? a : undefined
  }
  const enOrden: Parada[] = ruta.salidas.flatMap((s) => {
    const deSalida = ruta.paradas.filter((p) => p.salida_id === s.id)
    const pend = ordenPendiente(s.id)
    return pend ? aplicarOrden(deSalida, (pend.args.nuevo as number[]).map(Number)) : deSalida
  })
  // Lo que el servidor tendrá por «empezado» cuando llegue lo anotado hoy en este móvil.
  const iniciadaAqui = (p: Parada) => p.trabajo_id != null && anotaciones.some((x) =>
    x.estado !== 'RECHAZADA' && Number(x.args.trabajo_id) === p.trabajo_id && x.hecho_en.slice(0, 10) >= ruta.fecha)
  // Movibles de una salida: las que dio el servidor (o el orden pendiente), sin lo aplazado, cancelado o empezado aquí.
  const movibles = (salidaId: number): number[] | null => {
    const base = ruta.movibles?.[salidaId]
    if (!base) return null
    const pend = ordenPendiente(salidaId)
    const ids = pend ? (pend.args.nuevo as number[]).map(Number) : base
    const porId = new Map(ruta.paradas.map((p) => [p.id, p]))
    return ids.filter((id) => { const p = porId.get(id); return p && !aplazadaEfectiva(p) && !cancelada(p) && !iniciadaAqui(p) })
  }
  const salidasReordenables = cola ? ruta.salidas.filter((s) => (movibles(s.id)?.length ?? 0) >= 2) : []
  const activas = enOrden.filter((p) => !aplazadaEfectiva(p) && !cancelada(p))
  const nAplazadas = enOrden.filter((p) => aplazadaEfectiva(p) && !cancelada(p)).length
  const nCanceladas = enOrden.filter(cancelada).length
  const siguiente = siguienteParada(activas.map((p) => ({ ...p, orden: enOrden.indexOf(p) })))
  const pendientesCola = anotaciones.filter((x) => x.estado === 'PENDIENTE').length
  const resto = [nAplazadas && `${nAplazadas} aplazada${nAplazadas === 1 ? '' : 's'}`, nCanceladas && `${nCanceladas} cancelada${nCanceladas === 1 ? '' : 's'}`].filter(Boolean).join(', ')

  async function guardarOrden() {
    if (!reordenando || !cola) return
    setErrorOrden(null)
    try {
      await cola.anotar('salida_reordenar', { salida_id: reordenando.salida_id, antes: reordenando.antes, nuevo: reordenando.nuevo },
        `Nuevo orden de paradas · salida ${reordenando.salida_id}`)
      setReordenando(null)
    } catch (e) { setErrorOrden((e as Error).message) }
  }

  if (reordenando) {
    const deSalida = enOrden.filter((p) => p.salida_id === reordenando.salida_id)
    const vista = aplicarOrden(deSalida.map((p, i) => ({ ...p, orden: i + 1 })), reordenando.nuevo)
    const fija = (p: Parada) => {
      if (cancelada(p)) return 'Cancelada'
      if (aplazadaEfectiva(p)) return 'Aplazada'
      const s = situacionParada(p)
      return s === 'HECHA' ? 'Hecha' : 'Empezada'
    }
    const cambiado = reordenando.nuevo.join(',') !== reordenando.antes.join(',')
    return (
      <section className="ruta">
        <TituloSeccion etiqueta={etiqueta} titulo="Reordenar paradas" />
        <p className="suave">Sube o baja las paradas pendientes. Lo ya empezado, hecho, aplazado o cancelado se queda en su puesto.</p>
        <ol className="paradas reordenar" aria-label="Nuevo orden de las paradas">
          {vista.map((p, i) => {
            const k = reordenando.nuevo.indexOf(p.id)
            const nombre = `parada ${i + 1}${p.cliente ? ` (${p.cliente})` : ''}`
            return (
              <li key={p.id} className={`parada-orden${k < 0 ? ' fija' : ''}`}>
                <span className="parada-num" aria-hidden="true">{i + 1}</span>
                <div className="parada-orden-datos">
                  <strong>{ACCION[p.accion]}{p.cita_hora ? ` · ${p.cita_hora.slice(0, 5)}` : ''}</strong>
                  <span className="suave pequeno">{p.cliente}{p.centro ? ` · ${p.centro}` : ''}</span>
                </div>
                {k < 0 ? <Insignia tono="neutra">{fija(p)}</Insignia> : (
                  <span className="parada-orden-flechas">
                    <button type="button" className="secundario" aria-label={`Subir ${nombre}`} disabled={k === 0}
                            onClick={() => setReordenando((r) => r && { ...r, nuevo: mover(r.nuevo, p.id, -1) })}>↑ Subir</button>
                    <button type="button" className="secundario" aria-label={`Bajar ${nombre}`} disabled={k === reordenando.nuevo.length - 1}
                            onClick={() => setReordenando((r) => r && { ...r, nuevo: mover(r.nuevo, p.id, 1) })}>↓ Bajar</button>
                  </span>
                )}
              </li>
            )
          })}
        </ol>
        {errorOrden && <p className="error" role="alert">{errorOrden}</p>}
        <div className="botones botones-orden">
          <button type="button" onClick={() => void guardarOrden()} disabled={!cambiado}>Guardar orden</button>
          <button type="button" className="secundario" onClick={() => { setReordenando(null); setErrorOrden(null) }}>Cancelar</button>
        </div>
      </section>
    )
  }

  return (
    <section className="ruta">
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta={etiqueta} titulo={`Ruta del ${fechaCorta(fecha)}`} />
        <div className="ruta-acciones">
          {ruta.paradas.length > 0 && (
            <button className="secundario" onClick={() => sacarHoja(ruta, copia)} disabled={hoja.tipo === 'generando'}
                    title="PDF para imprimir: paradas, citas y equipos, con huecos para anotar si la app falla">
              <Icono nombre="documento" />{hoja.tipo === 'generando' ? 'Preparando…' : 'Hoja de ruta (PDF)'}
            </button>
          )}
          {salidasReordenables.map((s) => (
            <button key={s.id} type="button" className="secundario"
                    onClick={() => { const m = movibles(s.id)!; setErrorOrden(null); setReordenando({ salida_id: s.id, antes: m, nuevo: m }) }}>
              {salidasReordenables.length === 1 ? 'Reordenar' : `Reordenar salida ${s.id}`}
            </button>
          ))}
          <button className="secundario" onClick={leer}>Actualizar</button>
        </div>
      </div>
      {selector}
      {hoja.tipo === 'error' && <p className="error" role="alert">No se ha podido preparar la hoja de ruta: {hoja.mensaje}</p>}
      {copia
        ? <p className="aviso-linea" role="status">{lineaActualizacion(ruta.leida_en, copia, pendientesCola)}</p>
        : <p className="suave pequeno ruta-actualizada">{lineaActualizacion(ruta.leida_en, copia, pendientesCola)}</p>}
      {cambios && (
        <div className="aviso-cambios" role="alert">
          <strong>La oficina ha cambiado tu ruta:</strong>
          <ul>{cambios.lista.map((c, i) => <li key={i}>{textoCambio(c, (id) => cambios.nombres[id] ?? 'Una parada')}</li>)}</ul>
          <button type="button" className="secundario" onClick={() => setCambios(null)}>Entendido</button>
        </div>
      )}
      {ruta.salidas.map((s) => {
        const pend = ordenPendiente(s.id)
        const rech = ordenRechazado(s.id)
        if (pend) return <p key={s.id} className="aviso-linea">Orden nuevo anotado · pendiente de enviar.</p>
        if (rech) return (
          <p key={s.id} className="error" role="alert">
            No se aplicó tu orden nuevo: {rech.ultimo_error} La ruta sigue en el orden de la oficina.{' '}
            <button type="button" className="secundario" onClick={() => setRechazosVistos((v) => [...v, rech.clave])}>Entendido</button>
          </p>
        )
        return null
      })}
      {ruta.salidas.length === 0 ? (
        <p>No tienes salida para este día.</p>
      ) : (
        <>
          <p className="suave">{activas.length === 1 ? '1 parada' : `${activas.length} paradas`}{resto ? ` (y ${resto})` : ''}</p>
          <ol className="paradas">
            {enOrden.map((p, i) => {
              const aplazada = aplazadaEfectiva(p)
              const anulada = cancelada(p)
              const mapa = enlaceMapas(p.direccion)
              const tel = enlaceTelefono(p.telefono)
              const movil = enlaceTelefono(p.telefono_movil)
              return (
                <li key={p.id} className={`parada${aplazada ? ' aplazada' : ''}${anulada ? ' cancelada' : ''}${siguiente?.id === p.id ? ' siguiente' : ''}`} aria-label={`Parada ${i + 1}`}>
                  <div className="parada-cabeza">
                    <span className="parada-num" aria-hidden="true">{i + 1}</span>
                    <div>
                      <div className="parada-accion">
                        <span>{ACCION[p.accion]}{p.cita_hora ? ` · ${p.cita_hora.slice(0, 5)}` : ''}</span>
                        {anulada ? <Insignia tono="neutra">Cancelada</Insignia>
                          : CONFIRMACION[p.confirmacion] && <Insignia tono={CONFIRMACION[p.confirmacion].tono}>{CONFIRMACION[p.confirmacion].texto}</Insignia>}
                        {siguiente?.id === p.id && <Insignia tono="info">Siguiente</Insignia>}
                      </div>
                      <div className="parada-cliente">{p.cliente}{p.centro ? ` · ${p.centro}` : ''}</div>
                    </div>
                  </div>
                  <div className="parada-direccion">{p.direccion || 'Sin dirección: llama a la oficina'}</div>
                  <div className="suave pequeno">
                    <span className="mono">{p.plan_id}</span>{p.equipos ? ` · ${p.equipos}` : ''}{p.contacto ? ` · ${p.contacto}` : ''}
                  </div>
                  {p.ubicacion_equipos && <div className="parada-ubicacion"><strong>Dónde están los equipos:</strong> {p.ubicacion_equipos}</div>}
                  {p.horario && <div className="parada-horario"><strong>Horario:</strong> {p.horario}</div>}
                  {p.comentario_tecnico && <div className="parada-comentario"><strong>Comentario:</strong> {p.comentario_tecnico}</div>}
                  {p.notas && <div className="parada-notas">{p.notas}</div>}
                  {lineaAplazamiento(p) && <div className="parada-aplazada">{lineaAplazamiento(p)}</div>}
                  {anulada && <div className="parada-cancelada">Cancelada por la oficina{p.cancelada_motivo ? `: ${p.cancelada_motivo}` : ''}. No hay que ir.</div>}
                  {!anulada && (() => {
                    // Posponer (#235): anotado en este móvil (también sin conexión) y aún no reflejado en la ruta leída.
                    const a = anotacionPosponer(p.id)
                    const rechazada = a?.estado === 'RECHAZADA' ? a : null
                    const salidaAbierta = !['CERRADA', 'ANULADA'].includes(ruta.salidas.find((s) => s.id === p.salida_id)?.estado ?? '')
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
                                onClick={() => { setErrorPosponer(null); setPosponiendo(p.id) }}>Posponer</button>
                      </>
                    )
                  })()}
                  {posponiendo === p.id && errorPosponer && <p className="error pequeno" role="alert">{errorPosponer}</p>}
                  {p.centro_id != null && (planos.get(p.centro_id)?.length ?? 0) > 0 && (
                    <div className="parada-planos" aria-label={`Planos de la parada ${i + 1}`}>
                      <span className="suave pequeno">Planos:</span>{' '}
                      {planos.get(p.centro_id)!.map((pl) => <VerPlano key={pl.id} cliente={cliente} plano={pl} />)}
                    </div>
                  )}
                  <div className="parada-botones">
                    {(p.accion === 'RECOGIDA' || p.accion === 'ENTREGA' || p.accion === 'MANTENIMIENTO_CENTRO') && !aplazada && !anulada && (
                      ruta.salidas.find((s) => s.id === p.salida_id)?.estado === 'CERRADA'
                        ? <p className="suave pequeno">Salida cerrada: no hay nada que registrar aquí.</p>
                        : <BotonesTrabajo parada={p} anotadas={anotadasDeTrabajo} />
                    )}
                    {mapa && !anulada && <a className="boton secundario" href={mapa} target="_blank" rel="noopener noreferrer"><Icono nombre="ruta" />Cómo llegar</a>}
                    {tel && <a className="boton secundario" href={tel}><Icono nombre="telefono" />Llamar</a>}
                    {movil && <a className="boton secundario" href={movil}><Icono nombre="telefono" />{tel ? 'Llamar al móvil' : 'Llamar'}</a>}
                  </div>
                </li>
              )
            })}
          </ol>
        </>
      )}
    </section>
  )
}

const TIPO_TRABAJO: Record<string, string> = { MANTENIMIENTO: 'mantenimiento', REPARACION: 'reparación' }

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
  const ruta = (id: number) => centro ? `/trabajos/${id}/centro?parada=${p.id}` : `/trabajos/${id}/${recogida ? 'recogida' : 'entrega'}`
  const r = trabajoDeParada(p)
  const deTrabajo = (id: number) => p.trabajos?.find((t: TrabajoParada) => t.id === id)
  const boton = (id: number, etiqueta: string, sufijo = '') => {
    // El mantenimiento en el centro tiene su propia pantalla con su estado (#245): aquí, el botón de siempre.
    const e = centro ? { tipo: 'nada' as const } : estadoRegistroParada(accion, deTrabajo(id)?.progreso, anotadas(id, recogida ? 'trabajo_recoger' : 'trabajo_entregar'))
    if (e.tipo === 'nada') return <Link key={id} className="boton accion-visita" to={ruta(id)}><Icono nombre="furgoneta" />{etiqueta}</Link>
    return (
      <span key={id} className="parada-registrada">
        <Insignia tono={e.tipo === 'anotada' || e.pendiente ? 'aviso' : 'ok'}>{textoRegistroParada(accion, e)}{sufijo}</Insignia>
        <Link className="boton secundario" to={ruta(id)}>{e.tipo === 'registrada' && e.completa ? 'Ver o corregir' : 'Registrar más'}</Link>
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
          {r.trabajos.map((t) => boton(t.id, `${texto} · trabajo ${t.id} (${TIPO_TRABAJO[t.tipo] ?? t.tipo})`, ` · trabajo ${t.id}`))}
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
