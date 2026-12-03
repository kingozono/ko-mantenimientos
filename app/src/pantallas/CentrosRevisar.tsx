// Oficina: centros a revisar (#40). Solo lectura; corregir direcciones vendrá después.
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { PestanasRevisar } from './EquiposRevisar'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import {
  TEXTO_ESTADO_DIRECCION, TEXTO_ESTADO_ZONA, cargarCentrosRevisar, filtrarPorMotivo, motivosPresentes, textoMotivo,
  type CentroRevisar,
} from '../lib/centrosRevisar'

type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'lista'; filas: CentroRevisar[] }

const TONO_MOTIVO: Record<string, TonoInsignia> = {
  'DIRECCION POR CONFIRMAR': 'aviso', 'DIRECCION REVISAR': 'error', 'SIN DIRECCION': 'error', 'ZONA A REVISAR': 'aviso', 'SIN ZONA': 'neutra',
}

export function CentrosRevisar({ cliente }: { cliente: SupabaseClient }) {
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' })
  const [intento, setIntento] = useState(0)
  const [params, setParams] = useSearchParams()
  const motivo = params.get('motivo') ?? ''

  useEffect(() => {
    let vivo = true
    setCarga({ tipo: 'cargando' })
    cargarCentrosRevisar(cliente)
      .then((filas) => vivo && setCarga({ tipo: 'lista', filas }))
      .catch((e: Error) => vivo && setCarga({ tipo: 'error', mensaje: e.message }))
    return () => { vivo = false }
  }, [cliente, intento])

  const filas = carga.tipo === 'lista' ? carga.filas : []
  const motivos = useMemo(() => motivosPresentes(filas), [filas])
  const visibles = useMemo(() => filtrarPorMotivo(filas, motivo), [filas, motivo])

  return (
    <section className="centros-revisar">
      <PestanasRevisar />
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Direcciones y zonas" titulo="Centros a revisar"
          sub="Centros activos con la dirección o la zona por revisar. Solo consulta." />
        <button className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={carga.tipo === 'cargando'}>Actualizar</button>
      </div>

      <form className="filtros" role="search" onSubmit={(e) => e.preventDefault()}>
        <label>Motivo
          <select value={motivo} onChange={(e) => setParams(e.target.value ? { motivo: e.target.value } : {}, { replace: true })}>
            <option value="">Todos</option>
            {motivos.map((m) => <option key={m} value={m}>{textoMotivo(m)}</option>)}
          </select>
        </label>
      </form>

      {carga.tipo === 'cargando' && <p className="suave">Cargando…</p>}
      {carga.tipo === 'error' && <p className="error" role="alert">No se ha podido leer la lista: {carga.mensaje}</p>}
      {carga.tipo === 'lista' && (
        <>
          <p className="suave" aria-live="polite">
            {visibles.length === filas.length ? `${filas.length} centros` : `${visibles.length} de ${filas.length} centros`}
          </p>
          {visibles.length === 0 ? (
            <p>{filas.length === 0 ? 'No hay centros por revisar.' : 'Ningún centro tiene ese motivo.'}</p>
          ) : (
            <table className="lista">
              <thead>
                <tr>
                  <th>Cliente</th><th>Centro</th><th>Dirección</th><th>CP</th><th>Población</th>
                  <th>Estado de la dirección</th><th>Zona</th><th>Motivos</th><th>Planes</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((c) => (
                  <tr key={c.centro_id}>
                    <td data-etiqueta="Cliente"><span className="valor">{c.cliente}</span></td>
                    <td data-etiqueta="Centro"><span className="valor">{c.centro || <span className="suave">Centro {c.numero}</span>}</span></td>
                    <td data-etiqueta="Dirección"><span className="valor">{c.direccion || '—'}</span></td>
                    <td data-etiqueta="CP" className="mono"><span className="valor">{c.codigo_postal || '—'}</span></td>
                    <td data-etiqueta="Población"><span className="valor">{c.poblacion || '—'}</span></td>
                    <td data-etiqueta="Estado de la dirección">
                      <span className="valor">{TEXTO_ESTADO_DIRECCION[c.estado_direccion] ?? c.estado_direccion}</span>
                    </td>
                    <td data-etiqueta="Zona">
                      <span className="valor">
                        {c.zona_codigo ? <span className="mono">{c.zona_codigo}</span> : <span className="suave">Sin zona</span>}
                        {c.zona_estado && <span className="suave"> · {TEXTO_ESTADO_ZONA[c.zona_estado] ?? c.zona_estado}</span>}
                      </span>
                    </td>
                    <td data-etiqueta="Motivos">
                      <span className="valor motivos">
                        {(c.motivos ?? []).map((m) => <Insignia key={m} tono={TONO_MOTIVO[m] ?? 'neutra'}>{textoMotivo(m)}</Insignia>)}
                      </span>
                    </td>
                    <td data-etiqueta="Planes">
                      <span className="valor planes">
                        {(c.planes ?? []).length === 0 ? <span className="suave">—</span>
                          : (c.planes ?? []).map((p) => <Link key={p} className="mono" to={`/planes/${p}`}>{p}</Link>)}
                      </span>
                    </td>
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
