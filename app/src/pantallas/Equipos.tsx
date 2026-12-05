// Las tres preguntas (#36): dónde está cada equipo, qué le queda a su trabajo y cuándo vence su plan,
// sin llamar al taller. Solo lee `v_equipos_situacion` (#131). Si el perfil no puede ver el trabajo
// (trabajo_visible = false), solo se dice si el equipo está en el taller o en el cliente, sin enlace.
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import { claseEstado, fechaCorta } from '../lib/vencimientos'
import { leerMovimientos, textosMovimiento, type Movimientos } from '../lib/movimientosEquipos'
import {
  POR_ENTREGAR, filtrarEquipos, leerEquipos, ordenarEquipos, textoDonde, type FilaEquipo, type FiltroEquipos, type Situacion,
} from '../lib/paneles'

const TONO: Record<Situacion, TonoInsignia> = {
  EN_CLIENTE: 'neutra', RECOGIDO: 'info', EN_TALLER: 'info', PARCIAL: 'aviso', TERMINADO: 'ok', ENTREGADO: 'ok',
}
const SITUACIONES: { valor: string; texto: string }[] = [
  { valor: 'RECOGIDO', texto: 'Recogidos' }, { valor: 'EN_TALLER', texto: 'En el taller' }, { valor: 'PARCIAL', texto: 'A medias' },
  { valor: POR_ENTREGAR, texto: 'Por entregar' }, { valor: 'TERMINADO', texto: 'Terminados (taller o centro)' },
  { valor: 'EN_CLIENTE', texto: 'En el cliente' }, { valor: 'ENTREGADO', texto: 'Entregados' },
]
const MAX = 300

const nombreEquipo = (f: FilaEquipo) => (f.equipo_id != null
  ? `${f.modelo ?? 'Equipo'}${f.numero_serie ? ` · nº ${f.numero_serie}` : ''}`
  : `${f.cantidad} ${f.cantidad === 1 ? 'equipo sin identificar' : 'equipos sin identificar'}`)

/** Adónde lleva el trabajo: la oficina, a la ficha del plan; el técnico, a su pantalla según el momento. */
function enlaceTrabajo(f: FilaEquipo, tecnico: boolean): string | null {
  if (!f.trabajo_visible || f.trabajo_id == null) return null
  if (!tecnico) return `/planes/${f.plan_id}`
  if (f.situacion === 'EN_CLIENTE') return `/trabajos/${f.trabajo_id}/recogida`
  // Terminado (en el taller o en el centro) o ya entregado: en la pantalla de entrega se entrega lo que
  // falte y se registra el resultado del trabajo (el taller no muestra estos).
  if (f.situacion === 'TERMINADO' || f.situacion === 'ENTREGADO') return `/trabajos/${f.trabajo_id}/entrega`
  return '/taller'
}

/** Qué le queda al trabajo del equipo (lo calcula la base de datos). */
function queQueda(f: FilaEquipo): string {
  if (!f.trabajo_visible || f.trabajo_id == null) return '—'
  const partes: string[] = []
  if (f.trabajo_pendientes != null && f.alcance_vigente != null) partes.push(f.trabajo_pendientes === 0 ? 'Todo terminado' : `${f.trabajo_pendientes} por terminar`)
  if (f.trabajo_pendientes_entrega) partes.push(`${f.trabajo_pendientes_entrega} por entregar`)
  return partes.join(' · ') || 'Sin cantidad prevista'
}

