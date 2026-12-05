// Horario y comentarios del centro (#188). Oficina y administración los escriben aquí, sin pasar por
// corrección. El comentario para administración no lo lee el técnico (tabla aparte con permisos propios).
// Repositorio público: sin datos.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { esOficina } from '../lib/sesion'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { cambiosNotas, guardarNotas, leerNotas, MAX_NOTA, MAX_NOTA_ADMIN, SIN_NOTAS, type NotasCentro } from '../lib/notasCentro'

export function NotasCentroBloque({ cliente, perfil, centroId, fila, alGuardar }: {
  cliente: SupabaseClient; perfil: Perfil; centroId: number
  fila: { horario?: unknown; comentario_tecnico?: unknown }; alGuardar?: () => void
}) {
  const [guardadas, setGuardadas] = useState<NotasCentro | null>(null)
  const [textos, setTextos] = useState<NotasCentro>(SIN_NOTAS)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  const puede = esOficina(perfil.rol)

  const leer = useCallback(async () => {
    const n = await leerNotas(cliente, centroId, fila)
    setGuardadas(n)
    setTextos(n)
  }, [cliente, centroId, fila])
  useEffect(() => { void leer() }, [leer])

  if (!guardadas) return <div className="bloque"><h2>Horario y comentarios</h2><p className="suave">Cargando…</p></div>

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    setAviso(null)
    setError(null)
    const d = cambiosNotas(guardadas!, textos)
    if ('error' in d) { setError(d.error); return }
    if (Object.keys(d.cambios).length === 0) { setAviso('No hay cambios que guardar.'); return }
    setOcupado(true)
    const k = clave.current.para(JSON.stringify([centroId, d.cambios]))
    const r = await guardarNotas(cliente, perfil.id, k, centroId, d.cambios)
    setOcupado(false)
    if (!r.error) {
      clave.current.olvidar()
      setAviso('Guardado.')
      alGuardar?.()
      return
    }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }
  const poner = (k: keyof NotasCentro) => (v: string) => setTextos((t) => ({ ...t, [k]: v }))

  return (
    <div className="bloque">
      <h2>Horario y comentarios</h2>
      {aviso && <p className="aviso-linea" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {puede ? (
        <form onSubmit={(ev) => void guardar(ev)} aria-label="Horario y comentarios del centro" className="form-dato">
          <label className="campo">Horario
            <input type="text" maxLength={MAX_NOTA} value={textos.horario} disabled={ocupado} autoComplete="off"
              onChange={(e) => poner('horario')(e.target.value)} />
            <span className="campo-ayuda suave pequeno">Texto libre: por ejemplo «L–V 8:00–14:00; cerrado en agosto». Lo ve el técnico.</span>
          </label>
          <label className="campo">Comentario para el técnico
            <textarea rows={3} maxLength={MAX_NOTA} value={textos.comentario_tecnico} disabled={ocupado}
              onChange={(e) => poner('comentario_tecnico')(e.target.value)} />
            <span className="campo-ayuda suave pequeno">Lo ven todos, también el técnico en el móvil y en la hoja de ruta.</span>
          </label>
          <label className="campo">Comentario para administración
            <textarea rows={3} maxLength={MAX_NOTA_ADMIN} value={textos.comentario_administracion} disabled={ocupado}
              onChange={(e) => poner('comentario_administracion')(e.target.value)} />
            <span className="campo-ayuda suave pequeno">Solo oficina y administración. El técnico no lo ve nunca.</span>
          </label>
          <div className="botones">
            <button type="submit" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar horario y comentarios'}</button>
            <button type="button" className="secundario" disabled={ocupado}
              onClick={() => { setTextos(guardadas); setError(null); setAviso(null) }}>Deshacer</button>
          </div>
        </form>
      ) : (
        <dl className="datos-lectura">
          <div><dt>Horario</dt><dd>{guardadas.horario || '—'}</dd></div>
          <div><dt>Comentario para el técnico</dt><dd>{guardadas.comentario_tecnico || '—'}</dd></div>
        </dl>
      )}
    </div>
  )
}
