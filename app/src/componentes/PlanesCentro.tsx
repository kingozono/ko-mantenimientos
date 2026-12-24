// Ficha del centro (22/12, administración): los planes del centro con el número en negrita y, debajo, una línea
// compacta de etiquetas: Tipo de SAT, vencimiento (estado y prioridad de v_vencimientos), equipos, periodicidad,
// dónde se hace, situación si no es ACTIVO, trabajo abierto y último mantenimiento. Repositorio público: sin datos.
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Insignia } from './ui/Piezas'
import type { Fila } from '../lib/datosMaestros'
import { textoTipoServicio, useTiposServicio } from '../lib/tiposServicio'
import { claseEstado, fechaCorta } from '../lib/vencimientos'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { leerDetallePlanes, textoDias, textoEquiposPlan, type DetallePlanes } from '../lib/planesCentro'

const DONDE: Record<string, string> = { TALLER: 'En taller', CENTRO: 'En el centro' }

export function PlanesCentro({ cliente, filas, alta }: { cliente: SupabaseClient; filas: Fila[]; alta: string | null }) {
  const [detalle, setDetalle] = useState<DetallePlanes | null>(null)
  const tipos = useTiposServicio(cliente)
  const ids = filas.map((f) => String(f.id))
  const claveIds = ids.join('|')
  useEffect(() => {
    let vivo = true
    setDetalle(null)
    leerDetallePlanes(cliente, claveIds ? claveIds.split('|') : [])
      .then((d) => { if (vivo) setDetalle(d) })
      .catch(() => { if (vivo) setDetalle({ venc: null, equipos: null, trabajos: null }) })
    return () => { vivo = false }
  }, [cliente, claveIds])

  return (
    <div className="bloque">
      <h2>Planes</h2>
      {filas.length === 0 ? <p className="suave">Ninguno.</p> : (
        <ul className="lista-datos planes-centro" aria-label="Planes del centro">
          {filas.map((f) => <PlanCentro key={String(f.id)} fila={f} detalle={detalle} tipoSat={textoTipoServicio(tipos, f.modalidad_sat)} />)}
        </ul>
      )}
      {alta && <Link className="boton secundario" to={alta}>Nuevo plan</Link>}
    </div>
  )
}

function Dato({ titulo, children }: { titulo: string; children: ReactNode }) {
  return <span className="plan-dato"><span className="suave">{titulo}</span> {children}</span>
}

function PlanCentro({ fila: f, detalle, tipoSat }: { fila: Fila; detalle: DetallePlanes | null; tipoSat: string }) {
  const id = String(f.id)
  const v = detalle?.venc?.get(id)
  const trabajos = detalle?.trabajos?.get(id) ?? []
  const equipos = textoEquiposPlan(f.nivel_detalle, f.cantidad_prevista,
    detalle?.equipos ? detalle.equipos.get(id) ?? 0 : null)
  const periodicidad = v?.periodicidad_aplicada ?? (f.periodicidad_meses == null ? null : Number(f.periodicidad_meses))
  const situacion = f.situacion == null ? '' : String(f.situacion)
  const dias = textoDias(v?.dias)
  return (
    <li>
      <div className="plan-centro">
        <div className="plan-centro-cabeza">
          <Link className="plan-centro-num" to={`/datos/planes/${encodeURIComponent(id)}`}>{id}</Link>
          <Insignia tono={f.modalidad_sat ? 'info' : 'neutra'}>{tipoSat}</Insignia>
          {f.activo === false && <Insignia tono="neutra">De baja</Insignia>}
          {situacion && situacion !== 'ACTIVO' && <Insignia tono="aviso">{situacion}</Insignia>}
        </div>
        <div className="plan-centro-linea suave pequeno">
          {detalle === null ? <span>Cargando datos del plan…</span> : (
            <>
              {v ? (
                <Dato titulo="Vence">
                  <span className="mono">{fechaCorta(v.vencimiento)}</span>{dias && <> ({dias})</>}{' '}
                  <span className={`estado ${claseEstado(v.estado)}`}>{v.estado}</span>
                  {v.prioridad && <> <span className={`prioridad p${v.prioridad.slice(1)}`}>{v.prioridad}</span></>}
                </Dato>
              ) : detalle.venc && <Dato titulo="Vence">—</Dato>}
              {equipos && <Dato titulo="Equipos">{equipos}</Dato>}
              {periodicidad != null && <Dato titulo="Cada">{periodicidad} {periodicidad === 1 ? 'mes' : 'meses'}</Dato>}
              {f.donde_se_hace != null && <Dato titulo="Dónde">{DONDE[String(f.donde_se_hace)] ?? String(f.donde_se_hace)}</Dato>}
              {v && <Dato titulo="Último mto.">{v.ultimo_servicio_vigente ? <span className="mono">{fechaCorta(v.ultimo_servicio_vigente)}</span> : 'ninguno'}</Dato>}
              {trabajos.length > 0 && (
                <Dato titulo={trabajos.length === 1 ? 'Trabajo abierto' : 'Trabajos abiertos'}>
                  {trabajos.map((t, i) => (
                    <span key={t.id}>{i > 0 && ', '}<Link to={`/trabajos/${t.id}`}>{codigoTrabajo(t.id)}</Link> ({t.tipo})</span>
                  ))}
                </Dato>
              )}
            </>
          )}
        </div>
      </div>
    </li>
  )
}
