// Cabecera de las pantallas de un trabajo del técnico (recogida, entrega, mantenimiento en el centro): «T-xxxxx · Tipo»,
// cliente y centro, y el plan debajo. Igual que las tarjetas de «Mis trabajos» y de la Ruta (maquetas del 20/12/2026).
// Solo apariencia: no lee nada. El tipo sale del catálogo de tipos (lib/tiposTrabajo), no de una lista escrita aquí.
import type { ReactNode } from 'react'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { nombreTipo } from '../lib/tiposTrabajo'
import { TEXTO_SIN_PLAN } from '../lib/vencimientos'

export function CabeceraTrabajo({ etiqueta, trabajoId, tipo, cliente, centro, planId, accion }: {
  /** Qué se hace en esta pantalla («Recogida», «Entrega»…). */
  etiqueta: string
  trabajoId: number
  /** `trabajos.tipo`; sin los datos del trabajo (sin cobertura y sin copia), sin tipo. */
  tipo?: string | null
  cliente?: string | null
  centro?: string | null
  /** undefined: sin datos del trabajo (no se pinta la línea); null o vacío: el trabajo no tiene plan. */
  planId?: string | null
  accion?: ReactNode
}) {
  const lugar = [cliente, centro].filter(Boolean).join(' · ')
  return (
    <header className="cab-trabajo">
      <div className="cab-trabajo-arriba">
        <span className="seccion-etiqueta">{etiqueta}</span>
        {accion}
      </div>
      <h1>{codigoTrabajo(trabajoId)}{tipo ? ` · ${nombreTipo(tipo)}` : ''}</h1>
      {lugar && <p className="cab-trabajo-lugar">{lugar}</p>}
      {planId !== undefined && <p className="cab-trabajo-plan">{planId ? <>Plan <span className="mono">{planId}</span></> : TEXTO_SIN_PLAN}</p>}
    </header>
  )
}
