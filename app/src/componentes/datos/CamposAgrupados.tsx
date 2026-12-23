// Los campos de un formulario de Datos, en sus grupos (fieldset con su título). Mismos campos, etiquetas y ayudas que sueltos. [C-PC]
import type { ReactNode } from 'react'
import { mostrar, type Campo, type Fila, type Tabla } from '../../lib/datosMaestros'
import { CampoDato } from '../CampoDato'
import { gruposCampos } from './gruposCampos'

export function CamposAgrupados({ tabla, campos, textos, cambiar, desactivado, bajaPendiente = false, notaBaja }: {
  tabla: Tabla; campos: Campo[]; textos: Record<string, string>; cambiar: (nombre: string, v: string) => void; desactivado: boolean
  /** Se ha quitado «Activo» y aún no se ha guardado: el grupo «Estado» se marca en rojo. */
  bajaPendiente?: boolean
  /** Texto de siempre sobre cómo dar de baja, dentro de «Estado». */
  notaBaja?: ReactNode
}) {
  return (
    <>
      {gruposCampos(tabla, campos).map((g) => (
        <fieldset key={g.clase} className={`grupo-plan ${g.clase}${bajaPendiente && g.clase === 'grupo-estado' ? ' baja-pendiente' : ''}`}>
          <legend>{g.titulo}</legend>
          {g.campos.map((c) => (
            <CampoDato key={c.nombre} campo={c} valor={textos[c.nombre] ?? ''} desactivado={desactivado}
              filas={tabla === 'planes' && c.tipo === 'largo' ? 4 : undefined} cambiar={(v) => cambiar(c.nombre, v)} />
          ))}
          {g.clase === 'grupo-estado' && notaBaja && <p className="suave pequeno nota-baja">{notaBaja}</p>}
        </fieldset>
      ))}
    </>
  )
}

/** Los mismos grupos, para quien solo consulta. */
export function LecturaAgrupada({ tabla, campos, fila }: { tabla: Tabla; campos: Campo[]; fila: Fila }) {
  return (
    <div className="fd-lectura">
      {gruposCampos(tabla, campos).map((g) => (
        <section key={g.clase} aria-label={g.titulo}>
          <h3>{g.titulo}</h3>
          <dl className="datos-lectura">
            {g.campos.map((c) => <div key={c.nombre}><dt>{c.etiqueta}</dt><dd>{mostrar(c, fila[c.nombre])}</dd></div>)}
          </dl>
        </section>
      ))}
    </div>
  )
}
