// Pedidos → Cargos por revisar (#545; decisión del 20/12). Piezas que el técnico anotó como cambiadas y que la cobertura del
// trabajo no incluye (o cuya cobertura aún no está definida). La oficina las pasa al pedido del trabajo con el flujo
// normal de borradores; esta lista solo las enseña. Sin la base preparada, no aparece.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Insignia } from './ui/Piezas'
import { euros, leerCargosPorRevisar, TEXTO_COBERTURA, type CargoPorRevisar } from '../lib/articulos'

export function CargosPorRevisar({ cliente }: { cliente: SupabaseClient }) {
  const [lista, setLista] = useState<CargoPorRevisar[] | null | undefined>(undefined)
  useEffect(() => {
    let vivo = true
    leerCargosPorRevisar(cliente).then((l) => { if (vivo) setLista(l) }).catch(() => { if (vivo) setLista(null) })
    return () => { vivo = false }
  }, [cliente])
  if (!lista || lista.length === 0) return null
  return (
    <section className="bloque cargos-revisar" aria-label="Cargos por revisar">
      <h2>Cargos por revisar <Insignia tono="aviso">{lista.length}</Insignia></h2>
      <p className="suave pequeno">Piezas cambiadas que la cobertura no incluye. Pásalas al pedido del trabajo desde «Borradores de trabajos».</p>
      <table className="lista">
        <thead><tr><th>Trabajo</th><th>Pieza</th><th className="num">Cantidad</th><th className="num">PVP</th><th>Situación</th></tr></thead>
        <tbody>
          {lista.map((c) => (
            <tr key={c.id}>
              <td><Link to={`/pedidos/borradores/${c.trabajo_id}`}>T-{String(c.trabajo_id).padStart(5, '0')}</Link></td>
              <td>{c.articulo ? <><span className="mono">{c.articulo.codigo}</span> {c.articulo.descripcion}</> : '—'}</td>
              <td className="num">{c.cantidad}</td>
              <td className="num">{euros(c.articulo?.pvp_centimos)}</td>
              <td>{c.cargo === 'PENDIENTE_COBERTURA'
                ? <Insignia tono="aviso">Pendiente de cobertura{c.cobertura ? ` (${TEXTO_COBERTURA[c.cobertura]})` : ''}</Insignia>
                : <Insignia tono="info">Cargo{c.cobertura ? ` · fuera de ${TEXTO_COBERTURA[c.cobertura]}` : ' · sin cobertura'}</Insignia>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
