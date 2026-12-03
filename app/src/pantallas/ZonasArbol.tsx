// Datos → Zonas en árbol (#136). Provincia → zona → subzona (con sus CP). Cerrado por defecto; cada
// rama se abre y cierra con su botón (clic, Intro o Espacio). Buscar abre las ramas que coinciden y
// resalta el resultado. Cada zona enlaza a su ficha. «Nueva zona» propone como padre la última rama
// abierta. Todas las zonas se cargan de una vez: sin límite de «100 de N».
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Insignia } from '../componentes/ui/Piezas'
import type { Fila } from '../lib/datosMaestros'
import { admiteHijos, arbolZonas, buscar, recorrer, type Coincidencia, type NodoZona } from '../lib/zonasArbol'

const NIVEL: Record<number, string> = { 1: 'Provincia', 2: 'Zona', 3: 'Subzona' }
const SIN_CAMBIOS: ReadonlyMap<string, boolean> = new Map()
const ficha = (codigo: string) => `/datos/zonas/${encodeURIComponent(codigo)}`

/** Resalta en `texto` la parte que coincide con `q` (sin distinguir mayúsculas ni tildes). */
function resaltar(texto: string, q: string): ReactNode {
  const base = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const b = base(q.trim())
  // Las tildes se quitan carácter a carácter: las posiciones de `base(texto)` y `texto` coinciden
  // salvo en letras compuestas, que en nombres de zona no hay; si no cuadra, se resalta todo.
  const t = base(texto)
  const i = b ? t.indexOf(b) : -1
  if (i < 0) return texto
  if (t.length !== texto.length) return <mark>{texto}</mark>
  return <>{texto.slice(0, i)}<mark>{texto.slice(i, i + b.length)}</mark>{texto.slice(i + b.length)}</>
}

