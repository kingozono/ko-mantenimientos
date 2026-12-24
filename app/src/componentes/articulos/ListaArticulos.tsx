// Datos → Artículos: la lista, solo con lo importante (administración, 23/12/2026). Al pulsar una fila se abre debajo todo lo
// demás. Con miles de artículos se pintan de 100 en 100. [C-PC]
import { Fragment, useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { euros, type Articulo } from '../../lib/articulos'
import type { Orden, Sentido } from '../../lib/articulosLista'
import { Insignia } from '../ui/Piezas'
import { DetalleArticulo } from './DetalleArticulo'

const POR_PAGINA = 100
const COLUMNAS: { orden: Orden | null; texto: string; clase: string }[] = [
  { orden: 'codigo', texto: 'Código', clase: 'art-c-codigo' }, { orden: 'descripcion', texto: 'Descripción', clase: 'art-c-descripcion' },
  { orden: null, texto: 'Familia', clase: 'art-c-familia' }, { orden: 'pvp', texto: 'PVP', clase: 'art-c-pvp' },
]

export function ListaArticulos({ cliente, lista, por, sentido, alOrdenar, alEditar, enBloque = false }: {
  /** Ya buscada, filtrada y ordenada. Cambia de identidad solo cuando cambia lo que se ve. */
  lista: Articulo[]
  cliente: SupabaseClient; por: Orden; sentido: Sentido
  alOrdenar: (por: Orden, sentido: Sentido) => void; alEditar: (a: Articulo) => void
  /** Dentro de una familia o de un grupo: sin cabeceras de columna (se ordena arriba, para todos los bloques a la vez). */
  enBloque?: boolean
}) {
  const [hasta, setHasta] = useState(POR_PAGINA)
  const [abierto, setAbierto] = useState<number | null>(null)
  useEffect(() => { setHasta(POR_PAGINA) }, [lista])

  return (
    <>
      <table className={`art-tabla${enBloque ? ' en-bloque' : ''}`}>
        <thead>
          <tr>
            {COLUMNAS.map((c) => (
              <th key={c.texto} scope="col" className={c.clase} aria-sort={c.orden === por ? (sentido === 'asc' ? 'ascending' : 'descending') : undefined}>
                {c.orden ? (
                  <button type="button" onClick={() => alOrdenar(c.orden!, c.orden === por && sentido === 'asc' ? 'desc' : 'asc')}>
                    {c.texto}<span aria-hidden="true">{c.orden === por ? (sentido === 'asc' ? ' ↑' : ' ↓') : ' ↕'}</span>
                  </button>
                ) : c.texto}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lista.slice(0, hasta).map((a) => {
            const esta = abierto === a.id
            return (
              <Fragment key={a.id}>
                {/* Toda la fila se puede pulsar; para el teclado y el lector de pantalla, el botón es la descripción. */}
                <tr className={`art-fila${esta ? ' abierta' : ''}${a.vigente ? '' : ' apagada'}`}
                  onClick={() => { if (!window.getSelection()?.toString()) setAbierto(esta ? null : a.id) }}>
                  <td className="art-c-codigo">{a.codigo}</td>
                  <td className="art-c-descripcion">
                    <button type="button" aria-expanded={esta} aria-controls={esta ? `art-${a.id}` : undefined}>{a.descripcion}</button>
                    {a.es_servicio && <Insignia tono="info">Servicio</Insignia>}
                    {a.origen === 'MANUAL' && <Insignia tono="aviso">Pendiente de Líder</Insignia>}
                    {!a.vigente && <Insignia tono="neutra">No vigente</Insignia>}
                  </td>
                  <td className="art-c-familia">{a.familia_nombre ?? a.familia_codigo ?? ''}</td>
                  <td className="art-c-pvp">
                    {a.pvp_centimos == null ? <span className="suave">Sin precio</span> : <>{euros(a.pvp_centimos)}{a.unidad && <span className="art-unidad"> / {a.unidad}</span>}</>}
                  </td>
                </tr>
                {esta && <tr id={`art-${a.id}`} className="art-fila-detalle"><td colSpan={4}><DetalleArticulo cliente={cliente} a={a} alEditar={() => alEditar(a)} /></td></tr>}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      {lista.length > hasta && (
        <div className="arbol-mas">
          <button type="button" className="secundario" onClick={() => setHasta(hasta + POR_PAGINA)}>Mostrar más</button>
          <span className="suave">Se ven {hasta} de {lista.length.toLocaleString('es-ES')}.</span>
        </div>
      )}
    </>
  )
}
