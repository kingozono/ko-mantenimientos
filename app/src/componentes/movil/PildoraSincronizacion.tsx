// Móvil V1.2 · 1A (validado por administración el 23/12/2026): píldora de sincronización en la cabecera del técnico.
// Lee la cola real (las anotaciones guardadas en este móvil) y la conexión; lleva a «Enviado» (/anotaciones).
// Siempre con texto, nunca solo color: «Al día» · «n pendientes» · «Sin red · n» · «n no aplicadas». [C-MÓVIL]
import { Link } from 'react-router-dom'
import { useColaSiHay } from '../../lib/cola/ProveedorCola'
import { useEnLinea } from '../EstadoConexion'

export type EstadoSincronizacion = { tono: 'ok' | 'aviso' | 'alerta'; texto: string; icono: 'nube' | 'sin-red' | 'aviso' }

/** Qué dice la píldora. Sin red manda (lo que se anote se queda en el móvil); con red, lo no aplicado antes que lo pendiente. */
export function estadoSincronizacion(enLinea: boolean, pendientes: number, rechazadas: number): EstadoSincronizacion {
  if (!enLinea) return { tono: 'aviso', texto: `Sin red · ${pendientes}`, icono: 'sin-red' }
  if (rechazadas > 0) return { tono: 'alerta', texto: `${rechazadas} no aplicada${rechazadas > 1 ? 's' : ''}`, icono: 'aviso' }
  if (pendientes > 0) return { tono: 'ok', texto: `${pendientes} pendiente${pendientes > 1 ? 's' : ''}`, icono: 'nube' }
  return { tono: 'ok', texto: 'Al día', icono: 'nube' }
}

const TRAZOS = {
  nube: ['M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.5 4.25 4.25 0 0 0 7 18Z'],
  'sin-red': ['M7 18h10a4 4 0 0 0 1.8-.43', 'M20.6 14.6A4 4 0 0 0 17.5 10a6 6 0 0 0-7.4-4.7', 'M6.1 9.5A4.25 4.25 0 0 0 7 18', 'M3 3l18 18'],
  aviso: ['M12 3 2 20h20Z', 'M12 10v4', 'M12 17h.01'],
} as const

export function PildoraSincronizacion() {
  const cola = useColaSiHay()
  const enLinea = useEnLinea()
  // Sin cola (pantalla montada sola en pruebas): solo se avisa de que no hay red.
  if (!cola && enLinea) return null
  const pendientes = cola?.pendientes ?? 0
  const rechazadas = cola ? cola.anotaciones.filter((a) => a.estado === 'RECHAZADA').length : 0
  const e = estadoSincronizacion(enLinea, pendientes, rechazadas)
  return (
    <Link to="/anotaciones" className={`pildora-sinc pildora-sinc-${e.tono}`} aria-label={`${e.texto}. Abrir Enviado`} title="Abrir Enviado"
      data-estado={e.icono}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round"
        strokeLinejoin="round" aria-hidden="true" focusable="false">
        {TRAZOS[e.icono].map((d) => <path key={d} d={d} />)}
      </svg>
      <span>{e.texto}</span>
    </Link>
  )
}
