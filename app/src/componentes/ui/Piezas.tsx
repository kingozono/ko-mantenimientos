// Piezas visuales básicas (solo apariencia; los estilos están en estilos.css).
import type { ReactNode } from 'react'
import { Icono, type NombreIcono } from './Icono'

export type TonoInsignia = 'marca' | 'ok' | 'aviso' | 'error' | 'info' | 'neutra'

/** Insignia pequeña para estados («Bajo consulta», «Pendiente»…). Lleva siempre texto, no solo color. */
export function Insignia({ tono = 'neutra', icono, children }: { tono?: TonoInsignia; icono?: NombreIcono; children: ReactNode }) {
  return <span className={`insignia insignia-${tono}`}>{icono && <Icono nombre={icono} />}{children}</span>
}

/** Tarjeta con icono en un cuadrado rojo pálido, título y subtítulo gris. */
export function Tarjeta({ icono, titulo, sub, children }: { icono?: NombreIcono; titulo: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="tarjeta-ko">
      {icono && <span className="tarjeta-ko-icono"><Icono nombre={icono} /></span>}
      <div className="crece">
        <h3>{titulo}</h3>
        {sub && <p>{sub}</p>}
        {children}
      </div>
    </div>
  )
}

/** Cifras grandes en rojo, finas, con el texto debajo (vencidos, esta semana, P1…). */
export function Cifras({ datos, etiqueta }: { datos: { valor: ReactNode; texto: string }[]; etiqueta: string }) {
  return (
    <dl className="cifras" aria-label={etiqueta}>
      {datos.map((d) => (
        <div className="cifra" key={d.texto}>
          <dt className="cifra-texto">{d.texto}</dt>
          <dd className="cifra-valor">{d.valor}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Bloque destacado con fondo rojo degradado: solo para avisos importantes. */
export function Destacado({ titulo, children, accion }: { titulo: ReactNode; children?: ReactNode; accion?: ReactNode }) {
  return (
    <section className="destacado" role="status">
      <div className="crece">
        <h2>{titulo}</h2>
        {children && <p>{children}</p>}
      </div>
      {accion}
    </section>
  )
}
