// #540 · Marca de urgencia (todos la ven) y su edición (Oficina y Administración, en la ficha del trabajo).
// Aspecto: la palabra con un icono pequeño y, en las tarjetas, una barra lateral fina del mismo color. Normal no lleva
// marca, para no llenar la pantalla de color.
import { useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { hoyMadrid, marcarUrgencia, nivelNormal, seDestaca, tonoUrgencia, type NivelUrgencia, type UrgenciaTrabajo } from '../lib/urgencia'

const fecha = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })

/** La palabra («Urgente», «Alta»), con «hasta dd/mm» si caduca. Nada si es Normal o no hay datos. */
export function MarcaUrgencia({ nivel, catalogo, hasta }: { nivel: NivelUrgencia | null; catalogo: NivelUrgencia[] | null; hasta?: string | null }) {
  if (!catalogo || !seDestaca(nivel, catalogo)) return null
  const tono = tonoUrgencia(nivel)
  return (
    <span className={`marca-urgencia ${tono ?? ''}`}>
      <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        {tono === 'urgente' ? <><circle cx="8" cy="8" r="6.5" /><path d="M8 4.5v4M8 11v.01" /></> : <><circle cx="8" cy="8" r="6.5" /><path d="M8 11V5M5.5 7.5 8 5l2.5 2.5" /></>}
      </svg>
      {nivel!.nombre}{hasta ? ` · hasta ${fecha(hasta)}` : ''}
    </span>
  )
}

/** Clase para la barra lateral de una tarjeta o fila según su urgencia. */
export const claseUrgencia = (nivel: NivelUrgencia | null, catalogo: NivelUrgencia[] | null) =>
  catalogo && seDestaca(nivel, catalogo) ? ` con-urgencia ${tonoUrgencia(nivel) ?? ''}` : ''

/** Ficha del trabajo: elegir el nivel y, si se quiere, hasta qué día vale. Solo trabajos abiertos. */
export function EditarUrgencia({ cliente, usuarioId, trabajoId, catalogo, actual, alGuardar }: {
  cliente: SupabaseClient; usuarioId: string; trabajoId: number; catalogo: NivelUrgencia[]; actual: UrgenciaTrabajo; alGuardar: () => void
}) {
  const [nivel, setNivel] = useState(actual.urgencia)
  const [conFecha, setConFecha] = useState(!!actual.urgencia_hasta)
  const [hasta, setHasta] = useState(actual.urgencia_hasta ?? '')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  const hoy = hoyMadrid()
  const elegido = catalogo.find((n) => n.codigo === nivel) ?? nivelNormal(catalogo)
  const admite = !!elegido?.admite_caducidad
  const fechaFinal = admite && conFecha ? hasta || null : null
  const sinCambios = nivel === actual.urgencia && fechaFinal === (actual.urgencia_hasta ?? null)
  const fechaMal = admite && conFecha && (!hasta || hasta < hoy)

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    setOcupado(true); setError(null)
    const r = await marcarUrgencia(cliente, usuarioId, clave.current.para(JSON.stringify([nivel, fechaFinal])), trabajoId, nivel, fechaFinal)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); alGuardar(); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <form className="editar-urgencia" onSubmit={(e) => void enviar(e)} aria-label="Urgencia del trabajo">
      <fieldset disabled={ocupado}>
        <legend>Urgencia</legend>
        <div className="opciones-urgencia">
          {catalogo.map((n) => (
            <label key={n.codigo} className={`opcion-urgencia ${tonoUrgencia(n) ?? 'normal'}${nivel === n.codigo ? ' elegida' : ''}`}>
              <input type="radio" name="urgencia" value={n.codigo} checked={nivel === n.codigo} onChange={() => setNivel(n.codigo)} />
              {n.nombre}
            </label>
          ))}
        </div>
        {admite && (
          <div className="caducidad-urgencia">
            <label className="filtro-casilla">
              <input type="checkbox" checked={conFecha} onChange={(e) => setConFecha(e.target.checked)} />
              Que deje de ser {elegido!.nombre.toLowerCase()} después de un día
            </label>
            {conFecha && (
              <label className="campo">Vale hasta el
                <input type="date" value={hasta} min={hoy} onChange={(e) => setHasta(e.target.value)} />
              </label>
            )}
            {!conFecha && <p className="suave pequeno">Sin fecha, se queda así hasta que alguien la cambie.</p>}
          </div>
        )}
        <button type="submit" disabled={sinCambios || fechaMal}>{ocupado ? 'Guardando…' : 'Guardar urgencia'}</button>
        {fechaMal && <p className="aviso-linea pequeno">Elige un día de hoy en adelante.</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </fieldset>
    </form>
  )
}
