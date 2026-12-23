// «Terminados sin entrega asignada» (Panel › Me toca decidir; propuesta aprobada por administración el 22/12/2026). [C-PC]
// Los trabajos con todo terminado y algo por entregar que aún no están en ninguna salida abierta como ENTREGA ni tienen un envío
// previsto. La misma lectura que la cifra del Panel (lib/sinEntrega.ts): el número y la lista coinciden. Esta pantalla no
// escribe nada: cada acción lleva a la pantalla de siempre (Editar salida, Registrar entrega, ficha del trabajo).
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { fechaCorta, TEXTO_SIN_PLAN } from '../lib/vencimientos'
import { leerSalidasElegibles, leerTrabajosSinEntrega, type SalidaElegible, type TrabajoSinEntrega } from '../lib/sinEntrega'

type Lectura<T> = T | { error: string } | null
const esError = <T,>(l: Lectura<T>): l is { error: string } => l !== null && typeof l === 'object' && 'error' in (l as object)

const TEXTO_ESTADO_SALIDA: Record<string, string> = { PREPARADA: 'preparada', CONFIRMADA: 'decidida' }

export function textoSalida(s: SalidaElegible): string {
  return `Salida ${s.id} · ${fechaCorta(s.fecha)} · ${s.tecnico ?? 'sin técnico'} · ${TEXTO_ESTADO_SALIDA[s.estado] ?? s.estado.toLowerCase()}`
}

export function textoEquipos(t: TrabajoSinEntrega): string {
  if (t.equipos === null) return `${t.terminados} terminados (no se ha podido leer el detalle)`
  if (t.equipos.length === 0) return `${t.terminados} terminados`
  return t.equipos.map((e) => (e.cantidad > 1 ? `${e.texto} ×${e.cantidad}` : e.texto)).join(' · ')
}

/** Del detalle (en un trabajo del centro, solo lo del taller); si no se ha podido leer, lo que da el progreso del trabajo. */
export function porEntregar(t: TrabajoSinEntrega): number {
  return t.equipos && t.equipos.length ? t.equipos.reduce((n, e) => n + e.cantidad, 0) : t.porEntregar
}

function FilaTrabajo({ t, salidas }: { t: TrabajoSinEntrega; salidas: Lectura<SalidaElegible[]> }) {
  const navegar = useNavigate()
  const [elegida, setElegida] = useState('')
  const lista = Array.isArray(salidas) ? salidas : []
  const sinPlan = !t.plan_id
  return (
    <li className="sin-entrega-fila" aria-label={`Trabajo ${codigoTrabajo(t.trabajo_id)}`}>
      <div className="sin-entrega-datos">
        <p className="sin-entrega-titulo">
          <Link className="mono" to={`/trabajos/${t.trabajo_id}`}>{codigoTrabajo(t.trabajo_id)}</Link>
          {' '}<strong>{t.cliente ?? 'Cliente sin nombre'}</strong>{t.centro && <> · {t.centro}</>}
        </p>
        <p className="suave">
          {t.poblacion ?? 'Población sin indicar'} · {t.zona ? `zona ${t.zona}${t.zonaNombre ? ` ${t.zonaNombre}` : ''}` : 'sin zona'}
          {' · '}{t.plan_id ? <Link className="mono" to={`/planes/${t.plan_id}`}>{t.plan_id}</Link> : TEXTO_SIN_PLAN}
        </p>
        <p className="sin-entrega-equipos"><span className="sin-entrega-n">{porEntregar(t)} por entregar</span> · {textoEquipos(t)}</p>
      </div>
      <div className="sin-entrega-acciones">
        {sinPlan ? <p className="suave pequeno">Sin plan: no se puede poner en una salida. Registra la entrega.</p> : (
          <div className="sin-entrega-salida">
            <label>Añadir a una salida
              <select value={elegida} onChange={(e) => setElegida(e.target.value)} disabled={!Array.isArray(salidas)}>
                <option value="">Salida nueva</option>
                {lista.map((s) => <option key={s.id} value={String(s.id)}>{textoSalida(s)}</option>)}
              </select>
            </label>
            <button type="button" onClick={() => navegar(elegida ? `/salidas/${elegida}?entrega=${t.trabajo_id}` : `/salidas/nueva?entrega=${t.trabajo_id}`)}>
              {elegida ? 'Añadir como entrega' : 'Nueva salida con esta entrega'}
            </button>
          </div>
        )}
        <span className="sin-entrega-enlaces">
          <Link className="boton secundario" to={`/trabajos/${t.trabajo_id}/entrega`}>Registrar la entrega</Link>
          <Link className="boton secundario" to={`/trabajos/${t.trabajo_id}`}>Abrir la ficha</Link>
        </span>
      </div>
    </li>
  )
}

export function TerminadosSinEntrega({ cliente }: { cliente: SupabaseClient }) {
  const [trabajos, setTrabajos] = useState<Lectura<TrabajoSinEntrega[]>>(null)
  const [salidas, setSalidas] = useState<Lectura<SalidaElegible[]>>(null)
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    let vivo = true
    setTrabajos(null); setSalidas(null)
    leerTrabajosSinEntrega(cliente).then((l) => vivo && setTrabajos(l)).catch((e: Error) => vivo && setTrabajos({ error: e.message }))
    leerSalidasElegibles(cliente).then((l) => vivo && setSalidas(l)).catch((e: Error) => vivo && setSalidas({ error: e.message }))
    return () => { vivo = false }
  }, [cliente, intento])

  const lista = Array.isArray(trabajos) ? trabajos : []
  const equipos = lista.reduce((n, t) => n + porEntregar(t), 0)
  return (
    <section className="sin-entrega">
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Me toca decidir" titulo="Terminados sin entrega asignada"
          sub="Trabajos con todo terminado que aún no están en ninguna salida como entrega ni tienen un envío previsto." />
        <span className="acciones-titulo">
          <Link to="/" className="boton secundario">Volver al Panel</Link>
          {' '}<button type="button" className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={trabajos === null}>Actualizar</button>
        </span>
      </div>
      <p className="suave pequeno">En los trabajos que se hacen en el centro solo cuentan los equipos que están en el taller.
        Añadir a una salida abre «Editar salida» con la entrega puesta: se revisa y se guarda allí.</p>
      {esError(salidas) && <p className="error" role="alert">No se han podido leer las salidas abiertas: {salidas.error}. Puedes crear una salida nueva.</p>}
      {trabajos === null && <p className="suave">Cargando…</p>}
      {esError(trabajos) && <p className="error" role="alert">No se ha podido leer la lista: {trabajos.error}</p>}
      {Array.isArray(trabajos) && trabajos.length === 0 && <p>No hay trabajos terminados sin entrega asignada.</p>}
      {lista.length > 0 && (
        <>
          <p className="sin-entrega-resumen">{lista.length} {lista.length === 1 ? 'trabajo' : 'trabajos'} · {equipos} {equipos === 1 ? 'equipo por entregar' : 'equipos por entregar'}</p>
          <ul className="sin-entrega-lista">{lista.map((t) => <FilaTrabajo key={t.trabajo_id} t={t} salidas={salidas} />)}</ul>
        </>
      )}
    </section>
  )
}
