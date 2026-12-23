// Cabecera de Equipos en el PC con el diseño nuevo (23/12/2026): título, Lista / Tablero, «Actualizar» y cuatro cifras que filtran la
// lista. Solo cuenta lo que la pantalla ya ha leído, con el mismo filtro que «Dónde está». Sin leer, «—»; nunca un cero inventado. [C-PC]
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { POR_ENTREGAR, filtrarEquipos, type FilaEquipo } from '../../lib/paneles'
import { CabeceraFicha, DatoFicha } from '../ficha/PiezasFicha'

const CIFRAS = [
  { situacion: 'RECOGIDO', etiqueta: 'De camino al taller', con: 'Falta darles entrada', sin: 'Ninguno por recibir' },
  { situacion: 'EN_TALLER', etiqueta: 'En el taller', con: 'Por terminar', sin: 'Ninguno por terminar' },
  { situacion: 'PARCIAL', etiqueta: 'A medias', con: 'Empezados y sin terminar', sin: 'Ninguno a medias' },
  { situacion: POR_ENTREGAR, etiqueta: 'Por entregar', con: 'Terminados en el taller', sin: 'Ninguno terminado sin entregar' },
]

export function CabeceraEquipos({ filas, elegida, a, acciones }: {
  filas: FilaEquipo[] | null; elegida: string
  /** Dirección de la misma pantalla con esa situación elegida. */
  a: (situacion: string) => string
  acciones: ReactNode
}) {
  const cuantos = (situacion: string) => (filas
    ? filtrarEquipos(filas, { situacion, tipo: '', sinTecnico: false, conTrabajo: false, texto: '' }).reduce((n, f) => n + f.cantidad, 0) : null)
  return (
    <CabeceraFicha etiqueta="Seguir" titulo="Equipos" secundaria="Dónde está cada equipo y desde cuándo. Pulsa un equipo para ver su ficha y su historial."
      accion={<div className="eq-acciones">{acciones}</div>}
      datos={CIFRAS.map((c) => {
        const n = cuantos(c.situacion)
        return (
          <DatoFicha key={c.situacion} etiqueta={c.etiqueta}
            valor={n === null ? '—' : n === 0 ? 0 : <Link to={a(c.situacion)} aria-current={elegida === c.situacion ? 'true' : undefined} aria-label={`Ver ${c.etiqueta.toLowerCase()}: ${n}`}>{n}</Link>}>
            {n === null ? 'Sin leer' : n === 0 ? c.sin : c.con}
          </DatoFicha>
        )
      })} />
  )
}
