import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  SIN_PRIORIDAD, SIN_ZONA, cargarVencimientos, claseEstado, fechaCorta, filtrar, opciones, ordenar,
  type Fila, type Filtros,
} from '../lib/vencimientos'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Cifras } from '../componentes/ui/Piezas'
import { BotonPrepararPedidos } from './Pedidos'
import { CasillaTodo, conMayus, sinSeleccionarTexto, useSeleccionConRango } from '../componentes/ui/Casillas'

type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'lista'; filas: Fila[] }

export function Vencimientos({ cliente }: { cliente: SupabaseClient }) {
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' })
  const [intento, setIntento] = useState(0)
  // Planes elegidos para preparar sus pedidos (#118); se mantienen al cambiar los filtros.
  const [elegidos, setElegidos] = useState<ReadonlySet<string>>(new Set())
  // Los filtros van en la dirección (?estado=…&prioridad=…): se pueden guardar y compartir.
  const [params, setParams] = useSearchParams()
  const filtros: Filtros = {
    estado: params.get('estado') ?? '',
    prioridad: params.get('prioridad') ?? '',
    zona: params.get('zona') ?? '',
    texto: params.get('buscar') ?? '',
  }
  const poner = (clave: string, valor: string) => {
    const p = new URLSearchParams(params)
    if (valor) p.set(clave, valor)
    else p.delete(clave)
    setParams(p, { replace: true })
  }

  useEffect(() => {
    let vivo = true
    setCarga({ tipo: 'cargando' })
    cargarVencimientos(cliente)
      .then((filas) => vivo && setCarga({ tipo: 'lista', filas }))
      .catch((e: Error) => vivo && setCarga({ tipo: 'error', mensaje: e.message }))
    return () => { vivo = false }
  }, [cliente, intento])

  const filas = carga.tipo === 'lista' ? carga.filas : []
  const op = useMemo(() => opciones(filas), [filas])
  const visibles = useMemo(
    () => ordenar(filtrar(filas, filtros)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filas, filtros.estado, filtros.prioridad, filtros.zona, filtros.texto],
  )
  const hayFiltros = Object.values(filtros).some(Boolean)
  // Mayús + clic marca o desmarca el rango; la cabecera marca todo lo visible (con los filtros puestos).
  const idsVisibles = useMemo(() => visibles.map((x) => x.plan_id), [visibles])
  const seleccion = useSeleccionConRango(idsVisibles, elegidos, setElegidos)
  // Resumen de todos los planes que se ven (sin filtros): lo urgente de un vistazo.
  const resumen = useMemo(() => [
    { valor: filas.filter((x) => x.estado === 'VENCIDO').length, texto: 'Vencidos' },
    { valor: filas.filter((x) => x.dias != null && x.dias >= 0 && x.dias <= 7).length, texto: 'Vencen en 7 días' },
    { valor: filas.filter((x) => x.prioridad === 'P1').length, texto: 'Prioridad P1' },
    { valor: filas.filter((x) => x.reclama).length, texto: 'Reclaman' },
  ], [filas])

  return (
    <section className="vencimientos">
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Planes de mantenimiento" titulo="Vencimientos" />
        <button className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={carga.tipo === 'cargando'}>
          Actualizar
        </button>
      </div>

      {carga.tipo === 'lista' && filas.length > 0 && <Cifras etiqueta="Resumen de vencimientos" datos={resumen} />}
      <BotonPrepararPedidos planes={[...elegidos]} alLimpiar={() => setElegidos(new Set())} />

      <form className="filtros" role="search" onSubmit={(e) => e.preventDefault()}>
        <label>Estado
          <select value={filtros.estado} onChange={(e) => poner('estado', e.target.value)}>
            <option value="">Todos</option>
            {op.estados.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
        <label>Prioridad
          <select value={filtros.prioridad} onChange={(e) => poner('prioridad', e.target.value)}>
            <option value="">Todas</option>
            {op.prioridades.map((x) => <option key={x} value={x}>{x}</option>)}
            {op.hayPrioridadVacia && <option value={SIN_PRIORIDAD}>Sin prioridad</option>}
          </select>
        </label>
        <label>Zona
          <select value={filtros.zona} onChange={(e) => poner('zona', e.target.value)}>
            <option value="">Todas</option>
            {/* Agrupado: la provincia entera (nivel 1) y, debajo, cada zona de nivel 2 (#110). */}
            {op.provincias.map((p) => (
              <optgroup key={p.codigo} label={`${p.codigo}${p.nombre ? ` · ${p.nombre}` : ''}`}>
                <option value={p.codigo}>{p.codigo} · {p.nombre || 'Provincia'} (todas sus zonas)</option>
                {p.zonas.map((z) => <option key={z.codigo} value={z.codigo}>{z.codigo}{z.nombre ? ` · ${z.nombre}` : ''}</option>)}
              </optgroup>
            ))}
            {op.hayZonaVacia && <option value={SIN_ZONA}>Sin zona</option>}
          </select>
        </label>
        <label className="buscar">Buscar
          <input type="search" placeholder="Plan, cliente, centro o población" value={filtros.texto}
                 onChange={(e) => poner('buscar', e.target.value)} />
        </label>
        {hayFiltros && (
          <button type="button" className="secundario" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
            Quitar filtros
          </button>
        )}
      </form>

      {carga.tipo === 'cargando' && <p className="suave">Cargando…</p>}
      {carga.tipo === 'error' && (
        <p className="error" role="alert">No se han podido leer los vencimientos: {carga.mensaje}</p>
      )}
      {carga.tipo === 'lista' && (
        <>
          <p className="suave" aria-live="polite">
            {visibles.length === filas.length ? `${filas.length} planes` : `${visibles.length} de ${filas.length} planes`}
          </p>
          {visibles.length === 0 ? (
            <p>{filas.length === 0 ? 'No hay planes que puedas ver.' : 'Ningún plan cumple los filtros.'}</p>
          ) : (
            <table className="lista">
              <thead>
                <tr>
                  <th className="elegir"><CasillaTodo todas={seleccion.todas} algunas={seleccion.algunas} alCambiar={seleccion.marcarVisibles} /></th><th>Prioridad</th><th>Estado</th><th>Plan</th><th>Cliente · centro</th>
                  <th>Población</th><th>Zona</th><th>Vence</th><th className="num">Días</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((x) => (
                  <tr key={x.plan_id} className={elegidos.has(x.plan_id) ? 'elegida' : undefined}>
                    <td className="elegir">
                      <input type="checkbox" aria-label={`Elegir ${x.plan_id}`} checked={elegidos.has(x.plan_id)}
                        title="Mayús + clic: marca o desmarca desde la última pulsada" onMouseDown={sinSeleccionarTexto}
                        onChange={(e) => seleccion.pulsar(x.plan_id, e.target.checked, conMayus(e))} />
                    </td>
                    <td data-etiqueta="Prioridad">
                      <span className="valor">
                        {x.prioridad ? <span className={`prioridad p${x.prioridad.slice(1)}`}>{x.prioridad}</span> : <span className="suave">—</span>}
                        {x.reclama && <span className="reclama" title="El cliente reclama">Reclama</span>}
                      </span>
                    </td>
                    <td data-etiqueta="Estado"><span className="valor"><span className={`estado ${claseEstado(x.estado)}`}>{x.estado}</span></span></td>
                    <td data-etiqueta="Plan" className="mono"><span className="valor"><Link to={`/planes/${x.plan_id}`}>{x.plan_id}</Link></span></td>
                    <td data-etiqueta="Cliente · centro"><span className="valor">{x.cliente}{x.centro ? <span className="suave"> · {x.centro}</span> : null}</span></td>
                    <td data-etiqueta="Población"><span className="valor">{x.poblacion || '—'}</span></td>
                    <td data-etiqueta="Zona"><span className="valor">{x.zona || '—'}</span></td>
                    <td data-etiqueta="Vence"><span className="valor">{fechaCorta(x.vencimiento)}</span></td>
                    <td data-etiqueta="Días" className="num"><span className="valor">{x.dias ?? '—'}</span></td>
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
