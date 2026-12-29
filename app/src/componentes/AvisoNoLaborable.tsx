// Al preparar una salida: avisa si ese día no se trabaja y ofrece el siguiente que sí. No bloquea nada. [29/12/2026]
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fechaConDia, leerCalendario, noSeTrabaja, siguienteLaborable, type DiaNoLaborable } from '../lib/calendario'
import { sumarDias } from '../lib/fechas'

export function AvisoNoLaborable({ cliente, fecha, tecnicoId, tecnico, alCambiar }: {
  cliente: SupabaseClient; fecha: string; tecnicoId: string | null; tecnico: string | null; alCambiar?: (fecha: string) => void
}) {
  const [leido, setLeido] = useState<{ fecha: string; dias: DiaNoLaborable[] | null } | null>(null)
  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return
    let vivo = true
    // Es una ayuda: si no se puede leer, o la base aún no lo tiene, no dice nada.
    leerCalendario(cliente, fecha, sumarDias(fecha, 366)).then((dias) => { if (vivo) setLeido({ fecha, dias }) }).catch(() => { if (vivo) setLeido({ fecha, dias: null }) })
    return () => { vivo = false }
  }, [cliente, fecha])
  if (!leido?.dias || leido.fecha !== fecha) return null
  const no = noSeTrabaja(leido.dias, tecnicoId, fecha)
  if (!no) return null
  const sig = siguienteLaborable(leido.dias, tecnicoId, fecha)
  return (
    <p className="aviso-linea aviso-no-laborable" role="status">
      {no.tipo === 'persona' ? `${tecnico ?? 'El técnico'} no trabaja el ${fechaConDia(fecha)}.` : no.tipo === 'finde' ? `El ${fechaConDia(fecha)} es fin de semana.` : `El ${fechaConDia(fecha)} no se trabaja: ${no.texto}.`}
      {sig && ` El siguiente día de trabajo es el ${fechaConDia(sig)}.`}
      {sig && alCambiar && <> <button type="button" className="secundario" onClick={() => alCambiar(sig)}>Cambiar a ese día</button></>}
    </p>
  )
}
