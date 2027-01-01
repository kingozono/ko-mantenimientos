// Historial de recogidas (#324): cada recogida registrada en el servidor entre dos fechas, con su hora real, quién
// la registró y qué se recogió, aunque esos equipos ya estén en el taller, entregados o el trabajo cerrado.
// Sale de los eventos de recogida, no de la situación actual. Solo lectura.
import { nombreTipo, useCatalogoTipos } from '../lib/tiposTrabajo'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { hoyEnEspana, sumarDias } from '../lib/fechas'
import { TEXTO_SIN_PLAN, fechaCorta } from '../lib/vencimientos'
import { TEXTO_SITUACION } from '../lib/recogida'
import { CabeceraPantalla } from '../componentes/ui/CabeceraPantalla'
import { PestanasMovimientos } from '../componentes/PestanasMovimientos'
import { Insignia } from '../componentes/ui/Piezas'
import {
  REPARTIDO, diaEnEspana, filtrarRecogidos, horaEnEspana, leerRecogidos, llegoMasTarde, totalRecogido, type Recogida,
} from '../lib/recogidos'

const MAX = 500
/** Por defecto, los últimos 30 días. */
export const DIAS_POR_DEFECTO = 30

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

export function Recogidos({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const tipos = useCatalogoTipos(cliente)
  const hoy = hoyEnEspana()
  const [params, setParams] = useSearchParams()
  const desde = params.get('desde') || sumarDias(hoy, -DIAS_POR_DEFECTO)
  const hasta = params.get('hasta') || hoy
  const texto = params.get('buscar') ?? ''
  const poner = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }) }
  const soloHoy = () => { const n = new URLSearchParams(params); n.set('desde', hoy); n.set('hasta', hoy); setParams(n, { replace: true }) }
  const [filas, setFilas] = useState<Recogida[] | { error: string } | null>(null)
  const [intento, setIntento] = useState(0)
  const fechasMal = desde > hasta
  const conFicha = perfil.rol !== 'tecnico'

  useEffect(() => {
    if (fechasMal) return
    let vivo = true
    setFilas(null)
    leerRecogidos(cliente, desde, hasta).then((f) => { if (vivo) setFilas(f) }).catch((e: Error) => { if (vivo) setFilas({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, desde, hasta, intento, fechasMal])

  const visibles = useMemo(() => (Array.isArray(filas) ? filtrarRecogidos(filas, texto) : []), [filas, texto])
  const equipos = (rs: Recogida[]) => rs.reduce((n, r) => n + (totalRecogido(r) ?? 0), 0)
  const sinDetalle = visibles.filter((r) => r.equipos === null).length

  return (
    <section className="equipos-recogidos">
      <CabeceraPantalla etiqueta="Movimientos" titulo="Equipos recogidos" sub="Cada recogida registrada entre dos fechas, con su hora y quién la hizo, aunque el equipo ya esté en el taller o entregado. Solo consulta."
        acciones={<><Link to="/equipos" className="boton secundario">Dónde está cada equipo</Link>
          <button className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={filas === null && !fechasMal}>Actualizar</button></>} />
      <PestanasMovimientos />
      <form className="filtros" role="search" onSubmit={(e) => e.preventDefault()}>
        <label>Recogidos desde <input type="date" value={desde} max={hoy} onChange={(e) => poner('desde', e.target.value)} /></label>
        <label>hasta <input type="date" value={hasta} max={hoy} onChange={(e) => poner('hasta', e.target.value)} /></label>
        <button type="button" className="secundario" onClick={soloHoy} aria-pressed={desde === hoy && hasta === hoy}>Hoy</button>
        <label className="buscar">Buscar
          <input type="search" placeholder="Plan, cliente, centro, población, modelo, nº de serie o técnico" value={texto}
            onChange={(e) => poner('buscar', e.target.value)} />
        </label>
        {(params.get('desde') || params.get('hasta') || texto) &&
          <button type="button" className="secundario" onClick={() => setParams(new URLSearchParams(), { replace: true })}>Quitar filtros</button>}
      </form>

      {fechasMal ? <p className="error" role="alert">La fecha «desde» no puede ser posterior a «hasta».</p>
        : filas === null ? <p className="suave">Cargando las recogidas…</p>
        : !Array.isArray(filas) ? <p className="error" role="alert">No se han podido leer las recogidas: {filas.error}</p>
        : (
          <>
            <p className="suave" aria-live="polite">
              {plural(visibles.length, 'recogida', 'recogidas')}{sinDetalle < visibles.length ? ` · ${plural(equipos(visibles), 'equipo', 'equipos')}` : ''}
              {' '}entre el {fechaCorta(desde)} y el {fechaCorta(hasta)}
              {visibles.length < filas.length ? ` (de ${filas.length} sin el filtro de búsqueda)` : ''}
              {visibles.length > MAX ? `; se muestran las ${MAX} más recientes: afina los filtros` : ''}
            </p>
            {sinDetalle > 0 && <p className="suave pequeno">{plural(sinDetalle, 'recogida es anterior', 'recogidas son anteriores')} al detalle por equipo: se sabe cuándo y quién, pero no qué equipos.</p>}
            {visibles.length === 0 ? <p>{filas.length === 0 ? 'No hay recogidas en esas fechas que puedas ver.' : 'Ninguna recogida cumple la búsqueda.'}</p> : (
              <table className="lista">
                <thead>
                  <tr><th>Recogido</th><th>Equipos</th><th>Trabajo</th><th>Plan · cliente · centro</th><th>Registró</th></tr>
                </thead>
                <tbody>
                  {visibles.slice(0, MAX).map((r) => {
                    const t = r.trabajo
                    return (
                      <tr key={r.id} aria-label={`Recogida ${r.id}`}>
                        <td data-etiqueta="Recogido">
                          <span className="valor"><span>{fechaCorta(diaEnEspana(r.ocurrido_en))}</span>
                            <span className="suave pequeno"><br />{horaEnEspana(r.ocurrido_en)}</span>
                            {llegoMasTarde(r) && <span className="suave pequeno"><br />Llegó al servidor: {diaEnEspana(r.registrado_en) === diaEnEspana(r.ocurrido_en) ? '' : `${fechaCorta(diaEnEspana(r.registrado_en))} `}{horaEnEspana(r.registrado_en)}</span>}
                          </span>
                        </td>
                        <td data-etiqueta="Equipos">
                          {r.equipos === null ? <span className="valor suave">{plural(r.filas, 'fila', 'filas')} · sin detalle</span>
                            : r.equipos.length === 0 ? <span className="valor suave">Nada que recoger</span>
                            : (
                              <ul className="recogidos-equipos">
                                {r.equipos.map((q) => (
                                  <li key={q.fila}>
                                    {q.equipo_id != null ? [q.modelo, q.numero_serie && `nº ${q.numero_serie}`].filter(Boolean).join(' · ') || `Equipo ${q.equipo_id}`
                                      : plural(q.cantidad, 'equipo sin identificar', 'equipos sin identificar')}
                                    {q.situacion && <> <Insignia tono="neutra">{q.situacion === REPARTIDO ? 'Ahora: repartido (ver «Equipos»)'
                                      : `Ahora: ${TEXTO_SITUACION[q.situacion as keyof typeof TEXTO_SITUACION] ?? q.situacion}`}</Insignia></>}
                                  </li>
                                ))}
                              </ul>
                            )}
                        </td>
                        <td data-etiqueta="Trabajo">
                          <span className="valor">
                            {nombreTipo(t?.tipo, tipos)} {r.trabajo_id}
                            {t && <>{' '}<Insignia tono={t.estado === 'ABIERTO' ? 'info' : 'neutra'}>{t.estado === 'ABIERTO' ? 'Abierto' : t.estado === 'ANULADO' ? 'Anulado' : 'Cerrado'}</Insignia></>}
                          </span>
                        </td>
                        <td data-etiqueta="Plan · cliente · centro">
                          <span className="valor">
                            {/* #403: un trabajo puede no tener plan: se dice, y nunca se enlaza a `/planes/null`. */}
                            {t && (!t.plan_id ? <span className="suave">{TEXTO_SIN_PLAN}</span> : conFicha ? <Link to={`/planes/${t.plan_id}`}>{t.plan_id}</Link> : t.plan_id)}
                            {t && (t.cliente || t.centro) && <span className="suave pequeno"><br />{[t.cliente, t.centro].filter(Boolean).join(' · ')}</span>}
                          </span>
                        </td>
                        <td data-etiqueta="Registró"><span className="valor">{r.autor_nombre ?? (r.autor ? 'Usuario sin nombre' : '—')}</span></td>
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
