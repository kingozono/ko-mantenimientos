// Piezas del diseño nuevo de las fichas (administración, 23/12/2026: «que se lea mejor y destaque lo útil»). [C-PC]
// Empieza por la ficha del trabajo; están hechas para usarse en las demás. Solo apariencia: ni leen ni escriben datos.
// Los estilos (prefijo `fv-`) están en estilos/ficha-v2.css y solo valen dentro de <FichaV2>.
import { useId, type ReactNode } from 'react'
// Letra Inter alojada en la propia app, como Open Sans (@fontsource, sin CDN): cumple la CSP font-src 'self' y va sin conexión.
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'

/** Marco de la pantalla: activa la letra y los colores del diseño nuevo en todo lo que lleva dentro. */
export function FichaV2({ children }: { children: ReactNode }) {
  return <section className="fv">{children}</section>
}

/** Cabecera con degradado suave: volver, título grande con sus insignias, de quién es y las tarjetas con lo útil. */
export function CabeceraFicha({ volver, etiqueta, titulo, insignias, principal, secundaria, accion, datos }: {
  volver?: ReactNode; etiqueta?: string; titulo: ReactNode; insignias?: ReactNode; principal?: ReactNode; secundaria?: ReactNode; datos?: ReactNode
  /** Lo que toca hacer ahora: a la derecha en el PC y, en el móvil, antes de los datos (se ve sin bajar). */
  accion?: ReactNode
}) {
  return (
    <header className="fv-cabecera">
      <div className="fv-cabecera-arriba">
        <div>
          {volver && <p className="fv-volver">{volver}</p>}
          {etiqueta && <p className="fv-etiqueta">{etiqueta}</p>}
          <div className="fv-titulo">
            <h1>{titulo}</h1>
            {insignias && <div className="fv-insignias">{insignias}</div>}
          </div>
          {principal && <p className="fv-principal">{principal}</p>}
          {secundaria && <p className="fv-secundaria">{secundaria}</p>}
        </div>
        {accion}
      </div>
      {datos && <dl className="fv-datos">{datos}</dl>}
    </header>
  )
}

/** Tarjeta blanca de la cabecera: etiqueta gris pequeña, dato grande y, debajo, el detalle. */
export function DatoFicha({ etiqueta, valor, largo = false, children }: {
  etiqueta: string; valor: ReactNode
  /** El dato es una frase o un nombre: letra algo menor para que quepa. */
  largo?: boolean
  children?: ReactNode
}) {
  return (
    <div className="fv-dato">
      <dt>{etiqueta}</dt>
      <dd className={`fv-dato-valor${largo ? ' largo' : ''}`}>{valor}</dd>
      {children && <dd className="fv-dato-detalle">{children}</dd>}
    </div>
  )
}

/** Tarjeta blanca con título y, a la derecha, un dato en gris. */
export function TarjetaFicha({ titulo, dato, clase, children }: { titulo: string; dato?: ReactNode; clase?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className={`fv-tarjeta${clase ? ` ${clase}` : ''}`} aria-labelledby={id}>
      <div className="fv-tarjeta-cab">
        <h2 id={id}>{titulo}</h2>
        {dato && <span className="fv-tarjeta-dato">{dato}</span>}
      </div>
      {children}
    </section>
  )
}

export type TonoFila = 'aviso' | 'error' | 'info' | 'neutra'

/** Fila tintada con el texto del mismo tono y, si hace falta, un botón a la derecha. */
export function FilaFicha({ tono = 'info', rol, accion, children }: { tono?: TonoFila; rol?: 'status' | 'alert'; accion?: ReactNode; children: ReactNode }) {
  return (
    <div className={`fv-fila tono-${tono}`} role={rol}>
      <p>{children}</p>
      {accion}
    </div>
  )
}
