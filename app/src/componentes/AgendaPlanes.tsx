// Agenda Planes (#337): tarjetas por mes o por trimestre con sus indicadores y, al pulsar una, la lista de planes
// del periodo. Solo lectura. Usa las filas que ya muestra la pantalla con sus filtros, así los indicadores y la lista
// coinciden. Repositorio público: sin datos.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Fila } from '../lib/vencimientos'
import { fechaCorta } from '../lib/vencimientos'
import {
  NOMBRES_MES, TEXTO_TIPO, construirAgenda, indicadores, leerDatosAgenda, textoImporte, visitasTrimestre,
  type DatosPlanAgenda, type FilaAgenda, type Visita,
} from '../lib/agendaPlanes'

type Props = {
  cliente: SupabaseClient
  filas: Fila[]
  anio: number
  hoy: string
  vista: 'meses' | 'trimestres'
  periodo: number | null
  alElegir: (p: number | null) => void
}

export function AgendaPlanes({ cliente, filas, anio, hoy, vista, periodo, alElegir }: Props) {
  const [datos, setDatos] = useState<Map<string, DatosPlanAgenda> | { error: string } | null>(null)
  useEffect(() => {
    let vivo = true
    leerDatosAgenda(cliente).then((d) => { if (vivo) setDatos(d) }).catch((e: Error) => { if (vivo) setDatos({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente])

  const agenda = useMemo(() => {
    if (!(datos instanceof Map)) return null
    const conDatos: FilaAgenda[] = filas.map((f) => ({ ...f, ...(datos.get(f.plan_id) ?? { fecha_programada: null, cantidad_prevista: null }) }))
    return construirAgenda(conDatos, anio, hoy)
  }, [datos, filas, anio, hoy])

  if (datos === null) return <p className="suave">Preparando la agenda…</p>
  if (!(datos instanceof Map)) return <p className="error" role="alert">No se ha podido preparar la agenda: {datos.error}</p>
  if (!agenda) return null

  const periodos = vista === 'meses'
    ? NOMBRES_MES.map((n, i) => ({ nombre: `${n} ${anio}`, corto: n, visitas: agenda.meses[i] }))
    : [0, 1, 2, 3].map((t) => ({ nombre: `T${t + 1} ${anio}`, corto: `T${t + 1}`, visitas: visitasTrimestre(agenda, t) }))
  const elegido = periodo != null && periodo < periodos.length ? periodos[periodo] : null

  return (
    <div className="agenda-planes">
      <p className="suave pequeno">
        Previsión del trabajo recurrente (no es la agenda del técnico). Fecha: la programada o, si no hay, el vencimiento oficial;
        las siguientes visitas del año solo se proyectan si la periodicidad es conocida. <strong>Importe:</strong> sin IVA y no facturado;
        hoy no hay una tarifa fiable por servicio, por eso sale «Sin estimación» en vez de un precio inventado.
      </p>
      {(agenda.atrasados.length > 0 || agenda.sinFecha.length > 0) && (
        <p className="aviso-linea" role="note">
          {agenda.atrasados.length > 0 && <>{agenda.atrasados.length} {agenda.atrasados.length === 1 ? 'plan vencido o con la fecha programada pasada' : 'planes vencidos o con la fecha programada pasada'} (no se pasan a un mes futuro: están en «Lista»). </>}
          {agenda.sinFecha.length > 0 && <>{agenda.sinFecha.length} sin fecha.</>}
        </p>
      )}
      <ul className={`agenda-tarjetas ${vista}`} aria-label={vista === 'meses' ? `Meses de ${anio}` : `Trimestres de ${anio}`}>
        {periodos.map((p, i) => {
          const ind = indicadores(p.visitas)
          return (
            <li key={p.nombre}>
              <button type="button" className={`agenda-tarjeta${periodo === i ? ' elegida' : ''}`} aria-expanded={periodo === i}
                aria-controls="agenda-desglose" onClick={() => alElegir(periodo === i ? null : i)}>
                <span className="agenda-periodo">{p.corto}</span>
                {ind.visitas === 0 ? <span className="suave">Sin planes previstos</span> : (
                  <dl>
                    <div><dt>Centros</dt><dd>{ind.centros}</dd></div>
                    <div><dt>Equipos</dt><dd>{ind.equipos}{ind.equiposParcial ? ' (parcial)' : ''}</dd></div>
                    <div><dt>Zonas</dt><dd>{ind.zonas}{ind.centrosSinZona > 0 ? ` · ${ind.centrosSinZona} sin zona` : ''}</dd></div>
                    <div className="importe"><dt>Importe previsto</dt><dd>{textoImporte(ind)}</dd></div>
                  </dl>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      {elegido && <Desglose nombre={elegido.nombre} visitas={elegido.visitas} alCerrar={() => alElegir(null)} />}
    </div>
  )
}

function Desglose({ nombre, visitas, alCerrar }: { nombre: string; visitas: Visita[]; alCerrar: () => void }) {
  const ind = indicadores(visitas)
  // En el móvil el desglose queda debajo de las 12 tarjetas: al abrirlo, se lleva a la vista.
  const ref = useRef<HTMLElement>(null)
  useEffect(() => { if (typeof ref.current?.scrollIntoView === 'function') ref.current.scrollIntoView({ block: 'nearest' }) }, [nombre])
  return (
    <section ref={ref} id="agenda-desglose" className="bloque agenda-desglose" aria-label={`Planes de ${nombre}`}>
      <div className="titulo-con-accion">
        <h2>Planes de {nombre}</h2>
        <button type="button" className="secundario" onClick={alCerrar}>Cerrar</button>
      </div>
      {visitas.length === 0 ? <p>Sin planes previstos.</p> : (
        <>
          <p className="suave pequeno">
            {visitas.length} {visitas.length === 1 ? 'visita' : 'visitas'} · {ind.centros} {ind.centros === 1 ? 'centro' : 'centros'} ·
            equipos {ind.equipos}{ind.equiposParcial ? ' (previsión parcial: hay planes sin unidades)' : ''} · importe: {textoImporte(ind)}
          </p>
          <table className="lista">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Plan</th><th>Cliente · centro</th><th>Zona</th><th className="num">Equipos</th><th>Importe</th></tr></thead>
            <tbody>
              {visitas.map((v) => (
                <tr key={`${v.plan_id}-${v.fecha}`}>
                  <td data-etiqueta="Fecha"><span className="valor">{fechaCorta(v.fecha)}</span></td>
                  <td data-etiqueta="Tipo"><span className="valor">{TEXTO_TIPO[v.tipo]}</span></td>
                  <td data-etiqueta="Plan" className="mono"><span className="valor"><Link to={`/planes/${v.plan_id}`}>{v.plan_id}</Link></span></td>
                  <td data-etiqueta="Cliente · centro"><span className="valor">{v.cliente}{v.centro ? <span className="suave"> · {v.centro}</span> : null}</span></td>
                  <td data-etiqueta="Zona"><span className="valor">{v.zona || 'Sin zona'}</span></td>
                  <td data-etiqueta="Equipos" className="num"><span className="valor">{v.equipos ?? '—'}</span></td>
                  <td data-etiqueta="Importe"><span className="valor suave">{v.importe == null ? 'Sin importe' : v.importe}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  )
}
