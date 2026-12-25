// Entrega (#31) con datos ficticios: entregar lo terminado, registrar el resultado y ajustar alcance.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { cleanup } from '@testing-library/react'
import { App } from '../App'
import { textoErrorFecha } from './Entrega'
import { hoyEnEspana } from '../lib/salidas'
import { sumarDias } from '../lib/fechas'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { tablasEntrega } from '../pruebas/entregaFicticia'
import { guardarRutaConCancelada, retrasarParadas } from '../pruebas/paradaTardia'
import { tablasPaneles } from '../pruebas/panelesFicticios'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TECNICO = '00000000-0000-4000-8000-000000000001'
const OTRA = '00000000-0000-4000-8000-000000000002'
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>

function montar(trabajo: number, opciones: { rol?: string; sinRed?: boolean; rpc?: Rpc; tablas?: Record<string, unknown[]>; almacen?: AlmacenMemoria; query?: string; firma?: boolean } = {}) {
  const almacen = opciones.almacen ?? new AlmacenMemoria()
  const f = clienteFalso({
    sesionInicial: true, tablas: opciones.tablas ?? tablasEntrega(), sinRed: opciones.sinRed, firma: opciones.firma,
    perfil: { nombre: 'Técnico ficticio', rol: opciones.rol ?? 'tecnico', activo: true },
    rpc: (opciones.rpc ?? (async () => sinRed)) as never,
  })
  if (opciones.sinRed) localStorage.setItem('ko-mto-perfil', JSON.stringify({ id: TECNICO, nombre: 'Técnico ficticio', rol: 'tecnico' }))
  render(<MemoryRouter initialEntries={[`/trabajos/${trabajo}/entrega${opciones.query ?? ''}`]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { almacen, f }
}
const bloque = (titulo: RegExp) => screen.getByRole('heading', { name: titulo }).closest('.bloque') as HTMLElement
const anotadas = async (almacen: AlmacenMemoria) => (await ops(almacen)).map((a) => [a.operacion, a.args])
const FECHA = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)

afterEach(() => { vi.restoreAllMocks() })


// #320: entregar pasa por el justificante; aquí, «Sin firma» (la firma se prueba en FirmaCliente y Justificante).
async function entregarSinFirma(boton: string) {
  await userEvent.click(await screen.findByRole('button', { name: boton }))
  await userEvent.click(await screen.findByRole('button', { name: 'Sin firma' }))
  await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }))
}
/** Las anotaciones de la cola sin los justificantes (#320), que se prueban aparte. */
async function ops(al: { todas: () => Promise<import('../lib/cola/tipos').Anotacion[]> }) {
  return (await al.todas()).filter((a) => a.operacion !== 'justificante_registrar')
}

