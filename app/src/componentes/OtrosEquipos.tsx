// Ficha del equipo (petición de administración del 23/12/2026, 13:43): debajo, «Otros equipos de este centro» y «Otros equipos
// de este cliente (en otros centros)». Lista compacta: modelo, nº de serie, dónde está y de alta o de baja (los de baja al final
// y atenuados), cada uno con enlace a su ficha. Los 20 primeros y «Ver todos» despliega el resto (la lista de Equipos no tiene
// filtro por centro ni por cliente). Sin el equipo actual. Si no hay o no se puede leer (RLS), el bloque no sale.
// Repositorio público: sin datos reales.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Insignia } from './ui/Piezas'
import { leerOtrosEquipos, type OtroEquipo, type OtrosEquipos as Otros } from '../lib/otrosEquipos'

export const PRIMEROS = 20

function Lista({ titulo, equipos, conCentro }: { titulo: string; equipos: OtroEquipo[]; conCentro: boolean }) {
  const [todos, setTodos] = useState(false)
  const vistos = todos ? equipos : equipos.slice(0, PRIMEROS)
  const resto = equipos.length - vistos.length
  return (
    <section className="ficha-equipo-bloque ficha-equipo-otros" aria-label={titulo}>
      <h2>{titulo} <span className="suave pequeno">({equipos.length})</span></h2>
      <ul aria-label={titulo}>
        {vistos.map((q) => (
          <li key={q.id} className={q.activo === false ? 'de-baja' : undefined}>
            <span className="ficha-equipo-otro-nombre">
              <Link to={`/equipos/${q.id}`}>{q.modelo ?? 'Equipo sin modelo'}</Link>
              <span className="mono suave"> · {q.numero_serie ? `Nº ${q.numero_serie}` : 'sin nº de serie'}</span>
            </span>
            <span className="ficha-equipo-otro-donde suave pequeno">
              {[conCentro ? q.centro ?? 'Centro no indicado' : null, q.donde ?? 'Sin situación registrada'].filter(Boolean).join(' · ')}
            </span>
            {q.activo === false ? <Insignia tono="aviso">De baja</Insignia> : <Insignia tono="ok">De alta</Insignia>}
          </li>
        ))}
      </ul>
      {resto > 0 && <button type="button" className="secundario" onClick={() => setTodos(true)}>Ver todos ({equipos.length})</button>}
    </section>
  )
}

export function OtrosEquipos({ cliente, equipoId, centroId, clienteId }: { cliente: SupabaseClient; equipoId: number; centroId: number | null; clienteId: number | null }) {
  const [otros, setOtros] = useState<Otros | null>(null)
  useEffect(() => {
    let vivo = true
    setOtros(null)
    leerOtrosEquipos(cliente, equipoId, centroId, clienteId)
      .then((x) => { if (vivo) setOtros(x) })
      .catch(() => { if (vivo) setOtros(null) })
    return () => { vivo = false }
  }, [cliente, equipoId, centroId, clienteId])
  if (!otros) return null
  const centro = otros.delCentro ?? []
  const deCliente = otros.delCliente ?? []
  if (centro.length === 0 && deCliente.length === 0) return null
  return (
    <div className="ficha-equipo-otros-bloques">
      {centro.length > 0 && <Lista key={`c${equipoId}`} titulo="Otros equipos de este centro" equipos={centro} conCentro={false} />}
      {deCliente.length > 0 && <Lista key={`k${equipoId}`} titulo="Otros equipos de este cliente (en otros centros)" equipos={deCliente} conCentro />}
    </div>
  )
}
