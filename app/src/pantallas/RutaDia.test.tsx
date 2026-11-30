// Ruta del día del técnico (#28) con datos ficticios.
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasRuta } from '../pruebas/rutaFicticia'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const tecnico = { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }

function montar(opciones: Parameters<typeof clienteFalso>[0] = {}, ruta = '/ruta?fecha=2026-12-02') {
  const f = clienteFalso({ sesionInicial: true, perfil: tecnico, tablas: tablasRuta(), ...opciones })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const paradas = () => screen.getAllByRole('listitem').filter((li) => li.classList.contains('parada'))

describe('Ruta del día', () => {
  it('paradas en el orden de la salida (y sin las de salidas anuladas, de otro día o de otro técnico)', async () => {
    montar()
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const ps = paradas()
    expect(ps).toHaveLength(3)
    expect(ps[0]).toHaveTextContent('Recogida · 09:00')
    expect(ps[1]).toHaveTextContent('Entrega · 12:30')
    expect(ps[1]).toHaveTextContent('Dejar en recepción')
    expect(ps[2]).toHaveTextContent('Aplazada')
    expect(screen.getByText('2 paradas (y 1 aplazada)')).toBeInTheDocument()
  })

  it('dirección corregida y enlace a Google Maps sin API; llamar si hay teléfono', async () => {
    montar()
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const [p1, p2] = paradas()
    expect(p1).toHaveTextContent('Calle Corregida 1, 00001 Municipio ficticio, Bizkaia')
    const mapa = within(p1).getByRole('link', { name: 'Cómo llegar' })
    expect(mapa).toHaveAttribute('href', 'https://www.google.com/maps/dir/?api=1&destination=Calle%20Corregida%201%2C%2000001%20Municipio%20ficticio%2C%20Bizkaia')
    expect(within(p1).queryByRole('link', { name: 'Llamar' })).not.toBeInTheDocument()
    expect(within(p2).getByRole('link', { name: 'Llamar' })).toHaveAttribute('href', 'tel:000000002')
  })

  it('sin salida ese día', async () => {
    montar({}, '/ruta?fecha=2026-12-10')
    expect(await screen.findByText('No tienes salida para este día.')).toBeInTheDocument()
  })

  it('sin cobertura muestra la última ruta guardada de ese día y lo dice', async () => {
    const f1 = montar()
    await screen.findByText('2 paradas (y 1 aplazada)')
    f1.from.mockClear()
    document.body.innerHTML = ''
    montar({ errorTabla: 'Failed to fetch' })
    expect(await screen.findByRole('status')).toHaveTextContent('Sin conexión: es la ruta guardada')
    expect(paradas()).toHaveLength(3)
  })

  it('sin cobertura y sin copia de ese día: error y reintentar', async () => {
    localStorage.clear()
    montar({ errorTabla: 'Failed to fetch' }, '/ruta?fecha=2026-12-04')
    expect(await screen.findByRole('alert')).toHaveTextContent('No se ha podido leer la ruta')
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })

  it('el técnico entra directamente en su ruta', async () => {
    montar({}, '/')
    expect(await screen.findByRole('heading', { name: /^Ruta del / })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ruta' })).toBeInTheDocument()
  })

  it('la oficina no ve la pantalla del técnico', async () => {
    montar({ perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true } })
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
  })
})
