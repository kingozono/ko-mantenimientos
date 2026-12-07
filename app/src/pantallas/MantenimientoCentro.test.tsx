// Mantenimiento en el centro (#245) con datos ficticios.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasEntrega } from '../pruebas/entregaFicticia'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
const FECHA = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)

function montar(trabajo: number, ruta = `/trabajos/${trabajo}/centro`, rol = 'tecnico') {
  const almacen = new AlmacenMemoria()
  const tablas = tablasEntrega()
  // 71: dos equipos sin hacer (el 3 y el 2, que se pone en el cliente).
  ;(tablas.trabajo_equipos.find((f) => f.id === 2) as Record<string, unknown>).situacion = 'EN_CLIENTE'
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol, activo: true }, rpc: async () => sinRed })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return almacen
}
const anotadas = async (a: AlmacenMemoria) => (await a.todas()).map((x) => [x.operacion, x.args])

describe('Mantenimiento en el centro (#245)', () => {
  it('uno a uno: «Hecho» anota terminar ese equipo en la cola', async () => {
    const almacen = montar(71)
    await userEvent.click(await screen.findByRole('button', { name: 'Hecho: Generador ficticio A · nº FIC-0003' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_equipo_terminar', { trabajo_id: 71, trabajo_equipo_id: 3, fecha: FECHA }]]))
    expect(screen.queryByRole('button', { name: 'Hecho: Generador ficticio A · nº FIC-0003' })).toBeNull()
  })

  it('«Todo hecho» anota todos los que faltan y el resultado pasa a «realizado»', async () => {
    const almacen = montar(71)
    await userEvent.click(await screen.findByRole('button', { name: 'Todo hecho (2)' }))
    await waitFor(async () => expect((await anotadas(almacen)).map(([op, a]) => [op, (a as { trabajo_equipo_id: number }).trabajo_equipo_id]))
      .toEqual([['trabajo_equipo_terminar', 2], ['trabajo_equipo_terminar', 3]]))
    await userEvent.click(screen.getByRole('button', { name: 'Dar el servicio por realizado' }))
    await waitFor(async () => expect((await anotadas(almacen))[2]).toEqual(['trabajo_registrar_resultado', { trabajo_id: 71, fecha: FECHA, notas: null }]))
  })

  it('con equipos sin hacer, el resultado es parcial', async () => {
    montar(71)
    expect(await screen.findByRole('button', { name: 'Anotar servicio parcial' })).toBeInTheDocument()
    expect(screen.getByText('Quedan 2 por hacer: el servicio quedará como parcial.')).toBeInTheDocument()
  })

  it('«No realizado» con motivo: anota el servicio no realizado y pospone la parada de la ruta', async () => {
    const almacen = montar(71, '/trabajos/71/centro?parada=53')
    await userEvent.click(await screen.findByRole('button', { name: 'No realizado' }))
    const form = screen.getByRole('form', { name: 'No realizado' })
    await userEvent.click(within(form).getByRole('radio', { name: 'Centro cerrado' }))
    await userEvent.type(within(form).getByLabelText(/Notas/), 'Vacaciones ficticias')
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar «No realizado»' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_no_realizado', { trabajo_id: 71, fecha: FECHA, notas: 'Centro cerrado · Vacaciones ficticias' }],
      ['parada_posponer', { parada_id: 53, motivo: 'CENTRO_CERRADO', notas: 'Vacaciones ficticias', trabajo_id: 71 }]]))
  })

  it('la oficina no la usa', async () => {
    montar(71, '/trabajos/71/centro', 'oficina')
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
  })
})
