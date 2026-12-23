// Ficha del plan · ciclo anclado (21/12/2026): vencimiento según contrato, fecha de visita, margen y, si una visita
// se hizo fuera del margen, el aviso «ciclo por decidir» con las dos decisiones de administración. La regla y el
// permiso los pone la base de datos (fn_plan_ciclo_decidir solo admite administración). Repositorio público: sin datos.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { fechaCorta } from '../lib/vencimientos'
import { TEXTO_SIN_CICLO, decidirCiclo, diasEntre, leerCicloPlan, type Ciclo, type DecisionCiclo } from '../lib/ciclo'

type Props = {
  cliente: SupabaseClient
  perfil: Perfil
  planId: string
  /** Vencimiento según contrato (el de v_vencimientos). */
  vencimiento: string | null
  /** Se llama tras decidir, para volver a leer la ficha. */
  alDecidir: () => void
}

export function CicloPlan({ cliente, perfil, planId, vencimiento, alDecidir }: Props) {
  const [ciclo, setCiclo] = useState<Ciclo | null | undefined | 'cargando' | { error: string }>('cargando')
  const leer = useCallback(() => {
    let vivo = true
    leerCicloPlan(cliente, planId)
      .then((c) => { if (vivo) setCiclo(c) })
      .catch((e: Error) => { if (vivo) setCiclo({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, planId])
  useEffect(() => leer(), [leer])

  if (ciclo === 'cargando') return null
  if (ciclo === undefined) return <p className="aviso-linea pequeno ciclo-sin" role="status">{TEXTO_SIN_CICLO}</p>
  if (ciclo && 'error' in ciclo) return <p className="aviso-linea pequeno" role="status">No se ha podido leer el ciclo del plan ({ciclo.error}).</p>
  return (
    <div className="ciclo-plan" aria-label="Ciclo del plan">
      <ul className="datos">
        <li>Vencimiento según contrato: <strong>{fechaCorta(vencimiento)}</strong>
          {ciclo?.margen_dias != null && <span className="suave"> · margen ± {ciclo.margen_dias} días</span>}</li>
      </ul>
      {ciclo?.ciclo_por_decidir && ciclo.servicio_por_decidir != null && (
        <PorDecidir cliente={cliente} perfil={perfil} planId={planId} ciclo={ciclo} vencimiento={vencimiento}
          alDecidir={() => { leer(); alDecidir() }} />
      )}
    </div>
  )
}

function PorDecidir({ cliente, perfil, planId, ciclo, vencimiento, alDecidir }: {
  cliente: SupabaseClient; perfil: Perfil; planId: string; ciclo: Ciclo; vencimiento: string | null; alDecidir: () => void
}) {
  const admin = perfil.rol === 'administracion'
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState<DecisionCiclo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  const visita = ciclo.fecha_por_decidir
  const dias = visita && vencimiento ? diasEntre(vencimiento, visita) : null
  const cuando = dias == null ? '' : dias > 0 ? ` (${dias} días después del vencimiento)` : ` (${-dias} días antes del vencimiento)`

  async function decidir(decision: DecisionCiclo) {
    setOcupado(decision); setError(null)
    const m = motivo.trim() || null
    const r = await decidirCiclo(cliente, perfil.id, clave.current.para(JSON.stringify([planId, ciclo.servicio_por_decidir, decision])),
      planId, ciclo.servicio_por_decidir!, decision, m)
    setOcupado(null)
    if (!r.error) { clave.current.olvidar(); alDecidir(); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <div className="aviso ciclo-por-decidir" role="status">
      <p><strong>Ciclo por decidir.</strong> El mantenimiento del {fechaCorta(visita)} se hizo fuera del margen{cuando}.
        Mientras no se decide, el vencimiento sigue en el {fechaCorta(vencimiento)}.</p>
      {admin ? (
        <>
          <label className="campo">Motivo (opcional)
            <input value={motivo} onChange={(e) => setMotivo(e.target.value)} disabled={ocupado != null} maxLength={300} />
          </label>
          <div className="acciones">
            <button type="button" disabled={ocupado != null} onClick={() => void decidir('MANTENER')}>
              {ocupado === 'MANTENER' ? 'Guardando…' : 'Mantener el ciclo'}
            </button>
            <button type="button" className="secundario" disabled={ocupado != null} onClick={() => void decidir('REINICIAR')}>
              {ocupado === 'REINICIAR' ? 'Guardando…' : 'Reiniciar desde esa fecha'}
            </button>
          </div>
          <p className="suave pequeno">Mantener: la visita cuenta para el vencimiento pendiente y el siguiente queda en su mes.
            Reiniciar: el ciclo vuelve a contar desde el {fechaCorta(visita)}.</p>
        </>
      ) : <p className="suave pequeno">Lo decide administración.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
