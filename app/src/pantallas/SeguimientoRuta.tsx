// Seguimiento de las rutas de hoy, en PC y solo para Administración (solo lectura). [C-PC]
// Sin ubicación del técnico: la posición se deduce de lo registrado. Pantalla aislada: no toca Ruta del día.
import { useCallback, useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useSesion } from '../lib/sesion'
import { puedeVerSeguimiento } from '../lib/seguimientoAcceso'
import { usePc } from '../lib/pantalla'
import { hoyEnEspana } from '../lib/fechas'
import { Link } from 'react-router-dom'
import { cargarSeguimiento, horaEspana, textoConfirmacion, textoEstadoVisita, visitasDeAccion, type AccionFiltro, type SeguimientoLeido } from '../lib/seguimientoRuta'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { CabeceraPantalla } from '../componentes/ui/CabeceraPantalla'
import { TarjetaSeguimiento } from '../componentes/seguimiento/TarjetaSeguimiento'

/** Quién lo ve lo decide `lib/seguimientoAcceso.ts` (Administración y Oficina desde el 15/12). */
export function SoloAdministracion({ children }: { children: React.ReactNode }) {
  const { estado } = useSesion()
  if (estado.tipo === 'dentro' && puedeVerSeguimiento(estado.perfil.rol)) return <>{children}</>
  return <section><h1>Solo para Administración y Oficina</h1><p>Esta pantalla es de Administración y de la Oficina.</p></section>
}

/** Solo en PC (≥ 1024 px): en el móvil no se enseña ni se lee nada. */
export function SoloPc({ children }: { children: React.ReactNode }) {
  const pc = usePc()
  if (pc) return <>{children}</>
  return <section><h1>Solo en PC</h1><p>El seguimiento de rutas se ve desde un ordenador.</p></section>
}

const TITULO_ACCION: Record<AccionFiltro, { titulo: string; vacio: string; registrar: string; ruta: string }> = {
  ENTREGA: { titulo: 'Entregas de hoy', vacio: 'No hay entregas previstas para hoy.', registrar: 'Registrar entrega', ruta: 'entrega' },
  RECOGIDA: { titulo: 'Recogidas de hoy', vacio: 'No hay recogidas previstas para hoy.', registrar: 'Registrar recogida', ruta: 'recogida' },
}

/** Solo las visitas de hoy de una acción (desde el Panel: «Entregas previstas»), con su cita, si está hecha y quién la lleva. */
function ListaPorAccion({ datos, accion }: { datos: SeguimientoLeido; accion: AccionFiltro }) {
  const t = TITULO_ACCION[accion]
  const visitas = visitasDeAccion(datos.grupos, accion)
  if (visitas.length === 0) return <p>{t.vacio}</p>
  const hechas = visitas.filter((v) => v.hecha).length
  return (
    <>
      <p className="suave seg-filtro-resumen">{visitas.length} {visitas.length === 1 ? 'prevista' : 'previstas'} · {hechas} {hechas === 1 ? 'hecha' : 'hechas'} ·{' '}
        {visitas.filter((v) => v.confirmacion === 'CONFIRMADA').length} con cita confirmada</p>
      <table className="lista seg-filtro-tabla">
        <thead><tr><th>Cita</th><th>Centro</th><th>Trabajo</th><th>Técnico</th><th>Confirmación</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          {visitas.map((v) => (
            <tr key={v.id} className={v.hecha ? 'seg-filtro-hecha' : undefined}>
              <td className="mono">{v.cita ?? 'Sin hora'}</td>
              <td>{v.etiqueta}<span className="suave"> · <Link className="mono" to={`/planes/${v.planId}`}>{v.planId}</Link></span></td>
              <td>{v.trabajoId != null ? <Link className="mono" to={`/trabajos/${v.trabajoId}`}>{codigoTrabajo(v.trabajoId)}</Link> : <span className="suave">Sin trabajo</span>}</td>
              <td>{v.tecnicoId ? (datos.tecnicos[v.tecnicoId] ?? 'Técnico') : 'Sin técnico'}</td>
              <td>{textoConfirmacion(v.confirmacion)}</td>
              <td><strong>{textoEstadoVisita(v)}</strong>{v.registradaEn && <span className="suave"> · {horaEspana(v.registradaEn)}</span>}
                {v.aplazadaAntes != null && <span className="suave"> · vuelta a citar</span>}</td>
              <td>{!v.hecha && v.trabajoId != null && <Link to={`/trabajos/${v.trabajoId}/${t.ruta}?parada=${v.id}`}>{t.registrar}</Link>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

export function SeguimientoRuta({ cliente, enPestana = false, accion = null }: { cliente: SupabaseClient; enPestana?: boolean
  /** Desde el Panel: solo las visitas de hoy de esa acción (`?accion=ENTREGA`). */
  accion?: AccionFiltro | null }) {
  const [datos, setDatos] = useState<SeguimientoLeido | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const hoy = hoyEnEspana()

  const leer = useCallback(() => {
    let vivo = true
    setCargando(true); setError(null)
    cargarSeguimiento(cliente, hoy)
      .then((d) => vivo && setDatos(d))
      .catch((e: Error) => vivo && setError(e.message))
      .finally(() => vivo && setCargando(false))
    return () => { vivo = false }
  }, [cliente, hoy])
  useEffect(() => leer(), [leer])
  const actualizar = <button type="button" className="secundario" onClick={() => leer()} disabled={cargando}>{cargando ? 'Actualizando…' : 'Actualizar'}</button>

  return (
    <section>
      {!enPestana && !accion ? (
        <CabeceraPantalla etiqueta="Rutas" titulo="Seguimiento de hoy" acciones={actualizar}
          sub="Qué ha registrado cada técnico hoy. No muestra su ubicación: la posición se deduce de lo registrado." />
      ) : <div className="titulo-con-accion">
        {accion ? <h2 className="seg-titulo-pestana">{TITULO_ACCION[accion].titulo}</h2>
          : <h2 className="seg-titulo-pestana">Seguimiento de hoy</h2>}
        {actualizar}
      </div>}
      {accion && <p className="seg-filtro-quitar"><Link to="/ruta?vista=seguimiento">Ver todo el seguimiento de hoy</Link></p>}
      <p className="seg-aviso seg-aviso-general">Sin ubicación exacta del técnico: la posición se deduce de lo que registra en su ruta
        (recogidas, entregas, aplazamientos). Si el móvil no tiene cobertura, lo anotado llega más tarde.</p>
      {error && <p className="error" role="alert">No se ha podido leer el seguimiento: {error}</p>}
      {!datos && !error && <p className="suave">Cargando…</p>}
      {datos && accion && (
        <>
          <ListaPorAccion datos={datos} accion={accion} />
          <p className="suave">Leído a las {horaEspana(datos.leidoEn)}. Solo lectura: nada de esta pantalla cambia datos.</p>
        </>
      )}
      {datos && !accion && datos.grupos.length === 0 && <p>No hay salidas para hoy.</p>}
      {datos && !accion && datos.grupos.length > 0 && (
        <>
          <div className="seg-rejilla">
            {datos.grupos.map((g) => (
              <TarjetaSeguimiento key={g.clave} g={g} tecnico={g.tecnicoId ? (datos.tecnicos[g.tecnicoId] ?? 'Técnico') : 'Sin técnico'} />
            ))}
          </div>
          <p className="suave">Leído a las {horaEspana(datos.leidoEn)}. Solo lectura: nada de esta pantalla cambia datos.</p>
        </>
      )}
    </section>
  )
}
