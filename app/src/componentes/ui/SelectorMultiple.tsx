// Desplegable de selección múltiple: se ve como un desplegable normal («Todas», «P1, P2», «3 zonas»)
// y al abrirlo muestra casillas para marcar varios valores a la vez. Ninguno marcado = todos.
// Teclado: Intro o Espacio abre; Tab recorre las casillas; Escape cierra y devuelve el foco al botón.
import { useEffect, useId, useRef, useState } from 'react'

export type OpcionMultiple = { valor: string; texto: string }
export type GrupoMultiple = { opcionPrincipal?: OpcionMultiple; opciones: OpcionMultiple[] }

export function SelectorMultiple({ etiqueta, grupos, valores, cambiar, textoTodos = 'Todos', unidad }: {
  etiqueta: string
  grupos: GrupoMultiple[]
  valores: readonly string[]
  cambiar: (v: string[]) => void
  /** Lo que se ve sin nada marcado: «Todos», «Todas». */
  textoTodos?: string
  /** Para el resumen de 3 o más: «estados», «prioridades», «zonas». */
  unidad: string
}) {
  const [abierto, setAbierto] = useState(false)
  const caja = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const idEtiqueta = useId()
  const idLista = useId()
  const gruposConOpciones = grupos.map((g) => ({
    ...g,
    opciones: g.opcionPrincipal ? [g.opcionPrincipal, ...g.opciones] : g.opciones,
  }))
  const todas = gruposConOpciones.flatMap((g) => g.opciones)
  const marcados = new Set(valores)
  const textoDe = (v: string) => todas.find((o) => o.valor === v)?.texto ?? v
  // Resumen corto: el código si el texto lleva «código · nombre».
  const corto = (v: string) => textoDe(v).split(' · ')[0]
  const resumen = valores.length === 0 ? textoTodos
    : valores.length <= 2 ? valores.map(corto).join(', ')
    : `${valores.length} ${unidad}`

  useEffect(() => {
    if (!abierto) return
    const fuera = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false) }
    document.addEventListener('mousedown', fuera)
    // Al abrir, el foco va a la primera casilla.
    caja.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus()
    return () => document.removeEventListener('mousedown', fuera)
  }, [abierto])

  const alternar = (v: string, si: boolean) => {
    const s = new Set(valores)
    if (si) s.add(v); else s.delete(v)
    // Se conserva el orden de las opciones, no el de los clics.
    cambiar(todas.map((o) => o.valor).filter((x) => s.has(x)))
  }

  return (
    <div className="selector-multiple" ref={caja}
         onKeyDown={(e) => { if (e.key === 'Escape' && abierto) { e.stopPropagation(); setAbierto(false); boton.current?.focus() } }}>
      <span id={idEtiqueta} className="selector-multiple-etiqueta">{etiqueta}</span>
      <button ref={boton} type="button" className="selector-multiple-boton" aria-haspopup="true" aria-expanded={abierto}
              aria-controls={idLista} aria-labelledby={`${idEtiqueta} ${idEtiqueta}-valor`} onClick={() => setAbierto((a) => !a)}>
        <span id={`${idEtiqueta}-valor`} className={valores.length ? undefined : 'suave'}>{resumen}</span>
      </button>
      {abierto && (
        <div id={idLista} className="selector-multiple-lista" role="group" aria-label={etiqueta}>
          <button type="button" className="enlace selector-multiple-todos" disabled={valores.length === 0}
                  onClick={() => { cambiar([]); setAbierto(false); boton.current?.focus() }}>
            {textoTodos} (quitar este filtro)
          </button>
          {gruposConOpciones.map((g, i) => (
            <fieldset key={g.opcionPrincipal?.valor ?? i}
                      className={g.opcionPrincipal ? 'selector-multiple-jerarquia' : undefined}
                      aria-labelledby={g.opcionPrincipal ? `${idLista}-grupo-${i}` : undefined}>
              {g.opciones.map((o) => (
                <label key={o.valor} className="selector-multiple-opcion">
                  <input type="checkbox" checked={marcados.has(o.valor)} onChange={(e) => alternar(o.valor, e.target.checked)} />
                  <span id={o === g.opcionPrincipal ? `${idLista}-grupo-${i}` : undefined}>{o.texto}</span>
                </label>
              ))}
            </fieldset>
          ))}
          <button type="button" className="secundario selector-multiple-cerrar" onClick={() => { setAbierto(false); boton.current?.focus() }}>
            Listo
          </button>
        </div>
      )}
    </div>
  )
}
