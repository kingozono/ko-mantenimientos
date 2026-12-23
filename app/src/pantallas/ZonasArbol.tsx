// Datos → Zonas en árbol (#136). Provincia → zona → subzona (con sus CP). Cerrado por defecto; cada
// rama se abre y cierra con su botón (clic, Intro o Espacio). Buscar abre las ramas que coinciden y
// resalta el resultado. Cada zona enlaza a su ficha. «Nueva zona» propone como padre la última rama
// abierta. Todas las zonas se cargan de una vez: sin límite de «100 de N». Desde el 23/12/2026 usa el árbol común de Datos.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Arbol, BotonesArbol, resaltar, useRamas } from '../componentes/arbol/Arbol'
import { Insignia } from '../componentes/ui/Piezas'
import type { Fila } from '../lib/datosMaestros'
import { admiteHijos, arbolZonas, buscar, recorrer, type NodoZona } from '../lib/zonasArbol'

const NIVEL: Record<number, string> = { 1: 'Provincia', 2: 'Zona', 3: 'Subzona' }
const ficha = (codigo: string) => `/datos/zonas/${encodeURIComponent(codigo)}`

export function ArbolZonas({ filas, q, admin }: { filas: Fila[]; q: string; admin: boolean }) {
  const raices = useMemo(() => arbolZonas(filas), [filas])
  const todas = useMemo(() => recorrer(raices), [raices])
  const porCodigo = useMemo(() => new Map(todas.map((n) => [n.codigo, n])), [todas])
  const buscando = q.trim() !== ''
  const busqueda = useMemo(() => (buscando ? buscar(raices, q) : null), [raices, q, buscando])
  const ramas = useRamas(q, busqueda?.abiertas)
  // Última rama abierta: padre propuesto para «Nueva zona».
  const [ultima, setUltima] = useState<string | null>(null)

  const alAlternar = (n: NodoZona, abrir: boolean) => {
    if (abrir) setUltima(n.codigo)
    else if (ultima && (ultima === n.codigo || ultima.startsWith(`${n.codigo}.`))) setUltima(n.padre && ramas.abierta(n.padre) ? n.padre : null)
  }

  const padre = ultima ? porCodigo.get(ultima) : undefined
  const padreValido = padre && admiteHijos(padre) ? padre : undefined

  const visiblesRaiz = busqueda ? raices.filter((r) => busqueda.visibles.has(r.codigo)) : raices
  return (
    <div className="zonas">
      <div className="arbol-barra">
        <p className="da-cuantos" aria-live="polite">
          {busqueda
            ? (busqueda.coinciden.size === 0 ? 'Ninguna zona coincide.'
              : `${busqueda.coinciden.size} ${busqueda.coinciden.size === 1 ? 'zona coincide' : 'zonas coinciden'} (de ${todas.length}).`)
            : `${todas.length} zonas en ${raices.length} ${raices.length === 1 ? 'provincia' : 'provincias'}.`}
        </p>
        <BotonesArbol ramas={ramas} alPulsar={(abrir) => { if (!abrir) setUltima(null) }}>
          {admin && (
            <Link className="boton" to={padreValido ? `/datos/zonas/nuevo?padre=${encodeURIComponent(padreValido.codigo)}` : '/datos/zonas/nuevo'}>
              {padreValido ? `Nueva zona en ${padreValido.codigo}` : 'Nueva zona'}
            </Link>
          )}
        </BotonesArbol>
      </div>
      {visiblesRaiz.length > 0 && (
        <Arbol etiqueta="Zonas" raices={raices} clave={(n) => n.codigo} hijos={(n) => n.hijos} nombre={(n) => `${n.codigo} ${n.nombre}`}
          titulo={(n) => `${NIVEL[n.nivel] ?? 'Zona'} ${n.codigo}`} clase={(n) => `nivel-${n.nivel}`} ramas={ramas} busqueda={busqueda} alAlternar={alAlternar}
          fila={(n) => {
            const c = busqueda?.coinciden.get(n.codigo)
            return (
              <span className="nodo-titulo">
                <Link to={ficha(n.codigo)} className="nodo-enlace">
                  <span className="mono">{c?.codigo ? <mark>{n.codigo}</mark> : n.codigo}</span>
                  {' · '}{c?.nombre ? resaltar(n.nombre, q) : n.nombre || '(sin nombre)'}
                </Link>
                <span className="suave pequeno">
                  {NIVEL[n.nivel] ?? `Nivel ${n.nivel}`}
                  {n.hijos.length > 0 ? ` · ${n.hijos.length} ${n.nivel === 1 ? (n.hijos.length === 1 ? 'zona' : 'zonas') : (n.hijos.length === 1 ? 'subzona' : 'subzonas')}` : ''}
                </span>
                {!n.activo && <Insignia tono="neutra">De baja</Insignia>}
              </span>
            )
          }}
          pie={(n, abierta) => n.cps.length > 0 && (n.hijos.length === 0 || abierta) && (
            <span className="nodo-cps pequeno"><span className="suave">CP: </span>
              {n.cps.map((cp, i) => <span key={cp}>{i > 0 && ', '}{busqueda?.coinciden.get(n.codigo)?.cps.includes(cp) ? <mark>{cp}</mark> : cp}</span>)}
            </span>
          )} />
      )}
    </div>
  )
}
