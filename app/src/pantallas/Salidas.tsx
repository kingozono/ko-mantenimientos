// Oficina: salidas (por defecto, desde hace 10 días), historial con filtro de fechas y acceso a preparar una nueva (#213, #393, #394).
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cargarTecnicos, hoyEnEspana, listarSalidas, type ResumenSalida, type Tecnico } from '../lib/salidas'
import { fechaCorta } from '../lib/vencimientos'
import { sumarDias } from '../lib/fechas'
import { CabeceraPantalla } from '../componentes/ui/CabeceraPantalla'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import { FechaFiltro } from '../componentes/FechaFiltro'

export const TEXTO_ESTADO_SALIDA: Record<string, string> = {
  PREPARADA: 'Preparada', CONFIRMADA: 'Decidida', EN_CURSO: 'En curso', CERRADA: 'Cerrada', ANULADA: 'Anulada',
}

const TONO_ESTADO_SALIDA: Record<string, TonoInsignia> = {
  PREPARADA: 'neutra', CONFIRMADA: 'info', EN_CURSO: 'aviso', CERRADA: 'ok', ANULADA: 'error',
}

/** «7 paradas · Zonas 48.01, 48.03»: las zonas que visita, en el orden de las paradas; el nombre de la zona, en `title`. */
export function ParadasYZonas({ s }: { s: ResumenSalida }) {
  return (
    <span className="salida-paradas-zonas">
      <span className="num">{s.paradas} {s.paradas === 1 ? 'parada' : 'paradas'}</span>
      {s.zonas.length > 0 && (
        <span className="salida-zonas"> · {s.zonas.length === 1 ? 'Zona' : 'Zonas'}{' '}
          {s.zonas.map((z, i) => (
            <span key={z.codigo}>{i > 0 ? ', ' : ''}<span className="salida-zona" title={z.nombre || undefined}>{z.codigo}</span></span>
          ))}
        </span>
      )}
    </span>
  )
}

/** `enPestana`: dentro de Rutas, que ya pone la cabecera y «Preparar salida». */
export function Salidas({ cliente, enPestana = false }: { cliente: SupabaseClient; enPestana?: boolean }) {
  const [params, setParams] = useSearchParams()
  const hoy = hoyEnEspana()
  const [datos, setDatos] = useState<{ salidas: ResumenSalida[]; tecnicos: Tecnico[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Sin filtros: desde hace 10 días (sin tope, así siguen a la vista las próximas). Un filtro explícito en la dirección manda.
  const desde = params.get('desde') || sumarDias(hoy, -10)
  const hasta = params.get('hasta') || ''
  const anuladas = params.get('anuladas') === '1'
  const cambiar = (c: Record<string, string | null>) => {
    const n = new URLSearchParams(params)
    for (const [k, v] of Object.entries(c)) { if (v) n.set(k, v); else n.delete(k) }
    setParams(n, { replace: true })
  }
  const atajo = (d: string | null, h: string | null) => cambiar({ desde: d, hasta: h })
  const hayRango = params.has('desde') || params.has('hasta')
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
      {!enPestana && (
        <CabeceraPantalla etiqueta="Planificar" titulo="Salidas" sub="Las rutas del técnico: qué día sale, con qué paradas y cómo va."
          acciones={<Link className="boton" to="/salidas/nueva">Preparar salida</Link>} />
      )}
      <div className="filtros" role="group" aria-label="Filtro de fechas">
        <FechaFiltro etiqueta="Desde" valor={desde} max={hasta || undefined} onAplicar={(f) => cambiar({ desde: f || null })} />
        <FechaFiltro etiqueta="Hasta" valor={hasta} min={desde} onAplicar={(f) => cambiar({ hasta: f || null })} />
        <button type="button" className="secundario" onClick={() => atajo(null, null)}>Últimos 10 días</button>
        <button type="button" className="secundario" onClick={() => atajo(hoy, null)}>Próximas</button>
        <button type="button" className="secundario" onClick={() => atajo(sumarDias(hoy, -30), hoy)}>Últimos 30 días</button>
        <button type="button" className="secundario" onClick={() => atajo('2000-01-01', null)}>Todas</button>
        <label><input type="checkbox" checked={anuladas} onChange={(e) => cambiar({ anuladas: e.target.checked ? '1' : null })} /> Incluir anuladas</label>
      </div>
      {error && <p className="error" role="alert">No se han podido leer las salidas: {error}</p>}
      {!datos && !error && <p className="suave">Cargando…</p>}
      {datos && (datos.salidas.length === 0 ? <p>{hayRango ? 'No hay salidas en ese periodo.' : 'No hay salidas en los últimos 10 días ni próximas.'}</p> : (
        <table className="lista">
          <thead><tr><th>Nº</th><th>Fecha</th><th>Técnico</th><th>Estado</th><th>Paradas y zonas</th><th></th></tr></thead>
          <tbody>
            {datos.salidas.map((s) => (
              <tr key={s.id}>
                <td data-etiqueta="Nº"><span className="valor">{s.id}</span></td>
                <td data-etiqueta="Fecha"><span className="valor">{fechaCorta(s.fecha)}</span></td>
                <td data-etiqueta="Técnico"><span className="valor">{nombre(s.tecnico_id)}</span></td>
                <td data-etiqueta="Estado"><span className="valor"><Insignia tono={TONO_ESTADO_SALIDA[s.estado] ?? 'neutra'}>{TEXTO_ESTADO_SALIDA[s.estado] ?? s.estado}</Insignia></span></td>
                <td data-etiqueta="Paradas y zonas"><span className="valor"><ParadasYZonas s={s} /></span></td>
                <td data-etiqueta=""><span className="valor"><Link className="enlace-ver" to={`/salidas/${s.id}`}>Abrir</Link></span></td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </section>
  )
}