describe('Entrega', () => {
  // F1 (#310, P2 de la autorrevisión de #441): una parada que la oficina canceló no se registra por enlace directo.
  it('?parada= de una parada cancelada por la oficina: aviso, sin poder entregar y nada en la cola', async () => {
    const tablas = { ...tablasEntrega(), paradas: [{ id: 78, cancelada_en: '2026-12-02T08:00:00Z' }] }
    const { almacen } = montar(71, { query: '?parada=78', tablas })
    await screen.findByText(/2 terminados · 0 entregados · 1 por terminar/)
    expect(await screen.findByRole('alert')).toHaveTextContent('La oficina ha cancelado esta parada')
    expect(screen.getByRole('button', { name: 'Entregar 2 de 2' })).toBeDisabled()
    expect(await ops(almacen)).toHaveLength(0)
  })

  it('?parada= de una parada vigente: sin aviso y se puede entregar', async () => {
    const tablas = { ...tablasEntrega(), paradas: [{ id: 78, cancelada_en: null }] }
    montar(71, { query: '?parada=78', tablas })
    await screen.findByText(/2 terminados · 0 entregados · 1 por terminar/)
    expect(screen.getByRole('button', { name: 'Entregar 2 de 2' })).toBeEnabled()
    expect(screen.queryByText(/La oficina ha cancelado esta parada/)).toBeNull()
  })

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
    await entregarSinFirma('Entregar 2 de 2')
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1, 2] }]]))
  })

  it('#310: entrando desde una parada de la ruta, la entrega dice desde qué visita se hizo (parada_id)', async () => {
    const { almacen } = montar(71, { query: '?parada=78' })
    await screen.findByText(/2 terminados · 0 entregados · 1 por terminar/)
    await entregarSinFirma('Entregar 2 de 2')   // con #322 la entrega pasa antes por el justificante
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1, 2], parada_id: 78 }]]))
  })

  it('entrega todo lo terminado con los id de los equipos (nunca sin «filas») y queda pendiente sin cobertura', async () => {
    const { almacen } = montar(71)
    expect(await screen.findByText(/2 terminados · 0 entregados · 1 por terminar/)).toBeInTheDocument()
    const fila3 = within(bloque(/Equipos/)).getByText('Generador ficticio A · nº FIC-0003').closest('li') as HTMLElement
    expect(within(fila3).getByText('En taller')).toBeInTheDocument()
    await entregarSinFirma('Entregar 2 de 2')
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
    await entregarSinFirma('Entregar 1 de 2')
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1] }]]))
  })

  it('#322: si el servidor aún no guarda justificantes, la entrega se anota como siempre, con sus filas', async () => {
    const { almacen, f } = montar(71, { firma: false })
    const boton = await screen.findByRole('button', { name: /^Entregar / })
    await waitFor(() => expect(f.rpc.mock.calls.some(([fn]) => fn === 'fn_capacidad_justificantes')).toBe(true))
    await userEvent.click(boton)
    expect(screen.queryByRole('img', { name: 'Firma del cliente (con el dedo)' })).toBeNull()
    await waitFor(async () => expect((await almacen.todas()).map((a) => a.operacion)).toEqual(['trabajo_entregar']))
    expect((await almacen.todas())[0].args).toMatchObject({ trabajo_id: 71, filas: [1, 2] })
  })

  it('con cantidad, el resultado lo calcula el servidor: no se envía «completo»', async () => {
    const { almacen } = montar(72)
    const form = await screen.findByRole('form', { name: 'Registrar el resultado del servicio' })
    expect(form).toHaveTextContent('Completo: todos los equipos previstos están terminados.')
    expect(form).toHaveTextContent('Renueva el vencimiento del plan desde el día en que se terminó el último equipo (04/12/2026).')
    await userEvent.type(within(form).getByLabelText('Periodicidad confirmada en meses (opcional)'), '6')
    await userEvent.type(within(form).getByLabelText('Notas (opcional)'), 'Nota ficticia')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar mantenimiento realizado' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_registrar_resultado', { trabajo_id: 72, fecha: FECHA, notas: 'Nota ficticia', periodicidad_confirmada: 6 }]]))
  })

  it('#360 (P1-01): en una reparación no se ofrece ni se envía periodicidad', async () => {
    const tablas = tablasEntrega()
    tablas.v_trabajos_progreso = tablas.v_trabajos_progreso.map((p) => p.trabajo_id === 72 ? { ...p, tipo: 'REPARACION' } : p)
    const { almacen } = montar(72, { tablas })
    const form = await screen.findByRole('form', { name: 'Registrar el resultado del servicio' })
    expect(form).toHaveTextContent('Es una reparación: no cambia el vencimiento del plan.')
    expect(within(form).queryByLabelText('Periodicidad confirmada en meses (opcional)')).toBeNull()
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar reparación realizada' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_registrar_resultado', { trabajo_id: 72, fecha: FECHA, notas: null }]]))
  })

  it('un tipo nuevo (FAB, ALQ…) no renueva el vencimiento: ni se ofrece ni se envía periodicidad, y el texto lo dice sin llamarlo reparación', async () => {
    const tablas = tablasEntrega()
    tablas.v_trabajos_progreso = tablas.v_trabajos_progreso.map((p) => p.trabajo_id === 72 ? { ...p, tipo: 'ALQ' } : p)
    const { almacen } = montar(72, { tablas })
    const form = await screen.findByRole('form', { name: 'Registrar el resultado del servicio' })
    expect(form).toHaveTextContent('Es alquiler y cesión: no cambia el vencimiento del plan.')
    expect(form).not.toHaveTextContent('Renueva el vencimiento')
    expect(within(form).queryByLabelText('Periodicidad confirmada en meses (opcional)')).toBeNull()
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar trabajo realizado' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_registrar_resultado', { trabajo_id: 72, fecha: FECHA, notas: null }]]))
  })

  it('sin cantidad, hay que decir si está completo', async () => {
    const { almacen } = montar(73)
    const form = await screen.findByRole('form', { name: 'Registrar el resultado del servicio' })
    expect(within(form).getByRole('button', { name: 'Registrar el resultado del servicio' })).toBeDisabled()
    expect(form).toHaveTextContent('Indica si está completo.')
    await userEvent.click(within(form).getByRole('radio', { name: 'Sí, completo' }))
    expect(within(form).getByRole('button', { name: 'Registrar mantenimiento realizado' })).toBeEnabled()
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
    expect(screen.queryByRole('form', { name: 'Registrar el resultado del servicio' })).toBeNull()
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
    await entregarSinFirma('Entregar 2 de 2')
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
    expect(screen.queryByRole('form', { name: 'Registrar el resultado del servicio' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ajustar alcance' })).toBeNull()
    expect(await ops(almacen)).toEqual([])
  })

  it('sin cobertura, con la copia de la última lectura: se eligen los equipos y van sus id', async () => {
    montar(71)                                   // con cobertura: se guarda la copia en el móvil
    await screen.findByText(/2 terminados/)
    cleanup()                                    // (sin borrar localStorage)
    const { almacen } = montar(71, { sinRed: true })
    expect(await screen.findByText(/Sin conexión: equipos según la lectura de las/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ajustar alcance' })).toBeNull()      // necesita cobertura
    await userEvent.click(screen.getByRole('checkbox', { name: 'Generador ficticio A · nº FIC-0001' }))
    await entregarSinFirma('Entregar 1 de 2')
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
    await entregarSinFirma('Entregar 1 de 1')
    await waitFor(async () => expect((await ops(almacen)).map((a) => [a.estado, a.args])).toEqual([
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
    await entregarSinFirma('Solo entregar 4 de 4')
    red = true
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(await screen.findByText('Lo terminado ya está entregado.')).toBeInTheDocument()
  })

  it('23/12: con la entrega anotada y el resultado sin registrar, lo dice encima del botón del resultado', async () => {
    montar(72, { rpc: async () => sinRed })
    const form = await screen.findByRole('form', { name: 'Registrar el resultado del servicio' })
    expect(within(form).queryByTestId('entrega-anotada')).toBeNull()
    await entregarSinFirma('Solo entregar 4 de 4')
    expect(await within(form).findByTestId('entrega-anotada')).toHaveTextContent('La entrega ya está anotada. Falta registrar el resultado del servicio.')
    expect(within(form).getByRole('button', { name: 'Registrar mantenimiento realizado' })).toBeEnabled()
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
    expect(await ops(almacen)).toEqual([])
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
    await entregarSinFirma('Entregar 2 de 2')
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1, 2] }]]))
  })

  it('#247: la oficina registra entregas, pero no el resultado ni el alcance', async () => {
    const { almacen } = montar(71, { rol: 'oficina' })
    await entregarSinFirma('Entregar 2 de 2')
    await waitFor(async () => expect((await ops(almacen)).map((a) => a.operacion)).toEqual(['trabajo_entregar']))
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
    await entregarSinFirma('Entregar 2 de 2')
    await waitFor(async () => expect((await ops(almacen))[0]?.args).toMatchObject({ trabajo_id: 71, fecha: hace10 }))
  })

  it('#247: límites de la fecha (administración sin límite hacia atrás)', () => {
    expect(textoErrorFecha('2026-12-08', '2026-12-07', true)).toMatch(/posterior a hoy/)
    expect(textoErrorFecha('2026-11-07', '2026-12-07', false)).toBeNull()                 // justo 30 días
    expect(textoErrorFecha('2026-11-06', '2026-12-07', false)).toMatch(/Solo administración/)
    expect(textoErrorFecha('2025-01-01', '2026-12-07', true)).toBeNull()
    expect(textoErrorFecha('', '2026-12-07', true)).toMatch(/Pon la fecha/)
  })
})

