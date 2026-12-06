// Oficina: salidas (por defecto, desde hoy), historial con filtro de fechas y acceso a preparar una nueva (#213).
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cargarTecnicos, hoyEnEspana, listarSalidas, type ResumenSalida, type Tecnico } from '../lib/salidas'
import { fechaCorta } from '../lib/vencimientos'
import { sumarDias } from '../lib/fechas'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'

export const TEXTO_ESTADO_SALIDA: Record<string, string> = {
  PREPARADA: 'Preparada', CONFIRMADA: 'Confirmada', EN_CURSO: 'En curso', CERRADA: 'Cerrada', ANULADA: 'Anulada',
}

const TONO_ESTADO_SALIDA: Record<string, TonoInsignia> = {
  PREPARADA: 'neutra', CONFIRMADA: 'info', EN_CURSO: 'aviso', CERRADA: 'ok', ANULADA: 'error',
}

export function Salidas({ cliente }: { cliente: SupabaseClient }) {
  const [params, setParams] = useSearchParams()
  const hoy = hoyEnEspana()
  const [datos, setDatos] = useState<{ salidas: ResumenSalida[]; tecnicos: Tecnico[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Sin filtros: desde hoy (como siempre). Con filtros viajan en la dirección.
  const desde = params.get('desde') || hoy
  const hasta = params.get('hasta') || ''
  const anuladas = params.get('anuladas') === '1'
  const cambiar = (c: Record<string, string | null>) => {
    const n = new URLSearchParams(params)
    for (const [k, v] of Object.entries(c)) { if (v) n.set(k, v); else n.delete(k) }
    setParams(n, { replace: true })
  }
  const atajo = (d: string | null, h: string | null) => cambiar({ desde: d, hasta: h })
  const hayRango = desde !== hoy || hasta !== ''
  useEffect(() => {
    let vivo = true
    setDatos(null); setError(null)
    Promise.all([listarSalidas(cliente, { desde, hasta: hasta || undefined, anuladas }), cargarTecnicos(cliente)])
      .then(([salidas, tecnicos]) => vivo && setDatos({ salidas, tecnicos }))
      .catch((e: Error) => vivo && setError(e.message))
    return () => { vivo = false }
  }, [cliente, desde, hasta, anuladas])

  const nombre = (id: string | null) => datos?.tecnicos.find((t) => t.id === id)?.nombre ?? 'Sin técnico'
  return (
    <section>
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Rutas del técnico" titulo="Salidas" />
        <Link className="boton" to="/salidas/nueva">Nueva salida</Link>
      </div>
      <div className="filtros" role="group" aria-label="Filtro de fechas">
        <label>Desde <input type="date" value={desde} max={hasta || undefined} onChange={(e) => cambiar({ desde: e.target.value || null })} /></label>
        <label>Hasta <input type="date" value={hasta} min={desde} onChange={(e) => cambiar({ hasta: e.target.value || null })} /></label>
        <button type="button" className="secundario" onClick={() => atajo(null, null)}>Próximas</button>
        <button type="button" className="secundario" onClick={() => atajo(sumarDias(hoy, -30), hoy)}>Últimos 30 días</button>
        <button type="button" className="secundario" onClick={() => atajo('2000-01-01', null)}>Todas</button>
        <label><input type="checkbox" checked={anuladas} onChange={(e) => cambiar({ anuladas: e.target.checked ? '1' : null })} /> Incluir anuladas</label>
      </div>
      {error && <p className="error" role="alert">No se han podido leer las salidas: {error}</p>}
      {!datos && !error && <p className="suave">Cargando…</p>}
      {datos && (datos.salidas.length === 0 ? <p>{hayRango ? 'No hay salidas en ese periodo.' : 'No hay salidas desde hoy.'}</p> : (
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
