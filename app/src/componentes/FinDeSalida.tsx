// Confirmar el fin de una salida (#279; 30/12/2026): qué se ha quedado sin hacer y, visita a visita, posponerla antes de terminar.
// Una visita solo se puede posponer con la salida abierta: por eso se ofrece aquí. No da por entregado ni por recogido nada.
import { useState } from 'react'
import { FormPosponer } from './FormPosponer'
import { faltaEnParada, type ParadaEdicion } from '../lib/salidas'
import type { MotivoAplazamiento } from '../lib/posponer'
import { fechaCorta } from '../lib/resumenPlanMovil'

export function FinDeSalida({ pendientes, aMedias, etiqueta, futura, ocupado, alPosponer, alTerminar, alVolver, ayuda }: {
  /** null = no se ha podido comprobar. */
  pendientes: ParadaEdicion[] | null
  /** Recogidas con equipos ya recogidos: no se posponen (null = no se ha podido comprobar). */
  aMedias: Set<number> | null
  etiqueta: (p: ParadaEdicion) => string
  /** Fecha de la salida si todavía no ha llegado. */
  futura: string | null
  ocupado: boolean
  alPosponer: (p: ParadaEdicion, motivo: MotivoAplazamiento, notas: string) => Promise<void>
  alTerminar: () => void; alVolver: () => void
  ayuda: { terminar: string; volver: string }
}) {
  const [posponiendo, setPosponiendo] = useState<number | null>(null)
  const n = pendientes?.length ?? 0
  return (
    <div className="aviso-confirmar" role="alertdialog" aria-label="Confirmar fin de salida">
      {futura && <p><strong>Esta salida es del {fechaCorta(futura)} y aún no ha llegado ese día.</strong></p>}
      {pendientes === null ? <p>No se ha podido comprobar si quedan paradas sin registrar. ¿Terminar la salida igualmente?</p>
        : n === 0 ? <p>No queda ninguna parada sin registrar ni sin posponer.</p>
        : (
          <>
            <p>{n === 1 ? 'Queda 1 parada sin registrar' : `Quedan ${n} paradas sin registrar`}. Terminar la salida no entrega ni recoge nada:
              solo entran en el taller los equipos que ya constan recogidos. Si no se ha podido hacer la visita, posponla antes: después de terminar ya no se puede.</p>
            <ul>
              {pendientes.map((p) => (
                <li key={p.id}>
                  <span className="mono">{p.plan_id}</span> {etiqueta(p)} · {faltaEnParada(p)}{' '}
                  {p.id !== undefined && aMedias?.has(p.id) && <strong>Ya hay equipos recogidos: esos entran en el taller al terminar; el resto sigue en el cliente.</strong>}
                  {p.id !== undefined && aMedias !== null && !aMedias.has(p.id) && posponiendo !== p.id && (
                    <button type="button" className="secundario" disabled={ocupado} aria-label={`Posponer ${p.plan_id}`} onClick={() => setPosponiendo(p.id!)}>Posponer</button>
                  )}
                  {p.id !== undefined && aMedias !== null && !aMedias.has(p.id) && posponiendo === p.id && (
                    <FormPosponer etiqueta={`Posponer la parada ${p.plan_id}`} onCancelar={() => setPosponiendo(null)}
                      onPosponer={async (motivo, notas) => { await alPosponer(p, motivo, notas); setPosponiendo(null) }} />
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      <div className="botones">
        <button type="button" className={n > 0 || futura ? 'secundario' : undefined} onClick={alTerminar} disabled={ocupado} title={ayuda.terminar}>
          {pendientes !== null && n === 0 && !futura ? 'Terminar la salida' : 'Terminar igualmente'}</button>
        <button type="button" className="secundario" onClick={alVolver} disabled={ocupado} title={ayuda.volver}>Volver</button>
      </div>
    </div>
  )
}