describe('#320 · justificante de la entrega', () => {
  const ctx = { setTransform: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), save: vi.fn(), restore: vi.fn() }
  const firmar = () => {
    const c = screen.getByRole('img', { name: 'Firma del cliente (con el dedo)' })
    fireEvent.pointerDown(c, { clientX: 5, clientY: 5, pointerId: 1 })
    fireEvent.pointerMove(c, { clientX: 30, clientY: 20, pointerId: 1 })
    fireEvent.pointerUp(c, { pointerId: 1 })
  }
  const conCanvas = () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob(['png ficticio'], { type: 'image/png' })) })
  }

  it('entrega parcial firmada (sin cobertura): su propio justificante, con solo sus equipos y la firma en el móvil', async () => {
    conCanvas()
    const { almacen } = montar(71)
    await screen.findByText(/2 terminados/)
    await userEvent.click(screen.getByRole('checkbox', { name: 'Generador ficticio A · nº FIC-0002' }))
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 1 de 2' }))
    const panel = screen.getByRole('group', { name: 'Justificante de entrega' })
    expect(within(panel).getByRole('list', { name: 'Equipos del justificante' })).toHaveTextContent('Generador ficticio A · nº FIC-0001')
    expect(within(panel).getByRole('list', { name: 'Equipos del justificante' })).not.toHaveTextContent('FIC-0002')
    firmar()
    await userEvent.click(within(panel).getByRole('button', { name: 'Confirmar entrega' }))
    await waitFor(async () => expect(await almacen.todas()).toHaveLength(2))
    const [e, j] = await almacen.todas()
    expect(e).toMatchObject({ operacion: 'trabajo_entregar', args: { trabajo_id: 71, filas: [1] } })
    expect(j).toMatchObject({ operacion: 'justificante_registrar', estado: 'PENDIENTE',
      args: { operacion: e.clave, trabajo_id: 71, tipo: 'ENTREGA', filas: [1], cantidad: 1, firmado: true, motivo: null, depende: { $resultado: e.clave },
        vistos: [{ texto: 'Generador ficticio A · nº FIC-0001', cantidad: 1, equipo_id: 901 }] } })
    expect(await almacen.leerFoto(j.clave)).toMatchObject({ tipo: 'image/png' })
    const lista = await screen.findByRole('list', { name: 'Justificantes en este móvil' })
    expect(lista).toHaveTextContent('Entrega · firmado')
    expect(lista).toHaveTextContent('Pendiente de enviar')
  })

  it('P1 de R13 sobre 38136e1: una recogida de mantenimiento firmada con el texto general muestra solo el traslado', async () => {
    const tablas = { ...tablasEntrega(), justificantes: [
      { id: 8, trabajo_id: 71, tipo: 'RECOGIDA', fecha: '2026-12-13', firmado: true, ruta_storage: '71/00000000-0000-4000-8000-0000000000b8.png',
        motivo_sin_firma: null, cantidad_firmada: 1, operacion_clave: 'a8', acredita: ['TRASLADO'], detalle_equipos: 'OPERACION',
        equipos_vistos: [{ texto: 'Generador ficticio A · nº FIC-0001', cantidad: 1, equipo_id: 11 }],
        equipos: [{ id: 1, equipo_id: 11, modelo: 'Generador ficticio A', numero_serie: 'FIC-0001', cantidad: 1 }] },
    ] } as unknown as ReturnType<typeof tablasEntrega>
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:ficticio'), revokeObjectURL: vi.fn() })
    montar(71, { tablas })
    const lista = await screen.findByRole('list', { name: 'Justificantes registrados' })
    expect(lista).toHaveTextContent('Acredita: traslado de los equipos')
    expect(lista).not.toHaveTextContent('encargo')
  })

  it('consulta: fecha, firma o motivo y los equipos registrados; avisa si no coinciden; la firma se ve sin enlace público', async () => {
    const tablas = { ...tablasEntrega(), justificantes: [
      { id: 1, trabajo_id: 71, tipo: 'ENTREGA', fecha: '2026-12-10', firmado: true, ruta_storage: '71/00000000-0000-4000-8000-0000000000b1.png',
        motivo_sin_firma: null, cantidad_firmada: 1, operacion_clave: 'a1', acredita: ['DEVOLUCION'],
        equipos_vistos: [{ texto: 'Generador ficticio A · nº FIC-0002', cantidad: 1, equipo_id: 12 }],
        equipos: [{ id: 1, equipo_id: 11, modelo: 'Generador ficticio A', numero_serie: 'FIC-0001', cantidad: 1, entrega: 'EQUIVALENTE', recogido_equipo_id: 12 }] },
      { id: 2, trabajo_id: 71, tipo: 'RECOGIDA', fecha: '2026-12-01', firmado: false, ruta_storage: null,
        motivo_sin_firma: 'El cliente no está', cantidad_firmada: 3, operacion_clave: 'a2', acredita: ['TRASLADO', 'ENCARGO'],
        equipos_vistos: [{ texto: 'Generador ficticio A · nº FIC-0001', cantidad: 1, equipo_id: 11 }, { texto: 'Sin identificar', cantidad: 2 }],
        equipos: [{ id: 1, equipo_id: 11, modelo: 'Generador ficticio A', numero_serie: 'FIC-0001', cantidad: 1 },
                  { id: 2, equipo_id: 12, modelo: 'Generador ficticio A', numero_serie: 'FIC-0002', cantidad: 1 }] },
      // Recogida antigua sin detalle: no se listan los equipos del plan.
      { id: 7, trabajo_id: 71, tipo: 'RECOGIDA', fecha: '2026-11-30', firmado: false, ruta_storage: null,
        motivo_sin_firma: 'El cliente no está', cantidad_firmada: 2, operacion_clave: 'a7', acredita: [], detalle_equipos: 'SIN_DETALLE',
        equipos: [], equipos_movidos: null },
      { id: 3, trabajo_id: 99, tipo: 'ENTREGA', fecha: '2026-12-10', firmado: false, ruta_storage: null, motivo_sin_firma: 'Otro trabajo',
        cantidad_firmada: 1, operacion_clave: 'a3', equipos: [] },
      // #322 (dictamen R13 sobre f517ffe): recogida con lo que movió de verdad (su evento): se compara con eso.
      { id: 4, trabajo_id: 71, tipo: 'RECOGIDA', fecha: '2026-12-11', firmado: false, ruta_storage: null,
        motivo_sin_firma: 'El cliente no está', cantidad_firmada: 3, operacion_clave: 'a4',
        equipos_vistos: [{ texto: 'Sin identificar', cantidad: 3 }],
        equipos: [{ id: 3, equipo_id: null, modelo: null, numero_serie: null, cantidad: 3 }],
        equipos_movidos: [{ fila: 3, equipo_id: null, cantidad: 2 }] },
      // P1 de R13 sobre ab71893: identificación propia aún sin sincronizar en la copia de filas, pero recogida de verdad.
      { id: 5, trabajo_id: 71, tipo: 'RECOGIDA', fecha: '2026-12-12', firmado: false, ruta_storage: null,
        motivo_sin_firma: 'El cliente no está', cantidad_firmada: 1, operacion_clave: 'a5',
        equipos_vistos: [{ texto: 'Generador ficticio A · nº FIC-0003', cantidad: 1, equipo_id: 13 }],
        equipos: [{ id: 4, equipo_id: null, modelo: null, numero_serie: null, cantidad: 1 }],
        equipos_movidos: [{ fila: 4, equipo_id: 13, cantidad: 1 }] },
      // ...y una sustitución real a igual cantidad: el cliente vio el 13 y la recogida movió el 14.
      { id: 6, trabajo_id: 71, tipo: 'RECOGIDA', fecha: '2026-12-13', firmado: false, ruta_storage: null,
        motivo_sin_firma: 'El cliente no está', cantidad_firmada: 1, operacion_clave: 'a6',
        equipos_vistos: [{ texto: 'Generador ficticio A · nº FIC-0003', cantidad: 1, equipo_id: 13 }],
        equipos: [{ id: 5, equipo_id: null, modelo: null, numero_serie: null, cantidad: 1 }],
        equipos_movidos: [{ fila: 5, equipo_id: 14, cantidad: 1 }] },
    ] } as unknown as ReturnType<typeof tablasEntrega>
    const crear = vi.fn(() => 'blob:ficticio')
    Object.assign(URL, { createObjectURL: crear, revokeObjectURL: vi.fn() })
    const { f } = montar(71, { tablas })
    const lista = await screen.findByRole('list', { name: 'Justificantes registrados' })
    const [entrega, recogida, recogidaMovida, identificadaSinSincronizar, sustituida] = within(lista).getAllByRole('listitem')
    expect(identificadaSinSincronizar).not.toHaveTextContent('no son los mismos')
    expect(sustituida).toHaveTextContent('los equipos identificados del registro no son los mismos que vio el cliente al firmar')
    // Lo que movió la recogida manda sobre el registro actual; solo informa (no bloquea nada).
    expect(recogidaMovida).toHaveTextContent('El cliente vio 3 equipos; la recogida movió 2.')
    expect(entrega).toHaveTextContent('Entrega del 10/12/2026 · firmado por el cliente')
    // #322 (turno de Dot, 14/12): qué acredita cada firma y la unidad real entregada.
    expect(entrega).toHaveTextContent('Acredita: devolución')
    expect(entrega).toHaveTextContent('Generador ficticio A · nº FIC-0001 (equivalente revisado)')
    expect(recogida).toHaveTextContent('Acredita: traslado de los equipos y encargo de renovación (texto aceptado)')
    expect(recogidaMovida).not.toHaveTextContent('Acredita')
    // #322 (Dot, 14/12): sin firma deja constancia y motivo, sin acreditar; lo movido se ve aparte del registro.
    expect(recogidaMovida).toHaveTextContent('Sin firma: deja constancia del movimiento y del motivo; no acredita autorización ni encargo.')
    expect(recogidaMovida).toHaveTextContent('Movido en esta recogida: 2 unidades')
    expect(entrega).not.toHaveTextContent('Sin firma: deja constancia')
    expect(entrega).toHaveTextContent('Generador ficticio A · nº FIC-0001')
    expect(recogida).toHaveTextContent('Recogida del 01/12/2026 · sin firma: El cliente no está')
    expect(recogida).toHaveTextContent('El cliente vio 3 equipos; constan 2 en el registro.')
    // Revisión de 7efbf50: lo que vio el cliente al firmar, tal cual, aparte del registro actual.
    expect(recogida).toHaveTextContent('Lo que vio el cliente: Generador ficticio A · nº FIC-0001; Sin identificar × 2')
    expect(recogida).toHaveTextContent('En el registro: Generador ficticio A · nº FIC-0001')
    // Identidad: en la entrega el cliente vio otro equipo (12) que el del registro (11), con la misma cantidad
    expect(entrega).toHaveTextContent('los equipos identificados del registro no son los mismos que vio el cliente al firmar')
    expect(recogida).not.toHaveTextContent('no son los mismos')
    expect(lista).not.toHaveTextContent('Otro trabajo')
    const antigua = within(lista).getAllByRole('listitem').find((li) => li.textContent?.includes('30/11/2026')) as HTMLElement
    expect(antigua).toHaveTextContent('Recogida anterior sin detalle: no consta qué equipos movió')
    expect(antigua).not.toHaveTextContent('El cliente vio 2 equipos')
    expect(within(recogida).queryByRole('button', { name: 'Ver firma' })).toBeNull()
    f.deposito.set('71/00000000-0000-4000-8000-0000000000b1.png', new Blob(['png'], { type: 'image/png' }))
    await userEvent.click(within(entrega).getByRole('button', { name: 'Ver firma' }))
    expect(await within(entrega).findByRole('img', { name: 'Firma del cliente · entrega del 10/12/2026' })).toHaveAttribute('src', 'blob:ficticio')
    expect(f.cliente.storage.from('firmas').createSignedUrl).not.toHaveBeenCalled()
  })

  it('sin justificantes lo dice; un fallo al leer se distingue y se puede reintentar', async () => {
    montar(71)
    expect(await screen.findByText('Todavía no hay justificantes de este trabajo.')).toBeInTheDocument()
    cleanup()
    const almacen = new AlmacenMemoria()
    const f = clienteFalso({ sesionInicial: true, tablas: tablasEntrega(), perfil: { nombre: 'Oficina ficticia', rol: 'oficina', activo: true }, rpc: (async () => sinRed) as never })
    const desde = f.cliente.from.bind(f.cliente)
    ;(f.cliente as unknown as { from: (t: string) => unknown }).from = (t: string) =>
      t === 'justificantes' ? consultaFalsa([], 'Fallo ficticio de lectura') : desde(t)
    render(<MemoryRouter initialEntries={['/trabajos/71/entrega']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    expect(await screen.findByText(/No se han podido leer los justificantes/)).toBeInTheDocument()
    expect(screen.queryByText('Todavía no hay justificantes de este trabajo.')).toBeNull()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })
})

