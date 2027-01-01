// «Lo ha abierto el técnico · por confirmar» en la ficha del trabajo: quién, qué escribió y el botón «Confirmar». Solo oficina y administración.
import { useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { confirmarTrabajo, leerDetallePorConfirmar, type PorConfirmar } from '../lib/porConfirmar'
import { TarjetaFicha } from './ficha/PiezasFicha'

export function ConfirmarTrabajo({ cliente, usuarioId, dato, alConfirmar }: {
  cliente: SupabaseClient; usuarioId: string; dato: PorConfirmar; alConfirmar: () => void
}) {
  const [detalle, setDetalle] = useState<{ quien: string | null; descripcion: string | null } | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  useEffect(() => {
    let vivo = true
    leerDetallePorConfirmar(cliente, dato).then((d) => { if (vivo) setDetalle(d) }).catch(() => { /* se confirma igual: la ficha ya está delante */ })
    return () => { vivo = false }
  }, [cliente, dato])

  const confirmar = async () => {
    setOcupado(true)
    setError(null)
    const k = clave.current
    const r = await confirmarTrabajo(cliente, usuarioId, k.para(String(dato.trabajo_id)), dato.trabajo_id)
    setOcupado(false)
    if (!r.error) { k.olvidar(); alConfirmar(); return }
    if (esRechazoDefinitivo(r)) k.olvidar()
    setError(textoError(r))
    if (/ya está confirmado/i.test(r.error.message ?? '')) alConfirmar()      // lo confirmó otra persona
  }
  return (
    <TarjetaFicha titulo="Por confirmar" clase="fv-ahora">
      <p>Lo ha abierto <strong>{detalle?.quien ?? 'el técnico'}</strong> desde el móvil. Revisa cliente, tipo y equipos: hasta que lo confirmes no entra en ningún pedido.</p>
      {detalle?.descripcion && <p className="fv-notas">«{detalle.descripcion}»</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="fv-ahora-acciones">
        <button type="button" disabled={ocupado} onClick={() => void confirmar()}>{ocupado ? 'Confirmando…' : 'Confirmar trabajo'}</button>
      </div>
      <p className="suave pequeno">Si no corresponde, anúlalo con «Anular trabajo» (administración).</p>
    </TarjetaFicha>
  )
}
