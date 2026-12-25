// Elegir una familia de artículos en una lista corta: con su sitio en el árbol («Repuestos › Filtros»). Solo las activas y la ya puesta.
import { arbolApartados, type Apartado } from '../lib/clasificacionArticulos'

export function SelectorFamilia({ familias, valor, vacio, etiqueta, nombre, desactivado, alCambiar }: {
  familias: Apartado[]; valor: number | null; vacio: string; etiqueta: string
  /** Nombre accesible, si la etiqueta sola no distingue la fila. */
  nombre?: string; desactivado?: boolean; alCambiar: (id: number | null) => void
}) {
  const arbol = arbolApartados(familias)
  return (
    <label className="campo">{etiqueta}
      <select aria-label={nombre} value={valor ?? ''} disabled={desactivado} onChange={(e) => alCambiar(e.target.value ? Number(e.target.value) : null)}>
        <option value="">{vacio}</option>
        {arbol.enOrden.filter(({ f }) => f.activo || f.id === valor).map(({ f }) => <option key={f.id} value={f.id}>{arbol.ruta(f)}{f.activo ? '' : ' (desactivada)'}</option>)}
      </select>
    </label>
  )
}
