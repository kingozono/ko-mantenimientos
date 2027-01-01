// Equipos recibidos en el taller sin salida (#238): lo que trae el cliente, llega por mensajería o por agencia.
// Solo lectura. [Rediseño App PC] Movimientos.
import { nombreTipo, useCatalogoTipos } from '../lib/tiposTrabajo'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { hoyEnEspana, sumarDias } from '../lib/fechas'
import { TEXTO_SIN_PLAN, fechaCorta } from '../lib/vencimientos'
import { ORIGENES_ENTRADA_LECTURA } from '../lib/recogida'
import { diaEnEspana, horaEnEspana } from '../lib/recogidos'
import { SIN_ANOTAR, TEXTO_ORIGEN, filtrarRecibidos, leerRecibidos, recuentoPorOrigen, type Recibido } from '../lib/recibidos'
import { CabeceraPantalla } from '../componentes/ui/CabeceraPantalla'
import { PestanasMovimientos } from '../componentes/PestanasMovimientos'
import { Insignia } from '../componentes/ui/Piezas'

const MAX = 500
const DIAS_POR_DEFECTO = 30
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

export function Recibidos({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const tipos = useCatalogoTipos(cliente)
  const hoy = hoyEnEspana()
  const [params, setParams] = useSearchParams()
  const desde = params.get('desde') || sumarDias(hoy, -DIAS_POR_DEFECTO)
  const hasta = params.get('hasta') || hoy
  const texto = params.get('buscar') ?? ''
  const origen = params.get('origen') ?? ''
  const poner = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }) }
  const [filas, setFilas] = useState<Recibido[] | { error: string } | null>(null)
  const [intento, setIntento] = useState(0)
  const fechasMal = desde > hasta
  const conFicha = perfil.rol !== 'tecnico'

  useEffect(() => {
    if (fechasMal) return
    let vivo = true
    setFilas(null)
    leerRecibidos(cliente, desde, hasta).then((f) => { if (vivo) setFilas(f) }).catch((e: Error) => { if (vivo) setFilas({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, desde, hasta, intento, fechasMal])

  const visibles = useMemo(() => (Array.isArray(filas) ? filtrarRecibidos(filas, texto, origen) : []), [filas, texto, origen])
  const equipos = visibles.reduce((n, r) => n + r.cantidad, 0)
  // Recuento por origen sobre lo leído en esas fechas (sin el filtro de origen), para el desplegable.
  const recuento = useMemo(() => recuentoPorOrigen(Array.isArray(filas) ? filtrarRecibidos(filas, texto, '') : []), [filas, texto])
  const conCifra = (t: string, n: number) => (Array.isArray(filas) ? `${t} (${n})` : t)

  return (
    <section className="equipos-recibidos">
      <CabeceraPantalla etiqueta="Movimientos" titulo="Equipos recibidos en el taller" sub="Lo que llega al taller sin pasar por una salida: lo trae el cliente, por mensajería o por agencia. Lo que trae la furgoneta sale en «Recogidos». Solo consulta."
        acciones={<>
          <button className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={filas === null && !fechasMal}>Actualizar</button></>} />
      <PestanasMovimientos />
      <form className="filtros" role="search" onSubmit={(e) => e.preventDefault()}>
        <label>Recibidos desde <input type="date" value={desde} max={hoy} onChange={(e) => poner('desde', e.target.value)} /></label>
        <label>hasta <input type="date" value={hasta} max={hoy} onChange={(e) => poner('hasta', e.target.value)} /></label>
        <label>Cómo llegó
          <select value={origen} onChange={(e) => poner('origen', e.target.value)}>
            <option value="">Todos</option>
            {ORIGENES_ENTRADA_LECTURA.map((o) => <option key={o.valor} value={o.valor}>{conCifra(o.texto, recuento[o.valor])}</option>)}
            {recuento[SIN_ANOTAR] > 0 && <option value={SIN_ANOTAR}>{conCifra('Sin anotar', recuento[SIN_ANOTAR])}</option>}
          </select>
        </label>
        <label className="buscar">Buscar
          <input type="search" placeholder="Plan, cliente, centro, modelo, nº de serie, nota o quién lo anotó" value={texto}
            onChange={(e) => poner('buscar', e.target.value)} />
        </label>
        {(params.get('desde') || params.get('hasta') || texto || origen) &&
          <button type="button" className="secundario" onClick={() => setParams(new URLSearchParams(), { replace: true })}>Quitar filtros</button>}
      </form>

      {fechasMal ? <p className="error" role="alert">La fecha «desde» no puede ser posterior a «hasta».</p>
        : filas === null ? <p className="suave">Cargando lo recibido…</p>
        : !Array.isArray(filas) ? <p className="error" role="alert">No se ha podido leer lo recibido: {filas.error}</p>
        : (
          <>
            <p className="suave" aria-live="polite">
              {plural(visibles.length, 'recepción', 'recepciones')} · {plural(equipos, 'equipo', 'equipos')} entre el {fechaCorta(desde)} y el {fechaCorta(hasta)}
              {visibles.length < filas.length ? ` (de ${filas.length} sin filtros)` : ''}
              {visibles.length > MAX ? `; se muestran las ${MAX} más recientes: afina los filtros` : ''}
            </p>
            {visibles.length === 0 ? <p>{filas.length === 0 ? 'No hay recepciones en esas fechas que puedas ver.' : 'Ninguna recepción cumple los filtros.'}</p> : (
              <table className="lista">
                <thead>
                  <tr><th>Recibido</th><th>Equipo</th><th>Cómo llegó</th><th>Trabajo</th><th>Plan · cliente · centro</th><th>Anotó</th></tr>
                </thead>
                <tbody>
                  {visibles.slice(0, MAX).map((r) => {
                    const t = r.trabajo
                    return (
                      <tr key={r.id} aria-label={`Recepción ${r.id}`}>
                        <td data-etiqueta="Recibido">
                          <span className="valor">{fechaCorta(diaEnEspana(r.ocurrido_en))}<span className="suave pequeno"><br />{horaEnEspana(r.ocurrido_en)}</span></span>
                        </td>
                        <td data-etiqueta="Equipo">
                          <span className="valor">{r.equipo ? [r.equipo.modelo, r.equipo.numero_serie && `nº ${r.equipo.numero_serie}`].filter(Boolean).join(' · ') || 'Equipo identificado'
                            : plural(r.cantidad, 'equipo sin identificar', 'equipos sin identificar')}</span>
                        </td>
                        <td data-etiqueta="Cómo llegó">
                          <span className="valor">
                            {r.origen ? <Insignia tono={r.origen === 'MENSAJERIA_CLIENTE' || r.origen === 'RECOGIDA_AGENCIA' ? 'info' : 'neutra'}>{TEXTO_ORIGEN[r.origen]}</Insignia>
                              : <span className="suave">Sin anotar</span>}
                            {r.notas && <span className="suave pequeno"><br />{r.notas}</span>}
                          </span>
                        </td>
                        <td data-etiqueta="Trabajo">
                          <span className="valor">
                            {conFicha && Number.isFinite(r.trabajo_id) && r.trabajo_id > 0
                              ? <Link to={`/trabajos/${r.trabajo_id}`}>{nombreTipo(t?.tipo, tipos)} {r.trabajo_id}</Link>
                              : <>{nombreTipo(t?.tipo, tipos)} {r.trabajo_id}</>}
                          </span>
                        </td>
                        <td data-etiqueta="Plan · cliente · centro">
                          <span className="valor">
                            {t && (!t.plan_id ? <span className="suave">{TEXTO_SIN_PLAN}</span> : conFicha ? <Link to={`/planes/${t.plan_id}`}>{t.plan_id}</Link> : t.plan_id)}
                            {t && (t.cliente || t.centro) && <span className="suave pequeno"><br />{[t.cliente, t.centro].filter(Boolean).join(' · ')}</span>}
                          </span>
                        </td>
                        <td data-etiqueta="Anotó"><span className="valor">{r.autor_nombre ?? (r.autor ? 'Usuario sin nombre' : '—')}</span></td>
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
