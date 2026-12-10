// Fin de salida (06/12/2026; texto y confirmación #279): la salida se cierra y los equipos recogidos llegan al taller
// (lo hace la base de datos). Si quedan recogidas o entregas sin registrar, se pide confirmación.
import { describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { T1, tablasSalida } from '../pruebas/salidaFicticia'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const parada = { id: 70, salida_id: 7, orden: 1, plan_id: '9001-03-01', trabajo_id: 11, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null }

const RECOGIDO = [{ trabajo_id: 11, situacion: 'RECOGIDO', anulado: false }]
const BOTON = 'Fin de salida · regreso al taller'

function montar(estado: string, rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>,
  trabajo_equipos: Record<string, unknown>[] = RECOGIDO, paradas: Record<string, unknown>[] = [parada], servicios: Record<string, unknown>[] = []) {
  const tablas = { ...tablasSalida({ salidas: [{ id: 7, fecha: '2026-12-04', tecnico_id: T1, estado, notas: null }], paradas }), trabajo_equipos, servicios }
  const f = clienteFalso({ sesionInicial: true, tablas, rpc, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
  render(<MemoryRouter initialEntries={['/salidas/7']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return { tablas, f }
}

describe('Fin de salida · regreso al taller', () => {
  it('solo una salida confirmada tiene el botón', async () => {
    montar('PREPARADA')
    await screen.findByRole('button', { name: 'Salida decidida' })
    expect(screen.queryByRole('button', { name: BOTON })).toBeNull()
  })

  it('cierra por la función de la base de datos y dice cuántos equipos llegan al taller', async () => {
    const t: { tablas?: ReturnType<typeof tablasSalida> } = {}
    const { tablas, f } = montar('CONFIRMADA', async (fn, args) => {
      if (fn === 'fn_salida_cerrar') { t.tablas!.salidas[0].estado = 'CERRADA'; return { data: 2, error: null, status: 200 } }
      return { data: null, error: { message: `inesperada ${fn} ${JSON.stringify(args)}` }, status: 500 }
    })
    t.tablas = tablas
    await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
    expect(await screen.findByRole('status')).toHaveTextContent('Fin de salida. Han llegado 2 equipos al taller.')
    expect(f.rpc).toHaveBeenCalledWith('fn_salida_cerrar', expect.objectContaining({ p_salida_id: 7, p_clave: expect.any(String) }))
    expect(screen.queryByRole('button', { name: BOTON })).toBeNull()
  })

  it('si la base de datos lo rechaza, lo dice y no cambia nada', async () => {
    montar('CONFIRMADA', async () => ({ data: null, error: { message: 'Perfil sin permiso para cerrar una salida' }, status: 400 }))
    await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se ha podido terminar la salida')
    expect(screen.getByRole('button', { name: BOTON })).toBeInTheDocument()
  })

  it('con una recogida sin registrar pide confirmación; «Volver» no cierra', async () => {
    const { f } = montar('CONFIRMADA', undefined, [{ trabajo_id: 11, situacion: 'EN_CLIENTE', anulado: false }])
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: BOTON }))
    const dialogo = await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
    expect(dialogo).toHaveTextContent('Queda 1 parada sin registrar')
    expect(dialogo).toHaveTextContent('9001-03-01')
    expect(dialogo).toHaveTextContent('recogida sin registrar')
    await u.click(screen.getByRole('button', { name: 'Volver' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(f.rpc).not.toHaveBeenCalledWith('fn_salida_cerrar', expect.anything())
  })

  it('«Terminar igualmente» cierra con paradas sin registrar', async () => {
    const { f } = montar('CONFIRMADA', async () => ({ data: 0, error: null, status: 200 }), [])
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: BOTON }))
    await u.click(await screen.findByRole('button', { name: 'Terminar igualmente' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Fin de salida. No había equipos recogidos')
    expect(f.rpc).toHaveBeenCalledWith('fn_salida_cerrar', expect.objectContaining({ p_salida_id: 7 }))
  })

  it('un mantenimiento en el centro sin resultado también se avisa; con resultado no', async () => {
    const centro = { ...parada, id: 71, orden: 2, plan_id: '9001-02-01', trabajo_id: 12, accion: 'MANTENIMIENTO_CENTRO' }
    montar('CONFIRMADA', undefined, RECOGIDO, [parada, centro])
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: BOTON }))
    const dialogo = await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
    expect(dialogo).toHaveTextContent('9001-02-01')
    expect(dialogo).toHaveTextContent('resultado sin registrar')
    expect(dialogo).not.toHaveTextContent('9001-03-01')
    cleanup()
    const { f } = montar('CONFIRMADA', async () => ({ data: 1, error: null, status: 200 }), RECOGIDO, [parada, centro],
      [{ trabajo_id: 12, anulado: false }])
    await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
    expect(await screen.findByRole('status')).toHaveTextContent('Fin de salida. Ha llegado 1 equipo al taller.')
    expect(f.rpc).toHaveBeenCalledWith('fn_salida_cerrar', expect.objectContaining({ p_salida_id: 7 }))
  })

  it('mientras se confirma no se puede editar; con cambios sin guardar no se puede terminar', async () => {
    const { f } = montar('CONFIRMADA', undefined, [])
    const u = userEvent.setup()
    // Con un cambio sin guardar, el botón está desactivado y no se llama al cierre.
    await u.click(await screen.findByRole('button', { name: 'Hoy' }))
    expect(screen.getByRole('button', { name: BOTON })).toBeDisabled()
    await u.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(screen.getByRole('button', { name: BOTON })).toBeEnabled())
    // Con el aviso abierto, la salida no se puede cambiar.
    await u.click(screen.getByRole('button', { name: BOTON }))
    await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
    expect(screen.getByLabelText('Fecha')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Hoy' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
    expect(f.rpc).not.toHaveBeenCalledWith('fn_salida_cerrar', expect.anything())
  })
})
