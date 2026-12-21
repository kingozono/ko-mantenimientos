// Terminar desde el móvil los tipos nuevos (INC, DIA, REM, FAB, ALQ, INT) con datos ficticios. La función de la base (BD-14, #487) se simula.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
// La sonda va por fn_movil_enviar('trabajo_terminar') con el trabajo 0: la cola admite la operación y la función la rechaza por su motivo.
const conFuncion = { data: null, error: { code: 'P0001', message: 'El trabajo 0 no existe' }, status: 400 }
const sinFuncion = { data: null, error: { code: 'P0001', message: 'Operación del móvil desconocida: trabajo_terminar' }, status: 400 }  // BD-14 sin aplicar
const sinPermiso = { data: null, error: { code: '42501', message: 'permission denied for function fn_movil_enviar' }, status: 403 }
const caido = { data: null, error: { code: '', message: 'Service Unavailable' }, status: 503 }
const rara = { data: null, error: { code: 'XX000', message: 'algo inesperado ficticio' }, status: 400 }

type Respuesta = { data: null; error: { message: string; code?: string } | null; status: number }
function montar(tipo: string, probe0: Respuesta, opciones: { estado?: string; rol?: string; envio?: Respuesta; lecturasSinRed?: boolean; almacen?: AlmacenMemoria } = {}) {
  const almacen = opciones.almacen ?? new AlmacenMemoria()
  const estadoProbe = { actual: probe0 }
  const tablas = {
    trabajos: [{ id: 31, tipo, estado: opciones.estado ?? 'ABIERTO', plan_id: null, centro_id: 1 }],
    centros: [{ id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } }],
  } as Record<string, Record<string, unknown>[]>
  const f = clienteFalso({ sesionInicial: true, tablas, ...(opciones.lecturasSinRed ? { errorTabla: 'TypeError: Failed to fetch' } : {}), perfil: { nombre: 'Técnico ficticio', rol: opciones.rol ?? 'tecnico', activo: true },
    rpc: async (fn, args) => (fn === 'fn_movil_enviar' && Number((args as { p_args?: { trabajo_id?: number } })?.p_args?.trabajo_id) === 0 ? estadoProbe.actual : (opciones.envio ?? sinRed)) })
  const { unmount } = render(<MemoryRouter initialEntries={['/trabajos/31/cerrar']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { almacen, f, probe: estadoProbe, unmount }
}
const anotadas = async (a: AlmacenMemoria) => (await a.todas()).map((x) => [x.operacion, x.args])
const boton = () => screen.findByRole('button', { name: 'Terminar trabajo' })

beforeEach(() => { localStorage.clear(); vi.stubEnv('VITE_SUPABASE_URL', 'https://ejemplo.supabase.co') })
afterEach(() => { localStorage.clear(); vi.unstubAllEnvs() })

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

  it('sin cobertura al abrir y sin confirmación previa: no se anota (no se sabe si la base lo admite) y no se dice «no disponible»', async () => {
    montar('INT', sinRed)
    expect(await screen.findByText(/no se puede comprobar si la base admite terminar/)).toBeInTheDocument()
    expect(screen.queryByText(/aún no está disponible en la base de datos/)).toBeNull()
    expect(await boton()).toBeDisabled()
  })

  // P1-1 (R-0xx sobre #508): un error que no es un «no existe» NO confirma nada ni se guarda; antes valía como «disponible» para siempre.
  it.each([['fallo de autorización', sinPermiso], ['HTTP 503', caido], ['respuesta no reconocida', rara]])('%s: indeterminada, no habilita el formulario y no guarda confirmación', async (_n, r) => {
    const { almacen } = montar('INT', r)
    expect(await screen.findByText(/no se puede comprobar si la base admite terminar/)).toBeInTheDocument()
    expect(await boton()).toBeDisabled()
    expect(Object.keys(localStorage).filter((k) => k.startsWith('komto:capacidad'))).toEqual([])
    expect(await anotadas(almacen)).toEqual([])
  })

  // P1-2 del dictamen del 20/12: «Tu perfil no termina trabajos» prueba que la función existe, pero NO que este usuario pueda.
  it('permiso denegado: no habilita el cierre, lo dice y borra la confirmación guardada', async () => {
    localStorage.setItem('komto:capacidad:trabajo-terminar:v2', JSON.stringify({ usuario: 'x', entorno: 'y', confirmada_en: new Date().toISOString() }))
    const { almacen } = montar('INT', { data: null, error: { code: 'P0001', message: 'Tu perfil no termina trabajos' }, status: 400 })
    expect(await screen.findByText('Tu perfil no puede terminar trabajos. No se ha anotado nada.')).toBeInTheDocument()
    expect(await boton()).toBeDisabled()
    expect(Object.keys(localStorage).filter((k) => k.startsWith('komto:capacidad'))).toEqual([])
    expect(await anotadas(almacen)).toEqual([])
  })

  it('P1-2: una confirmación caducada no vale sin cobertura; una reciente del mismo usuario y entorno, sí', async () => {
    const { probe } = montar('INT', conFuncion)
    await waitFor(async () => expect(await boton()).toBeEnabled())
    const clave = Object.keys(localStorage).find((k) => k.startsWith('komto:capacidad'))!
    const guardada = JSON.parse(localStorage.getItem(clave)!)
    probe.actual = sinRed
    // Reciente: sin red se puede usar.
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await waitFor(async () => expect(await boton()).toBeEnabled())
    // Caducada (de hace 8 días): sin red ya no se presenta como comprobada.
    localStorage.setItem(clave, JSON.stringify({ ...guardada, confirmada_en: new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString() }))
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(await screen.findByText(/no se puede comprobar si la base admite terminar/)).toBeInTheDocument()
    expect(await boton()).toBeDisabled()
  })

  it('una respuesta que no es un rechazo (la sonda «tiene éxito») no se toma por confirmación', async () => {
    montar('INT', { data: null, error: null, status: 200 })
    expect(await screen.findByText(/no se puede comprobar si la base admite terminar/)).toBeInTheDocument()
    expect(await boton()).toBeDisabled()
  })

  it('la confirmación guardada es de ese usuario y de ese entorno: otro usuario u otro entorno no la heredan', async () => {
    const { probe } = montar('INT', conFuncion)
    await waitFor(async () => expect(await boton()).toBeEnabled())
    const clave = Object.keys(localStorage).find((k) => k.startsWith('komto:capacidad'))!
    const guardada = JSON.parse(localStorage.getItem(clave)!)
    expect(guardada).toMatchObject({ entorno: expect.any(String), usuario: expect.any(String) })
    // Misma clave pero de otro usuario: sin red no vale.
    localStorage.setItem(clave, JSON.stringify({ ...guardada, usuario: 'otro-usuario-ficticio' }))
    probe.actual = sinRed
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(await screen.findByText(/no se puede comprobar si la base admite terminar/)).toBeInTheDocument()
    expect(await boton()).toBeDisabled()
    // Mismo usuario, otro entorno: tampoco.
    localStorage.setItem(clave, JSON.stringify({ ...guardada, entorno: 'otro-entorno.ficticio' }))
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(await boton()).toBeDisabled()
  })

  it('si la base dice después que NO la tiene, se borra la confirmación guardada', async () => {
    const { probe } = montar('INT', conFuncion)
    await waitFor(async () => expect(await boton()).toBeEnabled())
    expect(Object.keys(localStorage).some((k) => k.startsWith('komto:capacidad'))).toBe(true)
    probe.actual = sinFuncion
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(await screen.findByText(/aún no está disponible en la base de datos/)).toBeInTheDocument()
    expect(Object.keys(localStorage).some((k) => k.startsWith('komto:capacidad'))).toBe(false)
  })

  // P1-2: abrir el cierre sin red, y recargar en modo avión.
  it('sin red desde el principio y sin haber visto nunca el trabajo: lo dice y explica cómo dejarlo listo (no inventa datos)', async () => {
    montar('INT', sinRed, { lecturasSinRed: true })
    expect(await screen.findByText(/Abre el trabajo una vez con cobertura/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Nota de cierre')).toBeNull()
  })

  it('recargar en modo avión: con el trabajo visto antes y la capacidad confirmada, el formulario se abre sin red y se anota (pendiente de enviar)', async () => {
    const almacen = new AlmacenMemoria()
    const primera = montar('INT', conFuncion, { almacen })
    await waitFor(async () => expect(await boton()).toBeEnabled())            // con cobertura: lee el trabajo, guarda la copia y confirma
    expect(Object.keys(localStorage).some((k) => k.startsWith('komto:cierre:'))).toBe(true)
    primera.unmount()
    // «Recarga» en modo avión: ni el trabajo ni la sonda llegan.
    montar('INT', sinRed, { almacen, lecturasSinRed: true })
    expect(await screen.findByText(/Datos del trabajo guardados en este móvil/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /T-00031 · Trabajo interno/ })).toBeInTheDocument()
    expect(screen.getByText('Cliente ficticio 9001 · Centro ficticio 01')).toBeInTheDocument()
    const u = userEvent.setup()
    await waitFor(async () => expect(await boton()).toBeEnabled())
    await u.type(screen.getByLabelText('Nota de cierre'), 'Hecho sin cobertura')
    await u.click(await boton())
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([['trabajo_terminar', { trabajo_id: 31, nota: 'Hecho sin cobertura' }]]))
    expect(await screen.findByText('Pendiente de enviar')).toBeInTheDocument()
  })

  it('con la copia del trabajo pero SIN capacidad confirmada: se ve el trabajo y no se deja anotar', async () => {
    const primera = montar('INT', sinFuncion)                                  // visto con cobertura, pero la base no lo admite
    await screen.findByText(/aún no está disponible en la base de datos/)
    primera.unmount()
    montar('INT', sinRed, { lecturasSinRed: true })
    expect(await screen.findByText(/Datos del trabajo guardados en este móvil/)).toBeInTheDocument()
    expect(await boton()).toBeDisabled()
  })

  it('la copia del trabajo es de este entorno: la guardada con otra base (misma persona, mismo trabajo) no sirve', async () => {
    const primera = montar('INT', conFuncion)
    await waitFor(async () => expect(await boton()).toBeEnabled())
    primera.unmount()
    const k = Object.keys(localStorage).find((x) => x.startsWith('komto:cierre:'))!
    expect(k).toContain('ejemplo.supabase.co')
    localStorage.setItem(k.replace('ejemplo.supabase.co', 'otra-base.ficticia'), localStorage.getItem(k)!)
    localStorage.removeItem(k)                                                     // solo queda la de «otro entorno»
    montar('INT', sinRed, { lecturasSinRed: true })
    expect(await screen.findByText(/Abre el trabajo una vez con cobertura/)).toBeInTheDocument()
  })

  it('la copia del trabajo es de cada usuario y trabajo: la de otro trabajo no sirve', async () => {
    const primera = montar('INT', conFuncion)
    await waitFor(async () => expect(await boton()).toBeEnabled())
    primera.unmount()
    const k = Object.keys(localStorage).find((x) => x.startsWith('komto:cierre:'))!
    localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)!), id: 99 }))   // copia estropeada: otro id
    montar('INT', sinRed, { lecturasSinRed: true })
    expect(await screen.findByText(/Abre el trabajo una vez con cobertura/)).toBeInTheDocument()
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
