// Móvil V1.2 · 1A (validado por administración el 23/12/2026): piezas comunes del diseño del móvil del técnico, para que
// los bloques 1B–1E (Mis trabajos, Equipos, Más/Jornada/Enviado, Ficha…) las usen en lugar de repetir estilos.
// Solo apariencia: los estilos están en app/src/estilos/movil-v12.css (clases «mv-…») y los colores en tokens.css.
// Los estados llevan SIEMPRE texto (nunca solo color) y los controles miden 44 px o más. [C-MÓVIL]
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

export type TonoMovil = 'neutra' | 'ok' | 'info' | 'aviso' | 'alerta'

/** Tarjeta blanca con borde y esquinas de 16 px. `ajustada`: menos relleno (listas largas). `urgente`: barra lateral roja. */
export function TarjetaMovil({ ajustada = false, urgente = false, className = '', etiqueta, children }: {
  ajustada?: boolean; urgente?: boolean; className?: string; etiqueta?: string; children: ReactNode
}) {
  const clases = ['mv-tarjeta', ajustada && 'mv-tarjeta-ajustada', urgente && 'mv-tarjeta-urgente', className].filter(Boolean).join(' ')
  return etiqueta ? <section className={clases} aria-label={etiqueta}>{children}</section> : <div className={clases}>{children}</div>
}

/** Píldora de estado pequeña («Urgente», «En taller», «Listo»…). El texto es obligatorio. */
export function Pildora({ tono = 'neutra', children }: { tono?: TonoMovil; children: ReactNode }) {
  return <span className={`mv-pildora mv-pildora-${tono}`}>{children}</span>
}

/** Aviso dentro de la pantalla (ámbar por defecto). `alerta` se anuncia (role="alert"); el resto, como nota (role="note"). */
export function AvisoMovil({ tono = 'aviso', titulo, children }: { tono?: TonoMovil; titulo?: ReactNode; children?: ReactNode }) {
  return (
    <div className={`mv-aviso mv-aviso-${tono}`} role={tono === 'alerta' ? 'alert' : 'note'}>
      <div>
        {titulo && <strong className="mv-aviso-titulo">{titulo}</strong>}
        {children}
      </div>
    </div>
  )
}

/** Lista de filas rápidas (la de «Más», accesos de una ficha…) dentro de una tarjeta. */
export function FilasRapidas({ etiqueta, children }: { etiqueta?: string; children: ReactNode }) {
  return <nav className="mv-tarjeta mv-filas" aria-label={etiqueta}>{children}</nav>
}

/** Fila rápida: icono en caja azul pálida, texto, detalle gris y flecha. Enlace (`a`) o botón (`alPulsar`). Alto ≥ 60 px. */
export function FilaRapida({ a, alPulsar, icono, texto, detalle, extra }: {
  a?: string; alPulsar?: () => void; icono?: ReactNode; texto: ReactNode; detalle?: ReactNode; extra?: ReactNode
}) {
  const dentro = (
    <>
      {icono && <span className="mv-icono-caja" aria-hidden="true">{icono}</span>}
      <span className="mv-fila-texto">
        <strong>{texto}</strong>
        {detalle && <small>{detalle}</small>}
      </span>
      {extra}
      <svg className="mv-fila-flecha" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth={2}
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6" /></svg>
    </>
  )
  if (a) return <Link to={a} className="mv-fila">{dentro}</Link>
  return <button type="button" className="mv-fila" onClick={alPulsar}>{dentro}</button>
}

/** Rejilla de cifras pulsables (dos columnas). Las cifras de un grupo no se suman: cada una filtra. */
export function CifrasPulsables({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return <div className="mv-cifras" role="group" aria-label={etiqueta}>{children}</div>
}

/** Cifra pulsable (stat): número grande, texto e icono. `elegida` la marca con borde azul y aria-pressed. */
export function CifraPulsable({ valor, texto, icono, tono = 'info', elegida = false, alPulsar }: {
  valor: ReactNode; texto: string; icono?: ReactNode; tono?: TonoMovil; elegida?: boolean; alPulsar: () => void
}) {
  return (
    <button type="button" className={`mv-cifra mv-tono-${tono}${elegida ? ' mv-cifra-elegida' : ''}`} aria-pressed={elegida} onClick={alPulsar}>
      <span className="mv-cifra-fila">
        <span className="mv-cifra-valor">{valor}</span>
        {icono && <span className="mv-cifra-icono" aria-hidden="true">{icono}</span>}
      </span>
      <span className="mv-cifra-texto">{texto}</span>
    </button>
  )
}

/** Barra de avance «n de m hechos». Se anuncia con su texto (no solo la barra). */
export function AvanceMovil({ hechos, total, texto }: { hechos: number; total: number; texto?: string }) {
  const pc = total > 0 ? Math.round((Math.min(hechos, total) / total) * 100) : 0
  const leyenda = texto ?? `${hechos} de ${total} hechos`
  return (
    <div className="mv-avance">
      <div className="mv-avance-barra" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(hechos, total)}
        aria-valuetext={leyenda} aria-label={leyenda}><i style={{ width: `${pc}%` }} /></div>
      <small>{leyenda}</small>
    </div>
  )
}

/** Título de sección pequeño, con algo a la derecha (un enlace, «Desplegar todo»…). */
export function TituloSeccionMovil({ children, derecha }: { children: ReactNode; derecha?: ReactNode }) {
  return <div className="mv-titulo-seccion"><h2>{children}</h2>{derecha}</div>
}
