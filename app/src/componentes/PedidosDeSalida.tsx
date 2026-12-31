// Pedidos de una salida (30/12/2026, administración): solo los que faltan. Antes el botón llevaba TODOS los planes a «Preparar pedidos»,
// también los que ya tenían pedido; con el trabajo ya cerrado, eso habría abierto otro mantenimiento y duplicado el pedido en el ERP.
import { Link } from 'react-router-dom'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { pedidosQueFaltan, type ParadaPedido, type PedidosHechos } from '../lib/pedidoParada'

export function PedidosDeSalida({ hechos, paradas }: {
  /** null = aún no se sabe, o no se ha podido leer. */
  hechos: PedidosHechos | null
  paradas: (ParadaPedido & { accion: string; cancelada_en?: string | null })[]
}) {
  if (!hechos) return <span className="suave pequeno">Pedidos: sin comprobar</span>
  const { trabajos, planes } = pedidosQueFaltan(hechos, paradas)
  if (trabajos.length + planes.length === 0) return <span className="estado estado-verde">Todos los pedidos hechos</span>
  return (
    <>
      {trabajos.map((t) => (
        <Link key={t} className="boton secundario" to={`/pedidos/borradores/${t}`} title="Prepara el pedido de este trabajo ya abierto; no abre otro">
          Preparar pedido {codigoTrabajo(t)}</Link>
      ))}
      {planes.length > 0 && (
        <Link className="boton secundario" to={`/pedidos/preparar?planes=${encodeURIComponent(planes.join(','))}`}
              title="Abre el trabajo de cada plan que aún no lo tiene y prepara su pedido">
          {planes.length === 1 ? 'Preparar 1 pedido que falta' : `Preparar ${planes.length} pedidos que faltan`}</Link>
      )}
    </>
  )
}
