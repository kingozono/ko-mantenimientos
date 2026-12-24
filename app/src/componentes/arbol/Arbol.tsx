// Árbol de Datos (Zonas, Clientes, Centros y Planes): una lista dentro de otra; cada rama se abre y se cierra con su botón
// (clic, Intro o Espacio; `aria-expanded`) y el nombre es un enlace a la ficha. No lee ni escribe datos. [C-PC]
// Estilos en estilos/datos-arbol.css.
import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Resalta en `texto` la parte que coincide con `q` (sin distinguir mayúsculas ni tildes). */
export function resaltar(texto: string, q: string): ReactNode {
  const base = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const b = base(q.trim())
  // Las tildes se quitan carácter a carácter: las posiciones de `base(texto)` y `texto` coinciden salvo en letras
  // compuestas; si no cuadra, se resalta todo.
  const t = base(texto)
  const i = b ? t.indexOf(b) : -1
  if (i < 0) return texto
  if (t.length !== texto.length) return <mark>{texto}</mark>
  return <>{texto.slice(0, i)}<mark>{texto.slice(i, i + b.length)}</mark>{texto.slice(i + b.length)}</>
}

export type Ramas = { busqueda: string; abierta: (clave: string) => boolean; poner: (clave: string, abrir: boolean) => void; todo: (abrir: boolean) => void }
type AMano = { q: string; todo: boolean | null; m: ReadonlyMap<string, boolean> }

/**
 * Qué ramas están abiertas. Lo que la persona abre o cierra a mano manda sobre lo que abre la búsqueda, pero solo dentro de la
 * misma búsqueda: al cambiar el texto se olvida y la búsqueda nueva abre sus ramas.
 */
export function useRamas(q: string, abiertasBusqueda: ReadonlySet<string> | undefined): Ramas {
  const busqueda = q.trim()
  const [estado, setEstado] = useState<AMano>(() => ({ q: busqueda, todo: null, m: new Map() }))
  const vale = estado.q === busqueda
  return {
    busqueda,
    abierta: (c) => (vale ? estado.m.get(c) ?? estado.todo : null) ?? abiertasBusqueda?.has(c) ?? false,
    poner: (c, abrir) => setEstado((e) => {
      const mismo = e.q === busqueda
      return { q: busqueda, todo: mismo ? e.todo : null, m: new Map(mismo ? e.m : []).set(c, abrir) }
    }),
    todo: (abrir) => setEstado({ q: busqueda, todo: abrir, m: new Map() }),
  }
}

export function BotonesArbol({ ramas, alPulsar, children }: { ramas: Ramas; alPulsar?: (abrir: boolean) => void; children?: ReactNode }) {
  const todo = (abrir: boolean) => { ramas.todo(abrir); alPulsar?.(abrir) }
  return (
    <div className="arbol-botones">
      <button type="button" className="secundario" onClick={() => todo(true)}>Abrir todo</button>
      <button type="button" className="secundario" onClick={() => todo(false)}>Cerrar todo</button>
      {children}
    </div>
  )
}

export function Arbol<N>({ etiqueta, raices, clave, hijos, nombre, titulo, clase, fila, pie, ramas, busqueda, alAlternar, limite = Infinity }: {
  etiqueta: string
  raices: N[]
  clave: (n: N) => string
  hijos: (n: N) => N[]
  /** Para el botón: «Abrir …», «Cerrar …». */
  nombre: (n: N) => string
  /** Cómo se anuncia el elemento de la lista. */
  titulo: (n: N) => string
  clase?: (n: N) => string
  fila: (n: N, coincide: boolean) => ReactNode
  pie?: (n: N, abierta: boolean) => ReactNode
  ramas: Ramas
  busqueda: { coinciden: { has: (c: string) => boolean }; visibles: ReadonlySet<string> } | null
  alAlternar?: (n: N, abrir: boolean) => void
  /** Elementos por lista antes de «Mostrar más» (así «Abrir todo» no pinta miles de golpe). */
  limite?: number
}) {
  const [paginas, setPaginas] = useState<ReadonlyMap<string, number>>(new Map())
  const enfocar = useRef<string | null>(null)
  const raiz = useRef<HTMLUListElement>(null)
  // Tras «Mostrar más», el foco pasa al primero de los nuevos: el botón se mueve o desaparece.
  useEffect(() => {
    if (enfocar.current === null) return
    raiz.current?.querySelector<HTMLElement>(`[data-clave="${CSS.escape(enfocar.current)}"] :is(button, a)`)?.focus()
    enfocar.current = null
  }, [paginas])

  // Funciones (no componentes): así el botón no se vuelve a crear al abrir y no pierde el foco del teclado.
  // `dentro`: cuelga de uno que coincide; entonces se ve todo lo suyo al abrirlo.
  const elementos = (de: string, todos: N[], dentro: boolean): ReactNode => {
    const l = busqueda && !dentro ? todos.filter((n) => busqueda.visibles.has(clave(n))) : todos
    const k = `${ramas.busqueda}|${de}`
    const hasta = limite * (paginas.get(k) ?? 1)
    const quedan = l.length - hasta
    return (
      <>
        {(quedan > 0 ? l.slice(0, hasta) : l).map((n) => nodo(n, dentro))}
        {quedan > 0 && (
          <li className="arbol-mas">
            <button type="button" className="secundario" onClick={() => {
              enfocar.current = clave(l[hasta])
              setPaginas((p) => new Map(p).set(k, (p.get(k) ?? 1) + 1))
            }}>Mostrar {Math.min(limite, quedan)} más</button>
            <span className="suave pequeno">Se ven {hasta} de {l.length}.</span>
          </li>
        )}
      </>
    )
  }
  const nodo = (n: N, dentro: boolean): ReactNode => {
    const c = clave(n)
    const suyos = hijos(n)
    const abre = suyos.length > 0 && ramas.abierta(c)
    const coincide = busqueda?.coinciden.has(c) ?? false
    const idHijos = `rama-${c.replace(/[^\w-]/g, '-')}`
    return (
      <li key={c} data-clave={c} className={`nodo ${clase?.(n) ?? ''}${coincide ? ' coincide' : ''}`} aria-label={titulo(n)}>
        <div className="nodo-fila">
          {suyos.length > 0 ? (
            <button type="button" className="nodo-alternar" aria-expanded={abre} aria-controls={abre ? idHijos : undefined}
              aria-label={`${abre ? 'Cerrar' : 'Abrir'} ${nombre(n)}`} onClick={() => { ramas.poner(c, !abre); alAlternar?.(n, !abre) }}>
              <span aria-hidden="true">{abre ? '▾' : '▸'}</span>
            </button>
          ) : <span className="nodo-hoja" aria-hidden="true" />}
          <div className="nodo-cuerpo">{fila(n, coincide)}{pie?.(n, abre)}</div>
        </div>
        {abre && <ul id={idHijos} className="arbol">{elementos(c, suyos, dentro || coincide)}</ul>}
      </li>
    )
  }
  return <ul ref={raiz} className="arbol raiz" aria-label={etiqueta}>{elementos('', raices, false)}</ul>
}
