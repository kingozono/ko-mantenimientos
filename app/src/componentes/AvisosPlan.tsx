// Avisos de un plan (#114), en su ficha: los abiertos con sus acciones y, plegados, los cerrados.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { leerAvisosPlan, type Aviso } from '../lib/avisos'
import { AvisoItem } from '../pantallas/Avisos'

export function AvisosPlan({ cliente, perfil, planId, alCambiar }: {
  cliente: SupabaseClient; perfil: Perfil; planId: string; alCambiar: () => void
}) {
  const [avisos, setAvisos] = useState<Aviso[] | { error: string } | null>(null)
  useEffect(() => {
    let vivo = true
    leerAvisosPlan(cliente, planId)
      .then((a) => { if (vivo) setAvisos(a) })
      .catch((e: Error) => { if (vivo) setAvisos({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, planId])

  const abiertos = Array.isArray(avisos) ? avisos.filter((a) => a.estado === 'ABIERTO') : []
  const cerrados = Array.isArray(avisos) ? avisos.filter((a) => a.estado === 'CERRADO') : []
  return (
    <div className="bloque avisos-plan">
      <h2>Avisos</h2>
      {avisos === null ? <p className="suave">Cargando…</p>
        : 'error' in avisos ? <p className="error">No se han podido leer los avisos: {avisos.error}</p>
        : (
          <>
            {abiertos.length === 0 ? <p className="suave">Sin avisos abiertos.</p> : (
              <ul className="lista-avisos">
                {abiertos.map((a) => <AvisoItem key={a.id} a={a} cliente={cliente} perfil={perfil} alCambiar={alCambiar} sinPlan />)}
              </ul>
            )}
            {cerrados.length > 0 && (
              <details>
                <summary>{cerrados.length === 1 ? '1 aviso cerrado' : `${cerrados.length} avisos cerrados`}</summary>
                <ul className="lista-avisos">
                  {cerrados.map((a) => <AvisoItem key={a.id} a={a} cliente={cliente} perfil={perfil} alCambiar={alCambiar} sinPlan />)}
                </ul>
              </details>
            )}
          </>
        )}
      <Link className="boton secundario" to={`/avisos?nuevo=1&plan=${encodeURIComponent(planId)}`}>Nuevo aviso</Link>
    </div>
  )
}
