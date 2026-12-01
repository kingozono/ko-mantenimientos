// Entrega (#31) con datos ficticios: entregar lo terminado, registrar el resultado y ajustar alcance.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasEntrega } from '../pruebas/entregaFicticia'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TECNICO = '00000000-0000-4000-8000-000000000001'
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>

function montar(trabajo: number, opciones: { rol?: string; sinRed?: boolean; rpc?: Rpc; tablas?: ReturnType<typeof tablasEntrega> } = {}) {
  const almacen = new AlmacenMemoria()
  const f = clienteFalso({
    sesionInicial: true, tablas: opciones.tablas ?? tablasEntrega(), sinRed: opciones.sinRed,
    perfil: { nombre: 'Técnico ficticio', rol: opciones.rol ?? 'tecnico', activo: true },
    rpc: (opciones.rpc ?? (async () => sinRed)) as never,
  })
  if (opciones.sinRed) localStorage.setItem('ko-mto-perfil', JSON.stringify({ id: TECNICO, nombre: 'Técnico ficticio', rol: 'tecnico' }))
  render(<MemoryRouter initialEntries={[`/trabajos/${trabajo}/entrega`]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { almacen, f }
}
const bloque = (titulo: RegExp) => screen.getByRole('heading', { name: titulo }).closest('.bloque') as HTMLElement
const anotadas = async (almacen: AlmacenMemoria) => (await almacen.todas()).map((a) => [a.operacion, a.args])
const FECHA = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)

afterEach(() => { vi.restoreAllMocks() })

describe('Entrega', () => {
  it('entrega todo lo terminado (sin «filas»: la función entrega todas) y queda pendiente de enviar sin cobertura', async () => {
    const { almacen } = montar(71)
    expect(await screen.findByText(/2 terminados · 0 entregados · 1 por terminar/)).toBeInTheDocument()
    expect(bloque(/Equipos/)).toHaveTextContent('Generador ficticio A · nº FIC-0003 · En taller')
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA }]]))
    expect((await almacen.todas())[0].args).not.toHaveProperty('filas')   // ni siquiera null
    expect(within(bloque(/^Entregar$/)).getByText('Pendiente de enviar')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()                 // ya no se elige otra vez
  })

  it('entrega solo las marcadas', async () => {
    const { almacen } = montar(71)
    await screen.findByText(/2 terminados/)
    await userEvent.click(screen.getByRole('checkbox', { name: 'Generador ficticio A · nº FIC-0002' }))
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 1 de 2' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1] }]]))
  })

  it('con cantidad, el resultado lo calcula el servidor: no se envía «completo»', async () => {
    const { almacen } = montar(72)
    const form = await screen.findByRole('form', { name: 'Registrar resultado' })
    expect(form).toHaveTextContent('Completo: todos los equipos previstos están terminados.')
    await userEvent.type(within(form).getByLabelText('Periodicidad confirmada en meses (opcional)'), '6')
    await userEvent.type(within(form).getByLabelText('Notas (opcional)'), 'Nota ficticia')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar resultado' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_registrar_resultado', { trabajo_id: 72, fecha: FECHA, notas: 'Nota ficticia', periodicidad_confirmada: 6 }]]))
  })

  it('sin cantidad, hay que decir si está completo', async () => {
    const { almacen } = montar(73)
    const form = await screen.findByRole('form', { name: 'Registrar resultado' })
    const boton = within(form).getByRole('button', { name: 'Registrar resultado' })
    expect(boton).toBeDisabled()
    await userEvent.click(within(form).getByRole('radio', { name: 'No, queda parte' }))
    await userEvent.click(boton)
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_registrar_resultado', { trabajo_id: 73, fecha: FECHA, notas: null, completo: false }]]))
  })

  it('ya entregado y realizado: no ofrece repetir', async () => {
    montar(74)
    expect(await screen.findByText('Lo terminado ya está entregado.')).toBeInTheDocument()
    expect(screen.getByText('Ya está registrado como realizado.')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Registrar resultado' })).toBeNull()
  })

  it('sin cobertura al leer: deja anotar la entrega de todo lo terminado, pero no el resultado ni el alcance', async () => {
    const { almacen } = montar(71, { sinRed: true })
    expect(await screen.findByText(/Sin conexión no se pueden leer los equipos del trabajo\./)).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Registrar resultado' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ajustar alcance' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Entregar todo lo terminado' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA }]]))
  })

  it('al confirmarse la entrega, vuelve a leer el trabajo', async () => {
    const tablas = tablasEntrega()
    let red = false
    montar(72, { tablas, rpc: async (_fn, args) => {
      if (!red) return sinRed
      if (args.p_operacion === 'trabajo_entregar') {
        (tablas.trabajo_equipos.find((x) => x.id === 4)!).situacion = 'ENTREGADO'
        Object.assign(tablas.v_trabajos_progreso.find((x) => x.trabajo_id === 72)!, { entregados: 4, pendientes_entrega: 0 })
      }
      return { data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 }
    } })
    await userEvent.click(await screen.findByRole('button', { name: 'Entregar 4 de 4' }))
    red = true
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(await screen.findByText('Lo terminado ya está entregado.')).toBeInTheDocument()
  })

  it('ajuste de alcance: con motivo, llamada directa (no por la cola) y misma clave al reintentar', async () => {
    const llamadas: Record<string, unknown>[] = []
    let falla = true
    const { almacen } = montar(71, { rpc: async (fn, args) => {
      if (fn !== 'fn_trabajo_alcance_ajustar') return sinRed
      llamadas.push(args)
      if (falla) { falla = false; return sinRed }
      return { data: 4, error: null, status: 200 }
    } })
    await userEvent.click(await screen.findByRole('button', { name: 'Ajustar alcance' }))
    const form = screen.getByRole('form', { name: 'Ajustar alcance' })
    const guardar = within(form).getByRole('button', { name: 'Guardar ajuste' })
    await userEvent.clear(within(form).getByLabelText('Cantidad de equipos'))
    await userEvent.type(within(form).getByLabelText('Cantidad de equipos'), '4')
    expect(guardar).toBeDisabled()                                   // sin motivo, no
    await userEvent.type(within(form).getByLabelText('Motivo (obligatorio)'), 'Un equipo ficticio de más')
    await userEvent.click(guardar)
    expect(await within(bloque(/Alcance/)).findByRole('alert')).toHaveTextContent('necesita cobertura')
    await userEvent.click(guardar)
    expect(await screen.findByText('Alcance ajustado a 4.')).toBeInTheDocument()
    expect(llamadas).toHaveLength(2)
    expect(llamadas[0]).toEqual({ p_clave: expect.any(String), p_trabajo_id: 71, p_cantidad: 4,
      p_motivo: 'Un equipo ficticio de más', p_autor: TECNICO, p_origen: 'MOVIL' })
    expect(llamadas[1].p_clave).toBe(llamadas[0].p_clave)
    expect(await almacen.todas()).toEqual([])
  })

  it('la oficina no la usa', async () => {
    montar(71, { rol: 'oficina' })
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
  })
})
