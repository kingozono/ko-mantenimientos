// Trabajos abiertos (detalle de las cifras de trabajos del panel, #49). Solo oficina y administración.
// Se leen de `trabajos`: también salen los que no tienen equipos (sin cantidad) o comparten equipos
// con otro trabajo abierto, que la vista de equipos no muestra. Cada uno lleva a la ficha del plan.
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia } from '../componentes/ui/Piezas'
import { filtrarTrabajos, leerTrabajosAbiertos, type TrabajoAbierto } from '../lib/paneles'
import { CerrarTrabajo } from '../componentes/CerrarTrabajo'
import { useSesion } from '../lib/sesion'
import { AsignarTecnico } from '../componentes/Tecnicos'
import { leerPredeterminado, leerTecnicosActivos, type Tecnico } from '../lib/tecnicos'

const TIPO = { MANTENIMIENTO: 'Mantenimiento', REPARACION: 'Reparación' } as const
const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Madrid' })

function progreso(t: TrabajoAbierto): string {
  const partes: string[] = []
  if (t.alcance_vigente == null) partes.push('Sin cantidad prevista')
  else if (t.pendientes != null) partes.push(t.pendientes === 0 ? 'Todo terminado' : `${t.pendientes} de ${t.alcance_vigente} por terminar`)
  if (t.pendientes_entrega) partes.push(`${t.pendientes_entrega} por entregar`)
  return partes.join(' · ')
}

export function Trabajos({ cliente }: { cliente: SupabaseClient }) {
  const [params, setParams] = useSearchParams()
  const { estado: sesion } = useSesion()
  const usuarioId = sesion.tipo === 'dentro' ? sesion.perfil.id : ''
  const filtro = { tipo: params.get('tipo') ?? '', sinTecnico: params.get('sin_tecnico') === '1', texto: params.get('buscar') ?? '', listos: params.get('listos') === '1' }
  const poner = (k: string, v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v); else p.delete(k)
    setParams(p, { replace: true })
  }
  const [estado, setEstado] = useState<TrabajoAbierto[] | { error: string } | null>(null)
  const [recarga, setRecarga] = useState(0)
  useEffect(() => {
    let vivo = true
    leerTrabajosAbiertos(cliente).then((l) => vivo && setEstado(l)).catch((e: Error) => vivo && setEstado({ error: e.message }))
    return () => { vivo = false }
  }, [cliente, recarga])
  // #306: asignar trabajos abiertos sin técnico (solo si la base ya lo admite).
  const [tecnicos, setTecnicos] = useState<Tecnico[] | null>(null)
  useEffect(() => {
    let vivo = true
    Promise.all([leerPredeterminado(cliente), leerTecnicosActivos(cliente)])
      .then(([pred, ts]) => { if (vivo && pred !== undefined) setTecnicos(ts) }).catch(() => undefined)
    return () => { vivo = false }
  }, [cliente])
  const lista = Array.isArray(estado) ? estado : []
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const visibles = useMemo(() => filtrarTrabajos(lista, filtro), [estado, filtro.tipo, filtro.sinTecnico, filtro.texto, filtro.listos])
  // El cierre se ofrece solo cuando la base de datos ya da el dato (#151).
  const hayCierre = lista.some((t) => t.se_puede_cerrar !== undefined)

  return (
    <section className="trabajos-abiertos">
      <p className="suave"><Link to="/">← Panel</Link></p>
      <TituloSeccion etiqueta="Trabajos" titulo="Trabajos abiertos" sub="Cada uno lleva a la ficha de su plan." />
      <form className="filtros" onSubmit={(e) => e.preventDefault()} aria-label="Filtros">
        <label>Tipo
          <select value={filtro.tipo} onChange={(e) => poner('tipo', e.target.value)}>
            <option value="">Todos</option>
            <option value="MANTENIMIENTO">Mantenimiento</option>
            <option value="REPARACION">Reparación</option>
          </select>
        </label>
        <label className="filtro-casilla">
          <input type="checkbox" checked={filtro.sinTecnico} onChange={(e) => poner('sin_tecnico', e.target.checked ? '1' : '')} />
          Solo sin técnico
        </label>
        {hayCierre && (
          <label className="filtro-casilla">
            <input type="checkbox" checked={filtro.listos} onChange={(e) => poner('listos', e.target.checked ? '1' : '')} />
            Listos para cerrar ({lista.filter((t) => t.se_puede_cerrar === true).length})
          </label>
        )}
        <label className="buscar">Buscar
          <input type="search" value={filtro.texto} placeholder="Plan, cliente, centro o técnico" onChange={(e) => poner('buscar', e.target.value)} />
        </label>
      </form>
      {estado === null ? <p className="suave">Cargando…</p>
        : 'error' in estado ? <p className="error" role="alert">No se han podido leer los trabajos: {estado.error}</p>
        : (
          <>
            <p className="suave" aria-live="polite">{visibles.length === lista.length ? `${lista.length} trabajos abiertos` : `${visibles.length} de ${lista.length} trabajos abiertos`}</p>
            {visibles.length === 0 ? <p>{lista.length === 0 ? 'No hay trabajos abiertos.' : 'Ningún trabajo cumple los filtros.'}</p> : (
              <table className="lista">
                <thead><tr><th>Trabajo</th><th>Plan · cliente</th><th>Técnico</th><th>Cómo va</th><th>Abierto el</th>{hayCierre && <th><span className="solo-lector">Cerrar</span></th>}</tr></thead>
                <tbody>
                  {visibles.map((t) => (
                    <tr key={t.id}>
                      <td>{TIPO[t.tipo]} {t.id}<div className="suave pequeno">{t.donde_se_hace === 'CENTRO' ? 'En el centro' : 'En el taller'}</div></td>
                      <td><Link to={`/planes/${t.plan_id}`} className="mono">{t.plan_id}</Link><div className="suave pequeno">{[t.cliente, t.centro].filter(Boolean).join(' · ')}</div></td>
                      <td>{t.tecnico ?? <>
                        <Insignia tono="aviso">Sin técnico</Insignia>
                        {tecnicos && tecnicos.length > 0 && usuarioId && (
                          <AsignarTecnico cliente={cliente} usuarioId={usuarioId} trabajoId={t.id} tecnicos={tecnicos} alAsignar={() => setRecarga((n) => n + 1)} />
                        )}
                      </>}</td>
                      <td>{progreso(t)}</td>
                      <td>{fecha(t.abierto_en)}</td>
                      {hayCierre && (
                        <td className="acciones-trabajo">
                          <CerrarTrabajo cliente={cliente} usuarioId={usuarioId}
                            trabajo={{ trabajo_id: t.id, estado: 'ABIERTO', se_puede_cerrar: t.se_puede_cerrar, motivo_no_cerrable: t.motivo_no_cerrable }}
                            alCerrar={() => setRecarga((n) => n + 1)} />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
    </section>
  )
}
