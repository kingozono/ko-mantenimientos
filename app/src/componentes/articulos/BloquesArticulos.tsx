// Datos → Artículos → Agrupar por familia o por grupo/modelo (administración, 24/12/2026). Cada bloque enseña nombre, código y cuántos
// artículos tiene de los que se están viendo, y se abre y se cierra. Los cerrados no pintan sus artículos: así va fluido. [C-PC]
import { useId, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Articulo } from '../../lib/articulos'
import type { Bloque, Orden, Sentido } from '../../lib/articulosLista'
import { TEXTO, type Que } from '../../lib/clasificacionArticulos'
import { ListaArticulos } from './ListaArticulos'

/** Hasta aquí, lo que se busca se enseña ya abierto. */
const ABIERTOS_SOLOS = 60

export function BloquesArticulos({ que, bloques, buscando, cliente, por, sentido, alOrdenar, alEditar }: {
  que: Que; bloques: Bloque[]; buscando: string
  cliente: SupabaseClient; por: Orden; sentido: Sentido; alOrdenar: (por: Orden, sentido: Sentido) => void; alEditar: (a: Articulo) => void
}) {
  const id = useId()
  // Lo que se abre o se cierra a mano manda, pero solo mientras se busca lo mismo.
  const [mano, setMano] = useState<{ q: string; todo: boolean | null; m: Record<string, boolean> }>({ q: buscando, todo: null, m: {} })
  const vale = mano.q === buscando ? mano : { q: buscando, todo: null, m: {} as Record<string, boolean> }
  const deEntrada = bloques.length === 1 || (buscando !== '' && bloques.reduce((n, b) => n + b.lista.length, 0) <= ABIERTOS_SOLOS)
  const abierto = (b: Bloque) => vale.m[b.clave] ?? vale.todo ?? deEntrada
  const todos = bloques.every(abierto)
  return (
    <div className="art-bloques">
      <div className="art-bloques-barra">
        <p className="suave">En {bloques.length} {bloques.length === 1 ? 'bloque' : 'bloques'}</p>
        <button type="button" className="secundario" onClick={() => setMano({ q: buscando, todo: !todos, m: {} })}>{todos ? 'Cerrar todo' : 'Abrir todo'}</button>
      </div>
      {bloques.map((b, i) => {
        const si = abierto(b), n = b.lista.length
        return (
          <section key={b.clave} className="art-bloque" aria-labelledby={`${id}-${i}`}>
            <h2>
              <button type="button" id={`${id}-${i}`} aria-expanded={si} aria-controls={si ? `${id}-${i}-l` : undefined} onClick={() => setMano({ ...vale, m: { ...vale.m, [b.clave]: !si } })}>
                <span className="art-bloque-flecha" aria-hidden="true">{si ? '▾' : '▸'}</span>
                <span className="art-bloque-nombre">{b.nombre}
                  {(b.codigo || b.encima) && <span className="art-bloque-mas">{[b.codigo && `Código ${b.codigo}`, b.encima && `${TEXTO[que].de} ${b.encima}`].filter(Boolean).join(' · ')}</span>}
                </span>
                <span className="art-bloque-cuantos">{n.toLocaleString('es-ES')} {n === 1 ? 'artículo' : 'artículos'}</span>
              </button>
            </h2>
            {si && <div id={`${id}-${i}-l`}><ListaArticulos cliente={cliente} lista={b.lista} por={por} sentido={sentido} alOrdenar={alOrdenar} alEditar={alEditar} enBloque /></div>}
          </section>
        )
      })}
    </div>
  )
}