// #322: falla SOLO el guardado local del justificante después de anotar la entrega (p. ej. sin espacio en el móvil).
describe('#322 · recuperar el justificante de una entrega ya anotada', () => {
  const ctx = { setTransform: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), save: vi.fn(), restore: vi.fn() }
  class AlmacenSinEspacio extends AlmacenMemoria {
    fallos = 1
    async guardarFoto(clave: string, foto: Parameters<AlmacenMemoria['guardarFoto']>[1]) {
      if (this.fallos-- > 0) throw new Error('Sin espacio ficticio')
      return super.guardarFoto(clave, foto)
    }
  }
  const firmar = () => {
    const c = screen.getByRole('img', { name: 'Firma del cliente (con el dedo)' })
    fireEvent.pointerDown(c, { clientX: 5, clientY: 5, pointerId: 1 })
    fireEvent.pointerMove(c, { clientX: 30, clientY: 20, pointerId: 1 })
    fireEvent.pointerUp(c, { pointerId: 1 })
  }
  const conCanvas = () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob(['png ficticio'], { type: 'image/png' })) })
  }

  it('la entrega queda una vez; se vuelve a firmar y se anota solo el justificante, enlazado a esa entrega', async () => {
    conCanvas()
    const almacen = new AlmacenSinEspacio()
    montar(71, { almacen })
    await screen.findByText(/2 terminados/)
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    firmar()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }))
    expect(await screen.findByText(/La entrega ha quedado anotada, pero no se ha podido guardar el justificante/)).toBeInTheDocument()
    expect((await almacen.todas()).map((a) => a.operacion)).toEqual(['trabajo_entregar'])
    const falta = screen.getByRole('heading', { name: 'Falta el justificante' }).closest('section') as HTMLElement
    expect(within(falta).getByText(/La entrega de 2 equipos está anotada, pero sin justificante/)).toBeInTheDocument()
    await userEvent.click(within(falta).getByRole('button', { name: 'Firmar el justificante' }))
    expect(within(falta).getByRole('list', { name: 'Equipos del justificante' })).toHaveTextContent('FIC-0001')
    firmar()
    await userEvent.click(within(falta).getByRole('button', { name: 'Guardar justificante' }))
    await waitFor(async () => expect(await almacen.todas()).toHaveLength(2))
    const [e, j] = await almacen.todas()
    expect(e.operacion).toBe('trabajo_entregar')
    expect(j).toMatchObject({ operacion: 'justificante_registrar',
      args: { operacion: e.clave, tipo: 'ENTREGA', filas: [1, 2], cantidad: 2, firmado: true, depende: { $resultado: e.clave } } })
    expect(await almacen.leerFoto(j.clave)).toMatchObject({ tipo: 'image/png' })
    expect(await screen.findByText(/Justificante firmado anotado/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Firmar el justificante' })).toBeNull()
  })

  it('sigue ofreciéndose al volver a la pantalla, y se puede resolver con «Sin firma» y motivo', async () => {
    conCanvas()
    const almacen = new AlmacenSinEspacio()
    montar(71, { almacen })
    await screen.findByText(/2 terminados/)
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    firmar()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }))
    await screen.findByText(/no se ha podido guardar el justificante/)
    cleanup()
    montar(71, { almacen })
    await userEvent.click(await screen.findByRole('button', { name: 'Firmar el justificante' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'No quiere firmar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar justificante' }))
    await waitFor(async () => expect(await almacen.todas()).toHaveLength(2))
    const [e, j] = await almacen.todas()
    expect(j.args).toMatchObject({ operacion: e.clave, firmado: false, motivo: 'No quiere firmar' })
    expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_entregar')).toHaveLength(1)
  })

  it('sin cobertura NO es este caso: entrega y justificante quedan en la cola y no se pide volver a firmar', async () => {
    conCanvas()
    const almacen = new AlmacenMemoria()
    montar(71, { almacen })
    await screen.findByText(/2 terminados/)
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    firmar()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }))
    await waitFor(async () => expect((await almacen.todas()).map((a) => a.operacion)).toEqual(['trabajo_entregar', 'justificante_registrar']))
    expect(screen.queryByRole('heading', { name: 'Falta el justificante' })).toBeNull()
  })
})

