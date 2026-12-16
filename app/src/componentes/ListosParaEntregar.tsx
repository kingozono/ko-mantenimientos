// Aviso «listo para entregar» (15/12 23:32) en Avisos, en el inicio de la oficina y en la ruta del técnico. [C-PC]
// Solo lectura. Si no hay ninguno no ocupa sitio; si no se puede leer, lo dice en una línea.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { leerListosEntregar, type ListoEntregar } from '../lib/listosEntregar'

export function ListosParaEntregar({ cliente, oficina }: { cliente: SupabaseClient; oficina: boolean }) {
  const [listos, setListos] = useState<ListoEntregar[] | 'error' | null>(null)
  useEffect(() => {
    let vivo = true
    leerListosEntregar(cliente).then((l) => { if (vivo) setListos(l) }).catch(() => { if (vivo) setListos('error') })
    return () => { vivo = false }
  }, [cliente])
  if (listos === null) return null
  if (listos === 'error') return <p className="suave pequeno">No se ha podido comprobar si hay trabajos listos para entregar.</p>
  if (listos.length === 0) return null
  return (
    <section className="bloque listos-entregar" aria-label="Listos para entregar">
      <h2>Listos para entregar ({listos.length})</h2>
      <p className="suave pequeno">Todos sus equipos están terminados: falta entregarlos.</p>
      <ul>
        {listos.map((l) => (
          <li key={l.trabajo_id}>
            {oficina ? <Link className="mono" to={`/trabajos/${l.trabajo_id}`}>{codigoTrabajo(l.trabajo_id)}</Link>
              : <span className="mono">{codigoTrabajo(l.trabajo_id)}</span>}
            {' · '}{[l.cliente, l.centro].filter(Boolean).join(' · ') || (l.plan_id ?? 'Sin plan')}
            {' · '}{l.terminados} {l.terminados === 1 ? 'equipo terminado' : 'equipos terminados'}
            {' · '}<Link to={`/trabajos/${l.trabajo_id}/entrega`}>Entregar</Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
