// Añadir avisos (incidencia, reparación, presupuesto) a una salida (#209). Datos ficticios.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { T1, tablasSalida } from '../pruebas/salidaFicticia'
import { tablasAvisos } from '../pruebas/avisosFicticios'
import { paradaDeAviso } from './EditarSalida'
import type { Aviso } from '../lib/avisos'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(ruta: string, rol = 'oficina', extra: Record<string, unknown[]> = {}) {
  const tablas = { ...tablasSalida(), v_avisos: tablasAvisos().v_avisos, ...extra }
  const f = clienteFalso({ sesionInicial: true, tablas: tablas as never, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return tablas
}
const paradas = () => screen.getAllByRole('listitem').filter((li) => li.getAttribute('aria-label')?.startsWith('Parada '))
const aviso = (texto: string) => screen.getAllByRole('listitem').find((li) => li.classList.contains('candidato') && li.textContent?.includes(texto))!

describe('Avisos abiertos en Preparar salida', () => {
  it('lista incidencia, reparación y presupuesto abiertos (no pedido de mantenimiento ni cerrados) y los añade con su acción y nota', async () => {
    const tablas = montar('/salidas/nueva')
    const u = userEvent.setup()
    expect(await screen.findByRole('heading', { name: 'Avisos abiertos' })).toBeInTheDocument()
    expect(screen.queryByText(/Pide mantenimiento ficticio/)).not.toBeInTheDocument()          // cerrado y de otro tipo
    // El presupuesto sin plan no se puede añadir
    expect(within(aviso('Pide presupuesto')).getByRole('button', { name: 'Sin plan' })).toBeDisabled()

    await u.click(within(aviso('Reparación ficticia')).getByRole('button', { name: 'Añadir' }))
    await waitFor(() => expect(paradas()).toHaveLength(1))
    expect(within(paradas()[0]).getByLabelText('Acción')).toHaveValue('REPARACION')
    expect(within(paradas()[0]).getByLabelText('Notas de la parada')).toHaveValue('Reparación: Reparación ficticia')
    // Mismo plan: la incidencia del mismo plan ya no se puede duplicar
    expect(within(aviso('generador ficticio')).getByRole('button', { name: 'Ya está' })).toBeDisabled()

    await u.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(tablas.paradas).toHaveLength(1))
    expect(tablas.paradas[0]).toMatchObject({ plan_id: '9001-01-01', accion: 'REPARACION', notas: 'Reparación: Reparación ficticia' })
    expect(tablas.salidas[0]).toMatchObject({ tecnico_id: T1 })
  })

  it('la incidencia entra con la acción propuesta del plan y su nota', async () => {
    montar('/salidas/nueva')
    const u = userEvent.setup()
    await screen.findByRole('heading', { name: 'Avisos abiertos' })
    await u.click(within(aviso('generador ficticio')).getByRole('button', { name: 'Añadir' }))
    await waitFor(() => expect(paradas()).toHaveLength(1))
    expect(within(paradas()[0]).getByLabelText('Notas de la parada')).toHaveValue('Incidencia: El generador ficticio no arranca')
    expect(within(paradas()[0]).getByLabelText('Acción')).toHaveValue('RECOGIDA')
  })

  it('un plan que ya está en la salida con un trabajo (p. ej. una entrega) también cuenta como presente', async () => {
    const base = tablasSalida({ salidas: [{ id: 40, fecha: '2026-12-10', tecnico_id: T1, estado: 'PREPARADA', notas: null }],
      paradas: [{ id: 400, salida_id: 40, orden: 1, plan_id: '9001-01-01', trabajo_id: 7, accion: 'ENTREGA', cita_hora: null, notas: null, confirmacion: 'PENDIENTE' }] })
    montar('/salidas/40', 'oficina', base as never)
    await screen.findByRole('heading', { name: 'Avisos abiertos' })
    expect(within(aviso('generador ficticio')).getByRole('button', { name: 'Ya está' })).toBeDisabled()
    expect(within(aviso('Reparación ficticia')).getByRole('button', { name: 'Ya está' })).toBeDisabled()
    expect(paradas()).toHaveLength(1)
  })

  it('desde Avisos: «Preparar salida con este aviso» abre una salida nueva con ese aviso ya añadido, una sola vez', async () => {
    montar('/salidas/nueva?aviso=3')
    await screen.findByRole('heading', { name: 'Avisos abiertos' })
    await waitFor(() => expect(paradas()).toHaveLength(1))
    expect(within(paradas()[0]).getByLabelText('Acción')).toHaveValue('REPARACION')
    expect(within(aviso('Reparación ficticia')).getByRole('button', { name: 'Ya está' })).toBeDisabled()
  })

  it('en Avisos, el botón sale solo en incidencia, reparación y presupuesto con plan', async () => {
    montar('/avisos')
    await screen.findByText('El generador ficticio no arranca')
    const enlaces = screen.getAllByRole('link', { name: 'Preparar salida con este aviso' })
    expect(new Set(enlaces.map((a) => a.getAttribute('href')))).toEqual(new Set(['/salidas/nueva?aviso=1', '/salidas/nueva?aviso=3']))
  })

  it('si no se pueden leer los avisos, la pantalla sigue sin esa sección', async () => {
    montar('/salidas/nueva', 'oficina', { v_avisos: [] })
    expect(await screen.findByRole('heading', { name: /Nueva salida/ })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Avisos abiertos' })).not.toBeInTheDocument()
  })
})

describe('paradaDeAviso', () => {
  const a = (tipo: Aviso['tipo'], descripcion: string) => ({ tipo, descripcion }) as Aviso
  it('reparación y presupuesto → Reparación; incidencia → la propuesta del plan', () => {
    expect(paradaDeAviso(a('REPARACION', 'x'))).toEqual({ accion: 'REPARACION', notas: 'Reparación: x' })
    expect(paradaDeAviso(a('PRESUPUESTO', 'y'))).toEqual({ accion: 'PRESUPUESTO', notas: 'Presupuestar: y' })
    expect(paradaDeAviso(a('INCIDENCIA', 'z'))).toEqual({ notas: 'Incidencia: z' })
    expect(paradaDeAviso(a('PRESUPUESTO', '  '))).toEqual({ accion: 'PRESUPUESTO', notas: 'Presupuestar' })
  })
})
