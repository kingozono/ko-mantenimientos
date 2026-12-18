// Mantenimiento en el centro (#245) con datos ficticios.
import { afterEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import type { Anotacion } from '../lib/cola/tipos'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasEntrega } from '../pruebas/entregaFicticia'
import { guardarRutaConCancelada, retrasarParadas } from '../pruebas/paradaTardia'
import { hoyEnEspana } from '../lib/ruta'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
const FECHA = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)

function montar(trabajo: number, ruta = `/trabajos/${trabajo}/centro`, rol = 'tecnico', sinFilas = false, sinMigracion = false, almacen = new AlmacenMemoria(),
  lugar: 'CENTRO' | 'TALLER' = 'CENTRO', tipo: 'MANTENIMIENTO' | 'REPARACION' = 'MANTENIMIENTO', paradas?: Record<string, unknown>[], antes?: (cliente: unknown) => void, extra?: React.ReactElement,
  /** F-17: si el servidor admite la firma del justificante (por defecto sí, como el resto de pantallas). */
  firma = true,
  /** F-17 (P1 del dictamen de #525): si admite además el tipo SERVICIO. Por defecto, lo mismo que `firma`. */
  firmaServicio?: boolean,
  /** F-17 (P1 del dictamen de #525): ningún equipo atendido todavía, con la lista de equipos ya contada. */
  ningunoHecho = false) {
  const tablas = tablasEntrega() as ReturnType<typeof tablasEntrega> & { trabajos?: Record<string, unknown>[] }
  // Mantenimientos en el centro, salvo que la prueba diga otra cosa (#245: solo ese flujo).
  tablas.trabajos = [71, 72, 73, 74].map((id) => ({ id, donde_se_hace: lugar }))
  if (paradas) (tablas as Record<string, unknown>).paradas = paradas
  for (const p of tablas.v_trabajos_progreso) p.tipo = tipo
  // 71: dos equipos sin hacer (el 3 y el 2, que se pone en el cliente).
  ;(tablas.trabajo_equipos.find((f) => f.id === 2) as Record<string, unknown>).situacion = 'EN_CLIENTE'
  // F-17: algunas pruebas necesitan el trabajo contado y con todos los equipos todavía pendientes.
  if (ningunoHecho) for (const fila of tablas.trabajo_equipos.filter((x) => x.trabajo_id === 71)) fila.situacion = 'EN_CLIENTE'
  if (sinFilas) tablas.trabajo_equipos = tablas.trabajo_equipos.filter((f) => f.trabajo_id !== trabajo)
  const f = clienteFalso({ sesionInicial: true, tablas, firma, firmaServicio, perfil: { nombre: 'Técnico ficticio', rol, activo: true }, rpc: async (nombre) => {
    if (nombre !== 'fn_mantenimiento_centro_disponible') return sinRed
    return sinMigracion
      ? { data: null, error: { code: 'PGRST202', message: 'No se encontró la función' }, status: 404 }
      : { data: true, error: null, status: 200 }
  } })
  antes?.(f.cliente)
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={almacen} />{extra}</MemoryRouter>)
  return almacen
}
/** F-17: las anotaciones de la cola sin los justificantes, que se comprueban en sus propias pruebas. */
const anotadas = async (a: AlmacenMemoria) => (await a.todas())
  .filter((x) => x.operacion !== 'justificante_registrar').map((x) => [x.operacion, x.args])

/**
 * F-17: el resultado pasa por el justificante; «Sin firma» con motivo es el camino corto en las pruebas.
 * Un trabajo sin equipos contados no tiene lista, así que el formulario pide cuántos son: se le dice.
 */
async function sinFirma(cuantos?: number) {
  await userEvent.click(await screen.findByRole('button', { name: 'Sin firma' }))
  if (cuantos != null) await userEvent.type(screen.getByRole('spinbutton', { name: /Cuántos equipos son/ }), String(cuantos))
  await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
  await userEvent.click(screen.getByRole('button', { name: 'Guardar el justificante' }))
}

