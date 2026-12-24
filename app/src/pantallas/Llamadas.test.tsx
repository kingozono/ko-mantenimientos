// Llamadas y aplazamientos (#27) en pantalla, con datos ficticios.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasLlamadas } from '../pruebas/llamadasFicticias'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(tablas = tablasLlamadas(), rol = 'oficina', paradasSinMotivo = false) {
  const f = clienteFalso({ sesionInicial: true, tablas, paradasSinMotivo, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={['/llamadas?fecha=2026-12-03']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const parada = (plan: string) => screen.getByRole('listitem', { name: `Parada ${plan}` })

describe('Llamadas', () => {
  it('marcar confirmada y sin respuesta', async () => {
    const tablas = tablasLlamadas()
    montar(tablas)
    const u = userEvent.setup()
    expect(await screen.findByText('3 por avisar o sin respuesta, de 3 visitas.')).toBeInTheDocument()
    expect(within(parada('9001-01-01')).getByRole('link', { name: '000 000 099' })).toHaveAttribute('href', 'tel:000000099')
    await u.click(within(parada('9001-01-01')).getByRole('button', { name: 'Confirmada' }))
    await waitFor(() => expect(within(parada('9001-01-01')).getByText('Confirmada', { selector: '.insignia' })).toBeInTheDocument())
    await u.click(within(parada('9001-02-01')).getByRole('button', { name: 'Sin respuesta' }))
    await waitFor(() => expect(tablas.paradas[1].confirmacion).toBe('SIN_RESPUESTA'))
    expect(tablas.paradas[0].confirmacion).toBe('CONFIRMADA')
  })

  it('#235: sin migración, oficina conserva el aplazamiento anterior y no llama a la función nueva', async () => {
    const f = montar(tablasLlamadas(), 'oficina', true)
    const u = userEvent.setup()
    await screen.findByText('3 por avisar o sin respuesta, de 3 visitas.')
    await u.click(within(parada('9001-02-01')).getByRole('button', { name: 'Aplazar' }))
    const form = screen.getByRole('form', { name: 'Aplazar parada 9001-02-01' })
    expect(within(form).queryByRole('group', { name: 'Motivo' })).toBeNull()
    await u.type(within(form).getByLabelText('Nueva fecha'), '2026-12-10')
    await u.click(within(form).getByRole('button', { name: 'Guardar aplazamiento' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Visita aplazada al 10/12/2026')
    expect(f.rpc.mock.calls.map(([fn]) => fn)).not.toContain('fn_parada_posponer')
  })

  it('aplazar: queda enlazada y visible; las demás conservan su cita', async () => {
    const tablas = tablasLlamadas()
    const f = montar(tablas)
    const u = userEvent.setup()
    await screen.findByText('3 por avisar o sin respuesta, de 3 visitas.')
    await u.click(within(parada('9001-02-01')).getByRole('button', { name: 'Aplazar' }))
    const form = screen.getByRole('form', { name: 'Aplazar parada 9001-02-01' })
    await u.type(within(form).getByLabelText('Nueva fecha'), '2026-12-10')
    // #235: sin motivo no se puede guardar; «Otro» exige nota.
    expect(within(form).getByRole('button', { name: 'Guardar aplazamiento' })).toBeDisabled()
    await u.click(within(form).getByRole('radio', { name: 'Otro motivo' }))
    expect(within(form).getByRole('button', { name: 'Guardar aplazamiento' })).toBeDisabled()
    await u.click(within(form).getByRole('radio', { name: 'El cliente pide posponer' }))
    await u.type(within(form).getByLabelText(/Notas del motivo/), 'Nota ficticia')
    await u.click(within(form).getByRole('button', { name: 'Guardar aplazamiento' }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_parada_posponer',
      expect.objectContaining({ p_parada_id: 12, p_motivo: 'CLIENTE_SOLICITA', p_notas: 'Nota ficticia' })))
    expect(await screen.findByRole('status')).toHaveTextContent('Visita aplazada al 10/12/2026')
    expect(await within(parada('9001-02-01')).findByText('Aplazada al 10/12/2026 (salida 2)')).toBeInTheDocument()
    expect(within(parada('9001-02-01')).queryByRole('button', { name: 'Confirmada' })).not.toBeInTheDocument()
    expect(tablas.paradas.filter((p) => p.id !== 12 && p.parada_origen_id == null).map((p) => [p.id, p.cita_hora, p.confirmacion]))
      .toEqual([[11, '09:00:00', 'PENDIENTE'], [13, null, 'PENDIENTE'], [21, null, 'PENDIENTE']])
  })

  it('#235: pospuesta por el técnico (con motivo) y sin fecha: lo dice y solo pide la nueva fecha', async () => {
    const tablas = tablasLlamadas()
    Object.assign(tablas.paradas[0], { confirmacion: 'APLAZADA', aplazada_motivo: 'CENTRO_CERRADO', aplazada_notas: 'Vacaciones ficticias' })
    const f = montar(tablas)
    await screen.findByRole('listitem', { name: 'Parada 9001-01-01' })
    const li = parada('9001-01-01')
    expect(li).toHaveTextContent('Pospuesta: Centro cerrado · Vacaciones ficticias')
    expect(li).toHaveTextContent('Pospuesta sin nueva fecha: pon la nueva fecha.')
    await userEvent.click(within(li).getByRole('button', { name: 'Poner nueva fecha' }))
    expect(within(li).queryByRole('radio', { name: 'Centro cerrado' })).toBeNull()
    await userEvent.type(within(li).getByLabelText('Nueva fecha'), '2026-12-10')
    await userEvent.click(within(li).getByRole('button', { name: 'Guardar aplazamiento' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Visita aplazada al 10/12/2026')
    expect(tablas.paradas.filter((p) => p.parada_origen_id === 11)).toHaveLength(1)
    expect(f.rpc.mock.calls.map(([fn]) => fn)).not.toContain('fn_parada_posponer')
  })

  it('aplazada sin visita nueva: lo avisa y deja completarla', async () => {
    const tablas = tablasLlamadas()
    tablas.paradas[0].confirmacion = 'APLAZADA'
    montar(tablas)
    await screen.findByRole('listitem', { name: 'Parada 9001-01-01' })
    const li = parada('9001-01-01')
    expect(li).toHaveTextContent('Aplazada sin visita nueva')
    expect(within(li).queryByRole('radio', { name: 'Centro cerrado' })).toBeNull()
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
    p[1].planes.centros.telefono_movil = '000 000 102'
    p[2].planes.centros.telefono_movil = '000 000 103'          // sin fijo
    tablas.correcciones_centro.push({ centro_id: 2, campo: 'telefono_movil', valor: '000 000 122', estado: 'VIGENTE' })
    montar(tablas)
    await screen.findByRole('listitem', { name: 'Parada 9001-02-01' })
    expect(within(parada('9001-02-01')).getByRole('link', { name: 'Móvil 000 000 122' })).toHaveAttribute('href', 'tel:000000122')
    expect(within(parada('9001-02-01')).getByRole('link', { name: '000 000 002' })).toBeInTheDocument()
    expect(within(parada('9001-03-01')).getByRole('link', { name: 'Móvil 000 000 103' })).toHaveAttribute('href', 'tel:000000103')
    expect(within(parada('9001-03-01')).queryByText('Sin teléfono')).toBeNull()
  })

  it('horario y comentarios del centro (#188) a la vista al llamar, también el de administración', async () => {
    const tablas = { ...tablasLlamadas(), centros_notas_oficina: [{ centro_id: 1, comentario_administracion: 'Cliente con pago pendiente ficticio' }] }
    Object.assign((tablas.paradas[0] as { planes: { centros: object } }).planes.centros,
      { horario: 'L-V 8:00-14:00', comentario_tecnico: 'Llamar al llegar' })
    montar(tablas)
    await screen.findByText('3 por avisar o sin respuesta, de 3 visitas.')
    const p = parada('9001-01-01')
    expect(p).toHaveTextContent('Horario: L-V 8:00-14:00')
    expect(p).toHaveTextContent('Comentario para el técnico: Llamar al llegar')
    expect(p).toHaveTextContent('Comentario para administración: Cliente con pago pendiente ficticio')
    expect(parada('9001-02-01')).not.toHaveTextContent('Horario:')
    expect(parada('9001-02-01')).not.toHaveTextContent('Comentario')
  })
})
