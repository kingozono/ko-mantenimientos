// #306 · Técnico habitual del plan (ficha), predeterminado de la empresa (Datos) y asignar un trabajo
// abierto sin técnico (Trabajos). Cambios uno a uno, con clave de operación; nada retroactivo.
// Si la base aún no tiene esta parte, no se muestra nada. Repositorio público: sin datos.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import {
  asignarTrabajo, fijarHabitual, fijarPredeterminado, leerHabitual, leerPredeterminado, leerTecnicosActivos, preverTecnico,
  textoPrevision, type Prevision, type Tecnico,
} from '../lib/tecnicos'

type Guardar = (clave: string, tecnicoId: string | null) => ReturnType<typeof fijarHabitual>

/** Selector con un solo «Guardar»: clave por guardado, la misma en los reintentos. */
function CambiarTecnico({ etiqueta, actual, tecnicos, permiteNinguno, guardar, alGuardar }: {
  etiqueta: string; actual: string | null; tecnicos: Tecnico[]; permiteNinguno: boolean
  guardar: Guardar; alGuardar: () => void
}) {
  const [valor, setValor] = useState(actual ?? '')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  useEffect(() => { setValor(actual ?? '') }, [actual])
  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    const t = valor || null
    setOcupado(true); setError(null)
    const r = await guardar(clave.current.para(JSON.stringify([t])), t)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); alGuardar(); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }
  const inactivo = actual != null && !tecnicos.some((t) => t.id === actual)
  return (
    <form className="cambiar-tecnico" onSubmit={(e) => void enviar(e)} aria-label={etiqueta}>
      <label className="campo">{etiqueta}
        <select value={valor} onChange={(e) => setValor(e.target.value)} disabled={ocupado}>
          {(permiteNinguno || !valor) && <option value="">{permiteNinguno ? 'Ninguno' : 'Elige técnico'}</option>}
          {inactivo && <option value={actual!}>Técnico no activo</option>}
          {tecnicos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
        </select>
      </label>
      <button type="submit" className="secundario" disabled={ocupado || (valor || null) === actual || (!permiteNinguno && !valor)}>
        {ocupado ? 'Guardando…' : 'Guardar'}
      </button>
      {inactivo && <p className="aviso-linea pequeno">El técnico guardado ya no está activo: no se usará.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  )
}

/** Ficha del plan: técnico habitual (oficina y administración) y a quién irá un trabajo nuevo. */
export function TecnicoHabitual({ cliente, perfil, planId }: { cliente: SupabaseClient; perfil: Perfil; planId: string }) {
  const [d, setD] = useState<{ habitual: string | null; tecnicos: Tecnico[]; prev: Prevision } | null>(null)
  const leer = useCallback(() => {
    let vivo = true
    Promise.all([leerHabitual(cliente, planId), leerTecnicosActivos(cliente), preverTecnico(cliente, planId)])
      .then(([habitual, tecnicos, prev]) => { if (vivo && habitual !== undefined && prev) setD({ habitual, tecnicos, prev }) })
      .catch(() => undefined)                 // ayuda: si no se puede leer, la ficha sigue como antes
    return () => { vivo = false }
  }, [cliente, planId])
  useEffect(() => leer(), [leer])
  if (!d) return null
  return (
    <section className="bloque tecnico-plan" aria-label="Técnico del plan">
      <CambiarTecnico etiqueta="Técnico habitual del plan" actual={d.habitual} tecnicos={d.tecnicos} permiteNinguno
        guardar={(clave, t) => fijarHabitual(cliente, perfil.id, clave, planId, t)} alGuardar={leer} />
      <p className="suave pequeno">{textoPrevision(d.prev, d.tecnicos)} Los trabajos ya abiertos no cambian.</p>
    </section>
  )
}

/** Datos: técnico predeterminado de la empresa. Lo cambia administración; la oficina lo ve. */
export function TecnicoPredeterminado({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [d, setD] = useState<{ pred: string | null; tecnicos: Tecnico[] } | null>(null)
  const leer = useCallback(() => {
    let vivo = true
    Promise.all([leerPredeterminado(cliente), leerTecnicosActivos(cliente)])
      .then(([pred, tecnicos]) => { if (vivo && pred !== undefined) setD({ pred, tecnicos }) })
      .catch(() => undefined)
    return () => { vivo = false }
  }, [cliente])
  useEffect(() => leer(), [leer])
  if (!d) return null
  const efectivo = d.pred && d.tecnicos.some((t) => t.id === d.pred) ? d.pred : !d.pred && d.tecnicos.length === 1 ? d.tecnicos[0].id : null
  const explicacion = d.pred
    ? (efectivo ? 'Se usa al abrir trabajos sin técnico habitual y para proponer el técnico de una salida.' : 'El técnico guardado ya no está activo: no se usa.')
    : d.tecnicos.length === 1
      ? `Sin configurar: como solo hay un técnico activo (${d.tecnicos[0].nombre}), se usa ese automáticamente.`
      : 'Sin configurar y con varios técnicos activos: los trabajos de la oficina quedan sin técnico salvo que el plan tenga habitual.'
  return (
    <section className="bloque tecnico-predeterminado" aria-label="Técnico predeterminado">
      {perfil.rol === 'administracion'
        ? <CambiarTecnico etiqueta="Técnico predeterminado de la empresa" actual={d.pred} tecnicos={d.tecnicos} permiteNinguno
            guardar={(clave, t) => fijarPredeterminado(cliente, perfil.id, clave, t)} alGuardar={leer} />
        : <p><strong>Técnico predeterminado:</strong> {d.tecnicos.find((t) => t.id === efectivo)?.nombre ?? 'ninguno'}</p>}
      <p className="suave pequeno">{explicacion} Los trabajos ya abiertos no cambian.</p>
    </section>
  )
}

/** Trabajos: asignar uno abierto SIN técnico (no reasigna). */
export function AsignarTecnico({ cliente, usuarioId, trabajoId, tecnicos, alAsignar }: {
  cliente: SupabaseClient; usuarioId: string; trabajoId: number; tecnicos: Tecnico[]; alAsignar: () => void
}) {
  const [abierto, setAbierto] = useState(false)
  if (!abierto) {
    return <button type="button" className="secundario discreto" aria-label={`Asignar técnico al trabajo ${trabajoId}`}
                   onClick={() => setAbierto(true)}>Asignar técnico</button>
  }
  return (
    <CambiarTecnico etiqueta={`Técnico del trabajo ${trabajoId}`} actual={null} tecnicos={tecnicos} permiteNinguno={false}
      guardar={(clave, t) => asignarTrabajo(cliente, usuarioId, clave, trabajoId, t!)} alGuardar={alAsignar} />
  )
}

/**
 * Al abrir un trabajo (Pedidos, aviso de reparación): «Automático» (la regla: habitual, predeterminado o único
 * técnico activo, y a quién irá) o un técnico activo elegido, que manda sobre la regla. Sin la parte de #306 en
 * la base de datos, no se muestra y no se envía nada.
 */
export function TecnicoAlAbrir({ cliente, planId, valor, cambiar, deshabilitado }: {
  cliente: SupabaseClient; planId: string | null; valor: string; cambiar: (v: string) => void; deshabilitado?: boolean
}) {
  const [d, setD] = useState<{ tecnicos: Tecnico[]; prev: Prevision | null } | null>(null)
  useEffect(() => {
    let vivo = true
    Promise.all([leerTecnicosActivos(cliente), planId ? preverTecnico(cliente, planId) : leerPredeterminado(cliente)])
      .then(([tecnicos, x]) => {
        if (!vivo || x === undefined) return
        setD({ tecnicos, prev: planId ? (x as Prevision) : null })
      })
      .catch(() => undefined)
    return () => { vivo = false }
  }, [cliente, planId])
  if (!d) return null
  const auto = d.prev
    ? (d.prev.tecnico_id ? `Automático: ${d.tecnicos.find((t) => t.id === d.prev!.tecnico_id)?.nombre ?? 'técnico asignado'}` : 'Automático: sin técnico')
    : 'Automático (según cada plan)'
  return (
    <label className="campo tecnico-al-abrir">Técnico del trabajo
      <select value={valor} onChange={(e) => cambiar(e.target.value)} disabled={deshabilitado}>
        <option value="">{auto}</option>
        {d.tecnicos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
      </select>
    </label>
  )
}
