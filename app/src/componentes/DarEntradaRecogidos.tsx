// «Dar entrada en el taller» de todo lo recogido de un trabajo, de una pulsación (administración, 30/12/2026). Consta recogido por el
// técnico: lo trae él y no se pregunta. Misma operación de siempre (`trabajo_recibir`), una por equipo y por la cola.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useCola } from '../lib/cola/ProveedorCola'
import { codigoTrabajo } from '../lib/trabajoCodigo'

type FilaEntrada = { id: number; equipo_id: number | null; cantidad: number }

export function DarEntradaRecogidos({ cliente, trabajoId, unidades, clase = 'boton-grande' }: {
  cliente: SupabaseClient; trabajoId: number; unidades: number; clase?: string
}) {
  const { anotar, anotaciones } = useCola()
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const suyas = anotaciones.filter((a) => a.operacion === 'trabajo_recibir' && Number(a.args.trabajo_id) === trabajoId)
  const enCurso = suyas.filter((a) => a.estado === 'PENDIENTE' || a.estado === 'CONFLICTO')
  async function dar() {
    if (ocupado) return
    setOcupado(true); setError(null)
    try {
      // Se lee al pulsar: entra lo que ahora consta recogido, no lo que enseñaba la pantalla.
      const r = await cliente.from('trabajo_equipos').select('id, equipo_id, cantidad').eq('trabajo_id', trabajoId).eq('situacion', 'RECOGIDO').eq('anulado', false).order('id')
      if (r.error) throw new Error(`No se han podido leer los equipos del trabajo: ${r.error.message}`)
      const filas = ((r.data ?? []) as FilaEntrada[]).filter((f) => !enCurso.some((a) => Number(a.args.trabajo_equipo_id) === Number(f.id)))
      if (filas.length === 0) throw new Error(enConflicto ? 'Solo queda el equipo que está en conflicto: lo revisa administración.' : 'Ya no hay equipos por entrar. Pulsa «Actualizar».')
      // Nunca entra más de lo que decía el botón (p. ej. otro equipo recogido hace un momento).
      const ahora = filas.reduce((n, f) => n + f.cantidad, 0)
      if (ahora > unidades) throw new Error(`Ahora constan ${ahora} recogidos, no ${unidades}. Pulsa «Actualizar» y vuelve a darles entrada.`)
      for (const f of filas) {
        await anotar('trabajo_recibir', { trabajo_id: trabajoId, trabajo_equipo_id: Number(f.id), cantidad: null, origen_entrada: 'TECNICO', notas: null },
          `Recibido en taller · ${f.equipo_id != null ? 'equipo' : `${f.cantidad} sin identificar`} · ${codigoTrabajo(trabajoId)}`)
      }
    } catch (e) { setError((e as Error).message) } finally { setOcupado(false) }
  }
  // Por enviar: se espera. En conflicto (lo revisa administración) solo se aparta ese equipo: los demás pueden entrar.
  const porEnviar = suyas.some((a) => a.estado === 'PENDIENTE')
  const enConflicto = suyas.some((a) => a.estado === 'CONFLICTO')
  if (porEnviar && !ocupado) return <p className="pequeno" role="status">Entrada en el taller anotada: se envía sola en cuanto haya conexión.</p>
  return (
    <>
      <button type="button" className={clase} disabled={ocupado} onClick={() => void dar()} aria-label={`Dar entrada en el taller trabajo ${trabajoId}`}>
        {ocupado ? 'Anotando…' : unidades === 1 ? 'Dar entrada en el taller' : `Dar entrada en el taller a los ${unidades}`}</button>
      {(unidades > 1 || enConflicto) && <Link className="entrada-parcial" to={`/trabajos/${trabajoId}/recogida`} aria-label={`Solo han llegado algunos trabajo ${trabajoId}`}>Solo han llegado algunos</Link>}
      {enConflicto && <p className="pequeno" role="status">Hay una entrada en conflicto: la revisa administración. Los demás equipos sí pueden entrar.</p>}
      {!error && !ocupado && suyas.some((a) => a.estado === 'RECHAZADA') && <p className="error pequeno" role="alert">La última entrada no se aceptó. Vuelve a pulsar; si se repite, míralo en «No aplicadas».</p>}
      {error && <p className="error pequeno" role="alert">{error}</p>}
    </>
  )
}