export function Equipos({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [params, setParams] = useSearchParams()
  const filtro: FiltroEquipos = {
    situacion: params.get('situacion') ?? '', tipo: params.get('tipo') ?? '',
    sinTecnico: params.get('sin_tecnico') === '1', conTrabajo: params.get('con_trabajo') === '1', texto: params.get('buscar') ?? '',
  }
  const poner = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }) }
  const [filas, setFilas] = useState<FilaEquipo[] | { error: string } | null>(null)
  const [intento, setIntento] = useState(0)
  const tecnico = perfil.rol === 'tecnico'
  const [movimientos, setMovimientos] = useState<Movimientos | null>(null)

  useEffect(() => {
    let vivo = true
    setFilas(null)
    leerEquipos(cliente).then((f) => { if (vivo) setFilas(f) }).catch((e: Error) => { if (vivo) setFilas({ error: e.message }) })
    leerMovimientos(cliente).then((m) => { if (vivo) setMovimientos(m) })
    return () => { vivo = false }
  }, [cliente, intento])

  const visibles = useMemo(() => (Array.isArray(filas) ? ordenarEquipos(filtrarEquipos(filas, filtro)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filas, filtro.situacion, filtro.tipo, filtro.sinTecnico, filtro.conTrabajo, filtro.texto])
  const hayFiltros = !!(filtro.situacion || filtro.tipo || filtro.sinTecnico || filtro.conTrabajo || filtro.texto)

  return (
    <section className="equipos-situacion">
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Las tres preguntas" titulo="Equipos"
          sub="Dónde está cada equipo, qué le queda a su trabajo y cuándo vence su plan." />
        <button className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={filas === null}>Actualizar</button>
      </div>
      <form className="filtros" role="search" onSubmit={(e) => e.preventDefault()}>
        <label>Dónde está
          <select value={filtro.situacion} onChange={(e) => poner('situacion', e.target.value)}>
            <option value="">Todos</option>
            {SITUACIONES.map((s) => <option key={s.valor} value={s.valor}>{s.texto}</option>)}
          </select>
        </label>
        <label>Trabajo
          <select value={filtro.tipo} onChange={(e) => poner('tipo', e.target.value)}>
            <option value="">Todos</option>
            <option value="MANTENIMIENTO">Mantenimiento</option>
            <option value="REPARACION">Reparación</option>
          </select>
        </label>
        <label className="buscar">Buscar
          <input type="search" placeholder="Plan, cliente, centro, población, modelo o nº de serie" value={filtro.texto}
            onChange={(e) => poner('buscar', e.target.value)} />
        </label>
        {filtro.sinTecnico && <Insignia tono="marca">Solo trabajos sin técnico</Insignia>}
        {filtro.conTrabajo && <Insignia tono="marca">Solo con trabajo abierto</Insignia>}
        {hayFiltros && <button type="button" className="secundario" onClick={() => setParams(new URLSearchParams(), { replace: true })}>Quitar filtros</button>}
      </form>

      {filas === null ? <p className="suave">Cargando los equipos…</p>
        : !Array.isArray(filas) ? <p className="error" role="alert">No se han podido leer los equipos: {filas.error}</p>
        : (
          <>
            <p className="suave" aria-live="polite">
              {visibles.length === filas.length ? `${filas.length} filas` : `${visibles.length} de ${filas.length} filas`}
              {visibles.length > MAX ? ` (se muestran ${MAX}: afina los filtros)` : ''}
            </p>
            {visibles.length === 0 ? <p>{filas.length === 0 ? 'No hay equipos que puedas ver.' : 'Ningún equipo cumple los filtros.'}</p> : (
              <table className="lista">
                <thead>
                  <tr><th>Equipo</th><th>Dónde está</th><th>Qué queda</th><th>Cuándo vence</th><th>Plan · cliente</th></tr>
                </thead>
                <tbody>
                  {visibles.slice(0, MAX).map((f) => {
                    const enlace = enlaceTrabajo(f, tecnico)
                    return (
                      <tr key={f.equipo_id != null ? `e${f.equipo_id}` : `f${f.fila_id}`}>
                        <td data-etiqueta="Equipo">
                          <span className="valor">{nombreEquipo(f)}</span>
                          {f.equipo_id != null && movimientos && textosMovimiento(f.equipo_id, movimientos).map((t) => (
                            <span key={t} className="suave pequeno movimiento-equipo"><br />{t}</span>
                          ))}
                        </td>
                        <td data-etiqueta="Dónde está">
                          <span className="valor">
                            <Insignia tono={f.trabajo_visible ? TONO[f.situacion] : 'neutra'}>{textoDonde(f)}</Insignia>
                            {f.trabajo_visible && f.dias_en_situacion != null && f.situacion !== 'EN_CLIENTE' &&
                              <span className="suave pequeno"> desde hace {f.dias_en_situacion === 1 ? '1 día' : `${f.dias_en_situacion} días`}</span>}
                            {enlace && <> · <Link to={enlace}>{f.trabajo_tipo === 'REPARACION' ? 'Reparación' : 'Trabajo'} {f.trabajo_id}</Link></>}
                          </span>
                        </td>
                        <td data-etiqueta="Qué queda"><span className="valor">{queQueda(f)}</span></td>
                        <td data-etiqueta="Cuándo vence">
                          <span className="valor">
                            {f.prioridad && <span className={`prioridad p${f.prioridad.slice(1)}`}>{f.prioridad}</span>}
                            {f.estado_plan && <span className={`estado ${claseEstado(f.estado_plan)}`}>{f.estado_plan}</span>}
                            {' '}{f.vencimiento ? fechaCorta(f.vencimiento) : '—'}
                          </span>
                        </td>
                        <td data-etiqueta="Plan · cliente">
                          <span className="valor">
                            {tecnico ? <span className="mono">{f.plan_id}</span> : <Link className="mono" to={`/planes/${f.plan_id}`}>{f.plan_id}</Link>}
                            {' '}{f.cliente}{f.centro ? <span className="suave"> · {f.centro}</span> : null}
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
