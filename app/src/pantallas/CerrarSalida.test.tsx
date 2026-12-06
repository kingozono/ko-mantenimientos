// Cerrar salida (06/12/2026): la salida se cierra y los equipos recogidos llegan al taller (lo hace la base de datos).
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { T1, tablasSalida } from '../pruebas/salidaFicticia'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const parada = { id: 70, salida_id: 7, orden: 1, plan_id: '9001-03-01', trabajo_id: 11, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null }

function montar(estado: string, rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>) {
  const tablas = tablasSalida({ salidas: [{ id: 7, fecha: '2026-12-04', tecnico_id: T1, estado, notas: null }], paradas: [parada] })
  const f = clienteFalso({ sesionInicial: true, tablas, rpc, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
  render(<MemoryRouter initialEntries={['/salidas/7']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return { tablas, f }
}

describe('Cerrar salida', () => {
  it('solo una salida confirmada tiene el botón', async () => {
    montar('PREPARADA')
    await screen.findByRole('button', { name: 'Confirmar salida' })
    expect(screen.queryByRole('button', { name: 'Cerrar salida' })).toBeNull()
  })

  it('cierra por la función de la base de datos y dice cuántos equipos llegan al taller', async () => {
    const t: { tablas?: ReturnType<typeof tablasSalida> } = {}
    const { tablas, f } = montar('CONFIRMADA', async (fn, args) => {
      if (fn === 'fn_salida_cerrar') { t.tablas!.salidas[0].estado = 'CERRADA'; return { data: 2, error: null, status: 200 } }
      return { data: null, error: { message: `inesperada ${fn} ${JSON.stringify(args)}` }, status: 500 }
    })
    t.tablas = tablas
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Cerrar salida' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Salida cerrada. Han llegado 2 equipos al taller.')
    expect(f.rpc).toHaveBeenCalledWith('fn_salida_cerrar', expect.objectContaining({ p_salida_id: 7, p_clave: expect.any(String) }))
    expect(screen.queryByRole('button', { name: 'Cerrar salida' })).toBeNull()
  })

  it('si la base de datos lo rechaza, lo dice y no cambia nada', async () => {
    montar('CONFIRMADA', async () => ({ data: null, error: { message: 'Perfil sin permiso para cerrar una salida' }, status: 400 }))
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Cerrar salida' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se ha podido cerrar')
    expect(screen.getByRole('button', { name: 'Cerrar salida' })).toBeInTheDocument()
  })
})
