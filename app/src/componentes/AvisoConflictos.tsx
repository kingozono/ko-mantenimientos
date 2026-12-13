// Conflictos abiertos del plan (v_conflictos_abiertos) y la decisión de la oficina
// (fn_conflicto_resolver: APLICAR la anotación del móvil o DESCARTARLA, siempre con explicación).
import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fechaHora, nombreOperacion, type Conflicto } from '../lib/ficha'

function Datos({ datos }: { datos: Record<string, unknown> | null }) {
  const filas = Object.entries(datos ?? {})
  if (filas.length === 0) return null
  return (
    <dl className="datos-movil">
      {filas.map(([k, v]) => (
        <div key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd></div>
      ))}
    </dl>
  )
}

type Decision = 'APLICAR' | 'DESCARTAR'
/** Envío cuyo resultado no se sabe (se cortó la respuesta): solo se puede repetir TAL CUAL. */
type Incierto = { clave: string; decision: Decision; texto: string }

const NOMBRE: Record<Decision, string> = { APLICAR: 'Aplicar la anotación', DESCARTAR: 'Descartarla' }

function UnConflicto({ c, cliente, alResolver }: { c: Conflicto; cliente: SupabaseClient; alResolver: () => void }) {
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [incierto, setIncierto] = useState<Incierto | null>(null)

  // La clave va unida a UNA decisión con SU explicación. Si la respuesta se pierde, solo se puede
  // repetir esa misma (el servidor devuelve lo que ya hizo, sin aplicar nada dos veces). Si el
  // servidor contesta que no la acepta, no se aplicó nada: la siguiente decisión lleva clave nueva.
  async function decidir(decision: Decision) {
    const envio: Incierto = incierto ?? { clave: crypto.randomUUID(), decision, texto: texto.trim() }
    if (envio.decision !== decision) return
    setEnviando(true)
    setError(null)
    let status = 0
    let mensaje: string | null = null
    try {
      const r = await cliente.rpc('fn_conflicto_resolver', {
        p_clave: envio.clave, p_conflicto_id: c.conflicto_id, p_decision: envio.decision, p_resolucion: envio.texto,
      })
      status = r.status
      mensaje = r.error ? r.error.message : null
    } catch (e) {
      mensaje = String((e as Error).message ?? e)
    } finally {
      setEnviando(false)
    }
    if (!mensaje) { setIncierto(null); alResolver(); return }
    if (status === 0 || status >= 500) {
      setIncierto(envio)
      setError(`No se sabe si se guardó (${mensaje}). Repite «${NOMBRE[envio.decision]}» para comprobarlo; hasta saberlo no se puede cambiar la decisión.`)
    } else {
      setIncierto(null)
      setError(mensaje)
    }
  }

  const bloqueado = enviando || (!incierto && !texto.trim())
  const porque = c.motivo === 'CERRADO'
    ? 'la oficina cerró el trabajo'
    : c.motivo === 'SELECCION_CAMBIADA'
    ? 'cambiaron los equipos que había en el cliente (por ejemplo, se amplió el trabajo). «Aplicar» recoge como mucho las unidades que vio el técnico, nunca las añadidas por otros; lo demás sigue en el cliente'
    : `la oficina lo rectificó${c.rectificado_en ? ` el ${fechaHora(c.rectificado_en)}` : ''}${c.motivo_rectificacion ? ` («${c.motivo_rectificacion}»)` : ''}`

  return (
    <article className="conflicto" aria-label={`Conflicto ${c.conflicto_id}`}>
      <p>
        <strong>Trabajo {c.trabajo_id}:</strong> el técnico quiso <strong>{nombreOperacion(c.operacion_movil)}</strong> el{' '}
        {fechaHora(c.hecho_en_movil)} (llegó el {fechaHora(c.recibido_en)}), pero mientras tanto {porque}. No se ha aplicado.
      </p>
      <Datos datos={c.datos_movil} />
      <label className="campo">
        Explicación (obligatoria)
        <textarea rows={2} value={incierto ? incierto.texto : texto} disabled={!!incierto}
                  onChange={(e) => setTexto(e.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="botones">
        <button disabled={bloqueado || (!!incierto && incierto.decision !== 'APLICAR')} onClick={() => void decidir('APLICAR')}>
          {NOMBRE.APLICAR}
        </button>
        <button className="secundario" disabled={bloqueado || (!!incierto && incierto.decision !== 'DESCARTAR')}
                onClick={() => void decidir('DESCARTAR')}>
          {NOMBRE.DESCARTAR}
        </button>
      </div>
    </article>
  )
}

export function AvisoConflictos({ conflictos, cliente, alResolver }: { conflictos: Conflicto[]; cliente: SupabaseClient; alResolver: () => void }) {
  if (conflictos.length === 0) return null
  return (
    <section className="aviso-conflictos" role="region" aria-label="Conflictos abiertos">
      <h2>{conflictos.length === 1 ? 'Hay 1 conflicto por decidir' : `Hay ${conflictos.length} conflictos por decidir`}</h2>
      {conflictos.map((c) => <UnConflicto key={c.conflicto_id} c={c} cliente={cliente} alResolver={alResolver} />)}
    </section>
  )
}
