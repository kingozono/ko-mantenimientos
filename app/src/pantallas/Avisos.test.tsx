// Avisos (#114) con datos ficticios 9001: lista, alta (plan o centro), reparación con plan, cierre con
// resolución, presupuesto enviado y criterio de reintento de la clave.
import { describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AvisoItem } from './Avisos'
import type { Aviso } from '../lib/avisos'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasAvisos } from '../pruebas/avisosFicticios'
import { tablasFicha } from '../pruebas/fichaFicticia'
import { hoyEnEspana } from '../lib/fechas'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const YO = '00000000-0000-4000-8000-000000000001'
const TOKEN = `Bearer x.${btoa(JSON.stringify({ sub: YO }))}.y`
const ok = (data: unknown) => ({ data, error: null, status: 200 })
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>

function montar(ruta: string, opciones: { rol?: string; rpc?: Rpc; tablas?: ReturnType<typeof tablasAvisos> & Record<string, unknown[]> } = {}) {
  const tablas = opciones.tablas ?? tablasAvisos()
  const f = clienteFalso({ sesionInicial: true, tablas, rpc: opciones.rpc ?? (async () => ok(10)),
    perfil: { nombre: 'Persona ficticia', rol: opciones.rol ?? 'oficina', activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return { f, tablas }
}
const llamadas = (f: ReturnType<typeof clienteFalso>, fn: string) =>
  f.rpc.mock.calls.map(([n, a], i) => ({ n, a, cab: f.cabeceras[i] })).filter((x) => x.n === fn)
const aviso = (id: number) => screen.findByRole('listitem', { name: `Aviso ${id}` })

// PC-P: esperas robustas para CI con carga. `findByRole` devuelve al momento un alerta que YA estaba (la del intento
// anterior) y su texto se comprobaba sin esperar; y con la batería entera en paralelo, 1 s de espera por defecto se
// queda corto. Se espera al estado final (texto del alerta; botón de enviar con su nombre y activo) con margen.
const ESPERA = { timeout: 10000 }
// Con la batería entera en paralelo (CI de 2 núcleos), estas pruebas largas (escribir, enviar, perder la respuesta y
// reintentar) pasaban de los 5 s de tiempo máximo por prueba y caían aunque la pantalla estuviera bien: se les da 20 s.
const LARGA = { timeout: 20000 }
async function alertaCon(form: HTMLElement, texto: string | RegExp) {
  await waitFor(() => expect(form.querySelector('[role="alert"]')).toHaveTextContent(texto), ESPERA)
}
async function pulsarEnviar(form: HTMLElement, nombre: string) {
  const boton = () => form.querySelector<HTMLButtonElement>('button[type="submit"]')!
  await waitFor(() => { expect(boton()).toHaveTextContent(nombre); expect(boton()).toBeEnabled() }, ESPERA)
  await userEvent.click(boton())
}

async function elegir(texto: string, opcion: RegExp | string) {
  const form = await screen.findByRole('form', { name: 'Nuevo aviso' })
  await userEvent.type(within(form).getByLabelText('Buscar plan o cliente'), texto)
  await userEvent.click(await within(form).findByRole('button', { name: opcion }))
  return form
}

describe('Avisos', LARGA, () => {
  it('cerrados: con 500 no falta ninguno; el tipo se pide a la base y los más antiguos salen al pulsar (auditoría I06)', async () => {
    const t = tablasAvisos() as unknown as Record<string, Record<string, unknown>[]>
    const base = t.v_avisos.find((a) => a.estado === 'CERRADO') ?? { ...t.v_avisos[0], estado: 'CERRADO', resolucion: 'Hecho', cerrado_en: '2026-01-01T10:00:00Z' }
    // El más antiguo de todos es el único presupuesto: con el corte de antes (200 y después filtrar) no salía.
    t.v_avisos = Array.from({ length: 500 }, (_, i) => ({ ...base, id: 9000 + i, tipo: i === 0 ? 'PRESUPUESTO' : 'INCIDENCIA', recibido_en: new Date(Date.UTC(2025, 0, 1, 0, i)).toISOString() }))
    montar('/avisos?estado=cerrados&tipo=PRESUPUESTO', { tablas: t as never })
    expect(await aviso(9000)).toBeInTheDocument()
    cleanup()
    montar('/avisos?estado=cerrados', { tablas: t as never })
    expect(await aviso(9499)).toBeInTheDocument()
    for (const n of [400, 500]) {
      await userEvent.click(screen.getByRole('button', { name: 'Ver avisos más antiguos' }))
      await waitFor(() => expect(screen.getAllByRole('listitem', { name: /^Aviso / })).toHaveLength(n), ESPERA)
    }
    expect(screen.queryByRole('button', { name: 'Ver avisos más antiguos' })).toBeNull()
  })

  it('sin avisos del tipo elegido, lo dice así (no «no hay avisos») y deja quitar el filtro (auditoría M02)', async () => {
    const t = tablasAvisos()
    for (const n of ['v_avisos', 'avisos'] as const) {
      const l = (t as unknown as Record<string, { tipo: string }[]>)[n]
      if (l) (t as unknown as Record<string, unknown[]>)[n] = l.filter((a) => a.tipo !== 'PRESUPUESTO')
    }
    montar('/avisos?tipo=PRESUPUESTO', { tablas: t })
    expect(await screen.findByText(/No hay avisos abiertos de este tipo\./)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ver todos' }))
    expect(await aviso(1)).toBeInTheDocument()
  })

  it('lista los abiertos con tipo, antigüedad y plan; filtra por tipo; los cerrados con su resolución', async () => {
    montar('/avisos')
    const a1 = await aviso(1)
    expect(a1).toHaveTextContent('Incidencia')
    expect(a1).toHaveTextContent('Recibido hace 3 días')
    expect(within(a1).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/planes/9001-01-01')
    expect(a1).toHaveTextContent('Llamó Persona ficticia · 000000001')
    expect(await aviso(2)).toHaveTextContent('Sin plan')
    expect(await aviso(3)).toHaveTextContent('Trabajo T-00081')
    expect(within(await aviso(3)).getByRole('link', { name: 'T-00081' })).toHaveAttribute('href', '/trabajos/81')
    expect(screen.queryByRole('listitem', { name: 'Aviso 4' })).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Tipo'), 'PRESUPUESTO')
    expect(screen.queryByRole('listitem', { name: 'Aviso 1' })).toBeNull()
    expect(await aviso(2)).toHaveTextContent('Presupuesto sin enviar')
    await userEvent.click(screen.getByRole('link', { name: 'Cerrados' }))
    await userEvent.selectOptions(screen.getByLabelText('Tipo'), '')
    expect(await aviso(4)).toHaveTextContent('Resolución: Programado en una salida ficticia')
    expect(within(await aviso(4)).getAllByRole('button').map((b) => b.textContent)).toEqual(['Editar'])   // #299: solo corregir
  })

  it('nuevo aviso sobre un plan: fn_aviso_registrar con plan y centro, y la lista se recarga', async () => {
    const { f, tablas } = montar('/avisos', { rpc: async (fn, a) => {
      if (fn === 'fn_aviso_registrar') tablas.v_avisos.push({ ...tablas.v_avisos[0], id: 10, tipo: a.p_tipo, descripcion: a.p_descripcion, dias_abierto: 0 })
      return ok(10)
    } })
    await userEvent.click(await screen.findByRole('button', { name: 'Nuevo aviso' }))
    const form = await elegir('9001-01', /^9001-01-01 · /)
    expect(form).toHaveTextContent('Para: 9001-01-01 · Cliente ficticio 9001 · Centro ficticio 01')
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'INCIDENCIA')
    expect(form).toHaveTextContent('pasa a «reclama» y a P1')
    await userEvent.type(within(form).getByLabelText('Quién llama'), 'Persona ficticia')
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Avería ficticia')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar aviso' }))
    expect(await screen.findByText('Aviso registrado: Incidencia · 9001-01-01.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Nuevo aviso' })).toBeNull())   // la dirección cambia en una transición
    expect(await aviso(10)).toHaveTextContent('Avería ficticia')
    const [l] = llamadas(f, 'fn_aviso_registrar')
    expect(l.a).toEqual({ p_clave: expect.any(String), p_tipo: 'INCIDENCIA', p_plan_id: '9001-01-01', p_centro_id: 1,
      p_quien_llama: 'Persona ficticia', p_telefono: null, p_descripcion: 'Avería ficticia' })
    expect(l.cab.Authorization).toBe(TOKEN)
  })

  it('pedido de mantenimiento: el plan es obligatorio (sobre un centro sin plan no se envía)', async () => {
    const { f } = montar('/avisos?nuevo=1')
    const form = await elegir('ficticio 02', /^Centro 9001-02 sin plan/)
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Avería ficticia')
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'PEDIDO_MANTENIMIENTO')
    expect(form).toHaveTextContent('El plan es obligatorio.')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar aviso' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Un pedido de mantenimiento necesita el plan')
    expect(llamadas(f, 'fn_aviso_registrar')).toHaveLength(0)
  })

  it('reparación e incidencia, también en un centro sin plan (01/01/2027)', async () => {
    const { f } = montar('/avisos?nuevo=1')
    const form = await elegir('ficticio 02', /^Centro 9001-02 sin plan/)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'REPARACION')
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Reparación ficticia')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar aviso' }))
    await waitFor(() => expect(llamadas(f, 'fn_aviso_registrar')).toHaveLength(1))
    expect(llamadas(f, 'fn_aviso_registrar')[0].a).toMatchObject({ p_tipo: 'REPARACION', p_plan_id: null, p_centro_id: 2 })
  })

  it('resuelto en la llamada: se registra sin abrir trabajo y se cierra seguido', async () => {
    const { f } = montar('/avisos?nuevo=1', { rpc: async () => ok(10) })
    const form = await elegir('9001-01', /^9001-01-01 · /)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'INCIDENCIA')
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'No enciende')
    await userEvent.click(within(form).getByRole('checkbox', { name: 'Resuelto en la llamada' }))
    expect(within(form).queryByRole('checkbox', { name: /Abrir un trabajo/ })).toBeNull()
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar aviso' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Escribe cómo se ha resuelto')
    await userEvent.type(within(form).getByLabelText(/Cómo se ha resuelto/), 'Estaba desenchufado')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar aviso' }))
    expect(await screen.findByText('Aviso registrado y cerrado: Incidencia · 9001-01-01.')).toBeInTheDocument()
    expect(llamadas(f, 'fn_aviso_cerrar')[0].a).toMatchObject({ p_aviso_id: 10, p_resolucion: 'Estaba desenchufado' })
  })

  it('un presupuesto sobre un centro sin plan, sí', async () => {
    const { f } = montar('/avisos?nuevo=1')
    const form = await elegir('ficticio 02', /^Centro 9001-02 sin plan/)
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Presupuesto ficticio')
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'PRESUPUESTO')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar aviso' }))
    await waitFor(() => expect(llamadas(f, 'fn_aviso_registrar')).toHaveLength(1))
    expect(llamadas(f, 'fn_aviso_registrar')[0].a).toMatchObject({ p_tipo: 'PRESUPUESTO', p_plan_id: null, p_centro_id: 2 })
  })

  it('sin descripción, sin tipo o sin destino no se envía', async () => {
    const { f } = montar('/avisos?nuevo=1')
    const form = await screen.findByRole('form', { name: 'Nuevo aviso' })
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar aviso' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Elige el plan o el centro.')
    await elegir('9001-01-01', /^9001-01-01 · /)
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar aviso' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Elige el tipo de aviso.')
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'PEDIDO_MANTENIMIENTO')
    await userEvent.type(within(form).getByLabelText(/Descripción/), '   ')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar aviso' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Falta la descripción.')
    expect(llamadas(f, 'fn_aviso_registrar')).toHaveLength(0)
  })

  it('respuesta incierta (502): el reintento lleva la misma clave; tras un rechazo, otra', async () => {
    const respuestas = [
      { data: null, error: { message: 'Bad gateway' }, status: 502 },
      { data: null, error: { message: 'El plan ficticio no existe', code: 'P0001' }, status: 400 },
      ok(11),
    ]
    const { f } = montar('/avisos?nuevo=1', { rpc: async () => respuestas.shift()! })
    const form = await elegir('9001-01-01', /^9001-01-01 · /)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'INCIDENCIA')
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Avería ficticia')
    await pulsarEnviar(form, 'Registrar aviso')
    await alertaCon(form, 'puede que no se haya guardado')
    await pulsarEnviar(form, 'Comprobar y registrar')      // 502: mismo envío, misma clave
    await alertaCon(form, 'El plan ficticio no existe')
    await pulsarEnviar(form, 'Registrar aviso')            // tras el rechazo, envío nuevo
    expect(await screen.findByText(/Aviso registrado/, undefined, ESPERA)).toBeInTheDocument()
    const [a, b, c] = llamadas(f, 'fn_aviso_registrar').map((x) => x.a.p_clave)
    expect(b).toBe(a)
    expect(c).not.toBe(b)
  })

  it('aviso registrado con la respuesta perdida: al volver se recupera el borrador y no se duplica', async () => {
    const vistas = new Set<string>()
    const rpc = (perder: boolean): Rpc => async (fn, a) => {
      if (fn !== 'fn_aviso_registrar') return ok(null)
      vistas.add(String(a.p_clave))
      return perder ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } : ok(12)
    }
    montar('/avisos?nuevo=1', { rpc: rpc(true) })
    let form = await elegir('9001-01-01', /^9001-01-01 · /)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'PEDIDO_MANTENIMIENTO')
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Pide mantenimiento ficticio')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar aviso' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('puede que no se haya guardado')
    cleanup()

    const { f } = montar('/avisos?nuevo=1', { rpc: rpc(false) })
    form = await screen.findByRole('form', { name: 'Nuevo aviso' })
    expect(screen.getByText(/Hay un aviso sin confirmar/)).toBeInTheDocument()
    expect(form).toHaveTextContent('Para: 9001-01-01')
    expect(within(form).getByLabelText(/Descripción/)).toHaveValue('Pide mantenimiento ficticio')
    expect(within(form).getByLabelText(/Descripción/)).toBeDisabled()                 // fijo hasta saber el resultado
    await pulsarEnviar(form, 'Comprobar y registrar')
    expect(await screen.findByText(/Aviso registrado: Pedido de mantenimiento/, undefined, ESPERA)).toBeInTheDocument()
    expect(vistas.size).toBe(1)
    expect(llamadas(f, 'fn_aviso_registrar')).toHaveLength(1)
  })

  it('#306 (P1 sobre 5703a71): un aviso pendiente guardado por la versión anterior se recupera con su clave y no se duplica', async () => {
    const vistas: string[] = []
    const rpc = (perder: boolean): Rpc => async (fn, a) => {
      if (fn !== 'fn_aviso_registrar') return ok(null)
      vistas.push(String(a.p_clave))
      return perder ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } : ok(12)
    }
    montar('/avisos?nuevo=1', { rpc: rpc(true) })
    const form = await elegir('9001-01-01', /^9001-01-01 · /)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'INCIDENCIA')
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Averia ficticia')
    await userEvent.click(within(form).getByRole('button', { name: 'Registrar aviso' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('puede que no se haya guardado')
    cleanup()
    // Lo que dejaba guardado la versión anterior (sin técnico): huella de 6 datos y borrador sin «tecnico_id».
    const k = Object.keys(localStorage).find((x) => x.startsWith('ko-mto-aviso:'))!
    const guardado = JSON.parse(localStorage.getItem(k)!) as { clave: string; borrador: Record<string, unknown> & { destino: { plan_id: string; centro_id: number } } }
    const { tecnico_id: _sinTecnico, ...borradorAnterior } = guardado.borrador
    const b = borradorAnterior as typeof guardado.borrador
    localStorage.setItem(k, JSON.stringify({ clave: guardado.clave, borrador: borradorAnterior,
      huella: JSON.stringify([b.tipo, b.destino.plan_id, b.destino.centro_id, String(b.quien_llama).trim(), String(b.telefono).trim(), String(b.descripcion).trim()]) }))

    const { f } = montar('/avisos?nuevo=1', { rpc: rpc(false) })
    const form2 = await screen.findByRole('form', { name: 'Nuevo aviso' })
    expect(screen.getByText(/Hay un aviso sin confirmar/)).toBeInTheDocument()
    await pulsarEnviar(form2, 'Comprobar y registrar')
    expect(await screen.findByText(/Aviso registrado: Incidencia/)).toBeInTheDocument()
    expect(new Set(vistas)).toEqual(new Set([guardado.clave]))        // la MISMA clave: no se duplica
    expect(llamadas(f, 'fn_aviso_registrar')[0].a).not.toHaveProperty('p_tecnico_id')
  })

  it('confirmado en el servidor con la respuesta perdida: no se puede corregir antes de comprobarlo, y no se duplica', async () => {
    const registrados = new Map<string, number>()        // como la base de datos: clave → aviso
    let perder = true
    const { f } = montar('/avisos?nuevo=1', { rpc: async (fn, a) => {
      if (fn !== 'fn_aviso_registrar') return ok(null)
      const clave = String(a.p_clave)
      if (!registrados.has(clave)) registrados.set(clave, 20 + registrados.size)
      if (perder) { perder = false; return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } }
      return ok(registrados.get(clave))
    } })
    const form = await elegir('9001-01-01', /^9001-01-01 · /)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'INCIDENCIA')
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Averia ficticia')
    await pulsarEnviar(form, 'Registrar aviso')
    await alertaCon(form, 'puede que no se haya guardado')
    // Se quiere corregir la errata: el formulario está fijo hasta comprobar el envío pendiente.
    const desc = within(form).getByLabelText(/Descripción/)
    expect(desc).toBeDisabled()
    // PC-P: el foco sigue en el botón de enviar; escribir en un campo desactivado manda las teclas a ese botón y los
    // espacios lo pulsaban (dos envíos más, que a veces dejaban el botón en «Guardando…»). Se quita el foco antes.
    ;(document.activeElement as HTMLElement | null)?.blur()
    await userEvent.type(desc, ' con tilde')
    expect(desc).toHaveValue('Averia ficticia')
    expect(llamadas(f, 'fn_aviso_registrar')).toHaveLength(1)   // escribir no ha reenviado nada
    expect(form.querySelector('select')).toBeDisabled()
    expect(within(form).getByRole('button', { name: 'Cambiar' })).toBeDisabled()
    await pulsarEnviar(form, 'Comprobar y registrar')
    expect(await screen.findByText(/Aviso registrado: Incidencia/, undefined, ESPERA)).toBeInTheDocument()
    expect(registrados.size).toBe(1)                     // una sola incidencia
    const [a1, a2] = llamadas(f, 'fn_aviso_registrar').map((x) => x.a)
    expect(a2).toEqual(a1)                               // mismo envío: misma clave y mismos datos
  })

  it('cerrar exige resolución; al cerrar, la lista se recarga', async () => {
    const { f, tablas } = montar('/avisos', { rpc: async (fn, a) => {
      if (fn === 'fn_aviso_cerrar') Object.assign(tablas.v_avisos.find((x) => x.id === a.p_aviso_id)!, { estado: 'CERRADO', resolucion: a.p_resolucion })
      return ok(a.p_aviso_id)
    } })
    const a1 = await aviso(1)
    await userEvent.click(within(a1).getByRole('button', { name: 'Cerrar aviso' }))
    const form = within(a1).getByRole('form', { name: 'Cerrar aviso' })
    expect(form).toHaveTextContent('el plan deja de estar en P1')
    expect(within(form).getByRole('button', { name: 'Cerrar aviso' })).toBeDisabled()
    await userEvent.type(within(form).getByLabelText(/Resolución/), 'Visita ficticia programada')
    await userEvent.click(within(form).getByRole('button', { name: 'Cerrar aviso' }))
    await waitFor(() => expect(screen.queryByRole('listitem', { name: 'Aviso 1' })).toBeNull())
    const [l] = llamadas(f, 'fn_aviso_cerrar')
    expect(l.a).toEqual({ p_clave: expect.any(String), p_aviso_id: 1, p_resolucion: 'Visita ficticia programada' })
    expect(l.cab.Authorization).toBe(TOKEN)
  })

  it('si ya lo cerró otra persona, lo dice y recarga', async () => {
    const { tablas } = montar('/avisos', { rpc: async () => {
      tablas.v_avisos[0].estado = 'CERRADO'
      return { data: null, error: { message: 'El aviso ya está cerrado', code: 'P0001' }, status: 400 }
    } })
    const a1 = await aviso(1)
    await userEvent.click(within(a1).getByRole('button', { name: 'Cerrar aviso' }))
    await userEvent.type(within(a1).getByLabelText(/Resolución/), 'Resuelto')
    await userEvent.click(within(within(a1).getByRole('form', { name: 'Cerrar aviso' })).getByRole('button', { name: 'Cerrar aviso' }))
    await waitFor(() => expect(screen.queryByRole('listitem', { name: 'Aviso 1' })).toBeNull())
  })

  it('presupuesto enviado: con la fecha (por defecto, hoy)', async () => {
    const { f } = montar('/avisos')
    const a2 = await aviso(2)
    expect(within(a2).queryByRole('button', { name: 'Presupuesto enviado' })).toBeInTheDocument()
    expect(within(await aviso(1)).queryByRole('button', { name: 'Presupuesto enviado' })).toBeNull()
    await userEvent.click(within(a2).getByRole('button', { name: 'Presupuesto enviado' }))
    const form = within(a2).getByRole('form', { name: 'Presupuesto enviado' })
    expect(within(form).getByLabelText('Fecha de envío')).toHaveValue(hoyEnEspana())
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(llamadas(f, 'fn_aviso_presupuesto_enviado')).toHaveLength(1))
    expect(llamadas(f, 'fn_aviso_presupuesto_enviado')[0].a).toEqual({ p_clave: expect.any(String), p_aviso_id: 2, p_fecha: hoyEnEspana() })
  })

  it('ficha del plan: sus avisos (abiertos con acciones, cerrados plegados) y «Nuevo aviso» con el plan elegido', async () => {
    const avisos = tablasAvisos()
    const tablas: Record<string, Record<string, unknown>[]> = { ...tablasFicha(), v_avisos: avisos.v_avisos, centros: avisos.centros }
    Object.assign(tablas.v_vencimientos[0], { reclama: true, prioridad: 'P1' })     // por la incidencia abierta
    Object.assign(tablas.planes[0], { centro_id: 1, activo: true })
    montar('/planes/9001-01-01', { tablas: tablas as never })
    const bloque = (await screen.findByRole('heading', { name: 'Avisos' })).closest('.bloque') as HTMLElement
    await within(bloque).findByRole('listitem', { name: 'Aviso 1' })
    expect(within(bloque).getByRole('listitem', { name: 'Aviso 3' })).toBeInTheDocument()
    expect(within(bloque).queryByRole('listitem', { name: 'Aviso 2' })).toBeNull()          // es de otro centro, sin plan
    expect(within(bloque).getByText('1 aviso cerrado')).toBeInTheDocument()
    expect(screen.getAllByText('Reclama').length).toBeGreaterThan(0)
    await userEvent.click(within(bloque).getByRole('link', { name: 'Nuevo aviso' }))
    const form = await screen.findByRole('form', { name: 'Nuevo aviso' })
    expect(await within(form).findByText(/9001-01-01 · Cliente ficticio 9001/)).toBeInTheDocument()
  })

  it('el técnico no entra', async () => {
    montar('/avisos', { rol: 'tecnico' })
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
  })
})

