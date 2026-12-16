// 16/12/2026: recogidas sin trabajo abierto en Preparar salida. Prueba de aceptación del caso real de la mañana, con
// datos ficticios (planes 9001-xx-xx): seis paradas, dos recogidas sin trabajo y cuatro entregas válidas. [C-PC]
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { T1, tablasSalida } from '../pruebas/salidaFicticia'
import { sumarDias, hoyEnEspana } from '../lib/fechas'
import { leerRecogidasSinTrabajo, motivoNoDecidir } from '../lib/recogidaSinTrabajo'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

const parada = (id: number, orden: number, plan_id: string, trabajo_id: number | null, accion: string, extra: Record<string, unknown> = {}) => ({
  id, salida_id: 7, orden, plan_id, trabajo_id, accion, confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null, ...extra,
})

/** Seis paradas: 9001-05 y 9001-06 recogidas sin trabajo abierto (el 06 tiene uno, pero CERRADO); cuatro entregas válidas. */
function caso(estado = 'PREPARADA') {
  const t = tablasSalida({
    salidas: [{ id: 7, fecha: sumarDias(hoyEnEspana(), 2), tecnico_id: T1, estado, notas: null }],
    paradas: [
      parada(71, 1, '9001-03-01', 11, 'ENTREGA'),
      parada(72, 2, '9001-05-01', null, 'RECOGIDA'),
      parada(73, 3, '9001-01-01', 12, 'ENTREGA'),
      parada(74, 4, '9001-06-01', null, 'RECOGIDA'),
      parada(75, 5, '9001-07-01', 17, 'ENTREGA'),
      parada(76, 6, '9001-08-01', 18, 'ENTREGA'),
    ],
  })
  t.trabajos.push({ id: 16, plan_id: '9001-06-01', estado: 'CERRADO' }, { id: 17, plan_id: '9001-07-01', estado: 'ABIERTO' },
    { id: 18, plan_id: '9001-08-01', estado: 'ABIERTO' })
  return t
}