export function ArbolZonas({ filas, q, admin }: { filas: Fila[]; q: string; admin: boolean }) {
  const raices = useMemo(() => arbolZonas(filas), [filas])
  const todas = useMemo(() => recorrer(raices), [raices])
  const porCodigo = useMemo(() => new Map(todas.map((n) => [n.codigo, n])), [todas])
  const buscando = q.trim() !== ''
  const busqueda = useMemo(() => (buscando ? buscar(raices, q) : null), [raices, q, buscando])
  // Lo que la persona ha abierto o cerrado a mano manda sobre lo que abre la búsqueda, pero solo
  // dentro de la misma búsqueda: al cambiar el texto se olvida y la búsqueda nueva abre sus ramas.
  const clave = q.trim()
  const [manual, setManual] = useState<{ q: string; m: Map<string, boolean> }>(() => ({ q: clave, m: new Map() }))
  const aMano = manual.q === clave ? manual.m : SIN_CAMBIOS
  const setAMano = (f: (m: Map<string, boolean>) => Map<string, boolean>) =>
    setManual((prev) => ({ q: clave, m: f(prev.q === clave ? prev.m : new Map()) }))
  // Última rama abierta: padre propuesto para «Nueva zona».
  const [ultima, setUltima] = useState<string | null>(null)

  const abierta = (c: string) => aMano.get(c) ?? (busqueda?.abiertas.has(c) ?? false)
  const alternar = (n: NodoZona) => {
    const abrir = !abierta(n.codigo)
    setAMano((m) => new Map(m).set(n.codigo, abrir))
    if (abrir) setUltima(n.codigo)
    else if (ultima && (ultima === n.codigo || ultima.startsWith(`${n.codigo}.`))) setUltima(n.padre && abierta(n.padre) ? n.padre : null)
  }
  const todo = (abrir: boolean) => {
    setAMano(() => new Map(todas.filter((n) => n.hijos.length).map((n) => [n.codigo, abrir])))
    if (!abrir) setUltima(null)
  }

  const padre = ultima ? porCodigo.get(ultima) : undefined
  const padreValido = padre && admiteHijos(padre) ? padre : undefined

  // Función (no componente): así el botón no se vuelve a crear al abrir y no pierde el foco del teclado.
  const nodo = (n: NodoZona): ReactNode => {
    if (busqueda && !busqueda.visibles.has(n.codigo)) return null
    const c: Coincidencia | undefined = busqueda?.coinciden.get(n.codigo)
    const abre = abierta(n.codigo)
    const idHijos = `zona-hijos-${n.codigo.replace(/\./g, '-')}`
    const visiblesHijos = busqueda ? n.hijos.filter((h) => busqueda.visibles.has(h.codigo)) : n.hijos
    return (
      <li key={n.codigo} className={`nodo-zona nivel-${n.nivel}${c ? ' coincide' : ''}`} aria-label={`${NIVEL[n.nivel] ?? 'Zona'} ${n.codigo}`}>
        <div className="nodo-fila">
          {n.hijos.length > 0 ? (
            <button type="button" className="nodo-alternar" aria-expanded={abre} aria-controls={idHijos}
              aria-label={`${abre ? 'Cerrar' : 'Abrir'} ${n.codigo} ${n.nombre}`} onClick={() => alternar(n)}>
              <span aria-hidden="true">{abre ? '▾' : '▸'}</span>
            </button>
          ) : <span className="nodo-hoja" aria-hidden="true" />}
          <Link to={ficha(n.codigo)} className="nodo-enlace">
            <span className="mono">{c?.codigo ? <mark>{n.codigo}</mark> : n.codigo}</span>
            {' · '}{c?.nombre ? resaltar(n.nombre, q) : n.nombre || '(sin nombre)'}
          </Link>
          <span className="suave pequeno">
            {NIVEL[n.nivel] ?? `Nivel ${n.nivel}`}
            {n.hijos.length > 0 ? ` · ${n.hijos.length} ${n.nivel === 1 ? (n.hijos.length === 1 ? 'zona' : 'zonas') : (n.hijos.length === 1 ? 'subzona' : 'subzonas')}` : ''}
          </span>
          {!n.activo && <Insignia tono="neutra">De baja</Insignia>}
        </div>
        {n.cps.length > 0 && (n.hijos.length === 0 || abre) && (
          <p className="nodo-cps pequeno"><span className="suave">CP: </span>
            {n.cps.map((cp, i) => <span key={cp}>{i > 0 && ', '}{c?.cps.includes(cp) ? <mark>{cp}</mark> : cp}</span>)}
          </p>
        )}
        {n.hijos.length > 0 && abre && (
          <ul id={idHijos} className="arbol-zonas">
            {visiblesHijos.map(nodo)}
          </ul>
        )}
      </li>
    )
  }

  const visiblesRaiz = busqueda ? raices.filter((r) => busqueda.visibles.has(r.codigo)) : raices
  return (
    <div className="zonas">
      <div className="zonas-barra">
        <p className="suave pequeno" aria-live="polite">
          {busqueda
            ? (busqueda.coinciden.size === 0 ? 'Ninguna zona coincide.'
              : `${busqueda.coinciden.size} ${busqueda.coinciden.size === 1 ? 'zona coincide' : 'zonas coinciden'} (de ${todas.length}).`)
            : `${todas.length} zonas en ${raices.length} ${raices.length === 1 ? 'provincia' : 'provincias'}.`}
        </p>
        <div className="botones">
          <button type="button" className="secundario" onClick={() => todo(true)}>Abrir todo</button>
          <button type="button" className="secundario" onClick={() => todo(false)}>Cerrar todo</button>
          {admin && (
            <Link className="boton" to={padreValido ? `/datos/zonas/nuevo?padre=${encodeURIComponent(padreValido.codigo)}` : '/datos/zonas/nuevo'}>
              {padreValido ? `Nueva zona en ${padreValido.codigo}` : 'Nueva zona'}
            </Link>
          )}
        </div>
      </div>
      {visiblesRaiz.length > 0 && (
        <ul className="arbol-zonas raiz" aria-label="Zonas">
          {visiblesRaiz.map(nodo)}
        </ul>
      )}
    </div>
  )
}
