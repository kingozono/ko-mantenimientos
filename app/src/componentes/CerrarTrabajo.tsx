// Botón «Cerrar trabajo» con confirmación y nota opcional (#151). Solo lo ven oficina y administración.
// Mismo patrón de reintento que cerrar un aviso: la misma clave si se repite con los mismos datos.
import { useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cerrarTrabajo, estadoCierre } from '../lib/cerrarTrabajo'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'

export function CerrarTrabajo({ cliente, usuarioId, trabajo, alCerrar }: {
  cliente: SupabaseClient
  usuarioId: string
  trabajo: { trabajo_id: number; estado: string; se_puede_cerrar?: boolean | null; motivo_no_cerrable?: string | null }
  alCerrar: () => void
}) {
  const [abierto, setAbierto] = useState(false)
  const [notas, setNotas] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  const e = estadoCierre(trabajo)
  if (e.tipo === 'no_disponible' || e.tipo === 'cerrado') return null
  const id = trabajo.trabajo_id

  if (e.tipo === 'no') {
    return (
      <span className="cerrar-trabajo">
        <button type="button" className="secundario" disabled aria-describedby={`no-cerrar-${id}`}>Cerrar trabajo</button>
        <span id={`no-cerrar-${id}`} className="suave pequeno">{e.motivo}</span>
      </span>
    )
  }

  const enviar = async (ev: FormEvent) => {
    ev.preventDefault()
    setOcupado(true)
    setError(null)
    const k = clave.current
    const r = await cerrarTrabajo(cliente, usuarioId, k.para(JSON.stringify([id, notas.trim()])), id, notas)
    setOcupado(false)
    if (!r.error) { k.olvidar(); setAbierto(false); setNotas(''); alCerrar(); return }
    if (esRechazoDefinitivo(r)) k.olvidar()
    setError(textoError(r))
    if (/ya está cerrado/i.test(r.error.message ?? '')) alCerrar()            // lo cerró otra persona
  }

  if (!abierto) {
    return <button type="button" className="secundario" onClick={() => setAbierto(true)}>Cerrar trabajo</button>
  }
  return (
    <form className="cerrar-trabajo-confirmar" onSubmit={enviar} aria-label={`Cerrar el trabajo ${id}`}>
      <p className="pequeno">Al cerrarlo, el técnico ya no podrá rectificar este trabajo y el plan admite el pedido siguiente.</p>
      <label>Nota (opcional)
        <input value={notas} onChange={(ev) => setNotas(ev.target.value)} maxLength={500} />
      </label>
      {error && <p className="error pequeno" role="alert">{error}</p>}
      <span className="botones">
        <button type="submit" disabled={ocupado}>{ocupado ? 'Cerrando…' : 'Confirmar cierre'}</button>
        <button type="button" className="secundario" disabled={ocupado} onClick={() => { setAbierto(false); setError(null) }}>Cancelar</button>
      </span>
    </form>
  )
}