// #322 (revisión de 5bfaf38): mientras el cliente firma, la selección de equipos queda fija.
describe('#322 · selección fija mientras se firma', () => {
  const ctx = { setTransform: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), save: vi.fn(), restore: vi.fn() }
  it('no se pueden marcar o desmarcar equipos ni cambiar la fecha; el justificante lleva exactamente lo enseñado', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob(['png ficticio'], { type: 'image/png' })) })
    const { almacen } = montar(71)
    await screen.findByText(/2 terminados/)
    await userEvent.click(screen.getByRole('checkbox', { name: 'Generador ficticio A · nº FIC-0002' }))
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 1 de 2' }))
    // Ya no hay casillas: la selección enseñada al cliente no se puede tocar
    expect(screen.queryByRole('checkbox', { name: /FIC-000/ })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: 'Marcar todos los terminados' })).toBeNull()
    expect(screen.getByLabelText('Fecha de entrega')).toBeDisabled()
    expect(screen.getByText(/la selección de equipos queda fija/)).toBeInTheDocument()
    const panel = screen.getByRole('group', { name: 'Justificante de entrega' })
    expect(within(panel).getByRole('list', { name: 'Equipos del justificante' })).toHaveTextContent('FIC-0001')
    expect(within(panel).getByRole('list', { name: 'Equipos del justificante' })).not.toHaveTextContent('FIC-0002')
    const c = screen.getByRole('img', { name: 'Firma del cliente (con el dedo)' })
    fireEvent.pointerDown(c, { clientX: 5, clientY: 5, pointerId: 1 })
    fireEvent.pointerUp(c, { pointerId: 1 })
    await userEvent.click(within(panel).getByRole('button', { name: 'Confirmar entrega' }))
    await waitFor(async () => expect(await almacen.todas()).toHaveLength(2))
    const [e, j] = await almacen.todas()
    expect(e.args.filas).toEqual([1])
    expect(j.args).toMatchObject({ filas: [1], cantidad: 1 })
    // Al cancelar se vuelve a poder elegir
  })

  it('«Cancelar» devuelve las casillas para cambiar la selección', async () => {
    montar(71)
    await screen.findByText(/2 terminados/)
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    expect(screen.queryByRole('checkbox', { name: /FIC-0001/ })).toBeNull()
    await userEvent.click(within(screen.getByRole('group', { name: 'Justificante de entrega' })).getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByRole('checkbox', { name: 'Generador ficticio A · nº FIC-0001' })).toBeEnabled()
  })
})