describe('#299 · editar avisos (oficina y administración)', LARGA, () => {
  it('oficina corrige textos de un aviso abierto: solo se envía lo que cambia, recortado', async () => {
    const { f } = montar('/avisos')
    const u = userEvent.setup()
    await u.click(within(await aviso(1)).getByRole('button', { name: 'Editar aviso 1' }))
    const form = screen.getByRole('form', { name: 'Editar aviso 1' })
    expect(within(form).getByRole('button', { name: 'Guardar cambios' })).toBeDisabled()        // sin cambios
    await u.clear(within(form).getByLabelText('Teléfono'))
    await u.type(within(form).getByLabelText(/Descripción/), ' (corregida) ')
    await u.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(llamadas(f, 'fn_aviso_editar')).toHaveLength(1))
    const { a, cab } = llamadas(f, 'fn_aviso_editar')[0]
    expect(a.p_aviso_id).toBe(1)
    expect(Object.keys(a.p_cambios as object).sort()).toEqual(['descripcion', 'telefono'])
    expect((a.p_cambios as { telefono: unknown }).telefono).toBeNull()
    expect((a.p_cambios as { descripcion: string }).descripcion).toMatch(/\(corregida\)$/)
    expect(a.p_clave).toMatch(/^[0-9a-f-]{36}$/)
    expect(cab).toBeDefined()
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Editar aviso 1' })).toBeNull())
  })

  it('cambiar el tipo con el aviso abierto: avisa del efecto y lo envía; no ofrece reparación', async () => {
    const { f } = montar('/avisos')
    const u = userEvent.setup()
    await u.click(within(await aviso(1)).getByRole('button', { name: 'Editar aviso 1' }))
    const form = screen.getByRole('form', { name: 'Editar aviso 1' })
    const tipo = within(form).getByLabelText('Tipo')
    expect(within(tipo).queryByRole('option', { name: 'Reparación' })).toBeNull()
    await u.selectOptions(tipo, 'PEDIDO_MANTENIMIENTO')
    expect(form).toHaveTextContent('El plan pasa a P1 mientras el aviso siga abierto')
    await u.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(llamadas(f, 'fn_aviso_editar')[0]?.a.p_cambios).toEqual({ tipo: 'PEDIDO_MANTENIMIENTO' }))
  })

  it('un pedido de mantenimiento no puede quedarse sin plan: se avisa antes de enviar', async () => {
    const { f } = montar('/avisos')
    const u = userEvent.setup()
    await u.click(within(await aviso(2)).getByRole('button', { name: 'Editar aviso 2' }))   // presupuesto sobre el centro
    const form = screen.getByRole('form', { name: 'Editar aviso 2' })
    await u.selectOptions(within(form).getByLabelText('Tipo'), 'PEDIDO_MANTENIMIENTO')
    await u.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('necesita el plan')
    expect(llamadas(f, 'fn_aviso_editar')).toHaveLength(0)
  })

  it('una reparación y un aviso cerrado: sin tipo ni plan; el cerrado corrige también la resolución', async () => {
    const { f } = montar('/avisos')
    const u = userEvent.setup()
    await u.click(within(await aviso(3)).getByRole('button', { name: 'Editar aviso 3' }))
    const rep = screen.getByRole('form', { name: 'Editar aviso 3' })
    expect(within(rep).queryByLabelText('Tipo')).toBeNull()
    expect(rep).toHaveTextContent('Una reparación no cambia de tipo ni de plan')
    await u.click(within(rep).getByRole('button', { name: 'Cancelar' }))
    await u.click(screen.getByRole('link', { name: 'Cerrados' }))
    await u.click(within(await aviso(4)).getByRole('button', { name: 'Editar aviso 4' }))
    const cer = screen.getByRole('form', { name: 'Editar aviso 4' })
    expect(within(cer).queryByLabelText('Tipo')).toBeNull()
    const res = within(cer).getByLabelText(/Resolución/)
    await u.clear(res); await u.type(res, 'Resolución ficticia corregida')
    await u.click(within(cer).getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(llamadas(f, 'fn_aviso_editar')[0]?.a.p_cambios).toEqual({ resolucion: 'Resolución ficticia corregida' }))
  })

  it('Codex P1 sobre a394bf9: un aviso (no reparación) que ya abrió un trabajo no ofrece cambiar tipo ni plan, y no los envía', async () => {
    const tablas = tablasAvisos()
    Object.assign(tablas.v_avisos[0], { trabajo_id: 91 })            // incidencia que abrió T-00091
    const { f } = montar('/avisos', { tablas })
    const u = userEvent.setup()
    const a1 = await aviso(1)
    expect(within(a1).getByRole('link', { name: 'T-00091' })).toHaveAttribute('href', '/trabajos/91')
    await u.click(within(a1).getByRole('button', { name: 'Editar aviso 1' }))
    const form = screen.getByRole('form', { name: 'Editar aviso 1' })
    expect(within(form).queryByLabelText('Tipo')).toBeNull()
    expect(within(form).queryByRole('button', { name: 'Cambiar plan' })).toBeNull()
    expect(form).toHaveTextContent('Este aviso ya abrió un trabajo: no cambia de tipo ni de plan')
    await u.type(within(form).getByLabelText('Quién llama'), ' bis')
    await u.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(llamadas(f, 'fn_aviso_editar')).toHaveLength(1))
    expect(Object.keys(llamadas(f, 'fn_aviso_editar')[0].a.p_cambios as object)).toEqual(['quien_llama'])
  })

  it('si el servidor lo rechaza, se ve el motivo y el formulario sigue abierto', async () => {
    montar('/avisos', { rpc: async (fn) => fn === 'fn_aviso_editar'
      ? { data: null, error: { code: 'P0001', message: 'El presupuesto ya consta como enviado: no cambia de tipo' }, status: 400 } : ok(10) })
    const u = userEvent.setup()
    await u.click(within(await aviso(1)).getByRole('button', { name: 'Editar aviso 1' }))
    const form = screen.getByRole('form', { name: 'Editar aviso 1' })
    await u.type(within(form).getByLabelText('Quién llama'), ' bis')
    await u.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('ya consta como enviado')
  })

  it('el técnico no ve «Editar» (solo oficina y administración)', () => {
    const a = tablasAvisos().v_avisos[0] as unknown as Aviso
    const f = clienteFalso({ sesionInicial: true })
    for (const rol of ['tecnico', 'oficina', 'administracion']) {
      render(<MemoryRouter><ul><AvisoItem a={a} cliente={f.cliente} perfil={{ id: YO, nombre: 'Persona ficticia', rol, activo: true } as never} alCambiar={() => undefined} /></ul></MemoryRouter>)
      expect(screen.queryAllByRole('button', { name: `Editar aviso ${a.id}` })).toHaveLength(rol === 'tecnico' ? 0 : 1)
      cleanup()
    }
  })
})

