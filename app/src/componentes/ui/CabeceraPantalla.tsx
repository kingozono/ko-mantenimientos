// Cabecera común de las pantallas de oficina (propuesta aprobada por administración el 01/01/2027, 18:17). [C-PC]
// Dos aspectos: de color donde se trabaja (como el Panel) y `lisa` donde solo se consulta (como el Mapa de Planes SAT).
// Título, una frase corta y los botones a la derecha, siempre en el mismo sitio. Solo apariencia: ni lee ni escribe datos.
// Estilos en estilos/cabecera-pantalla.css (se carga solo). `fija`: el título y los botones se quedan arriba al bajar.
import type { ReactNode } from 'react'

export function CabeceraPantalla({ volver, etiqueta, titulo, sub, insignias, acciones, mensajes, lisa = false, fija = false, children }: {
  /** Enlace para volver; ocupa el sitio de la etiqueta. */
  volver?: ReactNode
  /** Apartado del menú al que pertenece. */
  etiqueta?: string
  titulo: ReactNode; sub?: ReactNode; insignias?: ReactNode; acciones?: ReactNode
  /** Resultado de la última acción, junto a los botones. */
  mensajes?: ReactNode
  lisa?: boolean; fija?: boolean
  /** Cifras o datos propios de la pantalla, debajo del título. */
  children?: ReactNode
}) {
  const cabecera = (
    <>
      <div className="cp-arriba">
        <div className="cp-texto">
          {volver ? <p className="cp-volver">{volver}</p> : etiqueta && <p className="cp-etiqueta">{etiqueta}</p>}
          <h1>{titulo}{insignias && <span className="cp-insignias">{insignias}</span>}</h1>
          {sub && <p className="cp-sub">{sub}</p>}
        </div>
        {acciones && <div className="cp-acciones">{acciones}</div>}
      </div>
      {mensajes}
    </>
  )
  if (fija) {
    return (
      <>
        <header className={`cp-cabecera cp-fija${children ? ' con-cuerpo' : ''}`}>{cabecera}</header>
        {children && <div className="cp-cuerpo">{children}</div>}
      </>
    )
  }
  return <header className={`cp-cabecera${lisa ? ' lisa' : ''}`}>{cabecera}{children}</header>
}
