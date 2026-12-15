// #315 · Datos › Planes › Editar plan: trabajos del plan, solo lectura, antes del historial. Los mismos datos y
// permisos que la ficha operativa del plan (trabajos del plan y su progreso). No abre, edita ni reasigna nada.
// El enlace a la ficha operativa se abre en otra pestaña para no perder lo que se esté editando.
// Repositorio público: sin datos.
import { nombreTipo, useCatalogoTipos } from '../lib/tiposTrabajo'
import { useCallback, useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

type Trabajo = { id: number; tipo: string; estado: 'ABIERTO' | 'CERRADO' | 'ANULADO'
  donde_se_hace: 'TALLER' | 'CENTRO'; abierto_en: string; cerrado_en: string | null }
type Progreso = { trabajo_id: number; alcance_vigente: number | null; pendientes: number | null; pendientes_entrega: number | null }
type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'ok'; trabajos: Trabajo[]; progreso: Map<number, Progreso> }

const ESTADO = { ABIERTO: 'Abierto', CERRADO: 'Cerrado', ANULADO: 'Anulado' } as const
const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Madrid' }) : '—')

function comoVa(p: Progreso | undefined): string | null {
  if (!p) return null
  const partes: string[] = []
  if (p.alcance_vigente == null) partes.push('sin cantidad prevista')
  else if (p.pendientes != null) partes.push(p.pendientes === 0 ? 'todo terminado' : `${p.pendientes} de ${p.alcance_vigente} por terminar`)
  if (p.pendientes_entrega) partes.push(`${p.pendientes_entrega} por entregar`)
  return partes.join(' · ') || null
}

export function TrabajosDelPlan({ cliente, planId }: { cliente: SupabaseClient; planId: string }) {
  const tipos = useCatalogoTipos(cliente)
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' })
  const leer = useCallback(() => {
    let vivo = true
    setCarga({ tipo: 'cargando' })
    Promise.all([
      cliente.from('trabajos').select('id, tipo, estado, donde_se_hace, abierto_en, cerrado_en').eq('plan_id', planId).order('abierto_en', { ascending: false }),
      cliente.from('v_trabajos_progreso').select('trabajo_id, alcance_vigente, pendientes, pendientes_entrega').eq('plan_id', planId),
    ]).then(([t, p]) => {
      if (!vivo) return
      if (t.error) { setCarga({ tipo: 'error', mensaje: t.error.message }); return }
      // El progreso es un detalle: si no se puede leer, los trabajos salen igual.
      const progreso = new Map(((p.error ? [] : p.data ?? []) as Progreso[]).map((x) => [x.trabajo_id, x]))
      setCarga({ tipo: 'ok', trabajos: (t.data ?? []) as Trabajo[], progreso })
    }).catch((e: Error) => vivo && setCarga({ tipo: 'error', mensaje: e.message }))
    return () => { vivo = false }
  }, [cliente, planId])
  useEffect(() => leer(), [leer])

  const fila = (t: Trabajo, prog?: Progreso) => (
    <li key={t.id}>
      <strong>{nombreTipo(t.tipo, tipos)} {t.id}</strong> · {ESTADO[t.estado] ?? t.estado}
      {t.donde_se_hace === 'CENTRO' && <span className="suave"> · en el centro</span>}
      <div className="suave pequeno">
        Abierto el {fecha(t.abierto_en)}{t.cerrado_en ? ` · cerrado el ${fecha(t.cerrado_en)}` : ''}
        {comoVa(prog) ? ` · ${comoVa(prog)}` : ''}
      </div>
    </li>
  )

  return (
    <section className="bloque trabajos-del-plan" aria-labelledby="titulo-trabajos-plan">
      <h2 id="titulo-trabajos-plan">Trabajos del plan</h2>
      {carga.tipo === 'cargando' && <p className="suave">Cargando…</p>}
      {carga.tipo === 'error' && (
        <p className="error" role="alert">
          No se han podido leer los trabajos: {carga.mensaje}{' '}
          <button type="button" className="secundario" onClick={() => leer()}>Reintentar</button>
        </p>
      )}
      {carga.tipo === 'ok' && (() => {
        const abiertos = carga.trabajos.filter((t) => t.estado === 'ABIERTO')
        const otros = carga.trabajos.filter((t) => t.estado !== 'ABIERTO')
        if (carga.trabajos.length === 0) return <p className="suave">Este plan no tiene trabajos.</p>
        return (
          <>
            {abiertos.length === 0 ? <p>No hay trabajos abiertos.</p>
              : <ul className="lista-trabajos-plan" aria-label="Trabajos abiertos">{abiertos.map((t) => fila(t, carga.progreso.get(t.id)))}</ul>}
            {otros.length > 0 && (
              <details>
                <summary>Ver cerrados o anulados ({otros.length})</summary>
                <ul className="lista-trabajos-plan" aria-label="Trabajos cerrados o anulados">{otros.map((t) => fila(t))}</ul>
              </details>
            )}
          </>
        )
      })()}
      <p className="pequeno">
        <a href={`/planes/${encodeURIComponent(planId)}`} target="_blank" rel="noopener noreferrer">
          Abrir la ficha operativa del plan<span className="solo-lector"> (se abre en otra pestaña; lo que estés editando aquí se conserva)</span>
        </a>{' '}<span className="suave" aria-hidden="true">(otra pestaña)</span>
      </p>
    </section>
  )
}
