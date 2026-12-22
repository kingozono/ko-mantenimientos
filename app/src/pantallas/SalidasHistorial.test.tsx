// Salidas: historial con filtro de fechas (#213) y enlace desde Confirmar visitas. Datos ficticios.
import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { T1, tablasSalida } from '../pruebas/salidaFicticia'
import { hoyEnEspana, sumarDias } from '../lib/fechas'
import { fechaCorta } from '../lib/vencimientos'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const hoy = hoyEnEspana()
const pasada = sumarDias(hoy, -3)
const antigua = sumarDias(hoy, -90)
const futura = sumarDias(hoy, 2)

function montar(ruta: string) {
  const tablas = tablasSalida({
    salidas: [
      { id: 1, fecha: antigua, tecnico_id: T1, estado: 'CERRADA', notas: null },
      { id: 2, fecha: pasada, tecnico_id: T1, estado: 'CERRADA', notas: null },
      { id: 3, fecha: futura, tecnico_id: T1, estado: 'PREPARADA', notas: null },
      { id: 4, fecha: pasada, tecnico_id: T1, estado: 'ANULADA', notas: null },
    ],
    paradas: [
      { id: 10, salida_id: 2, orden: 1, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA', cita_hora: null, notas: null, confirmacion: 'CONFIRMADA' },
      { id: 11, salida_id: 2, orden: 2, plan_id: '9001-02-01', trabajo_id: null, accion: 'RECOGIDA', cita_hora: null, notas: null, confirmacion: 'CONFIRMADA' },
    ],
  })
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
}
const filas = () => screen.getAllByRole('row').slice(1).map((r) => r.textContent ?? '')

describe('Salidas con historial', () => {
  it('por defecto, los últimos 10 días y las próximas; sin anuladas ni más antiguas', async () => {
    montar('/salidas')
    await screen.findByText(fechaCorta(futura))
    expect(filas()).toHaveLength(2)
    expect(screen.getByText(fechaCorta(pasada))).toBeInTheDocument()
    expect(screen.queryByText(fechaCorta(antigua))).not.toBeInTheDocument()
    expect(screen.getByLabelText('Desde')).toHaveValue(sumarDias(hoy, -10))
  })

  it('la lista empieza por el número de la salida, a la izquierda de la fecha', async () => {
    montar('/salidas')
    await screen.findByText(fechaCorta(futura))
    const cabecera = within(screen.getAllByRole('row')[0]).getAllByRole('columnheader').map((c) => c.textContent)
    expect(cabecera.slice(0, 2)).toEqual(['Nº', 'Fecha'])
    expect(filas()[0].startsWith('3')).toBe(true)                       // la salida 3 es la futura
    expect(filas()[1].startsWith('2')).toBe(true)
  })

  it('«Próximas» pide desde hoy y «Últimos 10 días» vuelve a la vista inicial', async () => {
    montar('/salidas')
    await screen.findByText(fechaCorta(futura))
    await userEvent.click(screen.getByRole('button', { name: 'Próximas' }))
    await waitFor(() => expect(filas()).toHaveLength(1))
    expect(screen.getByLabelText('Desde')).toHaveValue(hoy)
    await userEvent.click(screen.getByRole('button', { name: 'Últimos 10 días' }))
    await waitFor(() => expect(filas()).toHaveLength(2))
  })

  it('un filtro explícito en la dirección no se pisa con el valor inicial', async () => {
    montar(`/salidas?hasta=${pasada}`)
    await screen.findByText(fechaCorta(pasada))
    expect(filas()).toHaveLength(1)
    expect(screen.getByLabelText('Hasta')).toHaveValue(pasada)
  })

  it('escribir «11» en el cuadro Desde no aplica la fecha a medias y la aplica al salir', async () => {
    montar('/salidas')
    await screen.findByText(fechaCorta(futura))
    const caja = screen.getByLabelText('Desde')
    for (const f of ['9001-01-04', '9001-11-04']) { fireEvent.keyDown(caja, { key: '1' }); fireEvent.change(caja, { target: { value: f } }) }
    expect(caja).toHaveValue('9001-11-04')
    expect(filas()).toHaveLength(2)                                      // todavía la vista inicial: nada aplicado
    fireEvent.blur(caja)
    await waitFor(() => expect(screen.getByLabelText('Desde')).toHaveValue('9001-11-04'))
    expect(await screen.findByText('No hay salidas en ese periodo.')).toBeInTheDocument()   // desde una fecha lejana: ninguna
  })

  it('«Últimos 30 días» enseña la salida pasada, la más reciente primero, con sus paradas; sin anuladas ni más antiguas', async () => {
    montar('/salidas')
    await screen.findByText(fechaCorta(futura))
    await userEvent.click(screen.getByRole('button', { name: 'Últimos 30 días' }))
    await waitFor(() => expect(filas()).toHaveLength(1))
    expect(filas()[0]).toContain(fechaCorta(pasada))
    expect(filas()[0]).toContain('Cerrada')
    expect(within(screen.getAllByRole('row')[1]).getByText('2 paradas', { selector: '[data-etiqueta="Paradas y zonas"] .num' })).toBeInTheDocument()
  })

  it('«Todas» las enseña de la más reciente a la más antigua; «Incluir anuladas» suma la anulada', async () => {
    montar('/salidas')
    await screen.findByText(fechaCorta(futura))
    await userEvent.click(screen.getByRole('button', { name: 'Todas' }))
    await waitFor(() => expect(filas()).toHaveLength(3))
    expect(filas().map((t) => [fechaCorta(futura), fechaCorta(pasada), fechaCorta(antigua)].findIndex((d) => t.includes(d)))).toEqual([0, 1, 2])
    await userEvent.click(screen.getByLabelText('Incluir anuladas'))
    await waitFor(() => expect(filas()).toHaveLength(4))
    expect(screen.getByText('Anulada')).toBeInTheDocument()
  })

  it('el filtro viaja en la dirección: desde/hasta de un día concreto', async () => {
    montar(`/salidas?desde=${pasada}&hasta=${pasada}`)
    await screen.findByText(fechaCorta(pasada))
    expect(filas()).toHaveLength(1)
    expect(screen.getByLabelText('Desde')).toHaveValue(pasada)
    expect(screen.getByLabelText('Hasta')).toHaveValue(pasada)
  })

  it('sin salidas en el periodo, lo dice', async () => {
    montar(`/salidas?desde=${sumarDias(hoy, -20)}&hasta=${sumarDias(hoy, -10)}`)
    expect(await screen.findByText('No hay salidas en ese periodo.')).toBeInTheDocument()
  })
})

describe('Confirmar visitas sin salidas ese día', () => {
  it('ofrece ver las salidas de esa fecha', async () => {
    montar(`/llamadas?fecha=${sumarDias(hoy, -15)}`)
    const enlace = await screen.findByRole('link', { name: 'Ver salidas de esa fecha' })
    expect(enlace).toHaveAttribute('href', `/salidas?desde=${sumarDias(hoy, -15)}&hasta=${sumarDias(hoy, -15)}`)
  })
})