// F1 (P2-3 de #450): el bloqueo de una parada cancelada por la oficina, con las dos fuentes por separado.
describe('Entrega · parada cancelada por la oficina (F1c)', () => {
  const ctx = { setTransform: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), save: vi.fn(), restore: vi.fn() }
  const firmar = () => {
    const c = screen.getByRole('img', { name: 'Firma del cliente (con el dedo)' })
    fireEvent.pointerDown(c, { clientX: 5, clientY: 5, pointerId: 1 })
    fireEvent.pointerMove(c, { clientX: 30, clientY: 20, pointerId: 1 })
    fireEvent.pointerUp(c, { pointerId: 1 })
  }
  function montarTardia(trabajo: number, parada: number, almacen: AlmacenMemoria) {
    const f = clienteFalso({ sesionInicial: true, tablas: tablasEntrega(), perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }, rpc: (async () => sinRed) as never })
    const soltar = retrasarParadas(f.cliente, parada)
    render(<MemoryRouter initialEntries={[`/trabajos/${trabajo}/entrega?parada=${parada}`]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    return soltar
  }
  afterEach(() => { localStorage.clear() })

  it('solo con la copia de la ruta guardada en el móvil: aviso y «Entregar» desactivado', async () => {
    guardarRutaConCancelada(TECNICO, hoyEnEspana(), { id: 78, accion: 'ENTREGA', trabajo_id: 71, cancelada_en: '2026-12-15T08:00:00Z' })
    const { almacen } = montar(71, { query: '?parada=78' })      // tablasEntrega no tiene `paradas`
    await screen.findByText(/2 terminados · 0 entregados · 1 por terminar/)
    expect(screen.getByRole('alert')).toHaveTextContent('La oficina ha cancelado esta parada')
    expect(screen.getByRole('alert')).toHaveTextContent('Desde aquí no se pueden registrar ni la entrega ni su resultado.')     // F1d (3)
    expect(screen.getByRole('button', { name: 'Entregar 2 de 2' })).toBeDisabled()
    expect(await ops(almacen)).toHaveLength(0)
  })

  it('con la firma abierta, si llega que la parada está cancelada: «Confirmar entrega» se desactiva y no anota nada', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob(['png ficticio'], { type: 'image/png' })) })
    const almacen = new AlmacenMemoria()
    const soltar = montarTardia(71, 78, almacen)
    await userEvent.click(await screen.findByRole('button', { name: 'Entregar 2 de 2' }))
    firmar()
    expect(screen.getByRole('button', { name: 'Confirmar entrega' })).toBeEnabled()
    await soltar('2026-12-15T08:00:00Z')
    expect(await screen.findByRole('alert')).toHaveTextContent('La oficina ha cancelado esta parada')
    expect(screen.getByRole('button', { name: 'Confirmar entrega' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }))
    expect(await almacen.todas()).toEqual([])
  })

  // Decisión pendiente (Administración / Coordinador): ¿debe bloquearse también «Registrar el resultado del servicio» desde una parada cancelada?
  // Hoy SÍ se bloquea (igual que entregar); esta prueba fija ese comportamiento para que un cambio sea consciente.
  it('«Registrar el resultado del servicio» desde una parada cancelada también queda desactivado (decisión pendiente)', async () => {
    const almacen = new AlmacenMemoria()
    const soltar = montarTardia(72, 79, almacen)
    const form = await screen.findByRole('form', { name: 'Registrar el resultado del servicio' })
    expect(within(form).getByRole('button', { name: 'Registrar mantenimiento realizado' })).toBeEnabled()
    await soltar('2026-12-15T08:00:00Z')
    await waitFor(() => expect(within(form).getByRole('button', { name: 'Registrar mantenimiento realizado' })).toBeDisabled())
    expect(await almacen.todas()).toEqual([])
  })
})

describe('Entrega · aspecto (repaso del móvil, 21/12/2026)', () => {
  afterEach(() => { cleanup() })
  it('cabecera «T-xxxxx · Tipo» con cliente, centro y plan; una sola acción destacada: «Entregar», y el resultado en segundo plano', async () => {
    montar(71)
    expect(await screen.findByRole('heading', { level: 1, name: /^T-00071/ })).toBeInTheDocument()
    expect(screen.getByText('Cliente ficticio 9001 · Centro ficticio 01')).toBeInTheDocument()
    expect(screen.getByText('9001-01-01')).toBeInTheDocument()
    const entregar = await screen.findByRole('button', { name: /^Entregar 2 de 2$/ })
    expect(entregar).not.toHaveClass('secundario')
    const resultado = within(bloque(/Resultado del trabajo/)).getByRole('button', { name: /servicio/i })
    expect(resultado).toHaveClass('secundario')
  })
})

// P1 residual del dictamen sobre c7f7b3f (#554): en un trabajo del CENTRO solo se entrega lo que sigue bajo custodia del taller
// (recibido_en). Lo mantenido en el cliente también queda TERMINADO, pero no se ofrece ni se anota. Solo datos ficticios.
describe('Entrega · trabajo del centro: solo lo que está en el taller', () => {
  const RECIBIDO = '2026-12-20T09:00:00Z'
  const fila = (id: number, equipo: number, serie: string, recibido_en: string | null) => ({
    id, trabajo_id: 75, equipo_id: equipo, cantidad: 1, situacion: 'TERMINADO', anulado: false, recibido_en,
    equipos: { modelo: 'Generador ficticio E', numero_serie: serie } })
  const tablasCentro = (recibidoTaller: string | null = RECIBIDO) => {
    const base = tablasEntrega()
    return {
      ...base,
      v_trabajos_progreso: [...base.v_trabajos_progreso, {
        trabajo_id: 75, plan_id: '9001-05-01', estado: 'ABIERTO', nivel_detalle: 'IDENTIFICADOS', alcance_vigente: 3,
        identificados: 3, sin_identificar: 0, terminados: 3, entregados: 0, pendientes_entrega: 3, pendientes: 0, completo: true,
        fecha_ultimo_terminado: '2026-12-04' }],
      trabajo_equipos: [...base.trabajo_equipos,
        fila(21, 921, 'FIC-0021', null),            // mantenido en el cliente
        fila(22, 922, 'FIC-0022', null),            // mantenido en el cliente
        fila(23, 923, 'FIC-0023', recibidoTaller)], // recibido y terminado en el taller
      trabajos: [{ id: 75, donde_se_hace: 'CENTRO' }],
      planes: [...base.planes, { id: '9001-05-01', centros: { nombre: 'Centro ficticio 05', clientes: { nombre: 'Cliente ficticio 9001' } } }],
    }
  }
  const filaDe = (serie: string) => within(bloque(/Equipos/)).getByText(`Generador ficticio E · nº ${serie}`).closest('li') as HTMLElement

  it('2 mantenidos en el cliente y 1 terminado en el taller: solo se ofrece y se entrega el del taller, también en el justificante', async () => {
    const { almacen } = montar(75, { tablas: tablasCentro() })
    await screen.findByText(/3 terminados · 0 entregados/)
    expect(screen.getByRole('checkbox', { name: 'Generador ficticio E · nº FIC-0023' })).toBeChecked()
    expect(screen.queryByRole('checkbox', { name: 'Generador ficticio E · nº FIC-0021' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: 'Generador ficticio E · nº FIC-0022' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: 'Marcar todos los terminados' })).toBeNull()   // solo hay uno que entregar
    expect(within(filaDe('FIC-0021')).getByText('Mantenido en el centro')).toBeInTheDocument()
    expect(within(filaDe('FIC-0022')).getByText('Mantenido en el centro')).toBeInTheDocument()
    expect(within(filaDe('FIC-0023')).getByText('Terminado')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Solo entregar 1 de 1' }))
    const panel = screen.getByRole('group', { name: 'Justificante de entrega' })
    const lista = within(panel).getByRole('list', { name: 'Equipos del justificante' })
    expect(lista).toHaveTextContent('FIC-0023')
    expect(lista).not.toHaveTextContent('FIC-0021')
    expect(lista).not.toHaveTextContent('FIC-0022')
    await userEvent.click(within(panel).getByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }))
    await waitFor(async () => expect(await almacen.todas()).toHaveLength(2))
    const [e, j] = await almacen.todas()
    expect(e).toMatchObject({ operacion: 'trabajo_entregar', args: { trabajo_id: 75, filas: [23] } })
    expect(j).toMatchObject({ operacion: 'justificante_registrar', args: { trabajo_id: 75, tipo: 'ENTREGA', filas: [23], cantidad: 1,
      vistos: [{ texto: 'Generador ficticio E · nº FIC-0023', cantidad: 1, equipo_id: 923 }] } })
  })

  it('sin nada en el taller, no se ofrece entregar: lo terminado se mantuvo en el centro', async () => {
    const { almacen } = montar(75, { tablas: tablasCentro(null) })
    await screen.findByText(/3 terminados · 0 entregados/)
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Entregar / })).toBeNull()
    expect(within(bloque(/^Entregar$/)).getByText('Lo terminado se ha mantenido en el centro: no hay equipos que entregar.')).toBeInTheDocument()
    expect(await ops(almacen)).toHaveLength(0)
  })

  it('sin cobertura, con la copia de la última lectura: sigue ofreciendo solo el del taller', async () => {
    montar(75, { tablas: tablasCentro() })
    await screen.findByText(/3 terminados/)
    cleanup()
    const { almacen } = montar(75, { sinRed: true })
    expect(await screen.findByText(/Sin conexión: equipos según la lectura de las/)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Generador ficticio E · nº FIC-0021' })).toBeNull()
    await entregarSinFirma('Solo entregar 1 de 1')
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 75, fecha: FECHA, filas: [23] }]]))
  })

  it('base sin la columna recibido_en (migración sin aplicar): como antes, se ofrecen los terminados', async () => {
    const almacen = new AlmacenMemoria()
    const f = clienteFalso({ sesionInicial: true, tablas: tablasCentro(), sinColumna: { tabla: 'trabajo_equipos', columna: 'recibido_en' },
      perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }, rpc: (async () => sinRed) as never })
    render(<MemoryRouter initialEntries={['/trabajos/75/entrega']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    await screen.findByText(/3 terminados/)
    expect(screen.getByRole('button', { name: 'Solo entregar 3 de 3' })).toBeEnabled()
    expect(screen.queryByText('Mantenido en el centro')).toBeNull()
  })

  it('un trabajo del TALLER se comporta como hasta ahora', async () => {
    const t = tablasCentro()
    montar(75, { tablas: { ...t, trabajos: [{ id: 75, donde_se_hace: 'TALLER' }] } })
    await screen.findByText(/3 terminados/)
    expect(screen.getByRole('button', { name: 'Solo entregar 3 de 3' })).toBeEnabled()
    expect(screen.queryByText('Mantenido en el centro')).toBeNull()
  })
})

