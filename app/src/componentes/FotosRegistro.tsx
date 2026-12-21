// Fotos de un registro (#41): botón para hacer o elegir la foto y lista de fotos de ese registro
// con su estado (pendiente de enviar / enviada). Funciona sin cobertura: la foto queda en el móvil,
// entra en la cola y se envía sola. Repetir el envío no duplica nada (misma clave). Antes de enviarla, «Usar foto»
// o «Repetir» (#339); una vez enviada, el técnico no la cambia: la corrige administración desde la ficha del equipo.
import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { useCola } from '../lib/cola/ProveedorCola'
import { TEXTO_ESTADO_FOTO, type Anotacion, type TablaFoto } from '../lib/cola/tipos'
import { EXTENSION } from '../lib/cola/fotos'
import { Icono } from './ui/Icono'

const TONO: Record<Anotacion['estado'], string> = {
  PENDIENTE: 'insignia-aviso', REGISTRADA: 'insignia-ok', CONFLICTO: 'insignia-ok', RECHAZADA: 'insignia-error',
}

/** Texto del botón y ayuda para la foto del equipo en su sitio (21/12): sirve para ver dónde está instalado y en qué estado. */
export const TEXTO_FOTO_EQUIPO = 'Foto del equipo (entorno y estado)'
export const AYUDA_FOTO_EQUIPO = 'Para ver dónde está instalado y en qué estado está.'

export function FotosRegistro({ tabla, registroId, descripcion, texto = 'Foto del equipo (entorno y estado)', ayuda, desactivado = false }: {
  tabla: TablaFoto; registroId: number; descripcion: string; texto?: string
  /** Una línea bajo el botón que explica para qué es la foto. */
  ayuda?: string
  desactivado?: boolean
}) {
  const { anotaciones, anotarFoto } = useCola()
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = useId()
  const fotos = anotaciones.filter((a) => a.operacion === 'foto_registrar' && a.args.tabla === tabla
    && Number(a.args.registro_id) === registroId)

  // #339: antes de enviarla, se ve la foto y se elige «Usar foto» o «Repetir». Hasta «Usar foto» no entra en la cola.
  const [propuesta, setPropuesta] = useState<{ archivo: File; url: string | null } | null>(null)
  useEffect(() => () => { if (propuesta?.url) URL.revokeObjectURL(propuesta.url) }, [propuesta])
  // En el móvil, el bloque fijo de la recogida (#288) tapa el final de la pantalla: se centra la foto propuesta.
  const cajaPropuesta = useRef<HTMLDivElement>(null)
  useEffect(() => { if (propuesta) cajaPropuesta.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }) }, [propuesta])

  function elegir(ev: ChangeEvent<HTMLInputElement>) {
    const archivo = ev.target.files?.[0]
    ev.target.value = ''                       // para poder elegir la misma otra vez
    if (!archivo) return
    setError(null)
    if (!EXTENSION[archivo.type]) { setError('Formato de foto no admitido: usa JPEG, PNG o WebP.'); return }
    const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(archivo) : null
    setPropuesta({ archivo, url })
  }

  async function usar() {
    if (!propuesta) return
    setOcupado(true)
    setError(null)
    try {
      await anotarFoto(tabla, registroId, propuesta.archivo, descripcion)
      setPropuesta(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="fotos-registro">
      <label htmlFor={id} className={`boton secundario boton-foto${ocupado || desactivado ? ' desactivado' : ''}`}>
        <Icono nombre="camara" /> {ocupado ? 'Guardando foto…' : texto}
      </label>
      {ayuda && <span className="suave pequeno fotos-registro-ayuda">{ayuda}</span>}
      <input id={id} className="oculto-visual" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
             disabled={ocupado || desactivado} onChange={elegir} />
      {propuesta && (
        <div ref={cajaPropuesta} className="foto-propuesta" role="group" aria-label="Foto sin enviar">
          {propuesta.url ? <img src={propuesta.url} alt="Foto que se va a enviar" /> : <span className="suave pequeno">{propuesta.archivo.name}</span>}
          <div className="botones">
            <button type="button" disabled={ocupado} onClick={() => void usar()}>{ocupado ? 'Guardando foto…' : 'Usar foto'}</button>
            <label htmlFor={id} className={`boton secundario${ocupado ? ' desactivado' : ''}`}>Repetir</label>
            <button type="button" className="secundario" disabled={ocupado} onClick={() => setPropuesta(null)}>Descartar</button>
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {fotos.length > 0 && (
        <ul className="fotos-lista" aria-label="Fotos">
          {fotos.map((f, i) => (
            <li key={f.clave}>
              {f.miniatura
                ? <img src={f.miniatura} alt={`Foto ${fotos.length - i}`} width={56} height={56} />
                : <span className="foto-sin-miniatura" aria-hidden="true"><Icono nombre="camara" /></span>}
              <span className={`insignia ${TONO[f.estado]}`}>{TEXTO_ESTADO_FOTO[f.estado]}</span>
              {f.estado === 'RECHAZADA' && f.ultimo_error && <span className="suave pequeno">{f.ultimo_error}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
