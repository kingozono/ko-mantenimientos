// Recogida e identificación (#29) en pantalla, con trabajos ficticios de las cuatro formas de detalle.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { App } from '../App'
import { TEXTO_RECOGIDA_MANTENIMIENTO } from '../componentes/FirmaCliente'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasRecogida } from '../pruebas/recogidaFicticia'
import { guardarRutaConCancelada, retrasarParadas } from '../pruebas/paradaTardia'
import { hoyEnEspana } from '../lib/ruta'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TECNICO = '00000000-0000-4000-8000-000000000001'
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }

function montar(trabajo: number, opciones: { rol?: string; sinRed?: boolean; servidorAnterior?: boolean; query?: string; tablas?: ReturnType<typeof tablasRecogida> } = {}) {
  const almacen = new AlmacenMemoria()
  const f = clienteFalso({
    sesionInicial: true, tablas: opciones.tablas ?? tablasRecogida(), sinRed: opciones.sinRed,
    perfil: { nombre: 'Técnico ficticio', rol: opciones.rol ?? 'tecnico', activo: true },
    rpc: async (fn) => {
      if (fn !== 'fn_capacidad_trabajo_recibir' || opciones.sinRed) return sinRed
      if (opciones.servidorAnterior) return { data: null, error: { code: 'PGRST202', message: 'Función no encontrada' }, status: 404 }
      return { data: true, error: null, status: 200 }
    },
  })
  if (opciones.sinRed) localStorage.setItem('ko-mto-perfil', JSON.stringify({ id: TECNICO, nombre: 'Técnico ficticio', rol: 'tecnico' }))
  render(<MemoryRouter initialEntries={[`/trabajos/${trabajo}/recogida${opciones.query ?? ''}`]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { almacen, f }
}
function montarCon(almacen: AlmacenMemoria, trabajo: number) {
  const f = clienteFalso({ sesionInicial: true, tablas: tablasRecogida(),
    perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }, rpc: async () => sinRed })
  render(<MemoryRouter initialEntries={[`/trabajos/${trabajo}/recogida`]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return f
}
const bloque = (titulo: RegExp) => screen.getByRole('heading', { name: titulo }).closest('.bloque') as HTMLElement


// #320: registrar la recogida pasa por el justificante; aquí, «Sin firma» (la firma se prueba en FirmaCliente y Justificante).
async function registrarRecogida() {
  // 21/12: sin parada y con equipos por llegar al taller, la recogida es «Los he recogido yo en el cliente»; si no, «Dar recepción de equipos».
  await screen.findByRole('button', { name: /^(Dar recepción de equipos|Los he recogido yo en el cliente)$/ })
  await userEvent.click(screen.queryByRole('button', { name: 'Los he recogido yo en el cliente' }) ?? screen.getByRole('button', { name: 'Dar recepción de equipos' }))
  // Sin datos del trabajo (sin cobertura y sin copia) no hay justificante: la recogida se anota directamente.
  const sinFirma = screen.queryByRole('button', { name: 'Sin firma' })
  if (!sinFirma) return
  await userEvent.click(sinFirma)
  await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
  const cuantos = screen.queryByLabelText('¿Cuántos equipos son?')
  if (cuantos) await userEvent.type(cuantos, '2')
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar recogida' }))
}
/** Las anotaciones de la cola sin los justificantes (#320), que se prueban aparte. */
async function ops(al: { todas: () => Promise<import('../lib/cola/tipos').Anotacion[]> }) {
  return (await al.todas()).filter((a) => a.operacion !== 'justificante_registrar')
}

describe('Recogida', () => {
  // F1 (#310, P2 de la autorrevisión de #441): una parada que la oficina canceló no se registra por enlace directo.
  it('?parada= de una parada cancelada por la oficina: aviso, «Registrar recogida» desactivado y nada en la cola', async () => {
    const tablas = { ...tablasRecogida(), paradas: [{ id: 77, cancelada_en: '2026-12-02T08:00:00Z' }] }
    const { almacen } = montar(52, { query: '?parada=77', tablas })
    expect(await screen.findByText('3 equipos previstos, 3 sin identificar')).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent('La oficina ha cancelado esta parada')
    expect(screen.getByRole('button', { name: 'Dar recepción de equipos' })).toBeDisabled()
    expect(await ops(almacen)).toHaveLength(0)
  })

  it('?parada= de una parada vigente (con la tabla leída): sin aviso y se puede registrar', async () => {
    const tablas = { ...tablasRecogida(), paradas: [{ id: 77, cancelada_en: null }] }
    montar(52, { query: '?parada=77', tablas })
    await screen.findByText('3 equipos previstos, 3 sin identificar')
    expect(screen.getByRole('button', { name: 'Dar recepción de equipos' })).toBeEnabled()
    expect(screen.queryByText(/La oficina ha cancelado esta parada/)).toBeNull()
  })

  it('21/12: sin parada de la ruta, con equipos por llegar al taller, «Dar recepción de equipos» pide cómo han llegado y da entrada a todos', async () => {
    const { almacen } = montar(52)
    const form = await screen.findByRole('form', { name: 'Dar recepción de equipos' })
    expect(screen.getByRole('heading', { name: 'Recepción de equipos' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Registrar equipo (alta)' })).toBeInTheDocument()
    const boton = within(form).getByRole('button', { name: 'Dar recepción de equipos (3)' })
    expect(boton).toBeDisabled()                                         // sin elegir cómo han llegado, no
    await userEvent.click(within(form).getByLabelText('Mensajería del cliente'))
    await userEvent.click(boton)
    await waitFor(async () => expect((await almacen.todas()).map((a) => [a.operacion, a.args.origen_entrada, a.args.cantidad]))
      .toEqual([['trabajo_recibir', 'MENSAJERIA_CLIENTE', null]]))
    // Si los ha recogido el técnico en el cliente, la recogida sigue a mano, como opción secundaria.
    expect(within(form).getByRole('button', { name: 'Los he recogido yo en el cliente' })).toHaveClass('secundario')
  })

  it('30/12: los que ya constan recogidos entran en el taller todos de una pulsación, uno por anotación y sin preguntar cómo han llegado', async () => {
    const tablas = tablasRecogida()
    const base = tablas.trabajo_equipos.find((x) => x.trabajo_id === 52)!
    tablas.trabajo_equipos = [...tablas.trabajo_equipos.filter((x) => x.trabajo_id !== 52),
      ...[901, 902, 903].map((id) => ({ ...base, id, cantidad: 1, situacion: 'RECOGIDO' })), { ...base, id: 904, cantidad: 1, situacion: 'EN_TALLER' }]
    const { almacen } = montar(52, { tablas })
    await userEvent.click(await screen.findByRole('button', { name: 'Dar entrada en el taller a los 3 equipos recogidos' }))
    await waitFor(async () => expect((await ops(almacen)).map((a) => [a.operacion, a.args.trabajo_equipo_id, a.args.origen_entrada, a.args.cantidad]))
      .toEqual([901, 902, 903].map((id) => ['trabajo_recibir', id, 'TECNICO', null])))
    expect(await screen.findByText(/^Entrada anotada de los 3 equipos\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /equipos? recogidos?$/ })).toBeNull()   // no se repite
    cleanup()
    // Desde la parada de la ruta se está en el cliente: no se ofrece. Con todo aún en el cliente, tampoco.
    montar(52, { tablas: { ...tablas, paradas: [{ id: 77, cancelada_en: null }] } as never, query: '?parada=77' })
    await screen.findByRole('heading', { name: 'Recepción de equipos' })
    expect(screen.queryByRole('button', { name: /equipos? recogidos?$/ })).toBeNull()
    cleanup()
    montar(52)
    await screen.findByRole('form', { name: 'Dar recepción de equipos' })
    expect(screen.queryByRole('button', { name: /equipos? recogidos?$/ })).toBeNull()
  })

  it('21/12: desde una parada de la ruta, «Registrar recogida» sigue siendo la acción principal, sin la nota', async () => {
    const tablas = { ...tablasRecogida(), paradas: [{ id: 77, cancelada_en: null }] }
    montar(52, { query: '?parada=77', tablas })
    await screen.findByText('3 equipos previstos, 3 sin identificar')
    expect(screen.getByRole('button', { name: 'Dar recepción de equipos' })).not.toHaveClass('secundario')
    expect(screen.queryByRole('form', { name: 'Dar recepción de equipos' })).toBeNull()
  })

  it('#310: entrando desde una parada de la ruta, la recogida dice desde qué visita se hizo (parada_id)', async () => {
    const { almacen } = montar(52, { query: '?parada=77' })
    expect(await screen.findByText('3 equipos previstos, 3 sin identificar')).toBeInTheDocument()
    await registrarRecogida()   // con #322 el botón abre antes el justificante
    await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
    const [a] = await ops(almacen)
    expect(a.args).toMatchObject({ trabajo_id: 52, parada_id: 77 })
  })

  it('#310: sin parada en la dirección, la recogida no inventa ninguna', async () => {
    const { almacen } = montar(52)
    await screen.findByText('3 equipos previstos, 3 sin identificar')
    await registrarRecogida()
    await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
    expect((await ops(almacen))[0].args).not.toHaveProperty('parada_id')
  })

  it('por cantidad: registrar la recogida la anota en la cola (pendiente de enviar) y no deja repetirla', async () => {
    const { almacen } = montar(52)
    expect(await screen.findByText('3 equipos previstos, 3 sin identificar')).toBeInTheDocument()
    await registrarRecogida()
    await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
    const [a] = await ops(almacen)
    expect(a).toMatchObject({ operacion: 'trabajo_recoger', usuario_id: TECNICO, descripcion: 'Recogida · 9001-02-01 · trabajo 52' })
    expect(a.args).toMatchObject({ trabajo_id: 52, filas: [{ fila: 3, cantidad: 3, equipo: null }] })
    expect(String(a.args.fecha)).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(await within(bloque(/^Recepción de equipos$/)).findByText('Pendiente de enviar')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Los he recogido yo en el cliente' })).toBeNull()
  })

  // #F-18: con el botón apagado y sin explicación, escribir solo el número de serie y pulsar no hacía
  // nada y parecía guardado. El modelo es obligatorio, pero eso no se decía en ninguna parte.
  // #F-18 (dictamen): un intento que no anota nada retira el «Equipo anotado.» del intento anterior.
  // Si no, los dos mensajes se leen juntos y el segundo equipo parece guardado sin estarlo.
  it('#F-18: al fallar el siguiente intento, el aviso de éxito anterior desaparece', async () => {
    const { almacen } = montar(53)
    const form = await screen.findByRole('form', { name: 'Identificar equipo' })
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio C')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    expect(await screen.findByText('Equipo anotado.')).toBeInTheDocument()

    // Sin salir de la pantalla, solo el número de serie del siguiente: falta el modelo.
    await userEvent.type(within(form).getByLabelText('Número de serie'), 'FIC-0077')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Escribe el modelo del equipo/)
    expect(screen.queryByText('Equipo anotado.')).toBeNull()
    expect((await ops(almacen)).filter((a) => a.operacion === 'trabajo_identificar')).toHaveLength(1)
  })

  it('#F-18: con el número de serie pero sin modelo, el botón responde y dice qué falta', async () => {
    const { almacen } = montar(53)
    const form = await screen.findByRole('form', { name: 'Identificar equipo' })
    await userEvent.type(within(form).getByLabelText('Número de serie'), 'FIC-0042')
    const boton = within(form).getByRole('button', { name: 'Registrar equipo (alta)' })
    expect(boton).toBeEnabled()
    await userEvent.click(boton)
    expect(await screen.findByText(/Escribe el modelo del equipo/)).toBeInTheDocument()
    expect((await ops(almacen)).filter((a) => a.operacion === 'trabajo_identificar')).toHaveLength(0)
    // Lo escrito no se pierde: se completa el modelo y entonces sí se anota.
    expect(within(form).getByLabelText('Número de serie')).toHaveValue('FIC-0042')
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio C')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    await waitFor(async () => expect((await ops(almacen)).filter((a) => a.operacion === 'trabajo_identificar')).toHaveLength(1))
  })

  it('identificar es opcional: mixto, con y sin número de serie; el modelo es obligatorio', async () => {
    const { almacen } = montar(53)
    expect(await screen.findByText('1 identificado y 2 sin identificar (3 previstos)')).toBeInTheDocument()
    expect(screen.getByText(/Generador ficticio B · nº FIC-0003/)).toBeInTheDocument()
    const form = screen.getByRole('form', { name: 'Identificar equipo' })
    expect(screen.getByText('Quedan 2 sin identificar. El número de serie es opcional.')).toBeInTheDocument()
    const boton = within(form).getByRole('button', { name: 'Registrar equipo (alta)' })
    // #F-18: el botón ya no se apaga en silencio. Se puede pulsar, dice qué falta y no anota nada.
    await userEvent.click(boton)
    expect(await screen.findByText(/Escribe el modelo del equipo/)).toBeInTheDocument()
    expect((await ops(almacen)).filter((a) => a.operacion === 'trabajo_identificar')).toHaveLength(0)

    await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio C')
    await userEvent.type(within(form).getByLabelText('Número de serie'), 'FIC-0009')
    await userEvent.click(boton)
    expect(await screen.findByText('Quedan 1 sin identificar. El número de serie es opcional.')).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio D')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    expect(await screen.findByText('No quedan equipos sin identificar en este trabajo.')).toBeInTheDocument()

    const ids = (await ops(almacen)).filter((a) => a.operacion === 'trabajo_identificar')
    expect(ids.map((a) => a.args)).toEqual([
      { trabajo_id: 53, modelo: 'Generador ficticio C', numero_serie: 'FIC-0009', trabajo_equipo_id: 5, situacion: 'EN_CLIENTE', cantidad: 2 },
      { trabajo_id: 53, modelo: 'Generador ficticio D', numero_serie: null, trabajo_equipo_id: 5, situacion: 'EN_CLIENTE', cantidad: 1 },
    ])
    // Sin identificar también se puede recoger: identificar no es obligatorio.
    expect(screen.getByRole('button', { name: 'Los he recogido yo en el cliente' })).toBeEnabled()
  })

  it('#361 (P0-02): con un bloque en el cliente y otro en el taller, hay que elegir cuál se identifica', async () => {
    const almacen = new AlmacenMemoria()
    const tablas = tablasRecogida()
    tablas.trabajo_equipos = tablas.trabajo_equipos.map((f) => f.id === 3 ? { ...f, cantidad: 2 } : f)
      .concat([{ ...tablas.trabajo_equipos.find((f) => f.id === 3)!, id: 11, cantidad: 1, situacion: 'EN_TALLER' }])
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
      rpc: async () => sinRed })
    render(<MemoryRouter initialEntries={['/trabajos/52/recogida']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    const form = await screen.findByRole('form', { name: 'Identificar equipo' })
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Modelo ficticio')
    // #F-18: sin elegir bloque se puede pulsar, pero la pantalla lo dice y no anota nada.
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    expect(await screen.findByText(/Elige primero cuáles estás identificando/)).toBeInTheDocument()
    expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_identificar')).toHaveLength(0)
    await userEvent.click(screen.getByRole('radio', { name: /1 equipo · en el taller/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    await waitFor(async () => expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_identificar')).toHaveLength(1))
    const [a] = (await almacen.todas()).filter((x) => x.operacion === 'trabajo_identificar')
    // Corrección defensiva: con la fila va lo que se ve de ella; si en el servidor ya no está así, no se identifica.
    expect(a.args).toMatchObject({ trabajo_id: 52, trabajo_equipo_id: 11, situacion: 'EN_TALLER', cantidad: 1 })
  })

  it('#361: sin cobertura, dos bloques de 1: tras identificar el primero solo se ofrece el segundo (no la misma fila)', async () => {
    const almacen = new AlmacenMemoria()
    const tablas = tablasRecogida()
    tablas.trabajo_equipos = tablas.trabajo_equipos.map((f) => f.id === 3 ? { ...f, cantidad: 1 } : f)
      .concat([{ ...tablas.trabajo_equipos.find((f) => f.id === 3)!, id: 12, cantidad: 1, situacion: 'EN_TALLER' }])
    Object.assign(tablas.v_trabajos_progreso.find((t) => t.trabajo_id === 52)!, { sin_identificar: 2 })
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
      rpc: async () => sinRed })
    render(<MemoryRouter initialEntries={['/trabajos/52/recogida']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    const form = await screen.findByRole('form', { name: 'Identificar equipo' })
    await userEvent.click(screen.getByRole('radio', { name: /1 equipo · en el cliente/ }))
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Modelo ficticio')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    await waitFor(async () => expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_identificar')).toHaveLength(1))
    // Queda un solo bloque posible: ya no se pregunta y se usa ese.
    await waitFor(() => expect(screen.queryByRole('radio', { name: /en el cliente/ })).toBeNull())
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Modelo ficticio')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    await waitFor(async () => expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_identificar')).toHaveLength(2))
    const vistas = (await almacen.todas()).filter((a) => a.operacion === 'trabajo_identificar')
      .map((a) => [a.args.trabajo_equipo_id, a.args.situacion, a.args.cantidad])
    expect(vistas).toEqual([[3, 'EN_CLIENTE', 1], [12, 'EN_TALLER', 1]])
  })

  it('#361 (revisión sobre 86e30ee): con una recepción parcial pendiente no se identifica; tras sincronizar y releer, sí, con la ubicación exacta', async () => {
    const tablas = tablasRecogida()
    const almacen = new AlmacenMemoria()
    let soltar!: () => void
    const espera = new Promise<void>((r) => { soltar = r })
    const f = clienteFalso({
      sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
      rpc: async (fn, args) => {
        if (fn === 'fn_capacidad_trabajo_recibir') return { data: true, error: null, status: 200 }
        await espera
        // El servidor recibe 1 de las 3 del bloque (como fn_trabajo_recibir): el bloque se divide.
        if (args.p_operacion === 'trabajo_recibir') {
          const b = tablas.trabajo_equipos.find((x) => x.id === 3)!
          tablas.trabajo_equipos = tablas.trabajo_equipos.map((x) => x.id === 3 ? { ...x, cantidad: 2 } : x)
            .concat([{ ...b, id: 13, cantidad: 1, situacion: 'EN_TALLER' }])
        }
        return { data: { estado: 'APLICADA', resultado: 13, conflicto_id: null }, error: null, status: 200 }
      },
    })
    render(<MemoryRouter initialEntries={['/trabajos/52/recogida']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    await userEvent.click(await screen.findByRole('button', { name: 'Dar entrada en el taller: 3 sin identificar' }))
    const recibir = screen.getByRole('form', { name: 'Dar entrada en el taller: 3 sin identificar' })
    await userEvent.click(within(recibir).getByLabelText('Lo entrega el cliente en persona'))
    const cuantos = within(recibir).getByLabelText(/Cuántos han llegado/)
    await userEvent.clear(cuantos)
    await userEvent.type(cuantos, '1')
    await userEvent.click(within(recibir).getByRole('button', { name: 'Dar entrada en el taller…' }))
    // Pendiente: la recepción queda anotada y no se ofrece identificar sobre una lista incierta.
    await waitFor(async () => expect((await almacen.todas())[0]).toMatchObject({ operacion: 'trabajo_recibir', estado: 'PENDIENTE' }))
    expect(await screen.findByText(/podrás identificar en cuanto se envíe y se actualice la lista/)).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Identificar equipo' })).toBeNull()
    // Se sincroniza y se relee: vuelve identificar, con la ubicación y el recuento exactos.
    soltar()
    await waitFor(async () => expect((await almacen.todas())[0].estado).toBe('REGISTRADA'))
    expect(await screen.findByRole('form', { name: 'Identificar equipo' })).toBeInTheDocument()
    expect(screen.queryByText(/podrás identificar en cuanto se envíe/)).toBeNull()
    expect(screen.getByRole('radio', { name: '2 equipos · en el cliente' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '1 equipo · en el taller' })).toBeInTheDocument()
    expect(screen.getAllByRole('radio', { name: /equipos? · / })).toHaveLength(2)
    expect((await almacen.todas()).map((a) => a.operacion)).toEqual(['trabajo_recibir'])   // nada se identificó mientras tanto
  })

  it('identificados: se recoge; no hay nada por identificar', async () => {
    const { almacen } = montar(51)
    expect(await screen.findByText('2 equipos identificados')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Identificar equipo' })).toBeNull()
    expect(screen.getByText(/avisa a la oficina para que ajuste el alcance/)).toBeInTheDocument()
    await registrarRecogida()
    await waitFor(async () => expect((await ops(almacen)).map((a) => a.operacion)).toEqual(['trabajo_recoger']))
  })

  it('sin cantidad: se recoge igual', async () => {
    const { almacen } = montar(54)
    expect(await screen.findByText('Sin cantidad prevista')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Identificar equipo' })).toBeNull()
    await registrarRecogida()
    await waitFor(async () => expect((await ops(almacen))[0]?.args).toMatchObject({ trabajo_id: 54 }))
  })

  it('ya recogido: no ofrece registrarlo otra vez', async () => {
    montar(55)
    expect(await screen.findByText('Ya está recogido.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Dar recepción de equipos' })).toBeNull()
  })

  it('sin cobertura: avisa, deja anotar la recogida y no ofrece identificar a ciegas', async () => {
    const { almacen } = montar(52, { sinRed: true })
    expect(await screen.findByText(/Sin conexión no se pueden leer los equipos del trabajo\./)).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Identificar equipo' })).toBeNull()
    await registrarRecogida()
    await waitFor(async () => expect((await ops(almacen))[0]).toMatchObject({
      operacion: 'trabajo_recoger', estado: 'PENDIENTE', descripcion: 'Recogida · trabajo 52' }))
    // Sin datos del trabajo no hay selección: el servidor la trata como antes (#358).
    expect((await almacen.todas())[0].args).not.toHaveProperty('filas')
  })

  it('#322: si el servidor aún no guarda justificantes, no se pide firma y la recogida se anota como siempre', async () => {
    const almacen = new AlmacenMemoria()
    const f = clienteFalso({ sesionInicial: true, tablas: tablasRecogida(), firma: false,
      perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }, rpc: async () => sinRed })
    render(<MemoryRouter initialEntries={['/trabajos/53/recogida']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    await screen.findByRole('button', { name: 'Dar recepción de equipos' })
    await waitFor(() => expect(f.rpc.mock.calls.some(([fn]) => fn === 'fn_capacidad_justificantes')).toBe(true))
    await userEvent.click(screen.getByRole('button', { name: 'Dar recepción de equipos' }))
    expect(screen.queryByRole('img', { name: 'Firma del cliente (con el dedo)' })).toBeNull()
    await waitFor(async () => expect(await almacen.todas()).toHaveLength(1))
    const [a] = await almacen.todas()
    expect(a).toMatchObject({ operacion: 'trabajo_recoger', args: { trabajo_id: 53, filas: [{ fila: 4, cantidad: 1, equipo: 903 }, { fila: 5, cantidad: 2, equipo: null }] } })
  })

  it('#358 (P0-04): la recogida lleva las filas que el técnico ve en el cliente, con su cantidad', async () => {
    const { almacen } = montar(53)
    await registrarRecogida()
    await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
    const [a] = await ops(almacen)
    // Con justificante (#320/#322): la selección es la de la instantánea que vio el cliente.
    expect(a.args.filas).toEqual([{ fila: 4, cantidad: 1, equipo: 903 }, { fila: 5, cantidad: 2, equipo: null }])
  })

  it('otro error al leer (no de red): dice el motivo y también deja anotar la recogida', async () => {
    const almacen = new AlmacenMemoria()
    const f = clienteFalso({ sesionInicial: true, tablas: tablasRecogida(), errorTabla: 'permission denied for view v_trabajos_progreso',
      perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }, rpc: async () => sinRed })
    render(<MemoryRouter initialEntries={['/trabajos/52/recogida']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    expect(await screen.findByText(/No se han podido leer los equipos del trabajo \(permission denied/)).toBeInTheDocument()
    expect(screen.queryByText(/Sin conexión/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dar recepción de equipos' })).toBeEnabled()
  })

  it('con cobertura, al confirmarse la identificación vuelve a leer el trabajo: el contador no se recupera', async () => {
    const tablas = tablasRecogida()
    const almacen = new AlmacenMemoria()
    let soltar!: () => void
    const espera = new Promise<void>((r) => { soltar = r })
    const f = clienteFalso({
      sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
      // El servidor identifica el equipo (como fn_trabajo_identificar) y confirma cuando la prueba lo suelta.
      rpc: async (fn, args) => {
        if (fn === 'fn_capacidad_trabajo_recibir') return { data: false, error: null, status: 200 }
        await espera
        if (args.p_operacion === 'trabajo_identificar') {
          Object.assign(tablas.v_trabajos_progreso.find((t) => t.trabajo_id === 52)!, { identificados: 1, sin_identificar: 2 })
        }
        return { data: { estado: 'APLICADA', resultado: 904, conflicto_id: null }, error: null, status: 200 }
      },
    })
    render(<MemoryRouter initialEntries={['/trabajos/52/recogida']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    const form = await screen.findByRole('form', { name: 'Identificar equipo' })
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio E')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    expect(await screen.findByText('Quedan 2 sin identificar. El número de serie es opcional.')).toBeInTheDocument()
    const lecturas = () => f.from.mock.calls.filter(([t]) => t === 'v_trabajos_progreso').length
    const antes = lecturas()

    soltar()                                                            // llega la confirmación
    await waitFor(async () => expect((await ops(almacen))[0].estado).toBe('REGISTRADA'))
    await waitFor(() => expect(lecturas()).toBeGreaterThan(antes))     // vuelve a leer
    // Ni «Quedan 3» (la confirmada ya no está pendiente) ni doble descuento tras la relectura.
    expect(await screen.findByText('Quedan 2 sin identificar. El número de serie es opcional.')).toBeInTheDocument()
    expect(screen.queryByText(/Quedan 3/)).toBeNull()
    expect(screen.queryByText(/Quedan 1/)).toBeNull()
  })

  it('#362 (P1-04): tras una recogida confirmada que deja equipos en el cliente, se puede registrar otra', async () => {
    const tablas = tablasRecogida()
    const almacen = new AlmacenMemoria()
    // #322: este caso es la recogida sin firma (servidor sin justificantes).
    const f = clienteFalso({
      sesionInicial: true, tablas, firma: false, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
      rpc: async (fn, args) => {
        if (fn === 'fn_capacidad_trabajo_recibir') return { data: false, error: null, status: 200 }
        // El servidor recoge solo la fila identificada (la otra queda en el cliente, p. ej. no estaba).
        if (args.p_operacion === 'trabajo_recoger') tablas.trabajo_equipos.find((x) => x.id === 4)!.situacion = 'RECOGIDO'
        return { data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 }
      },
    })
    render(<MemoryRouter initialEntries={['/trabajos/53/recogida']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    await screen.findByRole('button', { name: 'Dar recepción de equipos' })
    // #322: se espera a saber que el servidor no admite la firma (el dispositivo puede recordar un «sí» anterior).
    await waitFor(() => expect(f.rpc.mock.calls.some(([fn]) => fn === 'fn_capacidad_justificantes')).toBe(true))
    await userEvent.click(screen.getByRole('button', { name: 'Dar recepción de equipos' }))
    await waitFor(async () => expect((await almacen.todas())[0]?.estado).toBe('REGISTRADA'))
    // Releída tras confirmarse: queda un bloque en el cliente y vuelve el botón (sin repetir la primera).
    expect(await screen.findByRole('button', { name: 'Dar recepción de equipos' })).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: 'Dar recepción de equipos' }))
    await waitFor(async () => expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_recoger')).toHaveLength(2))
    const [, segunda] = (await almacen.todas()).filter((a) => a.operacion === 'trabajo_recoger')
    expect(segunda.args.filas).toEqual([{ fila: 5, cantidad: 2, equipo: null }])
  })

  it('con un solo equipo sin identificar: tras anotarlo y confirmarse, desaparece el formulario', async () => {
    const tablas = tablasRecogida()
    Object.assign(tablas.v_trabajos_progreso.find((t) => t.trabajo_id === 52)!, { alcance_vigente: 1, sin_identificar: 1 })
    const almacen = new AlmacenMemoria()
    const f = clienteFalso({
      sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
      rpc: async (fn, args) => {
        if (fn === 'fn_capacidad_trabajo_recibir') return { data: false, error: null, status: 200 }
        if (args.p_operacion === 'trabajo_identificar') Object.assign(tablas.v_trabajos_progreso.find((t) => t.trabajo_id === 52)!, { identificados: 1, sin_identificar: 0 })
        return { data: { estado: 'APLICADA', resultado: 905, conflicto_id: null }, error: null, status: 200 }
      },
    })
    render(<MemoryRouter initialEntries={['/trabajos/52/recogida']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    const form = await screen.findByRole('form', { name: 'Identificar equipo' })
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio F')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    await waitFor(async () => expect((await ops(almacen))[0].estado).toBe('REGISTRADA'))
    expect(await screen.findByText('No quedan equipos sin identificar en este trabajo.')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Identificar equipo' })).toBeNull()
  })

  it('al cambiar de trabajo, el borrador sin enviar del anterior no pasa al nuevo', async () => {
    const almacen = new AlmacenMemoria()
    const f = clienteFalso({ sesionInicial: true, tablas: tablasRecogida(),
      perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }, rpc: async () => sinRed })
    function IrAB() {
      const ir = useNavigate()
      return <button onClick={() => ir('/trabajos/52/recogida')}>Ir al trabajo B</button>
    }
    render(
      <MemoryRouter initialEntries={['/trabajos/53/recogida']}>
        <App config={configOk} cliente={f.cliente} almacen={almacen} />
        <IrAB />
      </MemoryRouter>)
    // Trabajo A (53): borrador sin enviar.
    let form = await screen.findByRole('form', { name: 'Identificar equipo' })
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Modelo ficticio del A')
    await userEvent.type(within(form).getByLabelText('Número de serie'), 'FIC-A')

    // Cambio de ruta al trabajo B (52), en la misma pestaña.
    await userEvent.click(screen.getByRole('button', { name: 'Ir al trabajo B' }))
    expect(await screen.findByText('3 equipos previstos, 3 sin identificar')).toBeInTheDocument()
    form = screen.getByRole('form', { name: 'Identificar equipo' })
    expect(within(form).getByLabelText('Modelo')).toHaveValue('')
    expect(within(form).getByLabelText('Número de serie')).toHaveValue('')
    // #F-18: con el formulario vacío el botón se puede pulsar; dice qué falta y no anota nada.
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    expect(await screen.findByText(/Escribe el modelo del equipo/)).toBeInTheDocument()

    await userEvent.type(within(form).getByLabelText('Modelo'), 'Modelo ficticio del B')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
    const [a] = await ops(almacen)
    expect(a.args).toEqual({ trabajo_id: 52, modelo: 'Modelo ficticio del B', numero_serie: null, trabajo_equipo_id: 3, situacion: 'EN_CLIENTE', cantidad: 3 })
    expect(JSON.stringify(a)).not.toMatch(/del A|FIC-A/)
  })

  it('foto de la etiqueta: sin cobertura queda «Pendiente de enviar» en la cola; con cobertura, «Enviada»', async () => {
    const tablas = tablasRecogida()
    const almacen = new AlmacenMemoria()
    let red = false
    const registros: Record<string, unknown>[] = []
    const f = clienteFalso({
      sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
      subida: async (ruta) => red ? { data: { path: ruta }, error: null } : { data: null, error: { message: 'Failed to fetch' } },
      rpc: async (fn, args) => {
        if (!red) return sinRed
        if (fn === 'fn_foto_registrar') registros.push(args)
        return { data: 31, error: null, status: 200 }
      },
    })
    render(<MemoryRouter initialEntries={['/trabajos/53/recogida']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    const fila = (await screen.findByText(/Generador ficticio B · nº FIC-0003/)).closest('li') as HTMLElement
    const archivo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'etiqueta.jpg', { type: 'image/jpeg' })
    await userEvent.upload(within(fila).getByLabelText('Foto del equipo (entorno y estado)'), archivo)
    // #339: antes de enviarla, «Usar foto» o «Repetir»; hasta entonces no entra en la cola
    expect(within(fila).getByRole('group', { name: 'Foto sin enviar' })).toBeInTheDocument()
    expect((await almacen.todas()).filter((x) => x.operacion === 'foto_registrar')).toEqual([])
    await userEvent.click(within(fila).getByRole('button', { name: 'Usar foto' }))

    expect(await within(fila).findByText('Pendiente de enviar')).toBeInTheDocument()
    const [a] = (await ops(almacen)).filter((x) => x.operacion === 'foto_registrar')
    expect(a).toMatchObject({ estado: 'PENDIENTE', args: { tabla: 'trabajo_equipos', registro_id: 4 } })
    expect(a.descripcion).toBe('Foto · Generador ficticio B · 9001-03-01 · trabajo 53')
    expect(await almacen.leerFoto(a.clave)).not.toBeNull()          // la foto está guardada en el móvil

    red = true
    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(await within(fila).findByText('Enviada')).toBeInTheDocument()
    expect(registros).toEqual([{ p_clave: a.clave, p_ruta: `trabajo_equipos/4/${a.clave}.jpg` }])
    expect(await almacen.leerFoto(a.clave)).toBeNull()
  })

  it('#339: «Repetir» cambia la foto antes de enviarla y «Descartar» no deja nada en la cola', async () => {
    const almacen = new AlmacenMemoria()
    montarCon(almacen, 52)
    const fila = (await screen.findByText('3 sin identificar')).closest('li') as HTMLElement
    const primera = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'borrosa.jpg', { type: 'image/jpeg' })
    const segunda = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'buena.jpg', { type: 'image/jpeg' })
    await userEvent.upload(within(fila).getByLabelText('Foto del equipo (entorno y estado)'), primera)
    await userEvent.upload(within(fila).getByLabelText('Repetir'), segunda)
    expect(await almacen.todas()).toEqual([])
    await userEvent.click(within(fila).getByRole('button', { name: 'Usar foto' }))
    await waitFor(async () => expect((await almacen.todas()).filter((x) => x.operacion === 'foto_registrar')).toHaveLength(1))
    expect(within(fila).queryByRole('group', { name: 'Foto sin enviar' })).toBeNull()

    await userEvent.upload(within(fila).getByLabelText('Foto del equipo (entorno y estado)'), primera)
    await userEvent.click(within(fila).getByRole('button', { name: 'Descartar' }))
    expect(within(fila).queryByRole('group', { name: 'Foto sin enviar' })).toBeNull()
    expect((await almacen.todas()).filter((x) => x.operacion === 'foto_registrar')).toHaveLength(1)
  })

  it('una foto en un formato no admitido no entra en la cola y lo dice', async () => {
    const almacen = new AlmacenMemoria()
    montarCon(almacen, 52)
    const fila = (await screen.findByText('3 sin identificar')).closest('li') as HTMLElement
    const archivo = new File(['x'], 'etiqueta.gif', { type: 'image/gif' })
    await userEvent.upload(within(fila).getByLabelText('Foto del equipo (entorno y estado)'), archivo, { applyAccept: false })
    expect(await within(fila).findByRole('alert')).toHaveTextContent('Formato de foto no admitido')
    expect(await ops(almacen)).toEqual([])
  })

  it('administración también la usa: registra la recogida igual que el técnico', async () => {
    const { almacen } = montar(52, { rol: 'administracion' })
    expect(await screen.findByText('3 equipos previstos, 3 sin identificar')).toBeInTheDocument()
    await registrarRecogida()
    await waitFor(async () => expect((await ops(almacen)).map((a) => a.operacion)).toEqual(['trabajo_recoger']))
  })

  it('la oficina entra solo para recibir en el taller (#238): no recoge, no identifica, no cambia equipos', async () => {
    const { almacen } = montar(52, { rol: 'oficina' })
    await userEvent.click(await screen.findByRole('button', { name: 'Dar entrada en el taller: 3 sin identificar' }))
    expect(screen.queryByRole('button', { name: 'Dar recepción de equipos' })).toBeNull()
    expect(screen.queryByRole('heading', { name: /Identificar equipos/ })).toBeNull()
    const form = screen.getByRole('form', { name: 'Dar entrada en el taller: 3 sin identificar' })
    await userEvent.click(within(form).getByLabelText('Lo entrega el cliente en persona'))
    await userEvent.click(within(form).getByRole('button', { name: 'Dar entrada en el taller…' }))
    await waitFor(async () => expect((await ops(almacen)).map((a) => a.operacion)).toEqual(['trabajo_recibir']))
  })

  // 21/12: la oficina, al dar entrada, también hace la foto del equipo (fn_foto_permitida deja a la oficina en trabajo_equipos).
  it('la oficina hace la «Foto del equipo (entorno y estado)» de una fila al dar entrada: entra en la cola de fotos', async () => {
    const { almacen } = montar(52, { rol: 'oficina' })
    const fila = (await screen.findByRole('button', { name: 'Dar entrada en el taller: 3 sin identificar' })).closest('li') as HTMLElement
    expect(within(fila).getByText('Para ver dónde está instalado y en qué estado está.')).toBeInTheDocument()
    const archivo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'equipo.jpg', { type: 'image/jpeg' })
    await userEvent.upload(within(fila).getByLabelText('Foto del equipo (entorno y estado)'), archivo)
    await userEvent.click(within(fila).getByRole('button', { name: 'Usar foto' }))
    expect(await within(fila).findByText('Pendiente de enviar')).toBeInTheDocument()
    const fotos = (await ops(almacen)).filter((a) => a.operacion === 'foto_registrar')
    expect(fotos).toHaveLength(1)
    expect(fotos[0].args).toMatchObject({ tabla: 'trabajo_equipos', registro_id: 3 })
    // Sigue sin recoger ni identificar.
    expect(screen.queryByRole('button', { name: 'Dar recepción de equipos' })).toBeNull()
  })
})


describe('identificar sin duplicar: equipos conocidos y catálogo de modelos (#152)', () => {
  const CONOCIDOS = [
    { equipo_id: 911, modelo_id: 1, modelo: 'Generador ficticio A', numero_serie: 'FIC-0011', del_plan: true },
    { equipo_id: 912, modelo_id: 2, modelo: 'Generador ficticio B', numero_serie: null, del_plan: false },
  ]
  function montarAyuda(trabajo = 52) {
    const almacen = new AlmacenMemoria()
    const tablas = { ...tablasRecogida(), modelos_equipos: [
      { id: 1, nombre: 'Generador ficticio A', activo: true }, { id: 2, nombre: 'Generador ficticio B', activo: true }] }
    const f = clienteFalso({
      sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
      // Lectura de los conocidos: responde; el envío de la cola: sin cobertura (queda pendiente).
      rpc: async (fn) => (fn === 'fn_equipos_para_recogida' ? { data: CONOCIDOS, error: null, status: 200 } : sinRed),
    })
    render(<MemoryRouter initialEntries={[`/trabajos/${trabajo}/recogida`]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    return { almacen, f }
  }
  const identificaciones = async (almacen: AlmacenMemoria) =>
    (await ops(almacen)).filter((a) => a.operacion === 'trabajo_identificar').map((a) => a.args)

  // #F-18 (dictamen): «Es este» se apagaba justo cuando falta elegir bloque, así que su explicación
  // no llegaba a verse nunca. Ahora responde y lo dice.
  it('«Es este» sin elegir bloque: avisa de que falta elegir y no anota nada', async () => {
    const almacen = new AlmacenMemoria()
    const tablas = { ...tablasRecogida(), modelos_equipos: [
      { id: 1, nombre: 'Generador ficticio A', activo: true }, { id: 2, nombre: 'Generador ficticio B', activo: true }] }
    // Dos bloques sin identificar: uno en el cliente y otro en el taller.
    tablas.trabajo_equipos = tablas.trabajo_equipos.map((f) => f.id === 3 ? { ...f, cantidad: 2 } : f)
      .concat([{ ...tablas.trabajo_equipos.find((f) => f.id === 3)!, id: 11, cantidad: 1, situacion: 'EN_TALLER' }])
    const f = clienteFalso({
      sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
      rpc: async (fn) => (fn === 'fn_equipos_para_recogida' ? { data: CONOCIDOS, error: null, status: 200 } : sinRed),
    })
    render(<MemoryRouter initialEntries={['/trabajos/52/recogida']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    const lista = await screen.findByRole('list', { name: 'Equipos conocidos del centro' })
    const boton = within(lista).getByRole('button', { name: 'Es este: Generador ficticio A · nº FIC-0011' })
    expect(boton).toBeEnabled()
    await userEvent.click(boton)
    expect(await screen.findByRole('alert')).toHaveTextContent(/Elige primero cuáles estás identificando/)
    expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_identificar')).toHaveLength(0)
  })

  it('«Es este» anota el equipo conocido sin teclear y deja de ofrecerlo', async () => {
    const { almacen } = montarAyuda()
    const lista = await screen.findByRole('list', { name: 'Equipos conocidos del centro' })
    expect(within(lista).getByText(/Generador ficticio A · nº FIC-0011/)).toBeInTheDocument()
    expect(within(lista).getByText('Del plan')).toBeInTheDocument()
    await userEvent.click(within(lista).getByRole('button', { name: 'Es este: Generador ficticio A · nº FIC-0011' }))
    await waitFor(async () => expect(await identificaciones(almacen)).toEqual([
      { trabajo_id: 52, equipo_id: 911, modelo: 'Generador ficticio A', numero_serie: 'FIC-0011', trabajo_equipo_id: 3, situacion: 'EN_CLIENTE', cantidad: 3 },
    ]))
    expect(within(screen.getByRole('list', { name: 'Equipos conocidos del centro' })).queryByText(/FIC-0011/)).toBeNull()
  })

  it('si lo tecleado es un equipo de la lista, se anota ese (sin duplicar)', async () => {
    const { almacen } = montarAyuda()
    const form = await screen.findByRole('form', { name: 'Identificar equipo' })
    await screen.findByRole('list', { name: 'Equipos conocidos del centro' })
    await userEvent.type(within(form).getByLabelText('Modelo'), 'generador ficticio a')
    await userEvent.type(within(form).getByLabelText('Número de serie'), 'fic 0011')
    expect(within(form).getByText(/de la lista: se anota ese, sin duplicarlo/)).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    await waitFor(async () => expect(await identificaciones(almacen)).toEqual([
      { trabajo_id: 52, equipo_id: 911, modelo: 'Generador ficticio A', numero_serie: 'FIC-0011', trabajo_equipo_id: 3, situacion: 'EN_CLIENTE', cantidad: 3 },
    ]))
  })

  it('equipo nuevo: el modelo del catálogo va con su id; uno que no está avisa de que se revisará', async () => {
    const { almacen } = montarAyuda()
    const form = await screen.findByRole('form', { name: 'Identificar equipo' })
    await screen.findByRole('list', { name: 'Equipos conocidos del centro' })
    await userEvent.type(within(form).getByLabelText('Modelo'), 'GENERADOR FICTICIO B')
    expect(within(form).queryByText(/no está en la lista/)).toBeNull()
    expect(within(form).getByText(/Sin número de serie, administración lo revisará/)).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Número de serie'), 'FIC-0099')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    await waitFor(async () => expect(await identificaciones(almacen)).toHaveLength(1))
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Generdor ficticio Z')
    expect(within(form).getByText(/Ese modelo no está en la lista: se dará de alta y lo revisará administración/)).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    await waitFor(async () => expect(await identificaciones(almacen)).toEqual([
      { trabajo_id: 52, modelo: 'Generador ficticio B', numero_serie: 'FIC-0099', modelo_id: 2, trabajo_equipo_id: 3, situacion: 'EN_CLIENTE', cantidad: 3 },
      { trabajo_id: 52, modelo: 'Generdor ficticio Z', numero_serie: null, trabajo_equipo_id: 3, situacion: 'EN_CLIENTE', cantidad: 2 },
    ]))
  })
})

describe('intercambio en la visita y sustitución en incidencia (#177)', () => {
  const MODELOS = [{ id: 1, nombre: 'Generador ficticio A', activo: true }, { id: 2, nombre: 'Generador ficticio B', activo: true }]
  function montarCambio(trabajo: number, opciones: { rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }> } = {}) {
    const almacen = new AlmacenMemoria()
    const f = clienteFalso({
      sesionInicial: true, tablas: { ...tablasRecogida(), modelos_equipos: MODELOS },
      perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
      rpc: opciones.rpc ?? (async (fn) => (fn === 'fn_equipos_para_recogida' ? { data: [], error: null, status: 200 } : sinRed)),
    })
    render(<MemoryRouter initialEntries={[`/trabajos/${trabajo}/recogida`]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    return { almacen, f }
  }

  it('#282: con «Es la pegatina del taller» se anota KO- y sus 5 cifras; con otro formato avisa y no deja anotar', async () => {
    const { almacen } = montar(53)
    const form = await screen.findByRole('form', { name: 'Identificar equipo' })
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio C')
    await userEvent.click(within(form).getByLabelText(/Es la pegatina del taller/))
    await userEvent.type(within(form).getByLabelText('Número de serie'), '123')
    expect(within(form).getByRole('status')).toHaveTextContent('La pegatina del taller tiene 5 cifras, por ejemplo 00001.')
    // #F-18: al pulsar con la pegatina mal escrita, el error sale en rojo y no se anota nada.
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('La pegatina del taller tiene 5 cifras, por ejemplo 00001.')
    expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_identificar')).toHaveLength(0)
    await userEvent.clear(within(form).getByLabelText('Número de serie'))
    await userEvent.type(within(form).getByLabelText('Número de serie'), '00001')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    await waitFor(async () => expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_identificar')).toHaveLength(1))
    const [a] = (await almacen.todas()).filter((x) => x.operacion === 'trabajo_identificar')
    expect(a.args).toEqual({ trabajo_id: 53, modelo: 'Generador ficticio C', numero_serie: 'KO-00001', trabajo_equipo_id: 5, situacion: 'EN_CLIENTE', cantidad: 2 })
    expect(a.descripcion).toContain('pegatina 00001')
    expect(within(form).getByLabelText(/Es la pegatina del taller/)).not.toBeChecked()      // el formulario queda limpio
  })

  it('#282: una pegatina ya conocida se reconoce SOLA, aunque el modelo elegido sea otro o esté vacío (única en toda la empresa)', async () => {
    const conocidos = [{ equipo_id: 900, modelo_id: 1, modelo: 'Generador ficticio A', numero_serie: 'KO-00001', del_plan: true }]
    const { almacen } = montarCambio(53, { rpc: async (fn) => (fn === 'fn_equipos_para_recogida' ? { data: conocidos, error: null, status: 200 } : sinRed) })
    const form = await screen.findByRole('form', { name: 'Identificar equipo' })
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio B')           // otro modelo
    await userEvent.click(within(form).getByLabelText(/Es la pegatina del taller/))
    await userEvent.type(within(form).getByLabelText('Número de serie'), '00001')
    expect(within(form).getByRole('status')).toHaveTextContent('Es Generador ficticio A · pegatina 00001, de la lista: se anota ese, sin duplicarlo.')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    await waitFor(async () => expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_identificar')).toHaveLength(1))
    const [a] = (await almacen.todas()).filter((x) => x.operacion === 'trabajo_identificar')
    expect(a.args).toMatchObject({ trabajo_id: 53, equipo_id: 900, numero_serie: 'KO-00001' })   // el equipo existente, no uno nuevo
  })

  it('#282: con la pegatina conocida y el modelo vacío también se anota ese equipo', async () => {
    const conocidos = [{ equipo_id: 900, modelo_id: 1, modelo: 'Generador ficticio A', numero_serie: 'KO-00001', del_plan: true }]
    const { almacen } = montarCambio(53, { rpc: async (fn) => (fn === 'fn_equipos_para_recogida' ? { data: conocidos, error: null, status: 200 } : sinRed) })
    const form = await screen.findByRole('form', { name: 'Identificar equipo' })
    await userEvent.click(within(form).getByLabelText(/Es la pegatina del taller/))
    await userEvent.type(within(form).getByLabelText('Número de serie'), '00001')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    await waitFor(async () => expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_identificar')).toHaveLength(1))
    expect((await almacen.todas()).find((x) => x.operacion === 'trabajo_identificar')!.args).toMatchObject({ equipo_id: 900 })
  })

  it('#282: un número de fábrica sigue necesitando el mismo modelo para reconocerse', async () => {
    const conocidos = [{ equipo_id: 901, modelo_id: 1, modelo: 'Generador ficticio A', numero_serie: 'FIC-0001', del_plan: true }]
    montarCambio(53, { rpc: async (fn) => (fn === 'fn_equipos_para_recogida' ? { data: conocidos, error: null, status: 200 } : sinRed) })
    const form = await screen.findByRole('form', { name: 'Identificar equipo' })
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio B')
    await userEvent.type(within(form).getByLabelText('Número de serie'), 'FIC-0001')
    expect(within(form).queryByText(/de la lista: se anota ese/)).toBeNull()
  })

  it('#282: en un intercambio, la pegatina del que dejas también va como KO-', async () => {
    const { almacen } = montarCambio(56)
    await userEvent.click(await screen.findByRole('button', { name: 'Intercambiar equipo: Generador ficticio A · nº FIC-0004' }))
    const form = screen.getByRole('form', { name: 'Intercambiar equipo: Generador ficticio A · nº FIC-0004' })
    await userEvent.type(within(form).getByLabelText('Modelo del equipo que dejas'), 'generador ficticio b')
    await userEvent.click(within(form).getByLabelText(/Es la pegatina del taller/))
    await userEvent.type(within(form).getByLabelText('Número de serie del que dejas'), '00007')
    await userEvent.click(within(form).getByLabelText('Sí, se queda en el centro'))
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar intercambio' }))
    await waitFor(async () => expect(await almacen.todas()).toHaveLength(1))
    expect((await almacen.todas())[0].args).toMatchObject({ numero_serie: 'KO-00007' })
  })

  it('mantenimiento: «Intercambiar equipo» anota retirado y dejado (modelo del catálogo + serie) en la cola', async () => {
    const { almacen } = montarCambio(56)
    await screen.findByText('2 equipos identificados')
    expect(screen.queryByRole('button', { name: /^Sustituir equipo/ })).toBeNull()
    await userEvent.click(await screen.findByRole('button', { name: 'Intercambiar equipo: Generador ficticio A · nº FIC-0004' }))
    const form = screen.getByRole('form', { name: 'Intercambiar equipo: Generador ficticio A · nº FIC-0004' })
    const enviar = within(form).getByRole('button', { name: 'Anotar intercambio' })
    expect(enviar).toBeDisabled()                       // modelo y serie obligatorios
    await userEvent.type(within(form).getByLabelText('Modelo del equipo que dejas'), 'generador ficticio b')
    expect(enviar).toBeDisabled()
    await userEvent.type(within(form).getByLabelText('Número de serie del que dejas'), 'FIC-0099')
    await userEvent.click(within(form).getByLabelText('Sí, se queda en el centro'))
    await userEvent.click(enviar)
    await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
    const [a] = await ops(almacen)
    expect(a).toMatchObject({ operacion: 'trabajo_equipo_intercambiar', estado: 'PENDIENTE' })
    expect(a.args).toMatchObject({
      trabajo_id: 56, trabajo_equipo_id: 7, equipo_retirado_id: 904, modelo: 'Generador ficticio B', modelo_id: 2, numero_serie: 'FIC-0099' })
    expect(String(a.args.fecha)).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    // La fila ya no se vuelve a ofrecer (queda anotada) y la otra sigue disponible.
    expect(await screen.findByText('Intercambio')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Intercambiar equipo: Generador ficticio A · nº FIC-0004' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Intercambiar equipo: Generador ficticio A · nº FIC-0005' })).toBeInTheDocument()
  })

  it('un trabajo puede mezclar: intercambiar una unidad no impide recoger el resto', async () => {
    const { almacen } = montarCambio(56)
    await userEvent.click(await screen.findByRole('button', { name: 'Intercambiar equipo: Generador ficticio A · nº FIC-0004' }))
    const form = screen.getByRole('form', { name: /^Intercambiar equipo/ })
    await userEvent.type(within(form).getByLabelText('Modelo del equipo que dejas'), 'Generador ficticio B')
    await userEvent.type(within(form).getByLabelText('Número de serie del que dejas'), 'FIC-0098')
    await userEvent.click(within(form).getByLabelText('Sí, se queda en el centro'))
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar intercambio' }))
    await registrarRecogida()
    await waitFor(async () => expect((await ops(almacen)).map((a) => a.operacion).sort())
      .toEqual(['trabajo_equipo_intercambiar', 'trabajo_recoger']))
  })

  it('un modelo que no está en la lista se avisa y se manda por nombre (sin modelo_id)', async () => {
    const { almacen } = montarCambio(56)
    await userEvent.click(await screen.findByRole('button', { name: 'Intercambiar equipo: Generador ficticio A · nº FIC-0005' }))
    const form = screen.getByRole('form', { name: /^Intercambiar equipo/ })
    await userEvent.type(within(form).getByLabelText('Modelo del equipo que dejas'), 'Generador ficticio Nuevo')
    expect(within(form).getByText(/Ese modelo no está en la lista/)).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Número de serie del que dejas'), 'FIC-0077')
    await userEvent.click(within(form).getByLabelText('Sí, se queda en el centro'))
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar intercambio' }))
    await waitFor(async () => expect((await ops(almacen))[0]?.args).toMatchObject({ modelo: 'Generador ficticio Nuevo', numero_serie: 'FIC-0077' }))
    expect((await ops(almacen))[0].args).not.toHaveProperty('modelo_id')
  })

  it('sin cobertura, abriendo un trabajo ya leído antes: sale la copia y se anota el intercambio (#197)', async () => {
    montar(56)                                   // con cobertura: se guarda la copia en el móvil
    await screen.findByText('2 equipos identificados')
    cleanup()                                    // (sin borrar localStorage)
    const { almacen } = montar(56, { sinRed: true })
    expect(await screen.findByText(/Sin conexión: equipos según la lectura de las/)).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Intercambiar equipo: Generador ficticio A · nº FIC-0004' }))
    const form = screen.getByRole('form', { name: 'Intercambiar equipo: Generador ficticio A · nº FIC-0004' })
    await userEvent.type(within(form).getByLabelText('Modelo del equipo que dejas'), 'Generador ficticio B')
    await userEvent.type(within(form).getByLabelText('Número de serie del que dejas'), 'FIC-0091')
    await userEvent.click(within(form).getByLabelText('Sí, se queda en el centro'))
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar intercambio' }))
    await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
    const [a] = await ops(almacen)
    expect(a).toMatchObject({ operacion: 'trabajo_equipo_intercambiar', estado: 'PENDIENTE' })
    expect(a.args).toMatchObject({ trabajo_id: 56, numero_serie: 'FIC-0091' })
  })

  it('sin cobertura y sin copia (trabajo nunca leído): solo deja anotar la recogida, sin formulario de cambio', async () => {
    montar(56, { sinRed: true })
    expect(await screen.findByText(/Sin conexión no se pueden leer los equipos del trabajo\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Intercambiar equipo/ })).toBeNull()
  })

  it('reparación (incidencia): «Sustituir equipo», sin fecha de visita, y no ofrece intercambiar', async () => {
    const { almacen } = montarCambio(57)
    await screen.findByText('1 equipo identificado')
    expect(screen.queryByRole('button', { name: /^Intercambiar equipo/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Sustituir equipo: Generador ficticio B · nº FIC-0006' }))
    const form = screen.getByRole('form', { name: 'Sustituir equipo: Generador ficticio B · nº FIC-0006' })
    expect(within(form).getByText(/No cuenta como mantenimiento/)).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Modelo del equipo que dejas'), 'Generador ficticio A')
    await userEvent.type(within(form).getByLabelText('Número de serie del que dejas'), 'FIC-0090')
    await userEvent.click(within(form).getByLabelText('No, es un préstamo: vuelve'))
    expect(within(form).getByText(/no entra en el mantenimiento del plan/)).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar sustitución' }))
    await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
    const [a] = await ops(almacen)
    expect(a.operacion).toBe('trabajo_equipo_sustituir')
    expect(a.args).toEqual({
      trabajo_id: 57, trabajo_equipo_id: 9, equipo_retirado_id: 906, modelo: 'Generador ficticio A', modelo_id: 1, numero_serie: 'FIC-0090',
      cobertura: 'TEMPORAL' })
  })

  it('BD-17: la cobertura se pregunta siempre, sin opción marcada; sin elegirla no se anota nada', async () => {
    const { almacen } = montarCambio(57)
    await userEvent.click(await screen.findByRole('button', { name: 'Sustituir equipo: Generador ficticio B · nº FIC-0006' }))
    const form = screen.getByRole('form', { name: 'Sustituir equipo: Generador ficticio B · nº FIC-0006' })
    const grupo = within(form).getByRole('group', { name: '¿Este equipo se queda en el centro?' })
    for (const r of within(grupo).getAllByRole('radio')) expect(r).not.toBeChecked()
    await userEvent.type(within(form).getByLabelText('Modelo del equipo que dejas'), 'Generador ficticio A')
    await userEvent.type(within(form).getByLabelText('Número de serie del que dejas'), 'FIC-0090')
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar sustitución' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('se queda en el centro o es un préstamo')
    expect(await ops(almacen)).toHaveLength(0)
    await userEvent.click(within(form).getByLabelText('Sí, se queda en el centro'))
    expect(within(form).getByText(/entra en el mantenimiento del plan/)).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar sustitución' }))
    await waitFor(async () => expect((await ops(almacen))[0]?.args).toMatchObject({ cobertura: 'SE_QUEDA' }))
  })

  it('intercambio ya hecho: muestra el retirado (al almacén) y no vuelve a ofrecer cambiar esa fila', async () => {
    montarCambio(58)
    expect(await screen.findByTestId('equipo-retirado')).toHaveTextContent('retirado Generador ficticio A · nº FIC-0007, que va al almacén')
    expect(screen.queryByRole('button', { name: /^Intercambiar equipo/ })).toBeNull()
  })

  it('si el servidor rechaza la operación, lo dice y deja repetirla', async () => {
    const { almacen } = montarCambio(56, { rpc: async (fn) => (fn === 'fn_equipos_para_recogida'
      ? { data: [], error: null, status: 200 }
      : { data: null, error: { message: 'El equipo dejado ya pertenece al plan', code: 'P0001' }, status: 400 }) })
    await userEvent.click(await screen.findByRole('button', { name: 'Intercambiar equipo: Generador ficticio A · nº FIC-0004' }))
    const form = screen.getByRole('form', { name: /^Intercambiar equipo/ })
    await userEvent.type(within(form).getByLabelText('Modelo del equipo que dejas'), 'Generador ficticio B')
    await userEvent.type(within(form).getByLabelText('Número de serie del que dejas'), 'FIC-0004')
    await userEvent.click(within(form).getByLabelText('Sí, se queda en el centro'))
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar intercambio' }))
    await waitFor(async () => expect((await ops(almacen))[0]?.estado).toBe('RECHAZADA'))
    expect(await screen.findByText(/No se aplicó «Intercambio»/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Intercambiar equipo: Generador ficticio A · nº FIC-0004' })).toBeInTheDocument()
  })
  describe('#238 · Dar entrada en el taller', () => {
    it('mensajería del cliente: anota «trabajo_recibir» con origen y notas en la cola, y deja de ofrecerlo', async () => {
      const { almacen } = montar(51)
      await userEvent.click(await screen.findByRole('button', { name: 'Dar entrada en el taller: Generador ficticio A · nº FIC-0001' }))
      const form = screen.getByRole('form', { name: 'Dar entrada en el taller: Generador ficticio A · nº FIC-0001' })
      expect(within(form).getByRole('button', { name: 'Dar entrada en el taller…' })).toBeDisabled()     // sin origen
      expect(within(form).queryByLabelText(/Cuántos han llegado/)).toBeNull()                    // identificado: uno
      await userEvent.click(within(form).getByLabelText('Mensajería del cliente'))
      await userEvent.type(within(form).getByLabelText(/Notas/), 'Caja ficticia')
      await userEvent.click(within(form).getByRole('button', { name: 'Dar entrada en el taller…' }))
      await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
      const [a] = await ops(almacen)
      expect(a).toMatchObject({ operacion: 'trabajo_recibir', estado: 'PENDIENTE' })
      expect(a.args).toEqual({ trabajo_id: 51, trabajo_equipo_id: 1, cantidad: null, origen_entrada: 'MENSAJERIA_CLIENTE', notas: 'Caja ficticia' })
      expect(screen.queryByRole('button', { name: 'Dar entrada en el taller: Generador ficticio A · nº FIC-0001' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Dar entrada en el taller: Generador ficticio A' })).toBeInTheDocument()
    })

    it('30/12: un equipo ya recogido entra de una pulsación, traído por el técnico y sin preguntar cómo ha llegado', async () => {
      const { almacen } = montar(55)
      await userEvent.click(await screen.findByRole('button', { name: 'Dar entrada en el taller: 1 sin identificar' }))
      expect(screen.queryByRole('radio', { name: 'Lo trae el técnico' })).toBeNull()
      await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
      expect((await ops(almacen))[0].args).toEqual({ trabajo_id: 55, trabajo_equipo_id: 6, cantidad: null, origen_entrada: 'TECNICO', notas: null })
    })

    it('30/12: un bloque recogido sin identificar solo pregunta cuántos han llegado', async () => {
      const tablas = tablasRecogida()
      tablas.trabajo_equipos.find((x) => x.id === 3)!.situacion = 'RECOGIDO'
      const { almacen } = montar(52, { tablas })
      await userEvent.click(await screen.findByRole('button', { name: 'Dar entrada en el taller: 3 sin identificar' }))
      const form = screen.getByRole('form', { name: 'Dar entrada en el taller: 3 sin identificar' })
      expect(within(form).queryByRole('radio')).toBeNull()
      const cuantos = within(form).getByLabelText(/Cuántos han llegado/)
      await userEvent.clear(cuantos); await userEvent.type(cuantos, '2')
      await userEvent.click(within(form).getByRole('button', { name: 'Dar entrada en el taller…' }))
      await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
      expect((await ops(almacen))[0].args).toMatchObject({ trabajo_equipo_id: 3, cantidad: 2, origen_entrada: 'TECNICO' })
    })

    it('bloque: se reciben solo los que llegan (2 de 3); «Otro» exige nota; cantidad fuera de rango no vale', async () => {
      const { almacen } = montar(52)
      await userEvent.click(await screen.findByRole('button', { name: 'Dar entrada en el taller: 3 sin identificar' }))
      const form = screen.getByRole('form', { name: 'Dar entrada en el taller: 3 sin identificar' })
      await userEvent.click(within(form).getByLabelText('Otro'))
      expect(within(form).getByRole('button', { name: 'Dar entrada en el taller…' })).toBeDisabled()
      await userEvent.click(within(form).getByLabelText('Recogida pedida a nuestra agencia'))
      const cuantos = within(form).getByLabelText(/Cuántos han llegado/)
      await userEvent.clear(cuantos); await userEvent.type(cuantos, '4')
      expect(within(form).getByRole('button', { name: 'Dar entrada en el taller…' })).toBeDisabled()
      await userEvent.clear(cuantos); await userEvent.type(cuantos, '2')
      await userEvent.click(within(form).getByRole('button', { name: 'Dar entrada en el taller…' }))
      await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
      expect((await ops(almacen))[0].args).toMatchObject({ trabajo_equipo_id: 3, cantidad: 2, origen_entrada: 'RECOGIDA_AGENCIA' })
    })

    it('la comprobación todavía pendiente no bloquea la recogida ni la identificación', async () => {
      const almacen = new AlmacenMemoria()
      const f = clienteFalso({ sesionInicial: true, tablas: tablasRecogida(),
        perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
        rpc: async (fn) => fn === 'fn_capacidad_trabajo_recibir' ? new Promise(() => {}) : sinRed })
      render(<MemoryRouter initialEntries={['/trabajos/52/recogida']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
      expect(await screen.findByRole('form', { name: 'Identificar equipo' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /^Dar entrada en el taller/ })).toBeNull()
      await registrarRecogida()
      await waitFor(async () => expect((await ops(almacen)).map((a) => a.operacion)).toEqual(['trabajo_recoger']))
    })

    it('antes de la migración conserva la recepción del bloque entero por el paso 1', async () => {
      const { almacen, f } = montar(52, { servidorAnterior: true })
      await userEvent.click(await screen.findByRole('button', { name: 'Dar entrada en el taller: 3 sin identificar' }))
      const form = screen.getByRole('form', { name: 'Dar entrada en el taller: 3 sin identificar' })
      expect(within(form).queryByLabelText(/Cuántos han llegado/)).toBeNull()
      expect(within(form).getByText(/Se reciben los 3 a la vez/)).toBeInTheDocument()
      await userEvent.click(within(form).getByLabelText('Mensajería'))
      await userEvent.click(within(form).getByRole('button', { name: 'Dar entrada en el taller…' }))
      await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
      const [a] = await ops(almacen)
      expect(a).toMatchObject({ operacion: 'trabajo_equipo_situacion', args: {
        trabajo_id: 52, trabajo_equipo_id: 3, situacion: 'EN_TALLER', nota: 'Recibido en taller · Mensajería',
      } })
      expect(f.rpc.mock.calls.map(([fn]) => fn)).not.toContain('fn_trabajo_recibir')
    })

    it('antes de la migración no admite acceso directo de oficina a la recepción', async () => {
      const { almacen } = montar(52, { rol: 'oficina', servidorAnterior: true })
      expect(await screen.findByRole('heading', { name: 'Recepción en taller no disponible' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /^Dar entrada en el taller/ })).toBeNull()
      expect(await ops(almacen)).toHaveLength(0)
    })

    it('no se ofrece en un trabajo que se hace en el centro ni en filas ya entregadas', async () => {
      montar(54)
      await screen.findByRole('heading', { name: /T-00054/ })
      expect(screen.queryByRole('button', { name: /^Dar entrada en el taller/ })).toBeNull()
      cleanup()
      montar(58)
      await screen.findByRole('heading', { name: /T-00058/ })
      expect(screen.queryByRole('button', { name: /^Dar entrada en el taller/ })).toBeNull()
    })

    it('sin cobertura, con la copia del trabajo: se anota igual y queda pendiente de enviar', async () => {
      montar(55)
      await screen.findByRole('button', { name: 'Dar entrada en el taller: 1 sin identificar' })
      cleanup()
      const { almacen } = montar(55, { sinRed: true })
      expect(await screen.findByText(/Sin conexión: equipos según la lectura de las/)).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Dar entrada en el taller: 1 sin identificar' }))
      await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
      expect((await ops(almacen))[0]).toMatchObject({ operacion: 'trabajo_recibir', estado: 'PENDIENTE' })
    })
  })
})

describe('#320 · justificante de la recogida', () => {
  const ctx = { setTransform: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), save: vi.fn(), restore: vi.fn() }
  afterEach(() => { vi.restoreAllMocks() })

  it('el cliente ve los equipos y firma; la recogida y su justificante quedan en la cola, en ese orden', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob(['png ficticio'], { type: 'image/png' })) })
    const { almacen } = montar(53)
    expect(await screen.findByText('1 identificado y 2 sin identificar (3 previstos)')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Los he recogido yo en el cliente' }))
    const panel = screen.getByRole('group', { name: 'Justificante de recogida' })
    expect(within(panel).getByText('3 equipos:')).toBeInTheDocument()
    // Decisión del 13/12: en la recogida de un mantenimiento, el cliente ve lo que acepta al firmar
    expect(within(panel).getByText('Con su firma, el cliente confirma la recogida de los equipos indicados y acepta el pedido de renovación de su plan de mantenimiento. Los equipos podrán sustituirse por otros revisados equivalentes.')).toBeInTheDocument()
    expect(within(panel).getByRole('list', { name: 'Equipos del justificante' })).toHaveTextContent('Generador ficticio B · nº FIC-0003Sin identificar × 2')
    // Cancelar no anota nada
    await userEvent.click(within(panel).getByRole('button', { name: 'Cancelar' }))
    expect(await almacen.todas()).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Los he recogido yo en el cliente' }))
    const c = screen.getByRole('img', { name: 'Firma del cliente (con el dedo)' })
    fireEvent.pointerDown(c, { clientX: 5, clientY: 5, pointerId: 1 })
    fireEvent.pointerMove(c, { clientX: 30, clientY: 20, pointerId: 1 })
    fireEvent.pointerUp(c, { pointerId: 1 })
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar recogida' }))
    await waitFor(async () => expect(await almacen.todas()).toHaveLength(2))
    const [r, j] = await almacen.todas()
    expect(r).toMatchObject({ operacion: 'trabajo_recoger', args: { trabajo_id: 53 } })
    expect(j).toMatchObject({ operacion: 'justificante_registrar', descripcion: 'Justificante de recogida (firmado) · 9001-03-01 · trabajo 53',
      args: { operacion: r.clave, trabajo_id: 53, tipo: 'RECOGIDA', cantidad: 3, firmado: true } })
    // Revisión de 7efbf50: viaja exactamente lo que vio el cliente (no lo que haya en la ficha al sincronizar).
    expect(j.args.vistos).toMatchObject([{ texto: 'Generador ficticio B · nº FIC-0003', cantidad: 1 }, { texto: 'Sin identificar', cantidad: 2 }])
    expect((j.args.vistos as { equipo_id?: number }[])[0].equipo_id).toEqual(expect.any(Number))
    // #322: el texto exacto que vio y aceptó el cliente viaja con el justificante.
    expect(typeof j.args.texto).toBe('string')
    expect(String(j.args.texto)).toMatch(/^(Con su firma|La firma acredita)/)
    expect(j.orden).toBeGreaterThan(r.orden)
    expect(await almacen.leerFoto(j.clave)).toMatchObject({ tipo: 'image/png' })
    expect(await screen.findByText(/Recogida anotada con la firma del cliente/)).toBeInTheDocument()
  })

  it('P1 sobre b0d5438: la lista se fija al empezar la firma; si cambia mientras se firma, avisa sin bloquear y guarda lo que vio el cliente', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob(['png ficticio'], { type: 'image/png' })) })
    const firmar = () => {
      const c = screen.getByRole('img', { name: 'Firma del cliente (con el dedo)' })
      fireEvent.pointerDown(c, { clientX: 5, clientY: 5, pointerId: 1 })
      fireEvent.pointerMove(c, { clientX: 30, clientY: 20, pointerId: 1 })
      fireEvent.pointerUp(c, { pointerId: 1 })
    }
    const identificarOtro = async (modelo: string, serie: string) => {
      const form = screen.getByRole('form', { name: 'Identificar equipo' })
      await userEvent.type(within(form).getByLabelText('Modelo'), modelo)
      await userEvent.type(within(form).getByLabelText('Número de serie'), serie)
      await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    }
    const panel = () => screen.getByRole('group', { name: 'Justificante de recogida' })
    const vistos = async () => ((await almacen.todas()).find((a) => a.operacion === 'justificante_registrar')!.args.vistos as { texto: string; cantidad: number }[])
      .map((v) => [v.texto, v.cantidad])
    const { almacen } = montar(53)
    expect(await screen.findByText('1 identificado y 2 sin identificar (3 previstos)')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Los he recogido yo en el cliente' }))
    firmar()
    await identificarOtro('Generador ficticio C', 'FIC-0009')          // cambia la lista mientras se firma
    // Se sigue enseñando la instantánea; aviso informativo, sin bloquear
    expect(within(panel()).getByRole('list', { name: 'Equipos del justificante' })).toHaveTextContent('Generador ficticio B · nº FIC-0003Sin identificar × 2')
    expect(await screen.findByText(/La lista de equipos ha cambiado mientras el cliente firmaba/)).toBeInTheDocument()
    expect(within(panel()).getByRole('button', { name: 'Confirmar recogida' })).toBeEnabled()
    await userEvent.click(within(panel()).getByRole('button', { name: 'Confirmar recogida' }))
    await waitFor(async () => expect((await almacen.todas()).filter((a) => a.operacion === 'justificante_registrar')).toHaveLength(1))
    // El justificante guarda exactamente lo que vio el cliente (no la lista nueva)
    expect(await vistos()).toEqual([['Generador ficticio B · nº FIC-0003', 1], ['Sin identificar', 2]])
    expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_recoger')).toHaveLength(1)
  })

  it('P1 sobre b0d5438: «Pedir firma nueva» enseña y guarda la lista actual, con el trazo borrado', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob(['png ficticio'], { type: 'image/png' })) })
    const firmar = () => {
      const c = screen.getByRole('img', { name: 'Firma del cliente (con el dedo)' })
      fireEvent.pointerDown(c, { clientX: 5, clientY: 5, pointerId: 1 })
      fireEvent.pointerMove(c, { clientX: 30, clientY: 20, pointerId: 1 })
      fireEvent.pointerUp(c, { pointerId: 1 })
    }
    const { almacen } = montar(53)
    expect(await screen.findByText('1 identificado y 2 sin identificar (3 previstos)')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Los he recogido yo en el cliente' }))
    firmar()
    const form = screen.getByRole('form', { name: 'Identificar equipo' })
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio C')
    await userEvent.type(within(form).getByLabelText('Número de serie'), 'FIC-0009')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar equipo (alta)' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Pedir firma nueva con la lista actual' }))
    const panel = screen.getByRole('group', { name: 'Justificante de recogida' })
    expect(within(panel).getByRole('list', { name: 'Equipos del justificante' }))
      .toHaveTextContent('Generador ficticio B · nº FIC-0003Generador ficticio C · nº FIC-0009Sin identificar')
    expect(within(panel).getByRole('button', { name: 'Confirmar recogida' })).toBeDisabled()     // trazo borrado
    firmar()
    await userEvent.click(within(panel).getByRole('button', { name: 'Confirmar recogida' }))
    await waitFor(async () => expect((await almacen.todas()).filter((a) => a.operacion === 'justificante_registrar')).toHaveLength(1))
    const j = (await almacen.todas()).find((a) => a.operacion === 'justificante_registrar')!
    expect((j.args.vistos as { texto: string; cantidad: number }[]).map((v) => [v.texto, v.cantidad])).toEqual([
      ['Generador ficticio B · nº FIC-0003', 1], ['Generador ficticio C · nº FIC-0009', 1], ['Sin identificar', 1],
    ])
  })
})

// #322: falla SOLO el guardado local del justificante después de anotar la recogida.
describe('#322 · recuperar el justificante de una recogida ya anotada', () => {
  const ctx = { setTransform: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), save: vi.fn(), restore: vi.fn() }
  afterEach(() => { vi.restoreAllMocks() })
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

  it('la recogida queda una vez; se vuelve a firmar y se anota solo el justificante, enlazado a esa recogida', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob(['png ficticio'], { type: 'image/png' })) })
    const almacen = new AlmacenSinEspacio()
    montarCon(almacen, 53)
    expect(await screen.findByText('1 identificado y 2 sin identificar (3 previstos)')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Dar recepción de equipos' }))
    firmar()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar recogida' }))
    expect(await screen.findByText(/La recogida ha quedado anotada, pero no se ha podido guardar el justificante/)).toBeInTheDocument()
    expect((await almacen.todas()).map((a) => a.operacion)).toEqual(['trabajo_recoger'])
    expect(screen.queryByRole('button', { name: 'Dar recepción de equipos' })).toBeNull()        // no se puede repetir la recogida
    const falta = screen.getByRole('heading', { name: 'Falta el justificante' }).closest('section') as HTMLElement
    await userEvent.click(within(falta).getByRole('button', { name: 'Firmar el justificante' }))
    expect(within(falta).getByText('3 equipos:')).toBeInTheDocument()
    // P1 sobre 7654c85: al volver a firmar se enseña el MISMO texto que vio el cliente (el de la recogida de un mantenimiento)
    expect(within(falta).getByText(TEXTO_RECOGIDA_MANTENIMIENTO)).toBeInTheDocument()
    expect(within(falta).queryByText(/no es la aceptación de un presupuesto/)).toBeNull()
    firmar()
    await userEvent.click(within(falta).getByRole('button', { name: 'Guardar justificante' }))
    await waitFor(async () => expect(await almacen.todas()).toHaveLength(2))
    const [r, j] = await almacen.todas()
    expect(j).toMatchObject({ operacion: 'justificante_registrar', args: { operacion: r.clave, tipo: 'RECOGIDA', cantidad: 3, firmado: true } })
    // Dictamen R13 sobre f517ffe (P1): el texto que se enseñó en la nueva firma llega al registro.
    expect(j.args.texto).toBe(TEXTO_RECOGIDA_MANTENIMIENTO)
    expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_recoger')).toHaveLength(1)   // una sola recogida
    expect(j.orden).toBeGreaterThan(r.orden)
    expect(await almacen.leerFoto(j.clave)).toMatchObject({ tipo: 'image/png' })
  })

  it('P1 sobre 7654c85: un pendiente antiguo sin texto sigue siendo recuperable y enseña el texto general (sin suponer aceptación)', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob(['png ficticio'], { type: 'image/png' })) })
    const almacen = new AlmacenSinEspacio()
    montarCon(almacen, 53)
    expect(await screen.findByText('1 identificado y 2 sin identificar (3 previstos)')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Dar recepción de equipos' }))
    firmar()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar recogida' }))
    expect(await screen.findByText(/no se ha podido guardar el justificante/)).toBeInTheDocument()
    // Se simula un pendiente guardado por una versión anterior (sin el campo «texto»)
    const r = (await almacen.todas())[0]
    const clave = `ko-mto-justificante-pendiente:${r.clave}`
    const antiguo = JSON.parse(localStorage.getItem(clave)!) as Record<string, unknown>
    delete antiguo.texto
    localStorage.setItem(clave, JSON.stringify(antiguo))
    cleanup()
    montarCon(almacen, 53)
    const falta = (await screen.findByRole('heading', { name: 'Falta el justificante' })).closest('section') as HTMLElement
    await userEvent.click(within(falta).getByRole('button', { name: 'Firmar el justificante' }))
    expect(within(falta).getByText(/La firma acredita esta recogida de estos equipos; no es la aceptación de un presupuesto\./)).toBeInTheDocument()
    expect(within(falta).queryByText(TEXTO_RECOGIDA_MANTENIMIENTO)).toBeNull()
    firmar()
    await userEvent.click(within(falta).getByRole('button', { name: 'Guardar justificante' }))
    await waitFor(async () => expect((await almacen.todas()).filter((a) => a.operacion === 'justificante_registrar')).toHaveLength(1))
    expect((await almacen.todas()).filter((a) => a.operacion === 'trabajo_recoger')).toHaveLength(1)
    // Se guarda el texto general que se acaba de enseñar, no la cláusula de mantenimiento (sin aceptación supuesta).
    const j = (await almacen.todas()).find((a) => a.operacion === 'justificante_registrar')!
    expect(j.args.texto).toBe('La firma acredita esta recogida de estos equipos; no es la aceptación de un presupuesto.')
  })
})

describe('#322 · dictamen R13 sobre f517ffe (P0): la firma acredita solo lo que se lleva ESTA recogida', () => {
  it('segunda recogida: el cliente ve y firma solo lo que sigue en el cliente, no lo ya recogido', async () => {
    const almacen = new AlmacenMemoria()
    const tablas = tablasRecogida()
    // Una recogida anterior ya se llevó el equipo identificado (fila 4); quedan 2 sin identificar en el cliente (fila 5).
    tablas.trabajo_equipos.find((x) => x.id === 4)!.situacion = 'RECOGIDO'
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
      rpc: async () => sinRed })
    render(<MemoryRouter initialEntries={['/trabajos/53/recogida']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    await userEvent.click(await screen.findByRole('button', { name: 'Dar recepción de equipos' }))
    const panel = screen.getByRole('group', { name: 'Justificante de recogida' })
    expect(within(panel).getByRole('list', { name: 'Equipos del justificante' })).toHaveTextContent('Sin identificar × 2')
    expect(within(panel).getByRole('list', { name: 'Equipos del justificante' })).not.toHaveTextContent('Generador ficticio B')
    await userEvent.click(within(panel).getByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar recogida' }))
    await waitFor(async () => expect((await almacen.todas()).filter((a) => a.operacion === 'justificante_registrar')).toHaveLength(1))
    const r = (await almacen.todas()).find((a) => a.operacion === 'trabajo_recoger')!
    const j = (await almacen.todas()).find((a) => a.operacion === 'justificante_registrar')!
    expect(r.args.filas).toEqual([{ fila: 5, cantidad: 2, equipo: null }])
    expect(j.args).toMatchObject({ operacion: r.clave, filas: [5], cantidad: 2 })
    expect((j.args.vistos as { texto: string; cantidad: number }[]).map((v) => [v.texto, v.cantidad])).toEqual([['Sin identificar', 2]])
  })
})

// F1 (P2-3 de #450): el bloqueo de una parada cancelada por la oficina, con las dos fuentes por separado.
describe('Recogida · parada cancelada por la oficina (F1c)', () => {
  const TEC = '00000000-0000-4000-8000-000000000001'
  const ctx = { setTransform: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), save: vi.fn(), restore: vi.fn() }
  const firmar = () => {
    const c = screen.getByRole('img', { name: 'Firma del cliente (con el dedo)' })
    fireEvent.pointerDown(c, { clientX: 5, clientY: 5, pointerId: 1 })
    fireEvent.pointerMove(c, { clientX: 30, clientY: 20, pointerId: 1 })
    fireEvent.pointerUp(c, { pointerId: 1 })
  }
  function montarTardia(almacen: AlmacenMemoria) {
    const f = clienteFalso({ sesionInicial: true, tablas: tablasRecogida(), perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }, rpc: async () => sinRed })
    const soltar = retrasarParadas(f.cliente, 77)
    render(<MemoryRouter initialEntries={['/trabajos/53/recogida?parada=77']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    return soltar
  }
  afterEach(() => { localStorage.clear() })

  it('solo con la copia de la ruta guardada en el móvil (la base no dice nada): aviso y «Registrar recogida» desactivado', async () => {
    guardarRutaConCancelada(TEC, hoyEnEspana(), { id: 77, accion: 'RECOGIDA', trabajo_id: 53, cancelada_en: '2026-12-15T08:00:00Z' })
    const { almacen } = montar(53, { query: '?parada=77' })     // tablasRecogida no tiene `paradas`: la base no contesta nada
    await screen.findByText('1 identificado y 2 sin identificar (3 previstos)')
    expect(screen.getByRole('alert')).toHaveTextContent('La oficina ha cancelado esta parada')
    expect(screen.getByRole('alert')).toHaveTextContent('Desde aquí no se puede registrar la recogida.')     // F1d (3): dice solo lo que bloquea
    expect(screen.getByRole('button', { name: 'Dar recepción de equipos' })).toBeDisabled()
    expect(await ops(almacen)).toHaveLength(0)
  })

  it('con la firma abierta, si llega que la parada está cancelada: «Confirmar recogida» se desactiva y no anota nada', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob(['png ficticio'], { type: 'image/png' })) })
    const almacen = new AlmacenMemoria()
    const soltar = montarTardia(almacen)
    await userEvent.click(await screen.findByRole('button', { name: 'Dar recepción de equipos' }))    // la base aún no ha contestado: se abre la firma
    firmar()
    expect(screen.getByRole('button', { name: 'Confirmar recogida' })).toBeEnabled()
    await soltar('2026-12-15T08:00:00Z')
    expect(await screen.findByRole('alert')).toHaveTextContent('La oficina ha cancelado esta parada')
    expect(screen.getByRole('button', { name: 'Confirmar recogida' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar recogida' }))
    expect(await almacen.todas()).toEqual([])
  })

  it('la base contesta que la parada sigue vigente: nada se bloquea', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
    const almacen = new AlmacenMemoria()
    const soltar = montarTardia(almacen)
    await screen.findByText('1 identificado y 2 sin identificar (3 previstos)')
    await soltar(null)
    expect(screen.getByRole('button', { name: 'Dar recepción de equipos' })).toBeEnabled()
    expect(screen.queryByText(/La oficina ha cancelado esta parada/)).toBeNull()
  })
})