function montar(tablas: ReturnType<typeof caso>, rol = 'oficina') {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={['/salidas/7']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const paradas = () => screen.getAllByRole('listitem').filter((li) => li.getAttribute('aria-label')?.startsWith('Parada '))
const conMarca = () => paradas().filter((li) => within(li).queryByText('Sin trabajo abierto'))

describe('Preparar salida: recogidas sin trabajo abierto (16/12)', () => {
  it('aceptación: detecta las dos antes de decidir, no deja decidir, aplaza una, quita la otra y decide el resto', async () => {
    const tablas = caso()
    montar(tablas)
    const u = userEvent.setup()
    await waitFor(() => expect(conMarca()).toHaveLength(2))
    expect(conMarca().map((li) => li.textContent)).toEqual([expect.stringContaining('9001-05-01'), expect.stringContaining('9001-06-01')])
    // Las cuatro entregas, sin marca.
    expect(paradas().filter((li) => li.textContent?.includes('9001-0') && !within(li).queryByText('Sin trabajo abierto'))).toHaveLength(4)
    const decidir = screen.getByRole('button', { name: 'Salida decidida' })
    expect(decidir).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent('Hay 2 recogidas sin trabajo abierto')

    // Aplazar la primera (guardada: no se borra) a otro día.
    const p1 = conMarca()[0]
    await u.type(within(p1).getByLabelText('Aplazar a'), sumarDias(hoyEnEspana(), 5))
    await u.click(within(p1).getByRole('button', { name: 'Aplazar esta parada' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Recogida de 9001-05-01 aplazada')
    expect(tablas.paradas.find((p) => p.id === 72)!.confirmacion).toBe('APLAZADA')
    await waitFor(() => expect(conMarca()).toHaveLength(1))
    expect(screen.getByRole('button', { name: 'Salida decidida' })).toBeDisabled()

    // Aplazar también la segunda: ya no queda ninguna y la salida se decide con el resto.
    const p2 = conMarca()[0]
    await u.type(within(p2).getByLabelText('Aplazar a'), sumarDias(hoyEnEspana(), 5))
    await u.click(within(p2).getByRole('button', { name: 'Aplazar esta parada' }))
    await waitFor(() => expect(conMarca()).toHaveLength(0))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Salida decidida' })).toBeEnabled())
    await u.click(screen.getByRole('button', { name: 'Salida decidida' }))
    await waitFor(() => expect(tablas.salidas.find((s) => s.id === 7)!.estado).toBe('CONFIRMADA'))
    // Las cuatro entregas siguen en la salida decidida, sin aplazar.
    expect(tablas.paradas.filter((p) => p.salida_id === 7 && p.confirmacion !== 'APLAZADA')).toHaveLength(4)
  })

  it('guardar sí se puede con recogidas sin trabajo (la oficina prepara con días y va resolviendo)', async () => {
    const tablas = caso()
    montar(tablas)
    const u = userEvent.setup()
    await waitFor(() => expect(conMarca()).toHaveLength(2))
    await u.type(within(paradas()[0]).getByLabelText('Notas de la parada'), 'x')
    await u.click(screen.getByRole('button', { name: 'Preparar salida' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Salida guardada')
    expect(tablas.salidas[0].estado).toBe('PREPARADA')
    expect(screen.getByRole('button', { name: 'Salida decidida' })).toBeDisabled()
  })

  it('una recogida sin guardar y sin trabajo se quita con ✕ y entonces se puede decidir', async () => {
    const tablas = caso()
    tablas.paradas.splice(0, tablas.paradas.length, parada(71, 1, '9001-03-01', 11, 'ENTREGA'))
    montar(tablas, 'administracion')
    const u = userEvent.setup()
    await screen.findByRole('button', { name: 'Salida decidida' })
    // 9001-02-01 no tiene trabajo abierto; se añade como recogida.
    const cand = screen.getAllByRole('listitem').find((li) => li.classList.contains('candidato') && li.textContent?.includes('9001-02-01'))!
    await u.click(within(cand).getByRole('button', { name: 'Añadir' }))
    await waitFor(() => expect(paradas()).toHaveLength(2))
    await u.selectOptions(within(paradas()[1]).getByLabelText('Acción'), 'RECOGIDA')
    await waitFor(() => expect(conMarca()).toHaveLength(1))
    expect(screen.getByRole('button', { name: 'Salida decidida' })).toBeDisabled()
    await u.click(within(paradas()[1]).getByRole('button', { name: 'Quitar' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Salida decidida' })).toBeEnabled())
  })

  it('si no se puede comprobar, no se decide y se ofrece reintentar', async () => {
    const tablas = caso()
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    const original = f.from.getMockImplementation()!
    let fallar = true
    f.from.mockImplementation((t: string) => {
      if (t === 'trabajos' && fallar) return consultaFalsa([], 'sin conexión') as ReturnType<typeof original>
      return original(t)
    })
    render(<MemoryRouter initialEntries={['/salidas/7']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    expect(await screen.findByText(/No se ha podido comprobar si las recogidas tienen trabajo abierto/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salida decidida' })).toBeDisabled()
    fallar = false
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(conMarca()).toHaveLength(2))
  })

  it('una salida ya decidida no guarda si tiene recogidas sin trabajo (no le llega al técnico)', async () => {
    const tablas = caso('CONFIRMADA')
    montar(tablas)
    const u = userEvent.setup()
    await waitFor(() => expect(conMarca()).toHaveLength(2))
    expect(screen.getByRole('alert')).toHaveTextContent('ya está decidida')
    await u.type(within(paradas()[0]).getByLabelText('Notas de la parada'), 'x')
    await u.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(/No se guarda: la salida ya está decidida/)).toBeInTheDocument()
    expect(tablas.paradas.find((p) => p.id === 71)!.notas).toBeNull()
  })
})

describe('leerRecogidasSinTrabajo', () => {
  it('solo cuentan las recogidas vigentes: aplazadas y entregas no; enlace a trabajo cerrado sí', async () => {
    const tablas = caso()
    const f = clienteFalso({ sesionInicial: true, tablas })
    const sin = await leerRecogidasSinTrabajo(f.cliente, [
      { plan_id: '9001-05-01', trabajo_id: null, accion: 'RECOGIDA' },
      { plan_id: '9001-05-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'APLAZADA' },
      { plan_id: '9001-06-01', trabajo_id: 16, accion: 'RECOGIDA' },
      { plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA' },
      { plan_id: '9001-02-01', trabajo_id: null, accion: 'ENTREGA' },
    ])
    expect([...sin].sort()).toEqual(['9001-05-01|', '9001-06-01|16'])
  })

  it('sin recogidas, nada que comprobar ni que bloquear', () => {
    expect(motivoNoDecidir(null, [{ plan_id: '9001-01-01', trabajo_id: 12, accion: 'ENTREGA' }])).toBeNull()
  })
})
