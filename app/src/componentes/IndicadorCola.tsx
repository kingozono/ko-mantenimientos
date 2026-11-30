import { Link } from 'react-router-dom'
import { useCola } from '../lib/cola/ProveedorCola'

/** En la cabecera: cuántas anotaciones quedan sin enviar. */
export function IndicadorCola() {
  const { pendientes, anotaciones } = useCola()
  const rechazadas = anotaciones.filter((a) => a.estado === 'RECHAZADA').length
  if (pendientes === 0 && rechazadas === 0) return null
  return (
    <Link to="/anotaciones" className={`chip-cola${rechazadas ? ' chip-alerta' : ''}`}>
      {pendientes > 0 && `${pendientes} sin enviar`}
      {pendientes > 0 && rechazadas > 0 && ' · '}
      {rechazadas > 0 && `${rechazadas} no aplicada${rechazadas > 1 ? 's' : ''}`}
    </Link>
  )
}
