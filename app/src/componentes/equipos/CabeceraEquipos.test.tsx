// Cabecera de Equipos en el PC: cuatro cifras de lo ya leído, que filtran. Datos ficticios.
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { FilaEquipo } from '../../lib/paneles'
import { CabeceraEquipos } from './CabeceraEquipos'

const fila = (situacion: string, cantidad = 1) => ({ situacion, cantidad, trabajo_visible: true, trabajo_id: 1, donde_se_hace: 'TALLER' }) as unknown as FilaEquipo
const montar = (filas: FilaEquipo[] | null) => render(
  <MemoryRouter><CabeceraEquipos filas={filas} elegida="RECOGIDO" a={(s) => `?situacion=${s}`} acciones={<button type="button">Lista</button>} /></MemoryRouter>)

describe('CabeceraEquipos', () => {
  it('cuenta equipos (no filas) y cada cifra filtra por su situación; a cero, sin enlace', () => {
    montar([fila('RECOGIDO', 3), fila('RECOGIDO'), fila('TERMINADO', 2), fila('EN_CLIENTE', 9)])
    const camino = screen.getByRole('link', { name: 'Ver de camino al taller: 4' })
    expect(camino).toHaveAttribute('href', '/?situacion=RECOGIDO')
    expect(camino).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('link', { name: 'Ver por entregar: 2' })).toHaveAttribute('href', '/?situacion=POR_ENTREGAR')
    expect(screen.queryByRole('link', { name: /a medias/ })).toBeNull()
    expect(screen.getByText('Ninguno a medias')).toBeInTheDocument()
  })
  it('sin leer, «—»: nunca un cero inventado', () => {
    montar(null)
    expect(screen.getAllByText('—')).toHaveLength(4)
    expect(screen.queryByText('0')).toBeNull()
  })
})
