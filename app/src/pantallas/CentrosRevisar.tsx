// Oficina: centros a revisar (#40). Solo lectura; corregir direcciones vendrá después.
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { FichaV2, FilaFicha } from '../componentes/ficha/PiezasFicha'
import { CabeceraRevisar, Recorte, TarjetaFiltro } from '../componentes/revisar/PiezasRevisar'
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

  // El filtro va en la dirección; lo cambian por igual las tarjetas y el desplegable.
  const filtrar = (m: string) => setParams(m ? { motivo: m } : {}, { replace: true })

  return (
    <FichaV2>
      <CabeceraRevisar etiqueta="Direcciones y zonas" titulo="Centros a revisar"
        sub="Centros activos con la dirección o la zona por revisar. Solo consulta."
        accion={<button className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={carga.tipo === 'cargando'}>Actualizar</button>}>
        {filas.length > 0 && (
          <div className="rv-motivos" role="group" aria-label="Filtrar por motivo">
            <TarjetaFiltro texto="Todos" cuantos={filas.length} activa={!motivo} alPulsar={() => filtrar('')} />
            {motivos.map((m) => (
              <TarjetaFiltro key={m} texto={textoMotivo(m)} cuantos={filtrarPorMotivo(filas, m).length}
                activa={m === motivo} alPulsar={() => filtrar(m === motivo ? '' : m)} />
            ))}
          </div>
        )}
      </CabeceraRevisar>

      {carga.tipo === 'error' && <FilaFicha tono="error" rol="alert">No se ha podido leer la lista: {carga.mensaje}</FilaFicha>}
      <div className="fv-tarjeta rv-lista">
        <div className="rv-lista-cab">
          <p className="rv-cuantos" aria-live="polite">
            {carga.tipo === 'cargando' && 'Cargando…'}
            {carga.tipo === 'lista' && (visibles.length === filas.length ? `${filas.length} centros` : `${visibles.length} de ${filas.length} centros`)}
          </p>
          <form className="rv-filtro" role="search" onSubmit={(e) => e.preventDefault()}>
            <label>Motivo
              <select value={motivo} onChange={(e) => filtrar(e.target.value)}>
                <option value="">Todos</option>
                {motivos.map((m) => <option key={m} value={m}>{textoMotivo(m)}</option>)}
              </select>
            </label>
          </form>
        </div>
        {carga.tipo === 'lista' && (visibles.length === 0
          ? <p>{filas.length === 0 ? 'No hay centros por revisar.' : 'Ningún centro tiene ese motivo.'}</p>
          : <TablaCentros centros={visibles} />)}
      </div>
    </FichaV2>
  )
}

// En pantallas estrechas la tabla se recoloca con CSS; los `role` explícitos hacen que el lector de pantalla la siga viendo como tabla.
function TablaCentros({ centros }: { centros: CentroRevisar[] }) {
  return (
    <table className="rv-tabla" role="table">
      <thead role="rowgroup">
        <tr className="rv-tabla-cab" role="row">
          <th role="columnheader" className="rv-c-cliente">Cliente y centro</th><th role="columnheader">Dirección, CP y población</th>
          <th role="columnheader" className="rv-c-estado">Estado de la dirección</th><th role="columnheader" className="rv-c-zona">Zona</th>
          <th role="columnheader" className="rv-c-motivos">Motivos</th><th role="columnheader" className="rv-c-planes">Planes</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {centros.map((c) => (
          <tr role="row" key={c.centro_id}>
            <td role="cell">
              <Recorte clase="rv-cliente" texto={c.cliente} />{' '}
              <Recorte clase="rv-gris" texto={c.centro || `Centro ${c.numero}`} />
            </td>
            <td role="cell" data-etiqueta="Dirección">
              <span>
                <Recorte texto={c.direccion || '—'} />{' '}
                <Recorte clase="rv-gris" texto={`${c.codigo_postal || '—'} · ${c.poblacion || '—'}`} />
              </span>
            </td>
            <td role="cell" data-etiqueta="Estado"><span>{TEXTO_ESTADO_DIRECCION[c.estado_direccion] ?? c.estado_direccion}</span></td>
            <td role="cell" data-etiqueta="Zona">
              <span>
                {c.zona_codigo ? <span className="rv-linea rv-codigo">{c.zona_codigo}</span> : <span className="rv-linea rv-gris">Sin zona</span>}{' '}
                {c.zona_estado && <span className="rv-linea rv-gris">{TEXTO_ESTADO_ZONA[c.zona_estado] ?? c.zona_estado}</span>}
              </span>
            </td>
            <td role="cell" data-etiqueta="Motivos">
              <span className="rv-insignias">
                {(c.motivos ?? []).map((m) => <Insignia key={m} tono={TONO_MOTIVO[m] ?? 'neutra'}>{textoMotivo(m)}</Insignia>)}
              </span>
            </td>
            <td role="cell" data-etiqueta="Planes">
              <span className="rv-planes">
                {(c.planes ?? []).length === 0 ? <span className="rv-gris">—</span>
                  : (c.planes ?? []).map((p) => <Link key={p} to={`/planes/${p}`}>{p}</Link>)}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
