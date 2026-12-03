// Llamadas y aplazamientos (#27) en pantalla, con datos ficticios.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasLlamadas } from '../pruebas/llamadasFicticias'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(tablas = tablasLlamadas(), rol = 'oficina') {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={['/llamadas?fecha=2026-12-03']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const parada = (plan: string) => screen.getByRole('listitem', { name: `Parada ${plan}` })

describe('Llamadas', () => {
  it('marcar confirmada y sin respuesta', async () => {
    const tablas = tablasLlamadas()
    montar(tablas)
    const u = userEvent.setup()
    expect(await screen.findByText('3 por llamar o sin respuesta.')).toBeInTheDocument()
    expect(within(parada('9001-01-01')).getByRole('link', { name: '000 000 099' })).toHaveAttribute('href', 'tel:000000099')
    await u.click(within(parada('9001-01-01')).getByRole('button', { name: 'Confirmada' }))
    await waitFor(() => expect(within(parada('9001-01-01')).getByText('Confirmada', { selector: '.estado' })).toBeInTheDocument())
    await u.click(within(parada('9001-02-01')).getByRole('button', { name: 'Sin respuesta' }))
    await waitFor(() => expect(tablas.paradas[1].confirmacion).toBe('SIN_RESPUESTA'))
    expect(tablas.paradas[0].confirmacion).toBe('CONFIRMADA')
  })

  it('aplazar: queda enlazada y visible; las demás conservan su cita', async () => {
    const tablas = tablasLlamadas()
    montar(tablas)
    const u = userEvent.setup()
    await screen.findByText('3 por llamar o sin respuesta.')
    await u.click(within(parada('9001-02-01')).getByRole('button', { name: 'Aplazar' }))
    const form = screen.getByRole('form', { name: 'Aplazar parada 9001-02-01' })
    await u.type(within(form).getByLabelText('Nueva fecha'), '2026-12-10')
    await u.click(within(form).getByRole('button', { name: 'Guardar aplazamiento' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Visita aplazada al 10/12/2026')
    expect(await within(parada('9001-02-01')).findByText('Aplazada al 10/12/2026 (salida 2)')).toBeInTheDocument()
    expect(within(parada('9001-02-01')).queryByRole('button', { name: 'Confirmada' })).not.toBeInTheDocument()
    expect(tablas.paradas.filter((p) => p.id !== 12 && p.parada_origen_id == null).map((p) => [p.id, p.cita_hora, p.confirmacion]))
      .toEqual([[11, '09:00:00', 'PENDIENTE'], [13, null, 'PENDIENTE'], [21, null, 'PENDIENTE']])
  })

  it('aplazada sin visita nueva: lo avisa y deja completarla', async () => {
    const tablas = tablasLlamadas()
    tablas.paradas[0].confirmacion = 'APLAZADA'
    montar(tablas)
    await screen.findByRole('listitem', { name: 'Parada 9001-01-01' })
    const li = parada('9001-01-01')
    expect(li).toHaveTextContent('Aplazada sin visita nueva')
    expect(within(li).queryByRole('button', { name: 'Confirmada' })).toBeNull()
    await userEvent.click(within(li).getByRole('button', { name: 'Aplazar' }))
    await userEvent.type(within(li).getByLabelText('Nueva fecha'), '2026-12-10')
    await userEvent.click(within(li).getByRole('button', { name: 'Guardar aplazamiento' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Visita aplazada al 10/12/2026')
    expect(tablas.paradas.filter((p) => p.parada_origen_id === 11)).toHaveLength(1)
  })

  it('sin salidas ese día', async () => {
    const tablas = tablasLlamadas()
    tablas.salidas = []
    montar(tablas)
    expect(await screen.findByText('No hay salidas el 03/12/2026.')).toBeInTheDocument()
  })

  it('el técnico no la ve', async () => {
    montar(tablasLlamadas(), 'tecnico')
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
  })

  it('móvil del centro (#170): enlace para llamar, también con la corrección vigente y sin fijo', async () => {
    const tablas = tablasLlamadas()
    const p = tablas.paradas as { planes: { centros: Record<string, unknown> } }[]
    p[1].planes.centros.telefono_movil = '600 000 002'
    p[2].planes.centros.telefono_movil = '600 000 003'          // sin fijo
    tablas.correcciones_centro.push({ centro_id: 2, campo: 'telefono_movil', valor: '600 000 022', estado: 'VIGENTE' })
    montar(tablas)
    await screen.findByRole('listitem', { name: 'Parada 9001-02-01' })
    expect(within(parada('9001-02-01')).getByRole('link', { name: 'Móvil 600 000 022' })).toHaveAttribute('href', 'tel:600000022')
    expect(within(parada('9001-02-01')).getByRole('link', { name: '000 000 002' })).toBeInTheDocument()
    expect(within(parada('9001-03-01')).getByRole('link', { name: 'Móvil 600 000 003' })).toHaveAttribute('href', 'tel:600000003')
    expect(within(parada('9001-03-01')).queryByText('Sin teléfono')).toBeNull()
  })
})