// H5 (informe de flujo de incidencias, 22/12): al registrar un aviso se elige el tipo de trabajo que se abre (p_tipo_trabajo,
// migración 20261215220000_aviso_tipo_trabajo) y el aviso queda enlazado al trabajo (T-nnnnn). Datos ficticios 9001.
describe('H5 · abrir trabajo desde el aviso con su tipo', LARGA, () => {
  const opciones = (sel: HTMLElement) => within(sel).getAllByRole('option').map((o) => (o as HTMLOptionElement).value)
  /** Como la base: misma clave → mismo aviso; con tipo de trabajo, el aviso queda enlazado a un trabajo nuevo. */
  function base(tablas: ReturnType<typeof tablasAvisos>, avisoId = 30, trabajoId = 90) {
    const porClave = new Map<string, number>()
    return async (fn: string, a: Record<string, unknown>) => {
      if (fn !== 'fn_aviso_registrar') return ok(null)
      const clave = String(a.p_clave)
      if (!porClave.has(clave)) {
        const id = avisoId + porClave.size
        porClave.set(clave, id)
        const abre = a.p_tipo === 'REPARACION' || a.p_tipo_trabajo != null
        tablas.v_avisos.push({ ...tablas.v_avisos[0], id, tipo: a.p_tipo, descripcion: a.p_descripcion, dias_abierto: 0,
          trabajo_id: abre ? trabajoId + porClave.size - 1 : null })
      }
      return ok(porClave.get(clave))
    }
  }

  it('incidencia sobre un plan: no abre nada si no se marca; al marcar propone «Incidencia», envía p_tipo_trabajo y enlaza T-nnnnn', async () => {
    const tablas = tablasAvisos()
    const { f } = montar('/avisos?nuevo=1', { tablas, rpc: base(tablas) })
    const form = await elegir('9001-01', /^9001-01-01 · /)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'INCIDENCIA')
    expect(form).toHaveTextContent('El cliente avisa de un problema')                 // la ayuda aclara qué es la «incidencia»
    const casilla = within(form).getByRole('checkbox', { name: /Abrir un trabajo con este aviso/ })
    expect(casilla).not.toBeChecked()
    expect(within(form).queryByLabelText(/Tipo de trabajo que se abre/)).toBeNull()
    await userEvent.click(casilla)
    const tt = within(form).getByLabelText(/Tipo de trabajo que se abre/)
    expect(tt).toHaveValue('INC')
    expect(within(tt).getByRole('option', { name: 'Incidencia (propuesto)' })).toBeInTheDocument()
    // Con plan: los del catálogo que la función admite (fuera MTP, que prohíbe plan, y FAB, ALQ e INT, sin cliente ni centro).
    expect(opciones(tt)).toEqual(['MTO', 'INC', 'DIA', 'REP', 'REM', 'PRE', 'INS', 'DES', 'EST'])
    await userEvent.selectOptions(tt, 'INS')
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Reclamación ficticia')
    await pulsarEnviar(form, 'Registrar aviso')
    const estado = await screen.findByText(/Aviso registrado: Incidencia · 9001-01-01\./, undefined, ESPERA)
    expect(within(estado).getByRole('link', { name: 'T-00090' })).toHaveAttribute('href', '/trabajos/90')
    const [l] = llamadas(f, 'fn_aviso_registrar')
    expect(l.a).toMatchObject({ p_tipo: 'INCIDENCIA', p_plan_id: '9001-01-01', p_tipo_trabajo: 'INS' })
    expect(within(await aviso(30)).getByRole('link', { name: 'T-00090' })).toHaveAttribute('href', '/trabajos/90')
  })

  it('presupuesto sobre un centro sin plan: propone «Presupuesto» y no ofrece los que exigen plan', async () => {
    const tablas = tablasAvisos()
    const { f } = montar('/avisos?nuevo=1', { tablas, rpc: base(tablas) })
    const form = await elegir('ficticio 02', /^Centro 9001-02 sin plan/)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'PRESUPUESTO')
    await userEvent.click(within(form).getByRole('checkbox', { name: /Abrir un trabajo/ }))
    const tt = within(form).getByLabelText(/Tipo de trabajo que se abre/)
    expect(tt).toHaveValue('PRE')
    expect(opciones(tt)).not.toContain('MTO')
    expect(opciones(tt)).toContain('MTP')
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Presupuesto ficticio')
    await pulsarEnviar(form, 'Registrar aviso')
    await screen.findByText(/Aviso registrado: Presupuesto/, undefined, ESPERA)
    expect(llamadas(f, 'fn_aviso_registrar')[0].a).toMatchObject({ p_tipo: 'PRESUPUESTO', p_plan_id: null, p_centro_id: 2, p_tipo_trabajo: 'PRE' })
  })

  it('reparación: siempre abre; con «Reparación» no envía p_tipo_trabajo (la llamada de siempre); con otro tipo, sí', async () => {
    const tablas = tablasAvisos()
    const { f } = montar('/avisos?nuevo=1', { tablas, rpc: base(tablas) })
    let form = await elegir('9001-01', /^9001-01-01 · /)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'REPARACION')
    expect(within(form).queryByRole('checkbox', { name: /Abrir un trabajo/ })).toBeNull()
    expect(within(form).getByLabelText(/Tipo de trabajo que se abre/)).toHaveValue('REP')
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Reparación ficticia')
    await pulsarEnviar(form, 'Registrar aviso')
    await screen.findByText(/Aviso registrado: Reparación/, undefined, ESPERA)
    expect(llamadas(f, 'fn_aviso_registrar')[0].a).not.toHaveProperty('p_tipo_trabajo')

    await userEvent.click(await screen.findByRole('button', { name: 'Nuevo aviso' }, ESPERA))
    form = await elegir('9001-01', /^9001-01-01 · /)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'REPARACION')
    await userEvent.selectOptions(within(form).getByLabelText(/Tipo de trabajo que se abre/), 'DIA')
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Diagnóstico ficticio')
    await pulsarEnviar(form, 'Registrar aviso')
    await waitFor(() => expect(llamadas(f, 'fn_aviso_registrar')).toHaveLength(2), ESPERA)
    expect(llamadas(f, 'fn_aviso_registrar')[1].a).toMatchObject({ p_tipo: 'REPARACION', p_tipo_trabajo: 'DIA' })
  })

  it('doble clic mientras se guarda: la misma clave, un solo aviso y un solo trabajo', async () => {
    const tablas = tablasAvisos()
    const real = base(tablas)
    const { f } = montar('/avisos?nuevo=1', { tablas, rpc: async (fn, a) => {
      await new Promise((r) => setTimeout(r, 150))           // respuesta lenta: el segundo clic llega antes
      return real(fn, a)
    } })
    const form = await elegir('9001-01', /^9001-01-01 · /)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'PEDIDO_MANTENIMIENTO')
    await userEvent.click(within(form).getByRole('checkbox', { name: /Abrir un trabajo/ }))
    expect(within(form).getByLabelText(/Tipo de trabajo que se abre/)).toHaveValue('MTO')
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Pide mantenimiento ficticio')
    await userEvent.dblClick(within(form).getByRole('button', { name: 'Registrar aviso' }))
    const estado = await screen.findByText(/Aviso registrado: Pedido de mantenimiento/, undefined, ESPERA)
    expect(within(estado).getByRole('link', { name: 'T-00090' })).toBeInTheDocument()
    const claves = new Set(llamadas(f, 'fn_aviso_registrar').map((x) => x.a.p_clave))
    expect(claves.size).toBe(1)
    expect(tablas.v_avisos.filter((x) => (x.id as number) >= 30)).toHaveLength(1)
  })

  it('Codex P1 sobre c318abd: mientras se lee el trabajo creado, el formulario sigue bloqueado y otro clic no registra otro aviso', async () => {
    const tablas = tablasAvisos()
    const real = base(tablas)
    let registrado = false
    let abrir!: () => void
    const puerta = new Promise<void>((r) => { abrir = r })
    const { f } = montar('/avisos?nuevo=1', { tablas, rpc: async (fn, a) => {
      const r = await real(fn, a)
      if (fn === 'fn_aviso_registrar') registrado = true
      return r
    } })
    const impl = f.from.getMockImplementation()!
    f.from.mockImplementation((t: string) => {
      const q = impl(t) as { then: (ok: unknown, mal?: unknown) => unknown }
      if (t === 'v_avisos' && registrado) {
        const then = q.then.bind(q)
        q.then = ((ok: unknown, mal?: unknown) => puerta.then(() => then(ok, mal))) as typeof q.then
      }
      return q as never
    })
    const form = await elegir('9001-01', /^9001-01-01 · /)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'INCIDENCIA')
    await userEvent.click(within(form).getByRole('checkbox', { name: /Abrir un trabajo/ }))
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Reclamación ficticia')
    const boton = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
    await userEvent.click(boton)
    await waitFor(() => expect(registrado).toBe(true), ESPERA)
    expect(boton).toBeDisabled()                                   // leyendo el trabajo: sigue ocupado
    await userEvent.click(boton)
    expect(llamadas(f, 'fn_aviso_registrar')).toHaveLength(1)
    abrir()
    const estado = await screen.findByText(/Aviso registrado: Incidencia/, undefined, ESPERA)
    expect(within(estado).getByRole('link', { name: 'T-00090' })).toBeInTheDocument()
    expect(llamadas(f, 'fn_aviso_registrar')).toHaveLength(1)
  })

  it('servidor sin la migración (PGRST202): lo dice, no deja el formulario bloqueado y sin abrir trabajo registra como siempre', async () => {
    const tablas = tablasAvisos()
    const real = base(tablas)
    const { f } = montar('/avisos?nuevo=1', { tablas, rpc: async (fn, a) => fn === 'fn_aviso_registrar' && 'p_tipo_trabajo' in a
      ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fn_aviso_registrar' }, status: 404 }
      : real(fn, a) })
    const form = await elegir('9001-01', /^9001-01-01 · /)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'INCIDENCIA')
    await userEvent.click(within(form).getByRole('checkbox', { name: /Abrir un trabajo/ }))
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Reclamación ficticia')
    await pulsarEnviar(form, 'Registrar aviso')
    await alertaCon(form, 'Este servidor aún no permite elegir el tipo de trabajo')
    expect(screen.queryByText(/Hay un aviso sin confirmar/)).toBeNull()
    expect(within(form).getByLabelText(/Descripción/)).toBeEnabled()
    await userEvent.click(within(form).getByRole('checkbox', { name: /Abrir un trabajo/ }))       // sin abrir trabajo
    await pulsarEnviar(form, 'Registrar aviso')
    await screen.findByText(/Aviso registrado: Incidencia/, undefined, ESPERA)
    const [x, y] = llamadas(f, 'fn_aviso_registrar').map((l) => l.a)
    expect(y).not.toHaveProperty('p_tipo_trabajo')
    expect(y.p_clave).not.toBe(x.p_clave)
  })

  it('un segundo mantenimiento abierto en el plan: lo dice y deja corregir (rechazo seguro, clave nueva)', async () => {
    const respuestas = [
      { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "trabajos_uno_abierto_idx"' }, status: 409 },
      ok(31),
    ]
    const { f } = montar('/avisos?nuevo=1', { rpc: async (fn) => fn === 'fn_aviso_registrar' ? respuestas.shift()! : ok(null) })
    const form = await elegir('9001-01', /^9001-01-01 · /)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'PEDIDO_MANTENIMIENTO')
    await userEvent.click(within(form).getByRole('checkbox', { name: /Abrir un trabajo/ }))
    await userEvent.type(within(form).getByLabelText(/Descripción/), 'Pide mantenimiento ficticio')
    await pulsarEnviar(form, 'Registrar aviso')
    await alertaCon(form, 'Este plan ya tiene abierto un mantenimiento')
    await userEvent.selectOptions(within(form).getByLabelText(/Tipo de trabajo que se abre/), 'DIA')
    await pulsarEnviar(form, 'Registrar aviso')
    await screen.findByText(/Aviso registrado: Pedido de mantenimiento/, undefined, ESPERA)
    const [x, y] = llamadas(f, 'fn_aviso_registrar').map((l) => l.a)
    expect(y).toMatchObject({ p_tipo_trabajo: 'DIA' })
    expect(y.p_clave).not.toBe(x.p_clave)
  })

  it('sin poder leer el catálogo, ofrece el que lleva la app', async () => {
    const { trabajo_tipos: _sinCatalogo, ...resto } = tablasAvisos()
    const tablas = resto as ReturnType<typeof tablasAvisos>
    montar('/avisos?nuevo=1', { tablas })
    const form = await elegir('9001-01', /^9001-01-01 · /)
    await userEvent.selectOptions(within(form).getByLabelText(/^Tipo \(obligatorio\)/), 'INCIDENCIA')
    await userEvent.click(within(form).getByRole('checkbox', { name: /Abrir un trabajo/ }))
    expect(within(form).getByLabelText(/Tipo de trabajo que se abre/)).toHaveValue('INC')
  })
})
