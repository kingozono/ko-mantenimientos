// Justificante para el cliente (#320): antes de confirmar una recogida o una entrega, se le muestran los
// equipos de ESA operación y firma con el dedo (se puede borrar y repetir). Si no puede firmar, «Sin firma»
// con un motivo explícito: nunca se le atribuye una firma que no hay, y no bloquea la ruta.
// La firma acredita esa recogida o entrega, no un presupuesto ni el cierre del plan. Repositorio público: sin datos.
import { useLayoutEffect, useId, useRef, useState, type PointerEvent as EventoPuntero } from 'react'

/** Línea que ve el cliente. `equipo_id`, si el equipo está identificado: sirve para comprobar después que el registro es ese mismo equipo. */
export type LineaJustificante = { texto: string; cantidad: number; equipo_id?: number | null }
export type ResultadoFirma = { firma: Blob | null; motivo: string | null; cantidad: number; textoFirmado?: string }

export const MOTIVOS_SIN_FIRMA = ['El cliente no está', 'No quiere firmar', 'No puede firmar'] as const

/** El trazo en PNG (fondo blanco). Aparte para poder sustituirlo en las pruebas. */
export function lienzoAPng(lienzo: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((ok) => {
    try { lienzo.toBlob((b) => ok(b), 'image/png') } catch { ok(null) }
  })
}

export const TEXTO_RECOGIDA_MANTENIMIENTO = 'Con su firma, el cliente encarga el servicio acordado y autoriza a Bioprotección Ambiental, S.L. (King-Ozono®) a retirar y trasladar los equipos indicados al Servicio Técnico Oficial King-Ozono® para su custodia e intervención. No se autorizan gastos adicionales ni se acepta un presupuesto.'
export const EQUIVALENCIA = 'Autorizo el intercambio definitivo, en esta visita o posteriormente, por equipos revisados y plenamente operativos, de prestaciones, características técnicas y estado de conservación equivalentes o superiores, con posible cambio de serie. Al realizar el intercambio, el cliente adquiere el equipo entregado y Bioprotección Ambiental, S.L. adquiere el retirado. Sin sobrecoste en las sustituciones cubiertas por SAT Total, incluso por avería irreparable. Se mantienen los derechos y garantías aplicables. Declaro tener facultades para autorizar el intercambio.'
export const CONJUNTA = 'Encargo el servicio acordado y confirmo la retirada y la entrega indicadas en esta visita. No autorizo gastos adicionales.'
export const RECIBI = 'Confirmo la recepción de los equipos indicados en esta entrega, sin perjuicio de mis derechos y garantías. Esta firma no supone aceptar un presupuesto ni el cierre de todo el servicio.'

/** #322: el texto que se enseña al cliente al firmar (el mismo que se guarda en el justificante). */
export function textoAcreditado(titulo: string, texto?: string): string {
  return texto ?? `La firma acredita esta ${titulo.toLowerCase().includes('entrega') ? 'entrega' : 'recogida'} de estos equipos; no es la aceptación de un presupuesto.`
}

