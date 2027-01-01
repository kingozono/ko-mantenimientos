// Historial de equipos entregados (#261): todo lo entregado entre dos fechas, aunque el trabajo ya esté
// cerrado. Pantalla aparte de «Equipos» (que solo dice dónde está cada equipo ahora). Solo lectura.
import { nombreTipo, useCatalogoTipos } from '../lib/tiposTrabajo'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { hoyEnEspana, sumarDias } from '../lib/fechas'
import { TEXTO_SIN_PLAN, fechaCorta } from '../lib/vencimientos'
import { CabeceraPantalla } from '../componentes/ui/CabeceraPantalla'
import { PestanasMovimientos } from '../componentes/PestanasMovimientos'
import { Insignia } from '../componentes/ui/Piezas'
import {
  filtrarEntregados, leerEntregados, nombreEntregado, textoClienteCentro, totalEquipos, type FilaEntregada,
} from '../lib/entregados'

const MAX = 500
/** Por defecto, los últimos 90 días. */
export const DIAS_POR_DEFECTO = 90

export function Entregados({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const tipos = useCatalogoTipos(cliente)
  const hoy = hoyEnEspana()
  const [params, setParams] = useSearchParams()
  const desde = params.get('desde') || sumarDias(hoy, -DIAS_POR_DEFECTO)
  const hasta = params.get('hasta') || hoy
  const texto = params.get('buscar') ?? ''
  const poner = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }) }
  const [filas, setFilas] = useState<FilaEntregada[] | { error: string } | null>(null)
  const [intento, setIntento] = useState(0)
  const fechasMal = desde > hasta
  // La ficha del plan es de la oficina; el técnico ve el historial sin enlace.
  const conFicha = perfil.rol !== 'tecnico'

  useEffect(() => {
    if (fechasMal) return
    let vivo = true
    setFilas(null)
    leerEntregados(cliente, desde, hasta).then((f) => { if (vivo) setFilas(f) }).catch((e: Error) => { if (vivo) setFilas({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, desde, hasta, intento, fechasMal])

  const visibles = useMemo(() => (Array.isArray(filas) ? filtrarEntregados(filas, texto) : []), [filas, texto])

  return (
    <section className="equipos-entregados">
      <CabeceraPantalla etiqueta="Movimientos" titulo="Equipos entregados" sub="Todo lo entregado entre dos fechas, aunque el trabajo ya esté cerrado. Solo consulta."
        acciones={<><Link to="/equipos" className="boton secundario">Dónde está cada equipo</Link>
          <button className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={filas === null && !fechasMal}>Actualizar</button></>} />
      <PestanasMovimientos />
      <form className="filtros" role="search" onSubmit={(e) => e.preventDefault()}>
        <label>Entregados desde <input type="date" value={desde} max={hoy} onChange={(e) => poner('desde', e.target.value)} /></label>
        <label>hasta <input type="date" value={hasta} max={hoy} onChange={(e) => poner('hasta', e.target.value)} /></label>
        <label className="buscar">Buscar
          <input type="search" placeholder="Plan, cliente, centro, población, modelo o nº de serie" value={texto}
            onChange={(e) => poner('buscar', e.target.value)} />
        </label>
        {(params.get('desde') || params.get('hasta') || texto) &&
          <button type="button" className="secundario" onClick={() => setParams(new URLSearchParams(), { replace: true })}>Quitar filtros</button>}
      </form>

      {fechasMal ? <p className="error" role="alert">La fecha «desde» no puede ser posterior a «hasta».</p>
        : filas === null ? <p className="suave">Cargando las entregas…</p>
        : !Array.isArray(filas) ? <p className="error" role="alert">No se han podido leer las entregas: {filas.error}</p>
        : (
          <>
            <p className="suave" aria-live="polite">
              {totalEquipos(visibles) === 1 ? '1 equipo entregado' : `${totalEquipos(visibles)} equipos entregados`}
              {' '}entre el {fechaCorta(desde)} y el {fechaCorta(hasta)}
              {visibles.length < filas.length ? ` (de ${totalEquipos(filas)} sin el filtro de búsqueda)` : ''}
              {visibles.length > MAX ? `; se muestran las ${MAX} filas más recientes: afina los filtros` : ''}
            </p>
            {visibles.length === 0 ? <p>{filas.length === 0 ? 'No hay entregas en esas fechas que puedas ver.' : 'Ninguna entrega cumple la búsqueda.'}</p> : (
              <table className="lista">
                <thead>
                  <tr><th>Entregado</th><th>Equipo</th><th>Trabajo</th><th>Plan · cliente · centro</th></tr>
                </thead>
                <tbody>
                  {visibles.slice(0, MAX).map((f) => {
                    const t = f.trabajos
                    return (
                      <tr key={f.id} aria-label={`Entrega ${f.id}`}>
                        <td data-etiqueta="Entregado"><span className="valor">{fechaCorta(f.entregado_en)}</span></td>
                        <td data-etiqueta="Equipo"><span className="valor">{nombreEntregado(f)}</span></td>
                        <td data-etiqueta="Trabajo">
                          <span className="valor">
                            {nombreTipo(t?.tipo, tipos)} {f.trabajo_id}
                            {' '}<Insignia tono={t?.estado === 'ABIERTO' ? 'info' : 'neutra'}>{t?.estado === 'ABIERTO' ? 'Abierto' : t?.estado === 'ANULADO' ? 'Anulado' : 'Cerrado'}</Insignia>
                          </span>
                        </td>
                        <td data-etiqueta="Plan · cliente · centro">
                          <span className="valor">
                            {/* #403: un trabajo puede no tener plan: se dice, y nunca se enlaza a `/planes/null`. */}
                            {t && (!t.plan_id ? <span className="suave">{TEXTO_SIN_PLAN}</span> : conFicha ? <Link to={`/planes/${t.plan_id}`}>{t.plan_id}</Link> : t.plan_id)}
                            {textoClienteCentro(f) && <span className="suave pequeno"><br />{textoClienteCentro(f)}</span>}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </>
        )}
    </section>
  )
}
