// «Terminar trabajo»: el único enlace al formulario de cierre de los tipos nuevos (INC, DIA, REM, FAB, ALQ, INT), compartido por la ruta del día,
// el Taller y «Mis trabajos» (P1-3 sobre #508: un trabajo sin parada geográfica también tiene que poder cerrarse). [C-MÓVIL]
// Al pintarse guarda una copia de lectura del trabajo en este móvil para poder abrir el formulario sin red (P1-2). No crea rutas nuevas:
// lleva a la misma `trabajos/:id/cerrar`. No se pinta si el tipo no se cierra desde el móvil.
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { guardarInstantaneaCierre, seCierraEnMovil, type TrabajoACerrar } from '../lib/cerrarTipoNuevo'

export function EnlaceTerminar({ usuarioId, trabajo, className }: {
  usuarioId: string
  trabajo: { id: number; tipo: string; cliente?: string; centro?: string; plan_id?: string | null }
  className?: string
}) {
  const cierra = seCierraEnMovil(trabajo.tipo)
  const { id, tipo, cliente = '', centro = '', plan_id = null } = trabajo
  useEffect(() => {
    if (!cierra) return
    const t: TrabajoACerrar = { id, tipo, estado: 'ABIERTO', cliente, centro, plan_id }
    guardarInstantaneaCierre(usuarioId, t)
  }, [cierra, usuarioId, id, tipo, cliente, centro, plan_id])
  if (!cierra) return null
  return <Link className={className} to={`/trabajos/${id}/cerrar`}>Terminar trabajo</Link>
}
