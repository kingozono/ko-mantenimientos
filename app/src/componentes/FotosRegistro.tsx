// Fotos de un registro (#41): botón para hacer o elegir la foto y lista de fotos de ese registro
// con su estado (pendiente de enviar / enviada). Funciona sin cobertura: la foto queda en el móvil,
// entra en la cola y se envía sola. Repetir el envío no duplica nada (misma clave).
import { useId, useState, type ChangeEvent } from 'react'
import { useCola } from '../lib/cola/ProveedorCola'
import { TEXTO_ESTADO_FOTO, type Anotacion, type TablaFoto } from '../lib/cola/tipos'
import { Icono } from './ui/Icono'

const TONO: Record<Anotacion['estado'], string> = {
  PENDIENTE: 'insignia-aviso', REGISTRADA: 'insignia-ok', CONFLICTO: 'insignia-ok', RECHAZADA: 'insignia-error',
}

export function FotosRegistro({ tabla, registroId, descripcion, texto = 'Foto de la etiqueta', desactivado = false }: {
  tabla: TablaFoto; registroId: number; descripcion: string; texto?: string; desactivado?: boolean
}) {
  const { anotaciones, anotarFoto } = useCola()
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = useId()
  const fotos = anotaciones.filter((a) => a.operacion === 'foto_registrar' && a.args.tabla === tabla
    && Number(a.args.registro_id) === registroId)

  async function elegir(ev: ChangeEvent<HTMLInputElement>) {
    const archivo = ev.target.files?.[0]
    ev.target.value = ''                       // para poder elegir la misma otra vez
    if (!archivo) return
    setOcupado(true)
    setError(null)
    try {
      await anotarFoto(tabla, registroId, archivo, descripcion)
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
      <input id={id} className="oculto-visual" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
             disabled={ocupado || desactivado} onChange={(e) => void elegir(e)} />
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
