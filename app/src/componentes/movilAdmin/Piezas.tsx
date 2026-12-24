// Piezas de las pantallas del móvil de administración (prefijo «ma-», estilos/movil-admin.css). Solo apariencia.
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useEnLinea } from '../EstadoConexion'
import { Icono } from '../ui/Icono'
import type { SupabaseClient } from '@supabase/supabase-js'
import { contactoDe, leerCorrecciones, type CentroLeido } from '../../lib/contactosCentro'
import { useLeer } from '../../lib/lectura'
import { enlaceMapas, enlaceTelefono } from '../../lib/ruta'

/** Cabecera con el degradado suave de la casa: línea pequeña, título y lo que lleve debajo. */
export function CabeceraMovil({ arriba, titulo, sub, children }: { arriba?: ReactNode; titulo: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="ma-cabecera">
      {arriba && <p className="ma-arriba">{arriba}</p>}
      <h1>{titulo}</h1>
      {sub && <p className="ma-sub">{sub}</p>}
      {children}
    </header>
  )
}

export function Flecha() {
  return (
    <svg className="ma-flecha" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={1.75}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6" /></svg>
  )
}

/** Fila con una cifra grande que lleva a donde se resuelve. */
export function FilaCifra({ n, texto, sub, a }: { n: number; texto: string; sub?: ReactNode; a: string }) {
  return (
    <li>
      <Link className="ma-fila" to={a}>
        <span className="ma-cifra">{n}</span>
        <span className="ma-fila-texto"><strong>{texto}</strong>{sub && <span>{sub}</span>}</span>
        <Flecha />
      </Link>
    </li>
  )
}

/** «Llamar» y «Cómo llegar» (el teléfono y el mapa del propio móvil). Lo que falta en la ficha no deja un botón muerto. */
export function LlamarYLlegar({ telefono, direccion, quien }: { telefono: string | null; direccion?: string; quien: string }) {
  const tel = enlaceTelefono(telefono)
  const mapa = direccion ? enlaceMapas(direccion) : null
  if (!tel && !mapa) return null
  return (
    <>
      {tel && <a className="boton secundario ma-boton" href={tel} aria-label={`Llamar a ${quien}`}><Icono nombre="telefono" />Llamar</a>}
      {mapa && <a className="boton secundario ma-boton" href={mapa} target="_blank" rel="noopener noreferrer" aria-label={`Cómo llegar a ${quien}`}><Icono nombre="navegar" />Cómo llegar</a>}
    </>
  )
}

/** Lo que no se ha podido leer. Sin conexión se dice eso, no el error de la red. */
export function FalloLectura({ que, error, conAnterior = false, alReintentar }: { que: string; error: string; conAnterior?: boolean; alReintentar: () => void }) {
  const enLinea = useEnLinea()
  const sinRed = !enLinea || /failed to fetch|networkerror|load failed/i.test(error)
  return (
    <div className="ma-fallo" role="alert">
      <p>{sinRed ? <><strong>Sin conexión.</strong> No se {que}.</> : <>No se {que}: {error}</>}{conAnterior && ' Lo que ves es lo último que se leyó.'}</p>
      <button type="button" className="secundario" onClick={alReintentar}>Reintentar</button>
    </div>
  )
}

/** Ficha del centro: llamar y cómo llegar, arriba, sin bajar hasta los campos. Con las correcciones vigentes, si se pueden leer. */
export function ContactoCentro({ cliente, centro }: { cliente: SupabaseClient; centro: CentroLeido }) {
  const l = useLeer(() => leerCorrecciones(cliente, [Number(centro.id)]), String(centro.id), 0)
  if (l.leyendo && !l.datos) return null
  const c = contactoDe(centro, l.datos ?? [])
  return <div className="ma-contacto"><LlamarYLlegar telefono={c.telefono} direccion={c.direccion} quien={c.centro || 'el centro'} /></div>
}
