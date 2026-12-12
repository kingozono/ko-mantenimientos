// Fotos de etiqueta en la ficha del equipo (#339): solo lectura. La más reciente se señala como
// «Última foto», que NO es la foto oficial: marcar, sustituir o retirar la oficial necesita la
// migración propuesta (docs/DISENO_339_FOTO_ETIQUETA.md) y el «aprobado» de administración.
// Se ve en Datos → Equipos → ficha (DatoFicha), para oficina y administración (RLS `oficina_lee`).
// Repositorio público: sin datos.
import { useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fechaHora } from '../lib/ficha'
import { enlaceFoto, leerFotosEquipo, type FotoEquipo } from '../lib/fotosEquipo'

// P1 de revisión sobre 720c39f: no se abre ninguna ventana emergente tras esperar al servidor (el navegador puede
// bloquearla y no se vería nada). «Ver foto» prepara el enlace firmado y la foto se muestra en la propia ficha, con un
// enlace normal «Abrir en otra pestaña» que se pulsa cuando ya está listo. Si el enlace o la imagen fallan, se dice.
type Vista = { id: number; estado: 'preparando' } | { id: number; estado: 'lista'; url: string } | { id: number; estado: 'error'; mensaje: string }

export function FotosEquipo({ cliente, equipoId }: { cliente: SupabaseClient; equipoId: number }) {
  const [fotos, setFotos] = useState<FotoEquipo[] | null>(null)
  const [error, setError] = useState('')
  const [vista, setVista] = useState<Vista | null>(null)
  const pedida = useRef(0)                       // solo vale la respuesta de la última foto pedida
  useEffect(() => {
    let vivo = true
    setFotos(null); setError(''); setVista(null)
    leerFotosEquipo(cliente, equipoId).then((f) => { if (vivo) setFotos(f) })
      .catch((e: Error) => { if (vivo) setError(e.message) })
    return () => { vivo = false }
  }, [cliente, equipoId])

  async function ver(f: FotoEquipo) {
    const n = ++pedida.current
    setVista({ id: f.id, estado: 'preparando' })
    try {
      const url = await enlaceFoto(cliente, f.ruta_storage)
      if (n === pedida.current) setVista({ id: f.id, estado: 'lista', url })
    } catch (e) {
      if (n === pedida.current) setVista({ id: f.id, estado: 'error', mensaje: `No se ha podido preparar la foto: ${(e as Error).message}` })
    }
  }
  const cerrar = () => { pedida.current++; setVista(null) }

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
            {fotos.map((f, i) => {
              const v = vista?.id === f.id ? vista : null
              return (
                <li key={f.id}>
                  <span>{fechaHora(f.creado_en)}</span>
                  <span className="suave pequeno">{f.trabajo_id != null ? ` · trabajo ${f.trabajo_id}` : ' · desde la ficha'}</span>
                  {i === 0 && <span className="insignia insignia-ok">Última foto</span>}
                  {v ? (
                    <button type="button" className="secundario" onClick={cerrar}>Ocultar foto</button>
                  ) : (
                    <button type="button" className="secundario" onClick={() => void ver(f)}>Ver foto</button>
                  )}
                  {v && <VistaFoto vista={v} fecha={fechaHora(f.creado_en)} alReintentar={() => void ver(f)} />}
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}

function VistaFoto({ vista, fecha, alReintentar }: { vista: Vista; fecha: string; alReintentar: () => void }) {
  const [fallo, setFallo] = useState(false)
  useEffect(() => setFallo(false), [vista])
  if (vista.estado === 'preparando') return <p className="foto-equipo-vista suave" role="status">Preparando la foto…</p>
  if (vista.estado === 'error' || fallo) {
    return (
      <p className="foto-equipo-vista error" role="alert">
        {vista.estado === 'error' ? vista.mensaje : 'No se ha podido cargar la foto (puede que el enlace haya caducado).'}{' '}
        <button type="button" className="secundario" onClick={alReintentar}>Volver a intentar</button>
      </p>
    )
  }
  return (
    <figure className="foto-equipo-vista">
      <img src={vista.url} alt={`Foto de la etiqueta del ${fecha}`} onError={() => setFallo(true)} />
      <figcaption>
        <a href={vista.url} target="_blank" rel="noopener noreferrer">Abrir en otra pestaña</a>
        <span className="suave pequeno"> · el enlace caduca en 5 minutos</span>
      </figcaption>
    </figure>
  )
}