// 21/12: al entregar, con el equipo delante, la foto de dónde queda instalado y en qué estado.
describe('Entrega · foto del equipo (entorno y estado)', () => {
  const FOTO = 'Foto del equipo (entorno y estado)'
  it('en los identificados que se entregan; no en los que siguen en el taller ni en los bloques sin identificar', async () => {
    const { almacen } = montar(71)
    const fila = (nombre: RegExp) => screen.getByText(nombre).closest('li') as HTMLElement
    await screen.findByText(/FIC-0001/)
    expect(within(fila(/FIC-0001/)).getByLabelText(FOTO)).toBeInTheDocument()
    expect(within(fila(/FIC-0001/)).getByText('Para ver dónde está instalado y en qué estado está.')).toBeInTheDocument()
    expect(within(fila(/FIC-0003/)).queryByLabelText(FOTO)).toBeNull()        // aún en el taller
    const archivo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'equipo.jpg', { type: 'image/jpeg' })
    await userEvent.upload(within(fila(/FIC-0002/)).getByLabelText(FOTO), archivo)
    await userEvent.click(within(fila(/FIC-0002/)).getByRole('button', { name: 'Usar foto' }))
    await waitFor(async () => expect((await almacen.todas()).filter((a) => a.operacion === 'foto_registrar').map((a) => a.args))
      .toEqual([expect.objectContaining({ tabla: 'trabajo_equipos', registro_id: 2 })]))
    cleanup()
    montar(72)
    await screen.findAllByText(/sin identificar/)
    expect(screen.queryByLabelText(FOTO)).toBeNull()
  })
})


