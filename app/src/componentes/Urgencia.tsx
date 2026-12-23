// #540 · Marca de urgencia (todos la ven) y su edición (Oficina y Administración, en la ficha del trabajo).
// Aspecto: la palabra con su símbolo (el mismo en móvil y PC) y, en las tarjetas, una barra lateral fina del mismo color. Normal no lleva
// marca, para no llenar la pantalla de color.
import { useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { hoyMadrid, marcarUrgencia, nivelNormal, seDestaca, tonoUrgencia, useUrgenciaDe, type NivelUrgencia, type UrgenciaTrabajo } from '../lib/urgencia'

const fecha = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })

/** El símbolo de cada nivel, el mismo en el móvil y en el ordenador: Urgente «!», Alta flecha arriba, Normal raya. */
export function IconoUrgencia({ tono }: { tono: 'urgente' | 'alta' | 'normal' }) {
  return (
    <svg className="icono-urgencia" aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="8" r="6.5" />
      {tono === 'urgente' ? <path d="M8 4.5v4M8 11v.01" /> : tono === 'alta' ? <path d="M8 11V5M5.5 7.5 8 5l2.5 2.5" /> : <path d="M5 8h6" />}
    </svg>
  )
}

/** La palabra («Urgente», «Alta») con su símbolo, y «hasta dd/mm» si caduca. Normal solo se muestra con `conNormal`
 *  (en la ficha del trabajo); en listas no lleva marca, para no llenar la pantalla. */
export function MarcaUrgencia({ nivel, catalogo, hasta, conNormal = false }: { nivel: NivelUrgencia | null; catalogo: NivelUrgencia[] | null; hasta?: string | null; conNormal?: boolean }) {
  if (!catalogo || !nivel) return null
  const destaca = seDestaca(nivel, catalogo)
  if (!destaca && !conNormal) return null
  const tono = destaca ? (tonoUrgencia(nivel) ?? 'alta') : 'normal'
  return (
    <span className={`marca-urgencia ${tono}`}>
      <IconoUrgencia tono={tono} />
      {nivel.nombre}{destaca && hasta ? ` · hasta ${fecha(hasta)}` : ''}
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
              <IconoUrgencia tono={tonoUrgencia(n) ?? 'normal'} />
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

/** Aviso de que la urgencia no se ha podido comprobar (o puede estar desactualizada). Sin aviso, no pinta nada. */
export function AvisoUrgencia({ aviso }: { aviso: string | null }) {
  if (!aviso) return null
  return <p className="aviso-linea aviso-urgencia" role="status">{aviso}</p>
}

/** Urgencia de UN trabajo para las pantallas del técnico (cabecera de recogida, entrega, mantenimiento en el centro y
 *  cierre; puesta al día del móvil, 22/12/2026). Solo se ve si destaca (Urgente, Alta): Normal no lleva marca. Sin la parte
 *  de la base, nada; si no se ha podido comprobar, lo dice en una línea (como en las listas). */
export function UrgenciaDelTrabajo({ cliente, trabajoId }: { cliente: SupabaseClient; trabajoId: number }) {
  const { marcas, aviso } = useUrgenciaDe(cliente, [trabajoId])
  const guardada = marcas?.guardada(trabajoId) ?? null
  const nivel = marcas?.de(trabajoId) ?? null
  const destaca = !!marcas && seDestaca(nivel, marcas.catalogo)
  if (!destaca && !aviso) return null
  return (
    <div className="urgencia-del-trabajo">
      {destaca && <MarcaUrgencia nivel={nivel} catalogo={marcas!.catalogo} hasta={guardada?.urgencia_hasta} />}
      {/* Sin role="status": la pantalla ya tiene su propio aviso de cobertura y no se anuncia dos veces. */}
      {aviso && <p className="aviso-linea aviso-urgencia pequeno">{aviso}</p>}
    </div>
  )
}
