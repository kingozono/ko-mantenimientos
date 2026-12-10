// #297 · Cambios en una salida en curso desde el PC (oficina/administración): «Más» → «Cambiar cita» o
// «Cancelar visita». Datos ficticios (cliente 9001).
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { T1, tablasSalida } from '../pruebas/salidaFicticia'
import { paradasSinRegistrar } from '../lib/salidas'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const parada = (id: number, orden: number, extra: Record<string, unknown> = {}) => ({
  id, salida_id: 7, orden, plan_id: `9001-0${id - 69}-01`, trabajo_id: id - 59, accion: 'RECOGIDA', confirmacion: 'CONFIRMADA',
  cita_hora: '10:00:00', notas: null, planes: null, ...extra,
})
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>

function montar(estado: string, rpc: Rpc, paradas = [parada(70, 1), parada(71, 2)], rol = 'oficina') {
  const tablas = tablasSalida({ salidas: [{ id: 7, fecha: '2026-12-04', tecnico_id: T1, estado, notas: null }], paradas })
  const f = clienteFalso({ sesionInicial: true, tablas, rpc, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={['/salidas/7']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return { tablas, f }
}
const paradasEn = () => screen.getAllByRole('listitem').filter((li) => li.getAttribute('aria-label')?.startsWith('Parada '))
/** Servidor ficticio: fn_salida_movibles da las que no están empezadas; el resto se apunta y aplica. */
function servidor(movibles: number[], llamadas: [string, Record<string, unknown>][], t: { tablas?: ReturnType<typeof tablasSalida> }): Rpc {
  return async (fn, args) => {
    llamadas.push([fn, args])
    if (fn === 'fn_salida_movibles') return { data: movibles, error: null, status: 200 }
    const p = t.tablas!.paradas.find((x) => x.id === args.p_parada_id) as Record<string, unknown>
    if (fn === 'fn_parada_cambiar_hora') { p.cita_hora = `${args.p_cita_hora}:00`; return { data: p.id, error: null, status: 200 } }
    if (fn === 'fn_parada_cancelar') {
      Object.assign(p, { cancelada_en: '2026-12-04T09:00:00Z', cancelada_motivo: args.p_motivo })
      movibles.splice(movibles.indexOf(p.id as number), 1)
      return { data: p.id, error: null, status: 200 }
    }
    return { data: null, error: { message: `inesperada ${fn}` }, status: 500 }
  }
}

describe('#297 · cambios en una salida en curso (oficina)', () => {
  it('solo en una salida en curso y solo en paradas no empezadas: «Más» discreto con etiqueta accesible', async () => {
    const llamadas: [string, Record<string, unknown>][] = []
    const t: { tablas?: ReturnType<typeof tablasSalida> } = {}
    t.tablas = montar('CONFIRMADA', servidor([71], llamadas, t)).tablas
    await screen.findByRole('button', { name: 'Más acciones de la parada 2' })
    expect(screen.queryByRole('button', { name: 'Más acciones de la parada 1' })).toBeNull()      // empezada
    // Con la salida en curso, la hora de una parada guardada ya no se cambia a mano (sin rastro): va por «Cambiar cita».
    expect(within(paradasEn()[1]).getByLabelText('Hora')).toBeDisabled()
  })

  it('en una salida preparada no hay «Más» y la hora se edita como siempre', async () => {
    const llamadas: [string, Record<string, unknown>][] = []
    const t: { tablas?: ReturnType<typeof tablasSalida> } = {}
    t.tablas = montar('PREPARADA', servidor([70, 71], llamadas, t)).tablas
    await screen.findByRole('button', { name: 'Salida decidida' })
    expect(screen.queryByRole('button', { name: /Más acciones/ })).toBeNull()
    expect(within(paradasEn()[0]).getByLabelText('Hora')).toBeEnabled()
    expect(llamadas.map((x) => x[0])).not.toContain('fn_salida_movibles')
  })

  it('cambiar cita de hoy: misma parada (mismo id), solo cambia la hora, con una clave por intento', async () => {
    const llamadas: [string, Record<string, unknown>][] = []
    const t: { tablas?: ReturnType<typeof tablasSalida> } = {}
    t.tablas = montar('CONFIRMADA', servidor([70, 71], llamadas, t)).tablas
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Más acciones de la parada 2' }))
    await u.click(screen.getByRole('button', { name: 'Cambiar cita' }))
    const form = screen.getByRole('form', { name: 'Cambiar cita de la parada 2' })
    expect(within(form).getByRole('link', { name: 'Confirmar visitas' })).toHaveAttribute('href', '/llamadas?fecha=2026-12-04')
    expect(within(form).getByRole('button', { name: 'Guardar la hora' })).toBeDisabled()       // misma hora
    const hora = within(form).getByLabelText('Nueva hora')
    await u.clear(hora); await u.type(hora, '11:30')
    await u.type(within(form).getByLabelText('Motivo (opcional)'), 'Lo pide el cliente ficticio')
    await u.click(within(form).getByRole('button', { name: 'Guardar la hora' }))
    expect(await screen.findByText('Hora cambiada. El técnico lo verá al actualizar su ruta.')).toBeVisible()
    const cambio = llamadas.find((x) => x[0] === 'fn_parada_cambiar_hora')![1]
    expect(cambio).toMatchObject({ p_parada_id: 71, p_cita_hora: '11:30', p_motivo: 'Lo pide el cliente ficticio' })
    expect(cambio.p_clave).toMatch(/^[0-9a-f-]{36}$/)
    expect(t.tablas!.paradas.map((p) => p.id)).toEqual([70, 71])                                 // nada nuevo ni borrado
    await waitFor(() => expect(within(paradasEn()[1]).getByLabelText('Hora')).toHaveValue('11:30'))
  })

  it('cancelar visita: pide motivo; la parada se queda como cancelada, sin «Más» y sin contar como pendiente', async () => {
    const llamadas: [string, Record<string, unknown>][] = []
    const t: { tablas?: ReturnType<typeof tablasSalida> } = {}
    t.tablas = montar('CONFIRMADA', servidor([70, 71], llamadas, t)).tablas
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Más acciones de la parada 1' }))
    await u.click(screen.getByRole('button', { name: 'Cancelar visita' }))
    const form = screen.getByRole('form', { name: 'Cancelar visita de la parada 1' })
    expect(form).toHaveTextContent('No se borra el trabajo ni se anula el pedido o el contrato.')
    expect(within(form).getByRole('button', { name: 'Cancelar visita' })).toBeDisabled()       // sin motivo
    await u.type(within(form).getByLabelText('Motivo de la cancelación'), 'Cierre ficticio')
    await u.click(within(form).getByRole('button', { name: 'Cancelar visita' }))
    expect(await screen.findByText('Visita cancelada. El técnico la verá cancelada al actualizar su ruta.')).toBeVisible()
    expect(llamadas.find((x) => x[0] === 'fn_parada_cancelar')![1]).toMatchObject({ p_parada_id: 70, p_motivo: 'Cierre ficticio' })
    await waitFor(() => expect(paradasEn()[0]).toHaveTextContent('Cancelada: Cierre ficticio'))
    expect(screen.queryByRole('button', { name: 'Más acciones de la parada 1' })).toBeNull()
    expect(within(paradasEn()[0]).getByLabelText('Notas de la parada')).toBeDisabled()
    expect(t.tablas!.paradas).toHaveLength(2)
  })

  it('si el servidor lo rechaza (p. ej., el técnico acaba de empezarla), se ve el motivo y no cambia nada', async () => {
    const llamadas: [string, Record<string, unknown>][] = []
    montar('CONFIRMADA', async (fn, args) => {
      llamadas.push([fn, args])
      if (fn === 'fn_salida_movibles') return { data: [70, 71], error: null, status: 200 }
      return { data: null, error: { code: 'P0001', message: 'La visita ya se ha empezado a registrar: no se cambia ni se cancela' }, status: 400 }
    })
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Más acciones de la parada 1' }))
    await u.click(screen.getByRole('button', { name: 'Cancelar visita' }))
    const form = screen.getByRole('form', { name: 'Cancelar visita de la parada 1' })
    await u.type(within(form).getByLabelText('Motivo de la cancelación'), 'Cierre ficticio')
    await u.click(within(form).getByRole('button', { name: 'Cancelar visita' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('La visita ya se ha empezado a registrar')
    expect(paradasEn()[0]).not.toHaveTextContent('Cancelada')
  })

  it('sin la función del servidor (versión anterior) no se ofrece «Más» y la hora sigue editable', async () => {
    montar('CONFIRMADA', async (fn) => fn === 'fn_salida_movibles'
      ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 }
      : { data: null, error: { message: 'inesperada' }, status: 500 })
    await screen.findByRole('button', { name: 'Fin de salida · regreso al taller' })
    expect(screen.queryByRole('button', { name: /Más acciones/ })).toBeNull()
    expect(within(paradasEn()[0]).getByLabelText('Hora')).toBeEnabled()
  })

  it('«Fin de salida»: una visita cancelada no queda como pendiente de registrar (#279)', () => {
    const base = { plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA' as const, cita_hora: null, notas: null, confirmacion: 'CONFIRMADA', etiqueta: '' }
    expect(paradasSinRegistrar([{ ...base, id: 1 }, { ...base, id: 2, cancelada: true, cancelada_motivo: 'Cierre ficticio' }], [], []).map((p) => p.id)).toEqual([1])
  })
})
