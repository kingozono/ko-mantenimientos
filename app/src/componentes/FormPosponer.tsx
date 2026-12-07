// Formulario de posponer una parada (#235): motivo (obligatorio) y notas («Otro» exige nota).
import { useState, type FormEvent } from 'react'
import { faltaEnPosponer, MOTIVOS, type MotivoAplazamiento } from '../lib/posponer'

export function FormPosponer({ etiqueta, textoBoton = 'Posponer', onPosponer, onCancelar }: {
  etiqueta: string; textoBoton?: string
  onPosponer: (motivo: MotivoAplazamiento, notas: string) => Promise<void> | void; onCancelar: () => void
}) {
  const [motivo, setMotivo] = useState<MotivoAplazamiento | ''>('')
  const [notas, setNotas] = useState('')
  const [enviando, setEnviando] = useState(false)
  const falta = faltaEnPosponer(motivo, notas)
  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (falta || !motivo) return
    setEnviando(true)
    try { await onPosponer(motivo, notas.trim()) } finally { setEnviando(false) }
  }
  return (
    <form className="form-posponer" aria-label={etiqueta} onSubmit={(e) => void enviar(e)}>
      <fieldset className="campo">
        <legend>Motivo</legend>
        {MOTIVOS.map((m) => (
          <label key={m.valor}><input type="radio" name="motivo-posponer" checked={motivo === m.valor} onChange={() => setMotivo(m.valor)} /> {m.texto}</label>
        ))}
      </fieldset>
      <label className="campo">Notas{motivo === 'OTRO' ? ' (obligatorias)' : ' (opcional)'}
        <input value={notas} onChange={(e) => setNotas(e.target.value)} />
      </label>
      {motivo && falta && <p className="suave pequeno" role="status">{falta}</p>}
      <div className="botones">
        <button type="submit" className="boton-grande" disabled={enviando || !!falta}>{textoBoton}</button>
        <button type="button" className="secundario" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  )
}
