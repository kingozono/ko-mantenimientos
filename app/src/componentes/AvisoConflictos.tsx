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

function UnConflicto({ c, cliente, alResolver }: { c: Conflicto; cliente: SupabaseClient; alResolver: () => void }) {
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // La misma clave en los reintentos de esta decisión: si se repite, el servidor no la duplica.
  const [clave] = useState(() => crypto.randomUUID())

  async function decidir(decision: 'APLICAR' | 'DESCARTAR') {
    setEnviando(true)
    setError(null)
    try {
      const { error: e } = await cliente.rpc('fn_conflicto_resolver', {
        p_clave: clave, p_conflicto_id: c.conflicto_id, p_decision: decision, p_resolucion: texto.trim(),
      })
      if (e) setError(e.message)
      else alResolver()
    } catch (e) {
      setError(String((e as Error).message ?? e))
    } finally {
      setEnviando(false)
    }
  }

  const porque = c.motivo === 'CERRADO'
    ? 'la oficina cerró el trabajo'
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
        <textarea rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="botones">
        <button disabled={enviando || !texto.trim()} onClick={() => void decidir('APLICAR')}>Aplicar la anotación</button>
        <button className="secundario" disabled={enviando || !texto.trim()} onClick={() => void decidir('DESCARTAR')}>Descartarla</button>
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
