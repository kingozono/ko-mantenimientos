// El check hecho en cada equipo terminado, en la ficha del trabajo y en la del equipo (24/12/2026): qué se cambió, qué tareas, quién y
// cuándo; y los terminados sin check, con su motivo. Solo lectura y sin precios: los cargos siguen en Pedidos → Cargos por revisar.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { leerChecksHechos, textoRespuesta, TEXTO_SIN_CHECK, type CheckHecho, type LineaHecha } from '../lib/checks'
import { fechaHora } from '../lib/ficha'
import { nombreFila } from '../lib/taller'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { Insignia } from './ui/Piezas'

type Estado = CheckHecho[] | null | undefined | { error: string }
/** null: la base aún no los tiene. undefined: leyendo. */
export function useChecksHechos(cliente: SupabaseClient, de: { trabajoId: number } | { equipoId: number } | null, vez: unknown = 0): Estado {
  const [estado, setEstado] = useState<Estado>(undefined)
  const trabajo = de && 'trabajoId' in de ? de.trabajoId : null, equipo = de && 'equipoId' in de ? de.equipoId : null
  useEffect(() => {
    if (trabajo == null && equipo == null) return
    let vivo = true
    leerChecksHechos(cliente, trabajo != null ? { trabajoId: trabajo } : { equipoId: equipo! })
      .then((l) => { if (vivo) setEstado(l) }).catch((e: Error) => { if (vivo) setEstado({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, trabajo, equipo, vez])
  return estado
}
/** ¿Hay algo que enseñar? */
export const hayChecks = (e: Estado) => !!e && (!Array.isArray(e) || e.length > 0)

export function ChecksHechos({ estado, por }: { estado: Estado; por: 'trabajo' | 'equipo' }) {
  if (!estado) return null
  if (!Array.isArray(estado)) return <p className="error" role="alert">No se han podido leer los checks: {estado.error}</p>
  // Los de antes de que existiera el check no se listan uno a uno: no falta nada en ellos.
  const antes = estado.filter((c) => c.sin_check === 'ANTERIOR').length, lista = estado.filter((c) => c.sin_check !== 'ANTERIOR')
  // En el trabajo, por equipo, con el check anterior a una rectificación debajo del que vale. En el equipo ya vienen los últimos primero.
  if (por === 'trabajo') lista.sort((a, b) => nombre(a).localeCompare(nombre(b), 'es', { numeric: true }) || Number(!!a.baja_en) - Number(!!b.baja_en) || (b.trabajo_check_id ?? 0) - (a.trabajo_check_id ?? 0))
  return (
    <>
      {lista.length > 0 && <ul className="chkh">{lista.map((c) => <Hecho key={c.trabajo_check_id ?? `f${c.trabajo_equipo_id}`} c={c} por={por} />)}</ul>}
      {antes > 0 && <p className="suave pequeno">{antes === 1 ? '1 equipo se terminó' : `${antes} equipos se terminaron`} antes de que hubiera check.</p>}
    </>
  )
}

const nombre = (c: CheckHecho) => nombreFila({ equipo_id: c.equipo_id, modelo: c.modelo, numero_serie: c.numero_serie, cantidad: c.cantidad })
const AVISO: Record<NonNullable<LineaHecha['aviso']>, string> = {
  CARGO_REVISADO: 'la oficina ya había revisado su cargo: no se ha cambiado', SIGUE_ANOTADA: 'otra persona la había anotado: sigue anotada' }

function Hecho({ c, por }: { c: CheckHecho; por: 'trabajo' | 'equipo' }) {
  const linea = (l: LineaHecha, i: number) => (
    <li key={i} className={l.respuesta === 'SI' ? 'si' : undefined}><span>{l.descripcion}</span> <strong>{textoRespuesta(l.clase, l)}</strong>
      {l.quitada && !c.baja_en && <span className="chkh-aviso">Después se quitó o se corrigió</span>}
      {l.aviso && <span className="chkh-aviso">Ojo: {AVISO[l.aviso]}</span>}</li>
  )
  return (
    <li className={c.baja_en ? 'anterior' : undefined}>
      <div className="chkh-cabeza">
        <strong>{por === 'trabajo' ? nombre(c) : codigoTrabajo(c.trabajo_id)}</strong>
        {c.sin_check ? <Insignia tono="aviso">Sin check</Insignia> : <Insignia tono={c.baja_en ? 'neutra' : 'ok'}>Check hecho</Insignia>}
        {c.baja_en && <Insignia>Anterior: se rectificó</Insignia>}
      </div>
      {c.sin_check && <p className="chkh-motivo">{TEXTO_SIN_CHECK[c.sin_check]}.</p>}
      {c.lineas.length > 0 && <ul className="chkh-lineas">{c.lineas.map(linea)}</ul>}
      {c.ninguna_pieza && <p className="pequeno">Marcó «No he cambiado ninguna pieza».</p>}
      {c.otras.length > 0 && <p className="pequeno">Piezas anotadas aparte: {c.otras.map((o) => `${o.descripcion} × ${o.cantidad}`).join(', ')}.</p>}
      {c.otro_modelo && <p className="chkh-aviso">El check era de otro modelo: el del equipo cambió antes de llegar esto.</p>}
      {c.hecho_en && (
        <p className="suave pequeno">{[`${c.hecho_por_nombre ?? 'Sin nombre visible'} · ${fechaHora(c.hecho_en)}`,
          c.version != null && `versión ${c.version}${c.version_anterior ? ' (el check ya había cambiado al llegar)' : ''}`, c.repetido && 'repitió lo del equipo anterior'].filter(Boolean).join(' · ')}</p>
      )}
    </li>
  )
}
