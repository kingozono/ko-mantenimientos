// Aviso «listo para entregar» (15/12 23:32) en Avisos y en el inicio de la oficina. [C-PC]
// 23/12 (administración): ya no sale en la Ruta del día del técnico, así que es solo de oficina (enlace a la ficha).
// Solo lectura. Si no hay ninguno no ocupa sitio; si no se puede leer, lo dice en una línea.
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { useListosEntregar } from '../lib/listosEntregar'

export function ListosParaEntregar({ cliente }: { cliente: SupabaseClient }) {
  const listos = useListosEntregar(cliente)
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
            <Link className="mono" to={`/trabajos/${l.trabajo_id}`}>{codigoTrabajo(l.trabajo_id)}</Link>
            {' · '}{[l.cliente, l.centro].filter(Boolean).join(' · ') || (l.plan_id ?? 'Sin plan')}
            {' · '}{l.terminados} {l.terminados === 1 ? 'equipo terminado' : 'equipos terminados'}
            {' · '}<Link to={`/trabajos/${l.trabajo_id}/entrega`}>Entregar</Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
