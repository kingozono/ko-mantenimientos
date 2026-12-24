// Botón «Anular trabajo» (encargo de administración del 23/12/2026). Solo lo enseña quien le pasa `disponible`: administración
// y con la función ya en la base (useAnularDisponible). Dos pasos: motivo obligatorio y confirmación con lo que se hará.
// Mismo patrón de reintento que cerrar un trabajo: la misma clave si se repite con los mismos datos.
import { useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { anularTrabajo, MINIMO_MOTIVO, motivoValido, NO_SE_PUEDE, QUE_SE_HACE } from '../lib/anularTrabajo'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { BotonPeligro } from './ui/BotonPeligro'
import { codigoTrabajo } from '../lib/trabajoCodigo'

type Paso = 'cerrado' | 'motivo' | 'confirmar'

export function AnularTrabajo({ cliente, usuarioId, trabajoId, disponible, alAnular }: {
  cliente: SupabaseClient
  usuarioId: string
  trabajoId: number
  disponible: boolean
  alAnular: () => void
}) {
  const [paso, setPaso] = useState<Paso>('cerrado')
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  if (!disponible || !usuarioId) return null
  const codigo = codigoTrabajo(trabajoId)

  const seguir = (ev: FormEvent) => {
    ev.preventDefault()
    if (!motivoValido(motivo)) { setError(`Escribe el motivo (mínimo ${MINIMO_MOTIVO} caracteres).`); return }
    setError(null)
    setPaso('confirmar')
  }

  const anular = async (ev: FormEvent) => {
    ev.preventDefault()
    setOcupado(true)
    setError(null)
    const k = clave.current
    const m = motivo.trim()
    const r = await anularTrabajo(cliente, usuarioId, k.para(JSON.stringify([trabajoId, m])), trabajoId, m)
    setOcupado(false)
    if (!r.error) { k.olvidar(); setPaso('cerrado'); setMotivo(''); alAnular(); return }
    if (esRechazoDefinitivo(r)) k.olvidar()
    setError(textoError(r))
    if (/ya está anulado/i.test(r.error.message ?? '')) alAnular()             // lo anuló otra persona
  }

  const cancelar = () => { setPaso('cerrado'); setError(null) }

  if (paso === 'cerrado') {
    return <BotonPeligro onClick={() => setPaso('motivo')}>Anular trabajo</BotonPeligro>
  }
  if (paso === 'motivo') {
    return (
      <form className="anular-trabajo" onSubmit={seguir} aria-label={`Anular el trabajo ${codigo}`}>
        <label>Motivo de la anulación (obligatorio)
          <textarea value={motivo} onChange={(ev) => setMotivo(ev.target.value)} maxLength={500} rows={3} required
            placeholder="Por ejemplo: abierto por error, el cliente ya no lo quiere…" />
        </label>
        <p className="suave pequeno">{NO_SE_PUEDE}</p>
        {error && <p className="error pequeno" role="alert">{error}</p>}
        <span className="botones">
          <button type="submit" disabled={!motivoValido(motivo)}>Seguir</button>
          <button type="button" className="secundario" onClick={cancelar}>Cancelar</button>
        </span>
      </form>
    )
  }
  return (
    <form className="anular-trabajo anular-trabajo-confirmar" onSubmit={anular} aria-label={`Confirmar la anulación del trabajo ${codigo}`}>
      <p><strong>¿Anular el trabajo {codigo}?</strong></p>
      <p className="pequeno">Motivo: «{motivo.trim()}»</p>
      <ul className="pequeno">{QUE_SE_HACE.map((l) => <li key={l}>{l}</li>)}</ul>
      {error && <p className="error pequeno" role="alert">{error}</p>}
      <span className="botones">
        <BotonPeligro confirma type="submit" disabled={ocupado}>{ocupado ? 'Anulando…' : 'Sí, anular el trabajo'}</BotonPeligro>
        <button type="button" className="secundario" disabled={ocupado} onClick={() => { setPaso('motivo'); setError(null) }}>Volver</button>
      </span>
    </form>
  )
}
