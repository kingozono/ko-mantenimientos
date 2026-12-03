import { useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Servicio } from '../lib/ficha'

export function ServicioHistorico({ cliente, planId, servicio, alGuardar }: {
  cliente: SupabaseClient
  planId: string
  servicio?: Servicio
  alGuardar: () => void
}) {
  const [abierto, setAbierto] = useState(false)
  const [fecha, setFecha] = useState(servicio?.fecha ?? '')
  const [motivo, setMotivo] = useState('')
  const [clave, setClave] = useState<string>()
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string>()
  const etiqueta = servicio ? 'Rectificar servicio' : 'Registrar servicio anterior'

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    if (ocupado || !fecha || !motivo.trim()) return
    const operacion = clave ?? crypto.randomUUID()
    setClave(operacion)
    setOcupado(true)
    setError(undefined)
    try {
      const { error: fallo } = await cliente.rpc('fn_servicio_historico_guardar', {
        p_clave: operacion, p_plan_id: planId, p_fecha: fecha, p_motivo: motivo.trim(),
        p_servicio_id: servicio?.id ?? null,
      })
      if (fallo) throw new Error(fallo.message)
      setAbierto(false)
      alGuardar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido guardar el servicio.')
    } finally {
      setOcupado(false)
    }
  }

  if (!abierto) return <button type="button" className="secundario" onClick={() => setAbierto(true)}>{etiqueta}</button>
  return (
    <form className="form-dato" aria-label={etiqueta} onSubmit={(ev) => void guardar(ev)}>
      <label className="campo">Fecha real del servicio
        <input type="date" value={fecha} disabled={ocupado} required
          onChange={(ev) => { setFecha(ev.target.value); setClave(undefined) }} />
      </label>
      <label className="campo">Motivo
        <textarea value={motivo} disabled={ocupado} required
          onChange={(ev) => { setMotivo(ev.target.value); setClave(undefined) }} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="botones">
        <button type="submit" disabled={ocupado || !fecha || !motivo.trim()}>Guardar servicio</button>
        <button type="button" className="secundario" disabled={ocupado} onClick={() => setAbierto(false)}>Cancelar</button>
      </div>
    </form>
  )
}
