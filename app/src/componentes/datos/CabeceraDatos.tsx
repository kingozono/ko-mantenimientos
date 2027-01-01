// Cabecera y pestañas de Datos con el diseño nuevo (administración, 23/12/2026): las mismas en todas las pestañas. [C-PC]
// Solo apariencia: ni lee ni escribe datos. Va dentro de <FichaV2>; estilos en estilos/datos-arbol.css.
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DatoFicha } from '../ficha/PiezasFicha'
import { TEXTO } from '../../lib/clasificacionArticulos'
import type { Tarjeta } from '../../lib/arbolDatos'
import { DEF, TABLAS_DATOS, type Tabla } from '../../lib/datosMaestros'

export type PestanaDatos = Tabla | 'correcciones' | 'articulos' | 'familia' | 'grupo' | 'tipos-servicio' | 'coberturas' | 'tarifa-sat' | 'series'

function Pestanas({ activa }: { activa: PestanaDatos }) {
  return (
    <nav className="rv-pestanas da-pestanas" aria-label="Tablas">
      {TABLAS_DATOS.map((t) => (
        <Link key={t} to={`/datos?tabla=${t}`} aria-current={activa === t ? 'page' : undefined}>{DEF[t].etiqueta}</Link>
      ))}
      <Link to="/datos/articulos" aria-current={activa === 'articulos' ? 'page' : undefined}>Artículos</Link>
      <Link to="/datos/tipos-servicio" aria-current={activa === 'tipos-servicio' ? 'page' : undefined}>Tipos de servicio</Link>
      <Link to="/datos/coberturas" aria-current={activa === 'coberturas' ? 'page' : undefined}>Coberturas</Link>
      <Link to="/datos/tarifa-sat" aria-current={activa === 'tarifa-sat' ? 'page' : undefined}>Tarifa SAT</Link>
      {(['familia', 'grupo'] as const).map((que) => (
        <Link key={que} to={`/datos/${TEXTO[que].ruta}`} aria-current={activa === que ? 'page' : undefined}>{TEXTO[que].pestana}</Link>
      ))}
      <Link to="/datos/correcciones" aria-current={activa === 'correcciones' ? 'page' : undefined}>Correcciones</Link>
      <Link to="/datos/series" aria-current={activa === 'series' ? 'page' : undefined}>Series</Link>
    </nav>
  )
}

export function CabeceraDatos({ activa, titulo, sub, accion, tarjetas = [], children }: {
  activa: PestanaDatos; titulo: string; sub: string; accion?: ReactNode; tarjetas?: Tarjeta[]
  /** Debajo del título, dentro de la cabecera (el buscador de Artículos). */
  children?: ReactNode
}) {
  return (
    <header className="fv-cabecera rv-cabecera da-cabecera">
      <Pestanas activa={activa} />
      <div className="da-titulo">
        <div>
          <p className="fv-etiqueta">Datos maestros</p>
          <h1>{titulo}</h1>
          <p className="rv-sub">{sub}</p>
        </div>
        {accion}
      </div>
      {children}
      {tarjetas.length > 0 && (
        <dl className={`fv-datos da-tarjetas da-tarjetas-${tarjetas.length}`}>
          {tarjetas.map((t) => <DatoFicha key={t.etiqueta} etiqueta={t.etiqueta} valor={t.valor}>{t.detalle}</DatoFicha>)}
        </dl>
      )}
    </header>
  )
}
