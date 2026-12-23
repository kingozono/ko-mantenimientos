// Ayuda de pruebas de la ficha única del equipo (23/12/2026): abre todos los plegables del «Historial de trabajos»
// (las tarjetas de cada trabajo y «Del equipo») y devuelve el bloque. Solo datos ficticios.
import { expect } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

export async function abrirHistorial(): Promise<HTMLElement> {
  const h = await screen.findByRole('region', { name: 'Historial de trabajos' })
  await waitFor(() => expect(within(h).queryAllByRole('button', { expanded: false }).length + within(h).queryAllByRole('button', { expanded: true }).length).toBeGreaterThan(0))
  for (let vuelta = 0; vuelta < 3; vuelta++) {
    const cerrados = within(h).queryAllByRole('button', { expanded: false })
    if (cerrados.length === 0) break
    for (const b of cerrados) await userEvent.click(b)
  }
  return h
}

/** Textos de los pasos (eventos) visibles del historial, ya abierto. */
export const pasos = (h: HTMLElement) => [...h.querySelectorAll('.ficha-equipo-evento')].map((li) => li.textContent ?? '')
export const titulosPasos = (h: HTMLElement) => [...h.querySelectorAll('.ficha-equipo-evento strong')].map((x) => x.textContent ?? '')
