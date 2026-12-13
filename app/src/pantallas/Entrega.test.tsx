// Entrega (#31) con datos ficticios: entregar lo terminado, registrar el resultado y ajustar alcance.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { cleanup } from '@testing-library/react'
import { App } from '../App'
import { textoErrorFecha } from './Entrega'
import { hoyEnEspana } from '../lib/salidas'
import { sumarDias } from '../lib/fechas'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasEntrega } from '../pruebas/entregaFicticia'
import { tablasPaneles } from '../pruebas/panelesFicticios'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TECNICO = '00000000-0000-4000-8000-000000000001'
const OTRA = '00000000-0000-4000-8000-000000000002'
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>

function montar(trabajo: number, opciones: { rol?: string; sinRed?: boolean; rpc?: Rpc; tablas?: ReturnType<typeof tablasEntrega>; almacen?: AlmacenMemoria; query?: string } = {}) {
  const almacen = opciones.almacen ?? new AlmacenMemoria()
  const f = clienteFalso({
    sesionInicial: true, tablas: opciones.tablas ?? tablasEntrega(), sinRed: opciones.sinRed,
    perfil: { nombre: 'Técnico ficticio', rol: opciones.rol ?? 'tecnico', activo: true },
    rpc: (opciones.rpc ?? (async () => sinRed)) as never,
  })
  if (opciones.sinRed) localStorage.setItem('ko-mto-perfil', JSON.stringify({ id: TECNICO, nombre: 'Técnico ficticio', rol: 'tecnico' }))
  render(<MemoryRouter initialEntries={[`/trabajos/${trabajo}/entrega${opciones.query ?? ''}`]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { almacen, f }
}
const bloque = (titulo: RegExp) => screen.getByRole('heading', { name: titulo }).closest('.bloque') as HTMLElement
const anotadas = async (almacen: AlmacenMemoria) => (await almacen.todas()).map((a) => [a.operacion, a.args])
const FECHA = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)

afterEach(() => { vi.restoreAllMocks() })

describe('Entrega', () => {
  it.each(['/equipos?situacion=POR_ENTREGAR', '/equipos?vista=tablero'])('oficina entra desde %s y solo registra la entrega', async (ruta) => {
    const terminados = tablasPaneles().v_equipos_situacion.filter((f) => f.situacion === 'TERMINADO' && f.donde_se_hace === 'TALLER')
    const tablas = { ...tablasEntrega(), v_equipos_situacion: terminados.map((f) => ({ ...f, trabajo_id: 71 })) }
    const almacen = new AlmacenMemoria()
    const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true }, tablas,
      rpc: async () => sinRed })
    render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)

    const entrada = await screen.findByRole('link', { name: 'Entregar trabajo 71' })
    expect(entrada).toHaveAttribute('href', '/trabajos/71/entrega')
    await userEvent.click(entrada)
    expect(await screen.findByLabelText('Fecha de entrega')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Resultado del trabajo' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Ajustar|Rectificar/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1, 2] }]]))
  })

  it('#310: entrando desde una parada de la ruta, la entrega dice desde qué visita se hizo (parada_id)', async () => {
    const { almacen } = montar(71, { query: '?parada=78' })
    await screen.findByText(/2 terminados · 0 entregados · 1 por terminar/)
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1, 2], parada_id: 78 }]]))
  })

  it('entrega todo lo terminado con los id de los equipos (nunca sin «filas») y queda pendiente sin cobertura', async () => {
    const { almacen } = montar(71)
    expect(await screen.findByText(/2 terminados · 0 entregados · 1 por terminar/)).toBeInTheDocument()
    const fila3 = within(bloque(/Equipos/)).getByText('Generador ficticio A · nº FIC-0003').closest('li') as HTMLElement
    expect(within(fila3).getByText('En taller')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1, 2] }]]))
    expect(within(bloque(/^Entregar$/)).getByText('Pendiente de enviar')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()                 // ya no se elige otra vez
  })

  it('«Todos los terminados» desmarca y vuelve a marcar todo lo que se entrega', async () => {
    montar(71)
    await screen.findByText(/2 terminados/)
    const todos = screen.getByRole('checkbox', { name: 'Marcar todos los terminados' })
    expect(todos).toBeChecked()
    await userEvent.click(todos)
    expect(screen.getByRole('checkbox', { name: 'Generador ficticio A · nº FIC-0001' })).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Entregar 0 de 2' })).toBeDisabled()
    await userEvent.click(todos)
    expect(screen.getByRole('button', { name: 'Entregar 2 de 2' })).toBeEnabled()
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
    expect(form).toHaveTextContent('Renueva el vencimiento del plan desde el día en que se terminó el último equipo (04/12/2026).')
    await userEvent.type(within(form).getByLabelText('Periodicidad confirmada en meses (opcional)'), '6')
    await userEvent.type(within(form).getByLabelText('Notas (opcional)'), 'Nota ficticia')
    await userEvent.click(within(form).getByRole('button', { name: 'Dar el servicio por realizado' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_registrar_resultado', { trabajo_id: 72, fecha: FECHA, notas: 'Nota ficticia', periodicidad_confirmada: 6 }]]))
  })

  it('#360 (P1-01): en una reparación no se ofrece ni se envía periodicidad', async () => {
    const tablas = tablasEntrega()
    tablas.v_trabajos_progreso = tablas.v_trabajos_progreso.map((p) => p.trabajo_id === 72 ? { ...p, tipo: 'REPARACION' } : p)
    const { almacen } = montar(72, { tablas })
    const form = await screen.findByRole('form', { name: 'Registrar resultado' })
    expect(form).toHaveTextContent('Es una reparación: no cambia el vencimiento del plan.')
    expect(within(form).queryByLabelText('Periodicidad confirmada en meses (opcional)')).toBeNull()
    await userEvent.click(within(form).getByRole('button', { name: 'Dar el servicio por realizado' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_registrar_resultado', { trabajo_id: 72, fecha: FECHA, notas: null }]]))
  })

  it('sin cantidad, hay que decir si está completo', async () => {
    const { almacen } = montar(73)
    const form = await screen.findByRole('form', { name: 'Registrar resultado' })
    expect(within(form).getByRole('button', { name: 'Registrar resultado' })).toBeDisabled()
    expect(form).toHaveTextContent('Indica si está completo.')
    await userEvent.click(within(form).getByRole('radio', { name: 'Sí, completo' }))
    expect(within(form).getByRole('button', { name: 'Dar el servicio por realizado' })).toBeEnabled()
    await userEvent.click(within(form).getByRole('radio', { name: 'No, queda parte' }))
    expect(form).toHaveTextContent('No renueva el vencimiento del plan.')
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar servicio parcial' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_registrar_resultado', { trabajo_id: 73, fecha: FECHA, notas: null, completo: false }]]))
  })

  it('ya entregado y realizado: no ofrece repetir', async () => {
    montar(74)
    expect(await screen.findByText('Lo terminado ya está entregado.')).toBeInTheDocument()
    expect(screen.getByText('Ya está registrado como realizado.')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Registrar resultado' })).toBeNull()
  })

  it('un equipo que se termina entre la anotación y el envío no se entrega', async () => {
    const tablas = tablasEntrega()
    let red = false
    const enviadas: Record<string, unknown>[] = []
    montar(71, { tablas, rpc: async (fn, args) => {
      if (fn !== 'fn_movil_enviar' || !red) return sinRed
      enviadas.push(args)
      // Como fn_trabajo_entregar: las filas indicadas que estén terminadas (sin filas, TODAS las terminadas).
      const a = args.p_args as { filas?: number[] }
      for (const f of tablas.trabajo_equipos) {
        if (f.trabajo_id === 71 && f.situacion === 'TERMINADO' && (a.filas == null || a.filas.includes(f.id as number))) f.situacion = 'ENTREGADO'
      }
      return { data: { estado: 'APLICADA', resultado: 2, conflicto_id: null }, error: null, status: 200 }
    } })
    await userEvent.click(await screen.findByRole('button', { name: 'Entregar 2 de 2' }))
    tablas.trabajo_equipos.find((f) => f.id === 3)!.situacion = 'TERMINADO'     // la oficina lo termina mientras tanto
    red = true
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(enviadas).toHaveLength(1))
    expect((enviadas[0].p_args as { filas: number[] }).filas).toEqual([1, 2])
    expect(tablas.trabajo_equipos.filter((f) => f.trabajo_id === 71).map((f) => [f.id, f.situacion]))
      .toEqual([[1, 'ENTREGADO'], [2, 'ENTREGADO'], [3, 'TERMINADO']])
  })

  it('sin cobertura y sin copia en el móvil: no deja entregar a ciegas, ni registrar el resultado ni ajustar', async () => {
    const { almacen } = montar(71, { sinRed: true })
    expect(await screen.findByText(/Sin conexión no se pueden leer los equipos del trabajo\./)).toBeInTheDocument()
    expect(screen.getByText('Sin los datos del trabajo no se puede elegir qué entregas.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Entregar/ })).toBeNull()
    expect(screen.queryByRole('form', { name: 'Registrar resultado' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ajustar alcance' })).toBeNull()
    expect(await almacen.todas()).toEqual([])
  })

  it('sin cobertura, con la copia de la última lectura: se eligen los equipos y van sus id', async () => {
    montar(71)                                   // con cobertura: se guarda la copia en el móvil
    await screen.findByText(/2 terminados/)
    cleanup()                                    // (sin borrar localStorage)
    const { almacen } = montar(71, { sinRed: true })
    expect(await screen.findByText(/Sin conexión: equipos según la lectura de las/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ajustar alcance' })).toBeNull()      // necesita cobertura
    await userEvent.click(screen.getByRole('checkbox', { name: 'Generador ficticio A · nº FIC-0001' }))
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 1 de 2' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [2] }]]))
  })

  it('sin cobertura, con la copia: una entrega ya confirmada y reflejada en ella no bloquea la siguiente', async () => {
    const almacen = new AlmacenMemoria()
    const ahora = new Date().toISOString()
    await almacen.guardar({ clave: '00000000-0000-4000-8000-0000000000e1', operacion: 'trabajo_entregar',
      args: { trabajo_id: 71, fecha: '2026-11-30', filas: [1] }, hecho_en: ahora, usuario_id: TECNICO,
      descripcion: 'Entrega (1 equipo) · 9001-01-01 · trabajo 71', orden: 1, estado: 'REGISTRADA', intentos: 1, enviada_en: ahora })
    const tablas = tablasEntrega()
    tablas.trabajo_equipos.find((f) => f.id === 1)!.situacion = 'ENTREGADO'        // ya reflejada en los datos
    montar(71, { tablas, almacen })
    expect(await screen.findByRole('button', { name: 'Entregar 1 de 1' })).toBeInTheDocument()
    cleanup()
    montar(71, { sinRed: true, almacen })
    expect(await screen.findByText(/Sin conexión: equipos según la lectura de las/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 1 de 1' }))
    await waitFor(async () => expect((await almacen.todas()).map((a) => [a.estado, a.args])).toEqual([
      ['REGISTRADA', { trabajo_id: 71, fecha: '2026-11-30', filas: [1] }],
      ['PENDIENTE', { trabajo_id: 71, fecha: FECHA, filas: [2] }],
    ]))
  })

  it('sin elegir ningún equipo no se puede entregar', async () => {
    montar(71)
    await screen.findByText(/2 terminados/)
    await userEvent.click(screen.getByRole('checkbox', { name: 'Generador ficticio A · nº FIC-0001' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Generador ficticio A · nº FIC-0002' }))
    expect(screen.getByRole('button', { name: 'Entregar 0 de 2' })).toBeDisabled()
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
    const { almacen, f } = montar(71, { rpc: async (fn, args) => {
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
    // Con el token de la cuenta comprobada fijado, como la cola.
    const i = f.rpc.mock.calls.findIndex(([fn]) => fn === 'fn_trabajo_alcance_ajustar')
    expect(f.cabeceras[i].Authorization).toBe(`Bearer x.${btoa(JSON.stringify({ sub: TECNICO }))}.y`)
  })

  it('ajuste de alcance: si la sesión ya es de otra cuenta, no se llama', async () => {
    const { f } = montar(71, { rpc: async () => ({ data: 4, error: null, status: 200 }) })
    await userEvent.click(await screen.findByRole('button', { name: 'Ajustar alcance' }))
    const form = screen.getByRole('form', { name: 'Ajustar alcance' })
    await userEvent.type(within(form).getByLabelText('Motivo (obligatorio)'), 'Motivo ficticio')
    // Otra pestaña entra con otra cuenta justo antes de enviar: la sesión guardada ya es la otra.
    f.auth.getSession.mockResolvedValueOnce({ data: { session: { user: { id: OTRA },
      access_token: `x.${btoa(JSON.stringify({ sub: OTRA }))}.y` } }, error: null } as never)
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar ajuste' }))
    expect(await within(bloque(/Alcance/)).findByRole('alert')).toHaveTextContent('La sesión de este móvil es de otra cuenta')
    expect(f.rpc.mock.calls.filter(([fn]) => fn === 'fn_trabajo_alcance_ajustar')).toHaveLength(0)
  })

  it('ajuste de alcance: si la cuenta cambia durante la petición, va con el token de la cuenta comprobada', async () => {
    let cambiar: (() => void) | null = null
    const { f } = montar(71, { rpc: async (fn) => {
      if (fn === 'fn_trabajo_alcance_ajustar') cambiar?.()       // la cuenta cambia con la petición en marcha
      return { data: 4, error: null, status: 200 }
    } })
    await userEvent.click(await screen.findByRole('button', { name: 'Ajustar alcance' }))
    const form = screen.getByRole('form', { name: 'Ajustar alcance' })
    await userEvent.type(within(form).getByLabelText('Motivo (obligatorio)'), 'Motivo ficticio')
    cambiar = () => { cambiar = null; f.cambiarCuenta(OTRA) }
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar ajuste' }))
    await waitFor(() => expect(f.rpc.mock.calls.some(([fn]) => fn === 'fn_trabajo_alcance_ajustar')).toBe(true))
    const i = f.rpc.mock.calls.findIndex(([fn]) => fn === 'fn_trabajo_alcance_ajustar')
    expect(f.cabeceras[i].Authorization).toBe(`Bearer x.${btoa(JSON.stringify({ sub: TECNICO }))}.y`)
    expect(f.rpc.mock.calls[i][1]).toMatchObject({ p_autor: TECNICO })
  })

  it('administración también la usa: entrega y registra el resultado igual que el técnico', async () => {
    const { almacen } = montar(71, { rol: 'administracion' })
    expect(await screen.findByText(/2 terminados · 0 entregados · 1 por terminar/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1, 2] }]]))
  })

  it('#247: la oficina registra entregas, pero no el resultado ni el alcance', async () => {
    const { almacen } = montar(71, { rol: 'oficina' })
    await userEvent.click(await screen.findByRole('button', { name: 'Entregar 2 de 2' }))
    await waitFor(async () => expect((await almacen.todas()).map((a) => a.operacion)).toEqual(['trabajo_entregar']))
    expect(screen.queryByRole('heading', { name: 'Resultado del trabajo' })).toBeNull()
    expect(screen.queryByRole('heading', { name: /Alcance/ })).toBeNull()
  })

  it('#247: fecha de entrega anterior a hoy, viaja en la cola; futura o de hace más de 30 días, no', async () => {
    const { almacen } = montar(71)
    const fecha = await screen.findByLabelText('Fecha de entrega')
    const hoy = hoyEnEspana()
    const hace10 = sumarDias(hoy, -10)
    await userEvent.clear(fecha); await userEvent.type(fecha, sumarDias(hoy, 1))
    expect(screen.getByRole('alert')).toHaveTextContent('no puede ser posterior a hoy')
    expect(screen.getByRole('button', { name: 'Entregar 2 de 2' })).toBeDisabled()
    await userEvent.clear(fecha); await userEvent.type(fecha, sumarDias(hoy, -31))
    expect(screen.getByRole('alert')).toHaveTextContent('Solo administración')
    await userEvent.clear(fecha); await userEvent.type(fecha, hace10)
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    await waitFor(async () => expect((await almacen.todas())[0]?.args).toMatchObject({ trabajo_id: 71, fecha: hace10 }))
  })

  it('#247: límites de la fecha (administración sin límite hacia atrás)', () => {
    expect(textoErrorFecha('2026-12-08', '2026-12-07', true)).toMatch(/posterior a hoy/)
    expect(textoErrorFecha('2026-11-07', '2026-12-07', false)).toBeNull()                 // justo 30 días
    expect(textoErrorFecha('2026-11-06', '2026-12-07', false)).toMatch(/Solo administración/)
    expect(textoErrorFecha('2025-01-01', '2026-12-07', true)).toBeNull()
    expect(textoErrorFecha('', '2026-12-07', true)).toMatch(/Pon la fecha/)
  })
})
