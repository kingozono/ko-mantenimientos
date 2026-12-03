import { useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Servicio } from '../lib/ficha'
import { rpcComoUsuario } from '../lib/cola/envio'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'

export function ServicioHistorico({ cliente, usuarioId, planId, servicio, alGuardar }: {
  cliente: SupabaseClient
  usuarioId: string
  planId: string
  servicio?: Servicio
  alGuardar: () => void
}) {
  const [abierto, setAbierto] = useState(false)
  const [fecha, setFecha] = useState('')
  const [motivo, setMotivo] = useState('')
  const clave = useRef(new ClaveGuardado(undefined, { bloquear: true }))
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string>()
  const etiqueta = servicio ? 'Rectificar servicio' : 'Registrar servicio anterior'

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    if (ocupado || !fecha || !motivo.trim()) return
    setOcupado(true)
    setError(undefined)
    try {
      const datos = { p_plan_id: planId, p_fecha: fecha, p_motivo: motivo.trim(), p_servicio_id: servicio?.id ?? null }
      const p_clave = clave.current.para(JSON.stringify(datos))
      const respuesta = await rpcComoUsuario(cliente, usuarioId, 'fn_servicio_historico_guardar', { p_clave, ...datos })
      if (respuesta.error) {
        if (esRechazoDefinitivo(respuesta)) clave.current.olvidar()
        setError(textoError(respuesta))
        return
      }
      clave.current.olvidar()
      setAbierto(false)
      alGuardar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido guardar el servicio.')
    } finally {
      setOcupado(false)
    }
  }

  function abrir() {
    setFecha(servicio?.fecha ?? '')
    setMotivo('')
    setError(undefined)
    setAbierto(true)
  }

  if (!abierto) return <button type="button" className="secundario" onClick={abrir}>{etiqueta}</button>
  return (
    <form className="form-dato" aria-label={etiqueta} onSubmit={(ev) => void guardar(ev)}>
      <label className="campo">Fecha real del servicio
        <input type="date" value={fecha} disabled={ocupado || clave.current.hayPendiente()} required
          onChange={(ev) => setFecha(ev.target.value)} />
      </label>
      <label className="campo">Motivo
        <textarea value={motivo} disabled={ocupado || clave.current.hayPendiente()} required
          onChange={(ev) => setMotivo(ev.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="botones">
        <button type="submit" disabled={ocupado || !fecha || !motivo.trim()}>Guardar servicio</button>
        <button type="button" className="secundario" disabled={ocupado || clave.current.hayPendiente()} onClick={() => setAbierto(false)}>Cancelar</button>
      </div>
    </form>
  )
}
