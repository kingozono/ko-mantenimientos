// Fotos de etiqueta en la ficha del equipo (#339): solo lectura. La más reciente se señala como
// «Última foto», que NO es la foto oficial: marcar, sustituir o retirar la oficial necesita la
// migración propuesta (docs/DISENO_339_FOTO_ETIQUETA.md) y el «aprobado» de administración.
// Pendiente de montar en DatoFicha cuando se integre #342 (para no solapar el formulario compartido).
// Repositorio público: sin datos.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fechaHora } from '../lib/ficha'
import { enlaceFoto, leerFotosEquipo, type FotoEquipo } from '../lib/fotosEquipo'

export function FotosEquipo({ cliente, equipoId }: { cliente: SupabaseClient; equipoId: number }) {
  const [fotos, setFotos] = useState<FotoEquipo[] | null>(null)
  const [error, setError] = useState('')
  const [abriendo, setAbriendo] = useState<number | null>(null)
  useEffect(() => {
    let vivo = true
    setFotos(null); setError('')
    leerFotosEquipo(cliente, equipoId).then((f) => { if (vivo) setFotos(f) })
      .catch((e: Error) => { if (vivo) setError(e.message) })
    return () => { vivo = false }
  }, [cliente, equipoId])

  async function abrir(f: FotoEquipo) {
    setAbriendo(f.id); setError('')
    try {
      window.open(await enlaceFoto(cliente, f.ruta_storage), '_blank', 'noopener')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setAbriendo(null)
    }
  }

  return (
    <div className="bloque fotos-equipo">
      <h2>Fotos de la etiqueta</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {fotos === null && !error ? <p className="suave">Cargando…</p> : fotos && fotos.length === 0 ? (
        <p className="suave">Sin fotos enviadas de este equipo.</p>
      ) : fotos && (
        <>
          <p className="suave pequeno">Todavía no hay foto oficial: la más reciente se señala como «Última foto». Nada se borra.</p>
          <ul className="lista-fotos-equipo" aria-label="Fotos de la etiqueta">
            {fotos.map((f, i) => (
              <li key={f.id}>
                <span>{fechaHora(f.creado_en)}</span>
                <span className="suave pequeno">{f.trabajo_id != null ? ` · trabajo ${f.trabajo_id}` : ' · desde la ficha'}</span>
                {i === 0 && <span className="insignia insignia-ok">Última foto</span>}
                <button type="button" className="secundario" disabled={abriendo === f.id} onClick={() => void abrir(f)}>
                  {abriendo === f.id ? 'Abriendo…' : 'Ver foto'}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
