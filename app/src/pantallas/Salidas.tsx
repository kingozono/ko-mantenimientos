// Oficina: salidas desde hoy y acceso a preparar una nueva.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cargarTecnicos, hoyEnEspana, listarSalidas, type ResumenSalida, type Tecnico } from '../lib/salidas'
import { fechaCorta } from '../lib/vencimientos'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'

export const TEXTO_ESTADO_SALIDA: Record<string, string> = {
  PREPARADA: 'Preparada', CONFIRMADA: 'Confirmada', EN_CURSO: 'En curso', CERRADA: 'Cerrada', ANULADA: 'Anulada',
}

const TONO_ESTADO_SALIDA: Record<string, TonoInsignia> = {
  PREPARADA: 'neutra', CONFIRMADA: 'info', EN_CURSO: 'aviso', CERRADA: 'ok', ANULADA: 'error',
}

export function Salidas({ cliente }: { cliente: SupabaseClient }) {
  const [datos, setDatos] = useState<{ salidas: ResumenSalida[]; tecnicos: Tecnico[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    Promise.all([listarSalidas(cliente, hoyEnEspana()), cargarTecnicos(cliente)])
      .then(([salidas, tecnicos]) => vivo && setDatos({ salidas, tecnicos }))
      .catch((e: Error) => vivo && setError(e.message))
    return () => { vivo = false }
  }, [cliente])

  const nombre = (id: string | null) => datos?.tecnicos.find((t) => t.id === id)?.nombre ?? 'Sin técnico'
  return (
    <section>
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Rutas del técnico" titulo="Salidas" />
        <Link className="boton" to="/salidas/nueva">Nueva salida</Link>
      </div>
      {error && <p className="error" role="alert">No se han podido leer las salidas: {error}</p>}
      {!datos && !error && <p className="suave">Cargando…</p>}
      {datos && (datos.salidas.length === 0 ? <p>No hay salidas desde hoy.</p> : (
        <table className="lista">
          <thead><tr><th>Fecha</th><th>Técnico</th><th>Estado</th><th className="num">Paradas</th><th></th></tr></thead>
          <tbody>
            {datos.salidas.map((s) => (
              <tr key={s.id}>
                <td data-etiqueta="Fecha"><span className="valor">{fechaCorta(s.fecha)}</span></td>
                <td data-etiqueta="Técnico"><span className="valor">{nombre(s.tecnico_id)}</span></td>
                <td data-etiqueta="Estado"><span className="valor"><Insignia tono={TONO_ESTADO_SALIDA[s.estado] ?? 'neutra'}>{TEXTO_ESTADO_SALIDA[s.estado] ?? s.estado}</Insignia></span></td>
                <td data-etiqueta="Paradas" className="num"><span className="valor">{s.paradas}</span></td>
                <td data-etiqueta=""><span className="valor"><Link className="enlace-ver" to={`/salidas/${s.id}`}>Abrir</Link></span></td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </section>
  )
}
