// Aplazar una visita a otra fecha, con su motivo (#27, #235). Es el formulario de siempre de «Confirmar visitas».
import { useState } from 'react'
import type { ParadaLlamada } from '../../lib/llamadas'
import { faltaEnPosponer, MOTIVOS, type MotivoAplazamiento } from '../../lib/posponer'

export type DatosAplazar = {
  fecha: string; cita_hora: string | null; notas: string | null; motivo: { motivo: MotivoAplazamiento; notas: string | null } | null
  /** El cliente ya sabe la nueva fecha: se ha acordado en la llamada. */
  acordada: boolean
}

export function FormAplazar({ p, enLlamada = false, onAplazar, onCancelar }: {
  p: ParadaLlamada
  /** Viene de una llamada contestada: se pregunta si la nueva fecha se ha acordado con el cliente. */
  enLlamada?: boolean
  onAplazar: (f: DatosAplazar) => Promise<void>; onCancelar: () => void
}) {
  const [fecha, setFecha] = useState('')
  const [hora, setHora] = useState(p.cita_hora?.slice(0, 5) ?? '')
  const [notas, setNotas] = useState('')
  // #235: si aún no está aplazada, hay que decir el motivo («Otro» con nota). Si ya lo está (p. ej. la pospuso
  // el técnico), solo falta la nueva fecha.
  const pideMotivo = p.confirmacion !== 'APLAZADA' && p.posponerDisponible !== false
  const [motivo, setMotivo] = useState<MotivoAplazamiento | ''>('')
  const [notaMotivo, setNotaMotivo] = useState('')
  const [acordada, setAcordada] = useState(true)
  const falta = pideMotivo ? faltaEnPosponer(motivo, notaMotivo) : null
  const [enviando, setEnviando] = useState(false)
  return (
    <form className="av-panel av-aplazar" aria-label={`Aplazar parada ${p.plan_id}`}
          onSubmit={async (e) => {
            e.preventDefault(); setEnviando(true)
            await onAplazar({ fecha, cita_hora: hora || null, notas: notas || null, acordada: enLlamada && acordada,
              motivo: pideMotivo && motivo ? { motivo, notas: notaMotivo.trim() || null } : null })
            setEnviando(false)
          }}>
      {pideMotivo && (
        <>
          <fieldset className="av-opciones">
            <legend>Motivo</legend>
            {MOTIVOS.map((m) => (
              <label key={m.valor}><input type="radio" name={`motivo-${p.id}`} checked={motivo === m.valor} onChange={() => setMotivo(m.valor)} /> {m.texto}</label>
            ))}
          </fieldset>
          <label className="campo av-ancho">Notas del motivo{motivo === 'OTRO' ? ' (obligatorias)' : ' (opcional)'}
            <input value={notaMotivo} onChange={(e) => setNotaMotivo(e.target.value)} />
          </label>
        </>
      )}
      <label className="campo">Nueva fecha<input type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
      <label className="campo">Hora<input type="time" value={hora} onChange={(e) => setHora(e.target.value)} /></label>
      <label className="campo av-ancho">Nota<input value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Aviso para el técnico en la nueva visita" /></label>
      {enLlamada && (
        <label className="av-casilla av-ancho"><input type="checkbox" checked={acordada} onChange={(e) => setAcordada(e.target.checked)} />
          <span>El cliente ya sabe la nueva fecha: la hemos acordado en esta llamada</span></label>
      )}
      {pideMotivo && motivo && falta && <p className="av-nota av-ancho" role="status">{falta}</p>}
      <div className="av-botones av-ancho">
        <button type="submit" disabled={enviando || !fecha || !!falta}>Guardar aplazamiento</button>
        <button type="button" className="secundario" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  )
}