export function FirmaCliente({ titulo, lineas, cantidad, botonConfirmar, desactivado = false, texto, modalidad, soloMotivo, alConfirmar, alCancelar }: {
  titulo: string
  /** Lo que acredita la firma, visible antes de firmar. Sin él, el texto general de la recogida o la entrega. */
  soloMotivo?: boolean
  modalidad?: 'recogida' | 'intercambio'
  texto?: string
  lineas: LineaJustificante[]
  /** Unidades que acredita (las que ve el cliente). 0 = no se saben: el técnico las escribe. */
  cantidad: number
  botonConfirmar: string
  desactivado?: boolean
  alConfirmar: (r: ResultadoFirma) => void | Promise<void>
  alCancelar: () => void
}) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  const dibujando = useRef(false)
  const [hayTrazo, setHayTrazo] = useState(false)
  const [sinFirma, setSinFirma] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [otro, setOtro] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [manual, setManual] = useState('')
  const id = useId()
  const conjunta = modalidad === 'intercambio'
  const [acepta, setAcepta] = useState(false)
  const [referencia, setReferencia] = useState('')
  const [guardando, setGuardando] = useState(false)
  const bloqueo = useRef(false)
  const base = textoAcreditado(titulo, texto)
  const textoFirmado = acepta && modalidad ? base + '\n' + EQUIVALENCIA : base
  const esperar = guardando || desactivado

  // Fondo blanco y trazo grueso; el tamaño real del lienzo sigue al de la pantalla (nítido en el móvil).
  const revision = useRef(0)
  useLayoutEffect(() => {
    revision.current++
    dibujando.current = false
    setHayTrazo(false)
    setAcepta(false)
    const c = lienzo.current
    if (!c || sinFirma || soloMotivo) return
    const r = c.getBoundingClientRect()
    const escala = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    if (r.width > 0) { c.width = Math.round(r.width * escala); c.height = Math.round(r.height * escala) }
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(escala, 0, 0, escala, 0, 0)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#111'
  }, [sinFirma, soloMotivo, modalidad, base])
  useLayoutEffect(() => () => { revision.current++ }, [])

  const punto = (e: EventoPuntero<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  function empezar(e: EventoPuntero<HTMLCanvasElement>) {
    const ctx = e.currentTarget.getContext('2d')
    if (!ctx || esperar || (conjunta && !acepta)) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    dibujando.current = true
    const p = punto(e)
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    ctx.lineTo(p.x + 0.1, p.y + 0.1)
    ctx.stroke()
    setHayTrazo(true)
  }
  function mover(e: EventoPuntero<HTMLCanvasElement>) {
    if (!dibujando.current) return
    const ctx = e.currentTarget.getContext('2d')
    if (!ctx) return
    const p = punto(e)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
  }
  function terminar() { dibujando.current = false }
  function borrar() {
    dibujando.current = false
    const c = lienzo.current
    const ctx = c?.getContext('2d')
    if (c && ctx) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.restore() }
    setHayTrazo(false)
  }

  const motivoFinal = motivo === 'Otro' ? otro.trim() : motivo
  const pedirCantidad = cantidad <= 0
  const unidades = pedirCantidad ? (/^[0-9]{1,4}$/.test(manual) ? Number(manual) : 0) : cantidad
  const listo = unidades > 0 && (sinFirma ? motivoFinal.length >= 3 && (!conjunta || referencia.trim().length >= 3) : !soloMotivo && hayTrazo && (!conjunta || acepta))

  async function confirmar() {
    setError(null)
    if (!listo || esperar || bloqueo.current) return
    bloqueo.current = true
    setGuardando(true)
    try {
      if (sinFirma) { await alConfirmar({ firma: null, motivo: conjunta ? motivoFinal + ' · Autorización previa: ' + referencia.trim() : motivoFinal, cantidad: unidades }); return }
      const version = revision.current
      const png = lienzo.current ? await lienzoAPng(lienzo.current) : null
      if (revision.current !== version) return
      if (!png) { setError('No se ha podido guardar la firma. Bórrala y vuelve a firmar, o usa «Sin firma».'); return }
      await alConfirmar({ firma: png, motivo: null, cantidad: unidades, textoFirmado })
    } finally { bloqueo.current = false; setGuardando(false) }
  }

  return (
    <div className="firma-cliente" role="group" aria-labelledby={`${id}-t`}>
      <h3 id={`${id}-t`}>{titulo}</h3>
      {pedirCantidad ? (
        <label className="campo">¿Cuántos equipos son?
          <input type="number" inputMode="numeric" min={1} max={9999} value={manual} disabled={esperar} onChange={(e) => { borrar(); setManual(e.target.value) }} />
        </label>
      ) : <p className="pequeno">{cantidad} {cantidad === 1 ? 'equipo' : 'equipos'}:</p>}
      {lineas.length > 0 && <ul className="firma-equipos" aria-label="Equipos del justificante">
        {lineas.map((l, i) => <li key={i}>{l.texto}{l.cantidad > 1 ? ` × ${l.cantidad}` : ''}</li>)}
      </ul>}
      {!sinFirma && !soloMotivo && <p className={texto ? 'texto-firma' : 'suave pequeno'}>{base}</p>}
      {!sinFirma && !soloMotivo && modalidad && (
        <fieldset className="firma-sin" disabled={esperar}>
          <legend>{conjunta ? 'Intercambio definitivo' : 'Intercambio definitivo · opcional'}</legend>
          <label className="opcion"><input type="checkbox" checked={acepta}
            onChange={(e) => { borrar(); setAcepta(e.target.checked) }} /> {EQUIVALENCIA}</label>
          <small>{conjunta ? 'Marca la autorización antes de firmar. Sin autorización, cancela el intercambio.' : 'Sin marcar, esta firma solo cubre el encargo y la recogida.'}</small>
        </fieldset>
      )}

      {!sinFirma ? (
        <>
          {soloMotivo ? <p role="status">Antes de firmar, vuelve a identificar los equipos y comprueba su alta. Si el cliente no firma, indica el motivo.</p> : <canvas ref={lienzo} className="firma-lienzo" aria-label="Firma del cliente (con el dedo)" role="img"
                  onPointerDown={empezar} onPointerMove={mover} onPointerUp={terminar} onPointerLeave={terminar} onPointerCancel={terminar} />}
          <div className="acciones">
            {!soloMotivo && <button type="button" className="secundario" onClick={borrar} disabled={!hayTrazo || esperar}>Borrar firma</button>}
            <button type="button" className="secundario" onClick={() => { borrar(); setAcepta(false); setSinFirma(true) }} disabled={esperar}>Sin firma</button>
          </div>
        </>
      ) : (
        <fieldset className="firma-sin" disabled={esperar}>
          <legend>Sin firma: ¿por qué?</legend>
          {conjunta && <label className="campo">Referencia de la autorización previa de intercambio
            <input maxLength={70} value={referencia} onChange={e => setReferencia(e.target.value)} />
          </label>}
          {[...MOTIVOS_SIN_FIRMA, 'Otro'].map((m) => (
            <label key={m} className="opcion">
              <input type="radio" name={`${id}-motivo`} value={m} checked={motivo === m} onChange={() => setMotivo(m)} /> {m}
            </label>
          ))}
          {motivo === 'Otro' && (
            <label className="campo">Motivo
              <input value={otro} onChange={(e) => setOtro(e.target.value)} maxLength={conjunta ? 100 : 200} />
            </label>
          )}
          <button type="button" className="secundario" onClick={() => { setSinFirma(false); setMotivo(''); setOtro('') }}>Volver a firmar</button>
        </fieldset>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button type="button" className="boton-grande" disabled={!listo || esperar} onClick={() => void confirmar()}>{botonConfirmar}</button>
        <button type="button" className="secundario" onClick={alCancelar} disabled={esperar}>Cancelar</button>
      </div>
      {!listo && (!soloMotivo || sinFirma) && <p className="suave pequeno">{unidades <= 0 ? 'Escribe cuántos equipos son.' : sinFirma ? 'Elige el motivo para seguir.' : 'Falta la firma del cliente (o «Sin firma»).'}</p>}
    </div>
  )
}