describe('Mantenimiento en el centro (#245)', () => {
  it('por URL, una reparación o un mantenimiento de taller no ofrecen nada (el servidor también lo rechaza)', async () => {
    montar(72, undefined, 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'REPARACION')
    expect(await screen.findByRole('alert')).toHaveTextContent('no es un mantenimiento en el centro')
    expect(screen.queryByRole('button', { name: /Hecho|No realizado|Dar el servicio/ })).toBeNull()
    document.body.innerHTML = ''
    montar(72, undefined, 'tecnico', false, false, new AlmacenMemoria(), 'TALLER')
    expect(await screen.findByRole('alert')).toHaveTextContent('no es un mantenimiento en el centro')
    expect(screen.getByRole('link', { name: 'Volver a la ruta' })).toHaveAttribute('href', '/ruta')
    expect(screen.queryByRole('button', { name: /Hecho|No realizado|Dar el servicio/ })).toBeNull()
  })

  it('uno a uno: «Hecho» anota terminar ese equipo en la cola', async () => {
    const almacen = montar(71)
    await userEvent.click(await screen.findByRole('button', { name: 'Equipo hecho: Generador ficticio A · nº FIC-0003' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_equipo_terminar', { trabajo_id: 71, trabajo_equipo_id: 3, fecha: FECHA }]]))
    expect(screen.queryByRole('button', { name: 'Equipo hecho: Generador ficticio A · nº FIC-0003' })).toBeNull()
  })

  it('«Todo hecho» anota todos los que faltan y el resultado pasa a «realizado»', async () => {
    const almacen = montar(71)
    await userEvent.click(await screen.findByRole('button', { name: 'Todo hecho (2)' }))
    await waitFor(async () => expect((await anotadas(almacen)).map(([op, a]) => [op, (a as { trabajo_equipo_id: number }).trabajo_equipo_id]))
      .toEqual([['trabajo_equipo_terminar', 2], ['trabajo_equipo_terminar', 3]]))
    await userEvent.click(screen.getByRole('button', { name: 'Mantenimiento hecho' }))
    await sinFirma()
    await waitFor(async () => expect((await anotadas(almacen))[2]).toEqual(['trabajo_registrar_resultado', { trabajo_id: 71, fecha: FECHA, notas: null }]))
  })

  it('con equipos sin hacer, el resultado es parcial', async () => {
    montar(71)
    expect(await screen.findByRole('button', { name: 'Anotar servicio parcial' })).toBeInTheDocument()
    expect(screen.getByText('Quedan 2 por hacer: el servicio quedará como parcial.')).toBeInTheDocument()
  })

  it('«No realizado» con motivo: anota el servicio no realizado y pospone la parada de la ruta', async () => {
    const almacen = montar(71, '/trabajos/71/centro?parada=53')
    await userEvent.click(await screen.findByRole('button', { name: 'No realizado' }))
    const form = screen.getByRole('form', { name: 'No realizado' })
    await userEvent.click(within(form).getByRole('radio', { name: 'Centro cerrado' }))
    await userEvent.type(within(form).getByLabelText(/Notas/), 'Vacaciones ficticias')
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar «No realizado»' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_no_realizado', { trabajo_id: 71, fecha: FECHA, notas: 'Centro cerrado · Vacaciones ficticias' }],
      ['parada_posponer', { parada_id: 53, motivo: 'CENTRO_CERRADO', notas: 'Vacaciones ficticias' }]]))
  })

  it.each([
    { paso: 'parada_posponer', boton: 'Reintentar solo el aplazamiento' },
    { paso: 'trabajo_no_realizado', boton: 'Reintentar solo «No realizado»' },
  ] as const)('si se rechaza $paso, reintenta solo ese paso', async ({ paso, boton }) => {
    const almacen = new AlmacenMemoria()
    const originales = [
      { operacion: 'trabajo_no_realizado', args: { trabajo_id: 71, fecha: '2026-12-07', notas: 'Centro cerrado · ficticio' } },
      { operacion: 'parada_posponer', args: { parada_id: 53, motivo: 'CENTRO_CERRADO', notas: 'Ficticio' } },
    ] as const
    for (const [i, a] of originales.entries()) {
      const estado = a.operacion === paso ? 'RECHAZADA' : 'REGISTRADA'
      const anotacion: Anotacion = {
        ...a, estado, clave: `original-${i}`, usuario_id: '00000000-0000-4000-8000-000000000001',
        hecho_en: new Date().toISOString(), orden: i + 1, descripcion: a.operacion, intentos: 1,
        ...(estado === 'RECHAZADA' ? { ultimo_error: 'Rechazo ficticio' } : {}),
      }
      await almacen.guardar(anotacion)
    }
    montar(71, '/trabajos/71/centro?parada=53', 'tecnico', false, false, almacen)
    const reintentar = await screen.findByRole('button', { name: boton })
    await waitFor(() => expect(reintentar).toBeEnabled())
    expect(screen.getByText(/Rechazo ficticio/)).toBeInTheDocument()
    await userEvent.click(reintentar)
    await waitFor(async () => {
      const nuevas = (await anotadas(almacen)).slice(2)
      expect(nuevas).toEqual([[paso, originales.find((a) => a.operacion === paso)?.args]])
    })
    expect(screen.queryByRole('button', { name: boton })).not.toBeInTheDocument()
  })

  it.each([
    { sinFilas: true, eleccion: 'Sí, completo', accion: 'Mantenimiento hecho', completo: true },
    { sinFilas: false, eleccion: 'No, queda parte', accion: 'Anotar servicio parcial', completo: false },
  ])('sin cantidad: envía completo=$completo aunque no haya equipos contados', async ({ sinFilas, eleccion, accion, completo }) => {
    const almacen = montar(73, undefined, 'tecnico', sinFilas)
    expect(await screen.findByRole('button', { name: 'Registrar el resultado del servicio' })).toBeDisabled()
    await userEvent.click(screen.getByRole('radio', { name: eleccion }))
    await userEvent.click(screen.getByRole('button', { name: accion }))
    // Sin equipos contados, el justificante pregunta cuántos son.
    await sinFirma(sinFilas ? 1 : undefined)
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_registrar_resultado', { trabajo_id: 73, fecha: FECHA, notas: null, completo }]]))
  })

  it('antes de la migración no ofrece «No realizado», pero sí el resultado de siempre', async () => {
    const almacen = montar(71, '/trabajos/71/centro?parada=53', 'tecnico', false, true)
    expect(await screen.findByText(/«No realizado» aún no está disponible/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'No realizado' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Anotar servicio parcial' })).toBeEnabled()
    expect(await anotadas(almacen)).toEqual([])
  })

  it('la oficina no la usa', async () => {
    montar(71, '/trabajos/71/centro', 'oficina')
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
  })
})

// F1 (P2-4 de #450): la misma comprobación en «Mantenimiento en el centro» (?parada=). Es un bloqueo de la app: el servidor no lo exige.
describe('Mantenimiento en el centro · parada cancelada por la oficina (F1c)', () => {
  afterEach(() => { localStorage.clear() })
  const TEC = '00000000-0000-4000-8000-000000000001'
  const sinEscribir = () => {
    expect(screen.queryByRole('button', { name: /^Hecho/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Todo hecho/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Anotar servicio parcial|Mantenimiento hecho|Registrar el resultado del servicio/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'No realizado' })).toBeDisabled()
  }

  it('según la base: aviso y ninguna acción que escriba; nada en la cola', async () => {
    const almacen = montar(71, '/trabajos/71/centro?parada=53', 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'MANTENIMIENTO',
      [{ id: 53, cancelada_en: '2026-12-15T08:00:00Z' }])
    expect(await screen.findByRole('alert')).toHaveTextContent('La oficina ha cancelado esta parada')
    expect(screen.getByRole('alert')).toHaveTextContent('Desde aquí no se pueden registrar los equipos, el resultado ni «No realizado» de este mantenimiento.')
    sinEscribir()
    expect(await anotadas(almacen)).toEqual([])
  })

  it('F1d (1): con el formulario de «No realizado» ya abierto, si llega tarde la cancelación se cierra y no entra nada en la cola', async () => {
    let soltar!: (c: string | null) => Promise<void>
    const almacen = montar(71, '/trabajos/71/centro?parada=53', 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'MANTENIMIENTO', undefined,
      (cliente) => { soltar = retrasarParadas(cliente, 53) })
    await userEvent.click(await screen.findByRole('button', { name: 'No realizado' }))
    const form = screen.getByRole('form', { name: 'No realizado' })
    await userEvent.click(within(form).getByRole('radio', { name: 'Centro cerrado' }))
    await soltar('2026-12-15T08:00:00Z')                       // la cancelación llega con el formulario abierto
    expect(await screen.findByRole('alert')).toHaveTextContent('La oficina ha cancelado esta parada')
    expect(screen.queryByRole('form', { name: 'No realizado' })).toBeNull()
    expect(screen.getByRole('button', { name: 'No realizado' })).toBeDisabled()
    expect(await anotadas(almacen)).toEqual([])                // ni trabajo_no_realizado ni parada_posponer
  })

  it('F1e (5): el formulario de «No realizado» abierto para una parada no pasa a la siguiente al cambiar ?parada=', async () => {
    function Ir() { const ir = useNavigate(); return <button onClick={() => ir('/trabajos/71/centro?parada=54')}>ir a la otra parada</button> }
    montar(71, '/trabajos/71/centro?parada=53', 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'MANTENIMIENTO',
      [{ id: 53, cancelada_en: null }, { id: 54, cancelada_en: null }], undefined, <Ir />)
    await userEvent.click(await screen.findByRole('button', { name: 'No realizado' }))
    expect(screen.getByRole('form', { name: 'No realizado' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'ir a la otra parada' }))
    await waitFor(() => expect(screen.queryByRole('form', { name: 'No realizado' })).toBeNull())
    expect(screen.getByRole('button', { name: 'No realizado' })).toBeEnabled()
  })

  it('solo según la copia de la ruta guardada en el móvil (la base no dice nada): lo mismo', async () => {
    guardarRutaConCancelada(TEC, hoyEnEspana(), { id: 53, accion: 'MANTENIMIENTO_CENTRO', trabajo_id: 71, cancelada_en: '2026-12-15T08:00:00Z' })
    const almacen = montar(71, '/trabajos/71/centro?parada=53')
    expect(await screen.findByRole('alert')).toHaveTextContent('La oficina ha cancelado esta parada')
    sinEscribir()
    expect(await anotadas(almacen)).toEqual([])
  })

  it('parada vigente: todo sigue como antes y sin aviso', async () => {
    montar(71, '/trabajos/71/centro?parada=53', 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'MANTENIMIENTO', [{ id: 53, cancelada_en: null }])
    expect(await screen.findByRole('button', { name: 'Todo hecho (2)' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'No realizado' })).toBeEnabled()
    expect(screen.queryByText(/La oficina ha cancelado esta parada/)).toBeNull()
  })

  it('sin ?parada= (se entra por el trabajo) no se comprueba ninguna parada', async () => {
    montar(71)
    expect(await screen.findByRole('button', { name: 'Todo hecho (2)' })).toBeEnabled()
    expect(screen.queryByText(/La oficina ha cancelado esta parada/)).toBeNull()
  })
})

describe('F-17 · firma del cliente en el mantenimiento del centro', () => {
  afterEach(() => { localStorage.clear() })

  // El caso que motivó F-17: el servicio se registraba y no había forma de firmarlo.
  it('con el servidor preparado, el resultado pasa por el justificante y lo anota con tipo SERVICIO', async () => {
    const almacen = montar(71)
    await userEvent.click(await screen.findByRole('button', { name: 'Todo hecho (2)' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Mantenimiento hecho' }))
    // Antes de registrar nada se le enseña al cliente lo que se le ha hecho.
    expect(await screen.findByText(/el mantenimiento se ha realizado en sus instalaciones/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar el justificante' }))

    await waitFor(async () => {
      const todas = await almacen.todas()
      expect(todas.some((a) => a.operacion === 'trabajo_registrar_resultado')).toBe(true)
      expect(todas.some((a) => a.operacion === 'justificante_registrar')).toBe(true)
    })
    const justificante = (await almacen.todas()).find((a) => a.operacion === 'justificante_registrar')
    expect(justificante?.args.tipo).toBe('SERVICIO')
    expect(justificante?.args.trabajo_id).toBe(71)
    expect(justificante?.args.motivo).toBe('El cliente no está')
  })

  // P1 del segundo dictamen de #525: con los equipos contados y ninguno atendido, el formulario de firma
  // recibía una lista vacía y reutilizaba la cantidad a mano de los trabajos «sin cantidad». El cliente
  // podía acabar firmando un justificante de un servicio del que no constaba que se hiciera nada.
  it('sin ningún equipo hecho no se pide firma: se anota el resultado y no hay justificante', async () => {
    const almacen = montar(71, undefined, 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'MANTENIMIENTO', undefined, undefined, undefined, undefined, undefined, true)
    // No se marca nada como terminado: todos los equipos siguen pendientes.
    await userEvent.click(await screen.findByRole('button', { name: 'Anotar servicio parcial' }))

    // Ni formulario de firma ni pregunta por la cantidad.
    expect(screen.queryByRole('button', { name: 'Guardar el justificante' })).toBeNull()
    expect(screen.queryByLabelText(/Cuántos equipos son/)).toBeNull()

    await waitFor(async () => {
      const todas = await almacen.todas()
      expect(todas.some((a) => a.operacion === 'trabajo_registrar_resultado')).toBe(true)
    })
    expect((await almacen.todas()).some((a) => a.operacion === 'justificante_registrar')).toBe(false)
  })

  it('sin ningún equipo hecho se explica por qué no se pide la firma', async () => {
    montar(71, undefined, 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'MANTENIMIENTO', undefined, undefined, undefined, undefined, undefined, true)
    expect(await screen.findByText(/No hay ningún equipo hecho todavía/)).toBeInTheDocument()
  })

  it('con un equipo hecho sí se pide firma, y solo por ese', async () => {
    montar(71)
    await userEvent.click(await screen.findByRole('button', { name: 'Todo hecho (2)' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Mantenimiento hecho' }))
    expect(await screen.findByRole('button', { name: 'Guardar el justificante' })).toBeInTheDocument()
    expect(screen.queryByLabelText(/Cuántos equipos son/)).toBeNull()
  })

  it('sin el servidor preparado se anota el resultado como siempre, sin justificante', async () => {
    const almacen = montar(71, undefined, 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'MANTENIMIENTO', undefined, undefined, undefined, false)
    await userEvent.click(await screen.findByRole('button', { name: 'Todo hecho (2)' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Mantenimiento hecho' }))
    await waitFor(async () => expect((await anotadas(almacen)).some(([op]) => op === 'trabajo_registrar_resultado')).toBe(true))
    expect((await almacen.todas()).some((a) => a.operacion === 'justificante_registrar')).toBe(false)
    // Y no se le pide ninguna firma.
    expect(screen.queryByRole('button', { name: 'Sin firma' })).toBeNull()
  })

  it('se puede desistir de la firma sin registrar el resultado', async () => {
    const almacen = montar(71)
    await userEvent.click(await screen.findByRole('button', { name: 'Todo hecho (2)' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Mantenimiento hecho' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }))
    expect(await screen.findByRole('button', { name: 'Mantenimiento hecho' })).toBeInTheDocument()
    expect((await almacen.todas()).some((a) => a.operacion === 'trabajo_registrar_resultado')).toBe(false)
  })
  // P1 del dictamen de #525. Un servidor con los justificantes de siempre responde que SÍ a la capacidad
  // general y que NO al tipo SERVICIO. Preguntando por la general se encolaba una firma que ese servidor
  // rechaza para siempre, y un rechazo no se reintenta: la firma se perdía sin remedio.
  it('con la firma general pero sin el tipo SERVICIO, no se pide firma y el resultado se anota igual', async () => {
    const almacen = montar(71, undefined, 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'MANTENIMIENTO',
      undefined, undefined, undefined, true, false)
    await userEvent.click(await screen.findByRole('button', { name: 'Todo hecho (2)' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Mantenimiento hecho' }))
    await waitFor(async () => expect((await anotadas(almacen)).some(([op]) => op === 'trabajo_registrar_resultado')).toBe(true))
    expect((await almacen.todas()).some((a) => a.operacion === 'justificante_registrar')).toBe(false)
    expect(screen.queryByRole('button', { name: 'Sin firma' })).toBeNull()
  })

  // P1 del dictamen de #525, el más grave: en un resultado parcial el cliente firmaba también los equipos
  // que no se habían terminado. Lo que se firma es lo hecho, y solo lo hecho.
  it('resultado parcial: el cliente solo firma los equipos atendidos, no los pendientes', async () => {
    const almacen = montar(71)
    // 71 tiene dos equipos sin hacer (filas 2 y 3). Se termina solo uno: el servicio queda parcial.
    await userEvent.click(await screen.findByRole('button', { name: 'Equipo hecho: Generador ficticio A · nº FIC-0003' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Anotar servicio parcial' }))
    // La lista que se le enseña al cliente lleva una sola línea, la del equipo atendido.
    const dialogo = await screen.findByText(/el mantenimiento se ha realizado en sus instalaciones/)
    expect(dialogo).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar el justificante' }))
    await waitFor(async () => expect((await almacen.todas()).some((a) => a.operacion === 'justificante_registrar')).toBe(true))
    const j = (await almacen.todas()).find((a) => a.operacion === 'justificante_registrar')
    // El trabajo 71 tiene tres filas: la 1 ya terminada de antes, la 2 en el cliente (pendiente) y la 3
    // que se acaba de hacer. Se firman las atendidas (1 y 3) y NO la pendiente (2), que es el fallo.
    expect(j?.args.filas).toEqual([1, 3])
    expect(j?.args.filas).not.toContain(2)
    expect(j?.args.cantidad).toBe(2)
    const vistos = j?.args.vistos as { texto: string }[]
    expect(vistos.some((v) => v.texto.includes('FIC-0002'))).toBe(false)
  })
})
