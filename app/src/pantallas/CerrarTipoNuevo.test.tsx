// Terminar desde el móvil los tipos nuevos (INC, DIA, REM, FAB, ALQ, INT) con datos ficticios. La función de la base (BD-14, #487) se simula.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
const conFuncion = { data: null, error: { code: 'P0001', message: 'El trabajo 0 no existe' }, status: 400 }          // la función está: rechaza el trabajo 0
const sinFuncion = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fn_trabajo_terminar' }, status: 404 }

type Respuesta = { data: null; error: { message: string; code?: string } | null; status: number }
function montar(tipo: string, probe0: Respuesta, opciones: { estado?: string; rol?: string; envio?: Respuesta } = {}) {
  const almacen = new AlmacenMemoria()
  const estadoProbe = { actual: probe0 }
  const tablas = {
    trabajos: [{ id: 31, tipo, estado: opciones.estado ?? 'ABIERTO', plan_id: null, centro_id: 1 }],
    centros: [{ id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } }],
  } as Record<string, Record<string, unknown>[]>
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol: opciones.rol ?? 'tecnico', activo: true },
    rpc: async (fn) => (fn === 'fn_trabajo_terminar' ? estadoProbe.actual : (opciones.envio ?? sinRed)) })
  render(<MemoryRouter initialEntries={['/trabajos/31/cerrar']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { almacen, f, probe: estadoProbe }
}
const anotadas = async (a: AlmacenMemoria) => (await a.todas()).map((x) => [x.operacion, x.args])
const boton = () => screen.findByRole('button', { name: 'Terminar trabajo' })

beforeEach(() => { localStorage.clear() })
afterEach(() => { localStorage.clear() })

describe('Terminar tipos nuevos desde el móvil', () => {
  it('incidencia: pide nota y si está resuelto; anota trabajo_terminar en la cola con la nota y el resultado', async () => {
    const { almacen } = montar('INC', conFuncion)
    expect(await screen.findByRole('heading', { name: /T-00031 · Incidencia/ })).toBeInTheDocument()
    expect(screen.getByText('Cliente ficticio 9001 · Centro ficticio 01')).toBeInTheDocument()
    const u = userEvent.setup()
    await waitFor(async () => expect(await boton()).toBeEnabled())
    await u.click(await boton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Escribe la nota de cierre')
    await u.type(screen.getByLabelText('Nota de cierre'), 'Cambiada una pieza ficticia')
    await u.click(await boton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Indica si está resuelto')
    expect(await anotadas(almacen)).toEqual([])
    await u.click(screen.getByLabelText('Resuelto'))
    await u.click(await boton())
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_terminar', { trabajo_id: 31, nota: 'Cambiada una pieza ficticia', resuelto: 'RESUELTO' }]]))
    expect(await screen.findByText('Cierre anotado:', { exact: false })).toBeInTheDocument()
    expect(screen.getByText('Pendiente de enviar')).toBeInTheDocument()
    expect(await boton()).toBeDisabled()                                   // no se anota dos veces
  })

  it.each([['DIA', 'Diagnóstico'], ['REM', 'Asistencia remota']])('%s: también nota y «pasa a otro trabajo»; el móvil nunca manda el cargo de la asistencia remota', async (tipo, nombre) => {
    const { almacen } = montar(tipo, conFuncion)
    expect(await screen.findByRole('heading', { name: new RegExp(`T-00031 · ${nombre}`) })).toBeInTheDocument()
    const u = userEvent.setup()
    await waitFor(async () => expect(await boton()).toBeEnabled())
    await u.click(screen.getByLabelText('Pasa a otro trabajo'))
    await u.type(screen.getByLabelText('Nota de cierre'), 'Hace falta una reparación ficticia')
    await u.click(await boton())
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_terminar', { trabajo_id: 31, nota: 'Hace falta una reparación ficticia', resuelto: 'PASA_A_OTRO' }]]))
    expect(JSON.stringify(await anotadas(almacen))).not.toMatch(/con_cargo/)
  })

  it.each([['FAB', 'Fabricación'], ['ALQ', 'Alquiler y cesión'], ['INT', 'Trabajo interno']])('%s: solo nota, sin «resuelto»', async (tipo, nombre) => {
    const { almacen } = montar(tipo, conFuncion)
    expect(await screen.findByRole('heading', { name: new RegExp(`T-00031 · ${nombre}`) })).toBeInTheDocument()
    expect(screen.queryByText('¿Resuelto?')).toBeNull()
    const u = userEvent.setup()
    await waitFor(async () => expect(await boton()).toBeEnabled())
    await u.type(screen.getByLabelText('Nota de cierre'), '  Hecho en el taller  ')
    await u.click(await boton())
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([['trabajo_terminar', { trabajo_id: 31, nota: 'Hecho en el taller' }]]))
  })

  it('base sin BD-14: lo dice, no deja anotar y no guarda nada (no simula éxito)', async () => {
    const { almacen } = montar('INC', sinFuncion)
    expect(await screen.findByText(/aún no está disponible en la base de datos/)).toBeInTheDocument()
    expect(await boton()).toBeDisabled()
    expect(screen.getByLabelText('Nota de cierre').closest('fieldset')).toBeDisabled()
    expect(await anotadas(almacen)).toEqual([])
  })

  it('sin cobertura al abrir y sin confirmación previa: no se anota (no se sabe si la base lo admite)', async () => {
    montar('INT', sinRed)
    expect(await screen.findByText(/aún no está disponible en la base de datos/)).toBeInTheDocument()
    expect(await boton()).toBeDisabled()
  })

  it('se perdió la cobertura pero ya estaba confirmada en este móvil: sigue pudiendo anotar (queda pendiente de enviar)', async () => {
    const { almacen, probe } = montar('INT', conFuncion)
    const u = userEvent.setup()
    await waitFor(async () => expect(await boton()).toBeEnabled())          // con cobertura: confirmada y guardada en el móvil
    probe.actual = sinRed
    await act(async () => { window.dispatchEvent(new Event('online')) })    // se vuelve a preguntar y no hay red
    await u.type(screen.getByLabelText('Nota de cierre'), 'Hecho')
    expect(await boton()).toBeEnabled()
    await u.click(await boton())
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([['trabajo_terminar', { trabajo_id: 31, nota: 'Hecho' }]]))
    expect(await screen.findByText('Pendiente de enviar')).toBeInTheDocument()
  })

  it('si el servidor rechaza el cierre se ve el motivo y un enlace a Anotaciones; no se dice «terminado»', async () => {
    const { almacen } = montar('INC', conFuncion, { envio: { data: null, error: { code: 'P0001', message: 'Operación del móvil desconocida: trabajo_terminar' }, status: 400 } })
    const u = userEvent.setup()
    await waitFor(async () => expect(await boton()).toBeEnabled())
    await u.click(screen.getByLabelText('Resuelto'))
    await u.type(screen.getByLabelText('Nota de cierre'), 'Nota ficticia')
    await u.click(await boton())
    expect(await screen.findByText(/El servidor no aceptó el cierre: .*desconocida/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver anotaciones' })).toHaveAttribute('href', '/anotaciones')
    expect(screen.queryByText('Trabajo terminado')).toBeNull()
    expect((await almacen.todas())[0].estado).toBe('RECHAZADA')
  })

  it('un tipo que no se cierra desde aquí (instalación) lo dice; un trabajo cerrado, también', async () => {
    montar('INS', conFuncion)
    expect(await screen.findByText(/todavía no se termina desde el móvil/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Terminar trabajo' })).toBeNull()
  })

  it('trabajo ya cerrado: no hay formulario', async () => {
    montar('INC', conFuncion, { estado: 'CERRADO' })
    expect(await screen.findByText('Este trabajo ya no está abierto.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Nota de cierre')).toBeNull()
  })

  it('la oficina no entra aquí (es del técnico)', async () => {
    montar('INC', conFuncion, { rol: 'oficina' })
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
  })
})