// 25/12/2026 (administración: «algún botón que haga 2 pasos para evitar tantas pulsaciones»).
describe('Entrega · todo seguido con un botón', () => {
  /** Base de mentira: aplica entrega y resultado (o lo que diga `falla`) y apunta el orden de las llamadas. */
  function base(opciones: { falla?: string; cierre?: () => unknown } = {}) {
    const tablas = tablasEntrega()
    const orden: string[] = []
    const rpc: Rpc = async (fn, args) => {
      const op = fn === 'fn_movil_enviar' ? String(args.p_operacion) : fn
      if (fn === 'fn_trabajo_cerrar') { orden.push(op); return opciones.cierre?.() ?? { data: 72, error: null, status: 200 } }
      if (fn === 'fn_justificante_registrar') { orden.push(op); return { data: 1, error: null, status: 200 } }
      if (fn !== 'fn_movil_enviar') return { data: null, error: { message: fn }, status: 500 }
      orden.push(op)
      if (op === opciones.falla) return { data: null, error: { message: 'Rechazo ficticio' }, status: 400 }
      if (op === 'trabajo_entregar') {
        tablas.trabajo_equipos.find((x) => x.id === 4)!.situacion = 'ENTREGADO'
        Object.assign(tablas.v_trabajos_progreso.find((x) => x.trabajo_id === 72)!, { entregados: 4, pendientes_entrega: 0 })
      }
      if (op === 'trabajo_registrar_resultado') tablas.servicios.push({ id: 802, trabajo_id: 72, resultado: 'REALIZADO', anulado: false })
      return { data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 }
    }
    return { tablas, orden, rpc }
  }
  async function seguido(boton: string, confirmar: string) {
    await userEvent.click(await screen.findByRole('button', { name: boton }))
    await userEvent.click(await screen.findByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
    await userEvent.click(screen.getByRole('button', { name: confirmar }))
  }

  it('administración: «Entregar y cerrar» entrega, registra el resultado con lo escrito abajo y cierra, por ese orden', async () => {
    const { tablas, orden, rpc } = base()
    const { almacen } = montar(72, { rol: 'administracion', tablas, rpc })
    await userEvent.type(await screen.findByLabelText(/Periodicidad confirmada/), '6')
    expect(screen.getByTestId('efecto-seguido')).toHaveTextContent('Renueva el vencimiento del plan desde el día en que se terminó el último equipo (04/12/2026)')
    await seguido('Entregar y cerrar', 'Confirmar y cerrar')
    expect(await screen.findByText(/Trabajo cerrado\./)).toBeInTheDocument()
    expect(orden).toEqual(['trabajo_entregar', 'trabajo_registrar_resultado', 'fn_justificante_registrar', 'fn_trabajo_cerrar'])
    const a = await ops(almacen)
    expect(a.map((x) => x.operacion)).toEqual(['trabajo_entregar', 'trabajo_registrar_resultado'])
    expect(a[1].args).toMatchObject({ trabajo_id: 72, periodicidad_confirmada: 6 })
  })

  it('periodicidad no válida: no se entrega nada', async () => {
    const { almacen } = montar(72, { rol: 'administracion' })
    await userEvent.type(await screen.findByLabelText(/Periodicidad confirmada/), '99')
    await userEvent.click(screen.getByRole('button', { name: 'Entregar y cerrar' }))
    expect(await screen.findByText('La periodicidad va en meses, de 1 a 60.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sin firma' })).toBeNull()
    expect(await ops(almacen)).toHaveLength(0)
  })

  it('P1 de Codex sobre 276be89: mientras se firma, la periodicidad y las notas quedan fijas', async () => {
    const { almacen } = montar(72, { rol: 'administracion' })
    await userEvent.type(await screen.findByLabelText(/Periodicidad confirmada/), '6')
    await userEvent.click(screen.getByRole('button', { name: 'Entregar y cerrar' }))
    await screen.findByRole('button', { name: 'Sin firma' })
    expect(screen.getByLabelText(/Periodicidad confirmada/)).toBeDisabled()
    expect(screen.getByLabelText(/Notas/)).toBeDisabled()
    // Aunque el campo cambiara, vale lo comprobado al pulsar.
    fireEvent.change(screen.getByLabelText(/Periodicidad confirmada/), { target: { value: '99' } })
    await userEvent.click(screen.getByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar y cerrar' }))
    await waitFor(async () => expect((await almacen.todas()).map((x) => x.operacion).sort()).toEqual(['justificante_registrar', 'trabajo_entregar', 'trabajo_registrar_resultado']))
    expect((await almacen.todas()).find((x) => x.operacion === 'trabajo_registrar_resultado')!.args).toMatchObject({ periodicidad_confirmada: 6 })
  })

  it('P1 de Codex sobre 276be89: si no se puede guardar el resultado, el justificante no se pierde y no se cierra', async () => {
    class SinResultado extends AlmacenMemoria {
      async guardar(a: Parameters<AlmacenMemoria['guardar']>[0]) {
        if (a.operacion === 'trabajo_registrar_resultado') throw new Error('sin espacio ficticio')
        return super.guardar(a)
      }
    }
    const { tablas, orden, rpc } = base()
    const { almacen } = montar(72, { rol: 'administracion', tablas, rpc, almacen: new SinResultado() })
    await seguido('Entregar y cerrar', 'Confirmar y cerrar')
    expect(await screen.findByText(/La entrega ha quedado anotada, pero el resultado no \(sin espacio ficticio\)\. Regístralo abajo/)).toBeInTheDocument()
    expect((await almacen.todas()).map((x) => x.operacion)).toEqual(['trabajo_entregar', 'justificante_registrar'])
    await waitFor(() => expect(orden).toContain('fn_justificante_registrar'))
    expect(orden).not.toContain('fn_trabajo_cerrar')
  })

  it('el técnico entrega y registra de una vez, también sin cobertura, pero no cierra', async () => {
    const { almacen, f } = montar(72)
    await seguido('Entregar y registrar', 'Confirmar entrega y resultado')
    await waitFor(async () => expect((await ops(almacen)).map((a) => a.operacion)).toEqual(['trabajo_entregar', 'trabajo_registrar_resultado']))
    expect(screen.queryByText(/se cerrará/)).toBeNull()
    expect(f.rpc).not.toHaveBeenCalledWith('fn_trabajo_cerrar', expect.anything())
  })

  it('la oficina no registra resultados: sin él solo entrega; si ya está registrado, entrega y cierra', async () => {
    montar(72, { rol: 'oficina' })
    expect(await screen.findByRole('button', { name: 'Entregar 4 de 4' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /y cerrar|y registrar/ })).toBeNull()
    cleanup()
    const { tablas, orden, rpc } = base()
    tablas.servicios.push({ id: 803, trabajo_id: 72, resultado: 'REALIZADO', anulado: false })
    montar(72, { rol: 'oficina', tablas, rpc })
    await seguido('Entregar y cerrar', 'Confirmar y cerrar')
    expect(await screen.findByText(/Trabajo cerrado\./)).toBeInTheDocument()
    expect(orden).not.toContain('trabajo_registrar_resultado')
  })

  it('con algo por terminar o sin entregar todo, solo el botón de siempre', async () => {
    montar(71, { rol: 'administracion' })
    expect(await screen.findByRole('button', { name: 'Entregar 2 de 2' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Entregar y cerrar' })).toBeNull()
  })

  it('si el servidor rechaza una anotación, no se cierra y se dice', async () => {
    const { tablas, orden, rpc } = base({ falla: 'trabajo_registrar_resultado' })
    montar(72, { rol: 'administracion', tablas, rpc })
    await seguido('Entregar y cerrar', 'Confirmar y cerrar')
    expect(await screen.findByText(/El trabajo sigue abierto: Alguna de las anotaciones no se ha aplicado/)).toBeInTheDocument()
    expect(orden).not.toContain('fn_trabajo_cerrar')
  })

  it('si falla el cierre, se dice y se repite solo el cierre, con la misma clave', async () => {
    let n = 0
    const { tablas, orden, rpc } = base({ cierre: () => (n++ === 0 ? sinRed : { data: 72, error: null, status: 200 }) })
    const { f } = montar(72, { rol: 'administracion', tablas, rpc })
    await seguido('Entregar y cerrar', 'Confirmar y cerrar')
    await userEvent.click(await screen.findByRole('button', { name: 'Reintentar el cierre' }))
    expect(await screen.findByText(/Trabajo cerrado\./)).toBeInTheDocument()
    expect(orden.filter((o) => o === 'trabajo_entregar')).toHaveLength(1)
    const claves = f.rpc.mock.calls.filter((c: unknown[]) => c[0] === 'fn_trabajo_cerrar').map((c: unknown[]) => (c[1] as { p_clave: string }).p_clave)
    expect(claves).toHaveLength(2)
    expect(claves[0]).toBe(claves[1])
  })
})
