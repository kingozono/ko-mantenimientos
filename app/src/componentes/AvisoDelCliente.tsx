// «El cliente avisó: …» en las pantallas del técnico y, al entregar, la pregunta «¿Está resuelto?». Con «Resuelto» o «No se ha notado el
// fallo» el aviso se cierra solo al entregar; con «Sigue igual» lo decide la oficina. Va por la cola del móvil.
import { useState, type FormEvent } from 'react'
import { useCola } from '../lib/cola/ProveedorCola'
import { TEXTO_ESTADO } from '../lib/cola/tipos'
import { RESPUESTAS, TEXTO_RESPUESTA, seContesta, type AvisoTrabajo, type RespuestaAviso } from '../lib/avisosTrabajo'

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Madrid' })

export function AvisosDelCliente({ avisos, contestar = false, desactivado = false }: { avisos: AvisoTrabajo[]; contestar?: boolean; desactivado?: boolean }) {
  if (avisos.length === 0) return null
  return <>{avisos.map((a) => <AvisoDelCliente key={a.id} aviso={a} contestar={contestar && seContesta(a)} desactivado={desactivado} />)}</>
}

function AvisoDelCliente({ aviso: a, contestar, desactivado }: { aviso: AvisoTrabajo; contestar: boolean; desactivado: boolean }) {
  const { anotar, anotaciones } = useCola()
  const [respuesta, setRespuesta] = useState<RespuestaAviso | ''>('')
  const [nota, setNota] = useState('')
  const [cambiar, setCambiar] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const suyas = anotaciones.filter((x) => x.operacion === 'aviso_responder' && Number(x.args.aviso_id) === a.id
    && Number(x.args.trabajo_id) === a.trabajo_id)   // de ESTE trabajo: si el aviso pasó a otro, se vuelve a preguntar
   .sort((x, y) => y.orden - x.orden)
  const ultima = suyas[0]
  const enviada = ultima && (ultima.estado === 'PENDIENTE' || ultima.estado === 'REGISTRADA') ? ultima : null
  const dicho = (enviada ? enviada.args.respuesta as RespuestaAviso : a.respuesta) ?? null

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    if (!respuesta) return
    if (respuesta === 'SIGUE' && !nota.trim()) { setError('Escribe qué pasa: la oficina lo necesita para decidir.'); return }
    setOcupado(true)
    setError(null)
    try {
      await anotar('aviso_responder', { aviso_id: a.id, trabajo_id: a.trabajo_id, respuesta, nota: nota.trim() || null },
        `Respuesta al aviso del cliente · ${TEXTO_RESPUESTA[respuesta]}`)
      setCambiar(false)
    } catch (e) { setError((e as Error).message) } finally { setOcupado(false) }
  }

  return (
    <section className="aviso-cliente" aria-label="Aviso del cliente">
      <p className="aviso-cliente-titulo">{a.tipo === 'PEDIDO_MANTENIMIENTO' ? 'El cliente pidió el mantenimiento' : 'El cliente avisó'}<span className="suave"> · {fecha(a.recibido_en)}</span></p>
      <p className="aviso-cliente-texto">{a.descripcion}</p>
      {ultima?.estado === 'RECHAZADA' && <p className="error pequeno" role="alert">No se aplicó la respuesta: {ultima.ultimo_error}</p>}
      {dicho && !cambiar ? (
        <p className="pequeno">Respuesta: <strong>{TEXTO_RESPUESTA[dicho]}</strong>{enviada?.estado === 'PENDIENTE' && ` · ${TEXTO_ESTADO.PENDIENTE}`}
          {contestar && !desactivado && <> <button type="button" className="enlace" onClick={() => setCambiar(true)}>Cambiar</button></>}</p>
      ) : contestar && (
        <form onSubmit={(ev) => void enviar(ev)} aria-label="Contestar el aviso del cliente">
          <fieldset className="sin-marco" disabled={desactivado || ocupado}>
            <legend className="solo-lector">¿Está resuelto?</legend>
            <div className="aviso-cliente-opciones">
              {RESPUESTAS.map((r) => (
                <label key={r} className={respuesta === r ? 'elegida' : undefined}>
                  <input type="radio" name={`aviso-${a.id}`} checked={respuesta === r} onChange={() => setRespuesta(r)} /> {TEXTO_RESPUESTA[r]}
                </label>
              ))}
            </div>
            {respuesta && (
              <>
                <label className="campo">{respuesta === 'SIGUE' ? 'Qué pasa (obligatorio)' : 'Nota (opcional)'}
                  <input value={nota} maxLength={1000} autoComplete="off" onChange={(e) => setNota(e.target.value)} />
                </label>
                <p className="suave pequeno">{respuesta === 'SIGUE' ? 'El aviso sigue abierto y lo decide la oficina.' : 'El aviso se cierra solo al entregar todos los equipos.'}</p>
                <button type="submit">Guardar la respuesta</button>
              </>
            )}
          </fieldset>
          {error && <p className="error" role="alert">{error}</p>}
        </form>
      )}
    </section>
  )
}
