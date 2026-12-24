// Aviso y respuesta de una visita: dos datos separados, con el último aviso y el historial a la vista. Solo lectura.
import { Insignia, type TonoInsignia } from '../ui/Piezas'
import { TEXTO_MEDIO, ultimoAviso, type AvisoDado, type VisitaAviso } from '../../lib/avisoVisita'
import { citaTexto, type TipoAviso } from '../../lib/plantillasAviso'
import { textoDestino } from '../../lib/contactoAviso'
import { fechaCorta } from '../../lib/vencimientos'

const RESPUESTA: Record<string, { texto: string; tono: TonoInsignia }> = {
  PENDIENTE: { texto: 'Por confirmar', tono: 'neutra' },
  CONFIRMADA: { texto: 'Confirmada', tono: 'ok' },
  SIN_RESPUESTA: { texto: 'Sin respuesta', tono: 'aviso' },
  APLAZADA: { texto: 'Aplazada', tono: 'info' },
}

export function InsigniasVisita({ v, disponible, conRespuesta = true }: { v: VisitaAviso; disponible: boolean; conRespuesta?: boolean }) {
  const u = ultimoAviso(v.aviso)
  const r = RESPUESTA[v.confirmacion] ?? RESPUESTA.PENDIENTE
  const e = v.aviso.estado
  return (
    <span className="av-insignias">
      {disponible && (e === 'CAMBIO' ? <Insignia tono="error">Hay que avisar del cambio</Insignia>
        : e === 'AVISADA' && u ? <Insignia tono="info">Avisada por {TEXTO_MEDIO[u.medio]}</Insignia>
        : e === 'SIN_AVISAR' && v.confirmacion !== 'APLAZADA' && !v.cancelada ? <Insignia>Sin avisar</Insignia> : null)}
      {v.cancelada ? <Insignia>Cancelada</Insignia> : conRespuesta && <Insignia tono={r.tono}>{r.texto}</Insignia>}
    </span>
  )
}

const QUE: Record<TipoAviso, (a: AvisoDado) => string> = {
  VISITA: (a) => `se anunció el ${citaTexto(a)}`,
  CAMBIO: (a) => `se dijo el cambio al ${citaTexto(a)}`,
  APLAZAMIENTO: (a) => `se dijo que se aplazaba la del ${citaTexto(a)}`,
  CANCELACION: (a) => `se dijo que no se hacía la del ${citaTexto(a)}`,
}
const COMO: Record<AvisoDado['medio'], string> = { TELEFONO: 'Por teléfono', WHATSAPP: 'Por WhatsApp', CORREO: 'Por correo' }

function LineaAviso({ a }: { a: AvisoDado }) {
  const cuando = new Date(a.avisado_en)
  const hora = cuando.toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' })
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(cuando)
  return <>{COMO[a.medio]} a {textoDestino(a.destinatario)}: {QUE[a.tipo](a)}. {a.autor ? `${a.autor}, ` : ''}{fechaCorta(dia)} a las {hora}.</>
}

/** Qué se le dijo y qué ha cambiado, el último aviso y, si hay más, el historial. */
export function DetalleAviso({ v }: { v: VisitaAviso }) {
  const u = ultimoAviso(v.aviso)
  if (!u) return null
  const ahora = citaTexto({ fecha: v.fecha, hora: v.cita_hora })
  const c = v.aviso.cambio
  return (
    <div className="av-detalle">
      {c && (
        <p className="av-cambio" role="note">
          Al cliente se le dijo el {citaTexto(u)}.{' '}
          {c === 'FECHA' ? `Ahora es el ${ahora}.` : c === 'APLAZADA' ? 'La visita se ha aplazado y aún no tiene fecha nueva.' : 'La visita se ha cancelado.'}
          {c === 'FECHA' && v.confirmacion === 'CONFIRMADA' && ' Está marcada como confirmada: comprueba que le vale la nueva fecha.'}
        </p>
      )}
      <p className="av-ultimo"><LineaAviso a={u} /></p>
      {v.aviso.avisos.length > 1 && (
        <details>
          <summary>Ver los {v.aviso.avisos.length} avisos</summary>
          <ol>{v.aviso.avisos.map((a) => <li key={a.id}><LineaAviso a={a} /></li>)}</ol>
        </details>
      )}
    </div>
  )
}
