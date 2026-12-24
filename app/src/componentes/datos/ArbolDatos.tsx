// Datos → Clientes, Centros y Planes en árbol (administración, 23/12/2026: «como el de Zonas»). [C-PC]
// Recibe lo leído y lo monta con lib/arbolDatos.ts; no lee ni escribe datos.
import { Fragment, memo, useMemo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Arbol, BotonesArbol, resaltar, useRamas } from '../arbol/Arbol'
import { Insignia } from '../ui/Piezas'
import { NIVELES_ARBOL, NOMBRE_NIVEL, arbolDatos, buscarEnArbol, contar, type Dato, type Lecturas, type NodoDatos, type TablaArbol } from '../../lib/arbolDatos'
import { DEF, textoBaja, type Fila } from '../../lib/datosMaestros'
import type { TipoServicio } from '../../lib/tiposServicio'

const POR_PAGINA = 100
const TIPO: Record<NodoDatos['tipo'], string> = { cliente: 'Cliente', centro: 'Centro', plan: 'Plan', equipo: 'Equipo', grupo: '', aviso: '' }

function Datos({ datos, q, clase }: { datos: Dato[]; q: string; clase: string }) {
  if (datos.length === 0) return null
  const texto = (d: Dato): ReactNode => (q ? resaltar(d.texto, q) : d.texto)
  return (
    <span className={clase}>
      {datos.map((d, i) => (
        <Fragment key={i}>{i > 0 && (datos[i - 1].texto.endsWith(':') ? ' ' : ' · ')}{d.href ? <Link to={d.href}>{texto(d)}</Link> : texto(d)}</Fragment>
      ))}
    </span>
  )
}

function fila(n: NodoDatos, q: string): ReactNode {
  if (n.tipo === 'aviso') return <span className={n.error ? 'nodo-error' : 'suave'}>{n.titulo}</span>
  const titulo = q ? resaltar(n.titulo, q) : n.titulo
  return (
    <>
      <span className="nodo-titulo">
        {n.href ? <Link to={n.href} className="nodo-enlace">{titulo}</Link> : <strong>{titulo}</strong>}
        {n.marcas.map((m) => ('tono' in m ? <Insignia key={m.texto} tono={m.tono}>{m.texto}</Insignia> : <span key={m.texto} className={m.clase}>{m.texto}</span>))}
      </span>
      <Datos datos={n.lugar} q={q} clase="nodo-lugar" />
      <Datos datos={n.datos} q="" clase="nodo-datos" />
    </>
  )
}

export const ArbolDatos = memo(function ArbolDatos({ tabla, lecturas, q, incluye, tipos }: {
  tabla: TablaArbol; lecturas: Lecturas; q: string
  /** Tipos de servicio, para decir el de cada plan. Estable entre pintados. */
  tipos: TipoServicio[]
  /** Filtro de la pestaña (tipo de cliente); null = todos. Tiene que ser estable entre pintados. */
  incluye: ReadonlySet<string> | null
}) {
  const todas = useMemo(() => arbolDatos(tabla, lecturas, tipos), [tabla, lecturas, tipos])
  const raices = useMemo(() => (incluye ? todas.filter((n) => incluye.has(n.id)) : todas), [todas, incluye])
  const busqueda = useMemo(() => (q.trim() ? buscarEnArbol(raices, q) : null), [raices, q])
  const ramas = useRamas(q, busqueda?.abiertas)

  const { singular, etiqueta } = DEF[tabla]
  const varios = etiqueta.toLowerCase()
  const propias = useMemo(() => {
    const ids = new Set(raices.map((n) => n.id))
    const f = ((lecturas[tabla] ?? []) as Fila[]).filter((x) => ids.has(String(x.id)))
    const activas = f.filter((x) => !textoBaja(tabla, x)).length
    return contar(activas, f.length - activas, singular, varios)
  }, [raices, lecturas, tabla, singular, varios])

  // Lo que aún no se ha podido mirar, en todo lo que se busca (los vencimientos no se buscan).
  const donde = NIVELES_ARBOL[tabla].filter((n) => n !== 'vencimientos')
  const nombres = (l: typeof donde) => l.map((n) => NOMBRE_NIVEL[n]).join(', ')
  const leyendo = donde.filter((n) => lecturas[n] === undefined)
  const sinLeer = donde.filter((n) => lecturas[n] !== undefined && !Array.isArray(lecturas[n]))
  const enRaices = busqueda ? raices.filter((n) => busqueda.visibles.has(n.clave)).length : raices.length
  const visibles = busqueda ? raices.filter((n) => busqueda.visibles.has(n.clave)) : raices

  return (
    <div className="da-arbol">
      <div className="arbol-barra">
        <p className="da-cuantos" aria-live="polite">
          {busqueda
            ? (busqueda.registros === 0 ? (leyendo.length ? 'Buscando…' : sinLeer.length ? 'Nada coincide en lo que se ha podido leer.' : 'Nada coincide.')
              : `${busqueda.registros} ${busqueda.registros === 1 ? 'resultado' : 'resultados'} en ${enRaices} ${enRaices === 1 ? singular : varios}.`)
            : raices.length === 0 ? `No hay ${varios}.` : `${propias}.`}
          {busqueda && leyendo.length > 0 && <span className="suave"> Falta mirar: {nombres(leyendo)}…</span>}
          {busqueda && sinLeer.length > 0 && <span className="nodo-error"> No se ha podido buscar en: {nombres(sinLeer)}.</span>}
          {enRaices > POR_PAGINA && <span className="suave"> Se ven de {POR_PAGINA} en {POR_PAGINA}; el resto, con «Mostrar más», al final.</span>}
        </p>
        {visibles.length > 0 && <BotonesArbol ramas={ramas} />}
      </div>
      {visibles.length > 0 && (
        <Arbol etiqueta={etiqueta} raices={raices} clave={(n) => n.clave} hijos={(n) => n.hijos} limite={POR_PAGINA}
          nombre={(n) => (n.tipo === 'plan' ? `plan ${n.titulo}` : n.titulo)}
          titulo={(n) => (TIPO[n.tipo] ? `${TIPO[n.tipo]} ${n.titulo}` : n.titulo)} clase={(n) => `nodo-${n.tipo}`}
          fila={(n, coincide) => fila(n, coincide ? q : '')} ramas={ramas} busqueda={busqueda} />
      )}
    </div>
  )
})
