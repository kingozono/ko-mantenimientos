// Justificante para el cliente (#320): antes de confirmar una recogida o una entrega, se le muestran los
// equipos de ESA operación y firma con el dedo (se puede borrar y repetir). Si no puede firmar, «Sin firma»
// con un motivo explícito: nunca se le atribuye una firma que no hay, y no bloquea la ruta.
// La firma acredita esa recogida o entrega, no un presupuesto ni el cierre del plan. Repositorio público: sin datos.
import { useEffect, useId, useRef, useState, type PointerEvent as EventoPuntero } from 'react'

/** Línea que ve el cliente. `equipo_id`, si el equipo está identificado: sirve para comprobar después que el registro es ese mismo equipo. */
export type LineaJustificante = { texto: string; cantidad: number; equipo_id?: number | null }
export type ResultadoFirma = { firma: Blob | null; motivo: string | null; cantidad: number }

export const MOTIVOS_SIN_FIRMA = ['El cliente no está', 'No quiere firmar', 'No puede firmar'] as const

/** El trazo en PNG (fondo blanco). Aparte para poder sustituirlo en las pruebas. */
export function lienzoAPng(lienzo: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((ok) => {
    try { lienzo.toBlob((b) => ok(b), 'image/png') } catch { ok(null) }
  })
}

/** Texto que acepta el cliente al firmar la recogida de un mantenimiento (decisión de administración del 13/12/2026). */
export const TEXTO_RECOGIDA_MANTENIMIENTO = 'Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.'

/** F-17: texto del mantenimiento hecho en el centro. Allí no se mueve nada: la firma acredita que el servicio se prestó. */
export const TEXTO_SERVICIO_CENTRO = 'Con su firma, el cliente confirma que el mantenimiento se ha realizado en sus instalaciones sobre los equipos indicados.'

/** #322: el texto que se enseña al cliente al firmar (el mismo que se guarda en el justificante). */
export function textoAcreditado(titulo: string, texto?: string): string {
  if (texto) return texto
  const t = titulo.toLowerCase()
  // F-17: el servicio tiene texto propio; en el centro no hay entrega ni recogida que acreditar.
  if (t.includes('servicio')) return TEXTO_SERVICIO_CENTRO
  return `La firma acredita esta ${t.includes('entrega') ? 'entrega' : 'recogida'} de estos equipos; no es la aceptación de un presupuesto.`
}

export function FirmaCliente({ titulo, lineas, cantidad, botonConfirmar, desactivado = false, texto, alConfirmar, alCancelar }: {
  titulo: string
  /** Lo que acredita la firma, visible antes de firmar. Sin él, el texto general de la recogida o la entrega. */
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

  // Fondo blanco y trazo grueso; el tamaño real del lienzo sigue al de la pantalla (nítido en el móvil).
  useEffect(() => {
    const c = lienzo.current
    if (!c || sinFirma) return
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
    setHayTrazo(false)
  }, [sinFirma])

  const punto = (e: EventoPuntero<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  function empezar(e: EventoPuntero<HTMLCanvasElement>) {
    const ctx = e.currentTarget.getContext('2d')
    if (!ctx || desactivado) return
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
    const c = lienzo.current
    const ctx = c?.getContext('2d')
    if (c && ctx) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.restore() }
    setHayTrazo(false)
  }

  const motivoFinal = motivo === 'Otro' ? otro.trim() : motivo
  const pedirCantidad = cantidad <= 0
  const unidades = pedirCantidad ? (/^[0-9]{1,4}$/.test(manual) ? Number(manual) : 0) : cantidad
  const listo = unidades > 0 && (sinFirma ? motivoFinal.length >= 3 : hayTrazo)

  async function confirmar() {
    setError(null)
    if (!listo) return
    if (sinFirma) { await alConfirmar({ firma: null, motivo: motivoFinal, cantidad: unidades }); return }
    const png = lienzo.current ? await lienzoAPng(lienzo.current) : null
    if (!png) { setError('No se ha podido guardar la firma. Bórrala y vuelve a firmar, o usa «Sin firma».'); return }
    await alConfirmar({ firma: png, motivo: null, cantidad: unidades })
  }

  return (
    <div className="firma-cliente" role="group" aria-labelledby={`${id}-t`}>
      <h3 id={`${id}-t`}>{titulo}</h3>
      {pedirCantidad ? (
        <label className="campo">¿Cuántos equipos son?
          <input type="number" inputMode="numeric" min={1} max={9999} value={manual} onChange={(e) => setManual(e.target.value)} />
        </label>
      ) : <p className="pequeno">{cantidad} {cantidad === 1 ? 'equipo' : 'equipos'}:</p>}
      {lineas.length > 0 && <ul className="firma-equipos" aria-label="Equipos del justificante">
        {lineas.map((l, i) => <li key={i}>{l.texto}{l.cantidad > 1 ? ` × ${l.cantidad}` : ''}</li>)}
      </ul>}
      <p className={texto ? 'texto-firma' : 'suave pequeno'}>{textoAcreditado(titulo, texto)}</p>

      {!sinFirma ? (
        <>
          <canvas ref={lienzo} className="firma-lienzo" aria-label="Firma del cliente (con el dedo)" role="img"
                  onPointerDown={empezar} onPointerMove={mover} onPointerUp={terminar} onPointerLeave={terminar} onPointerCancel={terminar} />
          <div className="acciones">
            <button type="button" className="secundario" onClick={borrar} disabled={!hayTrazo || desactivado}>Borrar firma</button>
            <button type="button" className="secundario" onClick={() => setSinFirma(true)} disabled={desactivado}>Sin firma</button>
          </div>
        </>
      ) : (
        <fieldset className="firma-sin">
          <legend>Sin firma: ¿por qué?</legend>
          {[...MOTIVOS_SIN_FIRMA, 'Otro'].map((m) => (
            <label key={m} className="opcion">
              <input type="radio" name={`${id}-motivo`} value={m} checked={motivo === m} onChange={() => setMotivo(m)} /> {m}
            </label>
          ))}
          {motivo === 'Otro' && (
            <label className="campo">Motivo
              <input value={otro} onChange={(e) => setOtro(e.target.value)} maxLength={200} />
            </label>
          )}
          <button type="button" className="secundario" onClick={() => { setSinFirma(false); setMotivo(''); setOtro('') }}>Volver a firmar</button>
        </fieldset>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button type="button" className="boton-grande" disabled={!listo || desactivado} onClick={() => void confirmar()}>{botonConfirmar}</button>
        <button type="button" className="secundario" onClick={alCancelar} disabled={desactivado}>Cancelar</button>
      </div>
      {!listo && <p className="suave pequeno">{unidades <= 0 ? 'Escribe cuántos equipos son.' : sinFirma ? 'Elige el motivo para seguir.' : 'Falta la firma del cliente (o «Sin firma»).'}</p>}
    </div>
  )
}
