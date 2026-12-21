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

/** `equipo` (ficha del equipo, 21/12): todas sus fotos —etiqueta, entorno y estado— bajo «Fotos», en una sección de la ficha.
 *  `etiqueta` (por defecto): la vista de siempre en Datos → Equipos. Las fotos son las mismas: la base no distingue de qué son. */
type Variante = 'etiqueta' | 'equipo'
const TEXTOS: Record<Variante, { titulo: string; foto: string; nota: string }> = {
  etiqueta: { titulo: 'Fotos de la etiqueta', foto: 'Foto de la etiqueta',
    nota: 'Todavía no hay foto oficial: la más reciente se señala como «Última foto». Nada se borra.' },
  equipo: { titulo: 'Fotos', foto: 'Foto del equipo',
    nota: 'Las que se hacen al recoger, dar entrada, mantener o entregar el equipo. La más reciente se señala como «Última foto». Nada se borra.' },
}

export function FotosEquipo({ cliente, equipoId, variante = 'etiqueta', className = 'bloque fotos-equipo' }: {
  cliente: SupabaseClient; equipoId: number; variante?: Variante; className?: string
}) {
  const textos = TEXTOS[variante]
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
    <div className={className}>
      <h2>{textos.titulo}</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {fotos === null && !error ? <p className="suave">Cargando…</p> : fotos && fotos.length === 0 ? (
        <p className="suave">Sin fotos enviadas de este equipo.</p>
      ) : fotos && (
        <>
          <p className="suave pequeno">{textos.nota}</p>
          <ul className="lista-fotos-equipo" aria-label={textos.titulo}>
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
                  {v && <VistaFoto vista={v} nombre={textos.foto} fecha={fechaHora(f.creado_en)} alReintentar={() => void ver(f)} />}
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}

function VistaFoto({ vista, nombre, fecha, alReintentar }: { vista: Vista; nombre: string; fecha: string; alReintentar: () => void }) {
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
      <img src={vista.url} alt={`${nombre} del ${fecha}`} onError={() => setFallo(true)} />
      <figcaption>
        <a href={vista.url} target="_blank" rel="noopener noreferrer">Abrir en otra pestaña</a>
        <span className="suave pequeno"> · el enlace caduca en 5 minutos</span>
      </figcaption>
    </figure>
  )
}
