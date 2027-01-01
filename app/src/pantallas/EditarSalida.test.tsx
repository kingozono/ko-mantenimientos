// Preparar salida (#26) con datos ficticios.
import { describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { T1, T2, tablasSalida } from '../pruebas/salidaFicticia'
import { hoyEnEspana, sumarDias, textoFechaSalida } from '../lib/fechas'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(tablas: Omit<ReturnType<typeof tablasSalida>, 'centros' | 'v_vencimientos'> & { centros: Record<string, unknown>[]; v_vencimientos: Record<string, unknown>[] }, ruta = '/salidas/nueva', rol = 'administracion') {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const listaParadas = () => screen.getAllByRole('listitem').filter((li) => li.getAttribute('aria-label')?.startsWith('Parada '))
const candidato = (plan: string) => screen.getAllByRole('listitem').find((li) => li.classList.contains('candidato') && li.textContent?.includes(plan) && !li.textContent.includes('por entregar'))!

describe('Preparar salida', () => {
  it('nueva salida: la fecha es mañana y se dice claro; «Hoy» la cambia y se guarda (#281)', async () => {
    const tablas = tablasSalida()
    montar(tablas)
    const u = userEvent.setup()
    const hoy = hoyEnEspana(), manana = sumarDias(hoy, 1)
    expect(await screen.findByText(textoFechaSalida(manana, hoy))).toBeInTheDocument()
    expect(screen.getByLabelText('Fecha')).toHaveValue(manana)
    expect(screen.getByRole('button', { name: 'Mañana' })).toHaveAttribute('aria-pressed', 'true')
    await u.click(screen.getByRole('button', { name: 'Hoy' }))
    expect(screen.getByLabelText('Fecha')).toHaveValue(hoy)
    expect(screen.getByText(textoFechaSalida(hoy, hoy))).toHaveTextContent(/^Salida para hoy /)
    await u.click(within(candidato('9001-01-01')).getByRole('button', { name: 'Añadir' }))
    await u.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(tablas.salidas).toHaveLength(1))
    expect((tablas.salidas[0] as { fecha: string }).fecha).toBe(hoy)
  })

  it('nueva salida: técnico por defecto, añadir y ordenar paradas, guardar', async () => {
    const tablas = tablasSalida()
    montar(tablas)
    const u = userEvent.setup()
    expect(await screen.findByRole('heading', { name: /Preparar salida/ })).toBeInTheDocument()
    expect(screen.getByLabelText('Técnico')).toHaveValue(T1)                    // el único técnico activo

    await u.click(within(candidato('9001-01-01')).getByRole('button', { name: 'Añadir' }))
    await u.click(within(candidato('9001-02-01')).getByRole('button', { name: 'Añadir' }))
    await u.click(screen.getByRole('button', { name: 'Añadir entrega' }))
    await waitFor(() => expect(listaParadas()).toHaveLength(3))
    expect(within(candidato('9001-01-01')).getByRole('button', { name: 'Ya está' })).toBeDisabled()

    // La entrega (3.ª) sube al primer puesto
    await u.click(within(listaParadas()[2]).getByRole('button', { name: 'Subir' }))
    await u.click(within(listaParadas()[1]).getByRole('button', { name: 'Subir' }))
    await u.click(screen.getByRole('button', { name: 'Guardar borrador' }))

    await waitFor(() => expect(tablas.salidas).toHaveLength(1))
    expect(tablas.salidas[0]).toMatchObject({ tecnico_id: T1, estado: 'PREPARADA' })
    await waitFor(() => expect(tablas.paradas).toHaveLength(3))
    expect(tablas.paradas.map((p) => [p.orden, p.plan_id, p.accion, p.trabajo_id])).toEqual([
      [1, '9001-03-01', 'ENTREGA', 11],                      // equipos por entregar del trabajo 11
      [2, '9001-01-01', 'RECOGIDA', null],
      [3, '9001-02-01', 'MANTENIMIENTO_CENTRO', null],      // el plan se mantiene en el centro
    ])
    expect(await screen.findByRole('heading', { name: /Salida 1/ })).toBeInTheDocument()
  })

  it('dos «Añadir» seguidos mientras se espera la respuesta: se quedan las dos paradas', async () => {
    const tablas = tablasSalida()
    const f = montar(tablas)
    await screen.findByRole('heading', { name: /Preparar salida/ })
    let soltar: () => void = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    const original = f.from.getMockImplementation()!
    f.from.mockImplementation(((t: string) => {
      if (t !== 'planes') return original(t)
      const q = consultaFalsa(tablas.planes)
      const then = q.then.bind(q)
      q.then = ((ok, mal) => espera.then(() => then(ok, mal))) as typeof q.then
      return q
    }) as never)
    const u = userEvent.setup()
    await u.click(within(candidato('9001-01-01')).getByRole('button', { name: 'Añadir' }))
    await u.click(within(candidato('9001-02-01')).getByRole('button', { name: 'Añadir' }))
    soltar()
    await waitFor(() => expect(listaParadas()).toHaveLength(2))
    expect(listaParadas().map((li) => li.textContent)).toEqual([expect.stringContaining('9001-01-01'), expect.stringContaining('9001-02-01')])
  })

  it('mientras se está añadiendo una parada no se puede guardar; al terminar, se guarda con ella', async () => {
    const tablas = tablasSalida()
    const f = montar(tablas)
    await screen.findByRole('heading', { name: /Preparar salida/ })
    const u = userEvent.setup()
    await u.click(within(candidato('9001-01-01')).getByRole('button', { name: 'Añadir' }))   // cambios guardables
    let soltar: () => void = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    const original = f.from.getMockImplementation()!
    f.from.mockImplementation(((t: string) => {
      if (t !== 'planes') return original(t)
      const q = consultaFalsa(tablas.planes)
      const then = q.then.bind(q)
      q.then = ((ok, mal) => espera.then(() => then(ok, mal))) as typeof q.then
      return q
    }) as never)
    await u.click(within(candidato('9001-02-01')).getByRole('button', { name: 'Añadir' }))
    expect(listaParadas()).toHaveLength(2)                                   // ya está en la lista
    expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeDisabled()   // pero aún no se puede guardar
    soltar()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeEnabled())
    await u.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(tablas.paradas).toHaveLength(2))
    expect(tablas.paradas.map((p) => [p.plan_id, p.accion])).toEqual([['9001-01-01', 'RECOGIDA'], ['9001-02-01', 'MANTENIMIENTO_CENTRO']])
  })

  it('si la oficina cambia la acción mientras se consulta el plan, se respeta su elección', async () => {
    const tablas = tablasSalida()
    const f = montar(tablas)
    await screen.findByRole('heading', { name: /Preparar salida/ })
    let soltar: () => void = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    const original = f.from.getMockImplementation()!
    f.from.mockImplementation(((t: string) => {
      if (t !== 'planes') return original(t)
      const q = consultaFalsa(tablas.planes)
      const then = q.then.bind(q)
      q.then = ((ok, mal) => espera.then(() => then(ok, mal))) as typeof q.then
      return q
    }) as never)
    const u = userEvent.setup()
    await u.click(within(candidato('9001-02-01')).getByRole('button', { name: 'Añadir' }))   // se propondría «en el centro»
    await u.selectOptions(within(listaParadas()[0]).getByLabelText('Acción'), 'REPARACION')
    soltar()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeEnabled())
    expect(within(listaParadas()[0]).getByLabelText('Acción')).toHaveValue('REPARACION')
  })

  it('con varios técnicos, por defecto el de la última salida', async () => {
    montar(tablasSalida({ tecnicos: 2, salidas: [{ id: 4, fecha: '2026-11-20', tecnico_id: T2, estado: 'CERRADA', notas: null }] }))
    await screen.findByRole('heading', { name: /Preparar salida/ })
    expect(screen.getByLabelText('Técnico')).toHaveValue(T2)
  })

  it('confirmar no marca nada como realizado: solo cambia el estado de la salida', async () => {
    const tablas = tablasSalida({
      salidas: [{ id: 7, fecha: '2026-12-03', tecnico_id: T1, estado: 'PREPARADA', notas: null }],
      paradas: [{ id: 70, salida_id: 7, orden: 1, plan_id: '9001-03-01', trabajo_id: 11, accion: 'ENTREGA', confirmacion: 'PENDIENTE',
        cita_hora: null, notas: null, planes: null }],
    })
    const trabajosAntes = JSON.stringify(tablas.trabajos)
    const f = montar(tablas, '/salidas/7')
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Salida decidida' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Salida decidida')
    expect(tablas.salidas[0].estado).toBe('CONFIRMADA')
    expect(JSON.stringify(tablas.trabajos)).toBe(trabajosAntes)
    expect(tablas.servicios).toHaveLength(0)
    expect(f.rpc).not.toHaveBeenCalled()
    const tablasTocadas = new Set(f.from.mock.calls.map(([t]) => t))
    expect(tablasTocadas.has('servicios')).toBe(false)
    // «trabajos» se LEE para el aviso de técnico (#306); no cambia (comprobado arriba con su copia).
  })

  it('administración registra la recogida o la entrega desde la parada guardada; la oficina no', async () => {
    const tablas = () => tablasSalida({
      salidas: [{ id: 7, fecha: '2026-12-03', tecnico_id: T1, estado: 'PREPARADA', notas: null }],
      paradas: [{ id: 70, salida_id: 7, orden: 1, plan_id: '9001-03-01', trabajo_id: 11, accion: 'ENTREGA', confirmacion: 'PENDIENTE',
        cita_hora: null, notas: null, planes: null }],
    })
    montar(tablas(), '/salidas/7')
    expect(await screen.findByRole('link', { name: 'Registrar entrega' })).toHaveAttribute('href', '/trabajos/11/entrega')
    cleanup()
    montar(tablas(), '/salidas/7', 'oficina')
    await screen.findByRole('button', { name: 'Salida decidida' })
    expect(screen.queryByRole('link', { name: 'Registrar entrega' })).toBeNull()
  })

  it('desde Vencimientos: elegir planes y «Preparar salida (N)» abre una salida nueva con esas paradas', async () => {
    const tablas = tablasSalida()
    montar(tablas, '/vencimientos', 'oficina')
    const u = userEvent.setup()
    await u.click(await screen.findByRole('checkbox', { name: 'Elegir 9001-01-01' }))
    await u.click(screen.getByRole('checkbox', { name: 'Elegir 9001-02-01' }))
    await u.click(screen.getByRole('button', { name: 'Preparar salida (2)' }))
    expect(await screen.findByRole('heading', { name: /Preparar salida/ })).toBeInTheDocument()
    await waitFor(() => expect(listaParadas()).toHaveLength(2))
    expect(listaParadas().map((li) => li.textContent)).toEqual([expect.stringContaining('9001-01-01'), expect.stringContaining('9001-02-01')])
    expect(tablas.salidas).toHaveLength(0)                                       // no se guarda sola: la oficina revisa
    await u.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(tablas.salidas).toHaveLength(1))
    expect(tablas.paradas.map((p) => p.plan_id)).toEqual(['9001-01-01', '9001-02-01'])
  })

  it('un plan elegido que no está en los vencimientos visibles se dice, y no se añade', async () => {
    montar(tablasSalida(), '/salidas/nueva?planes=9001-01-01,9001-77-01', 'oficina')
    await waitFor(() => expect(listaParadas()).toHaveLength(1))
    expect(screen.getByRole('alert')).toHaveTextContent('No se han añadido este plan (no está en los vencimientos que puedes ver): 9001-77-01.')
  })

  it('#306: por parada, avisa si el técnico de la salida no es el habitual del plan o el ya asignado al trabajo, sin reasignar nada', async () => {
    const tablas = tablasSalida({
      tecnicos: 2,
      salidas: [{ id: 7, fecha: '2026-12-03', tecnico_id: T1, estado: 'PREPARADA', notas: null }],
      paradas: [
        { id: 70, salida_id: 7, orden: 1, plan_id: '9001-03-01', trabajo_id: 11, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null },
        { id: 71, salida_id: 7, orden: 2, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null },
        { id: 72, salida_id: 7, orden: 3, plan_id: '9001-02-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null },
      ],
    })
    tablas.planes = [
      { id: '9001-01-01', donde_se_hace: 'TALLER', tecnico_habitual_id: T2 } as never,
      { id: '9001-02-01', donde_se_hace: 'CENTRO', tecnico_habitual_id: T1 } as never,
      { id: '9001-03-01', donde_se_hace: 'TALLER', tecnico_habitual_id: null } as never,
    ]
    tablas.trabajos = [{ id: 11, plan_id: '9001-03-01', estado: 'ABIERTO', tecnico_id: T2 } as never, { id: 12, plan_id: '9001-01-01', estado: 'ABIERTO', tecnico_id: null } as never]
    const antes = JSON.stringify([tablas.trabajos, tablas.planes, tablas.salidas])
    montar(tablas, '/salidas/7')
    await waitFor(() => expect(listaParadas()).toHaveLength(3))
    const [p1, p2, p3] = listaParadas()
    expect(await within(p1).findByText(/Trabajo asignado a otro técnico: Técnico ficticio dos/)).toBeInTheDocument()   // trabajo enlazado
    expect(within(p2).getByText(/Técnico habitual del plan: Técnico ficticio dos/)).toBeInTheDocument()                 // habitual distinto
    expect(within(p3).queryByRole('note')).toBeNull()                                                                    // habitual = salida
    // Solo aviso: no se escribe en trabajos, planes ni en la salida.
    expect(JSON.stringify([tablas.trabajos, tablas.planes, tablas.salidas])).toBe(antes)
    await userEvent.selectOptions(screen.getByLabelText('Técnico'), T2)
    await waitFor(() => expect(within(listaParadas()[0]).queryByRole('note')).toBeNull())
    expect(within(listaParadas()[1]).queryByRole('note')).toBeNull()
    expect(within(listaParadas()[2]).getByText(/Técnico habitual del plan: Técnico ficticio uno/)).toBeInTheDocument()
  })

  it('salida guardada: con planes sin trabajo abierto ni pedido, lleva a preparar esos pedidos', async () => {
    const tablas = tablasSalida({
      salidas: [{ id: 7, fecha: '2026-12-03', tecnico_id: T1, estado: 'PREPARADA', notas: null }],
      paradas: [
        { id: 70, salida_id: 7, orden: 1, plan_id: '9001-03-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null },
        { id: 71, salida_id: 7, orden: 2, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null },
      ],
    })
    montar(tablas, '/salidas/7')
    expect(await screen.findByRole('link', { name: 'Preparar 2 pedidos que faltan' })).toHaveAttribute('href', `/pedidos/preparar?planes=${encodeURIComponent('9001-03-01,9001-01-01')}`)
  })

  it('salida guardada: enlace a «Ruta con Google» (#47); en una nueva, no', async () => {
    const tablas = tablasSalida({
      salidas: [{ id: 7, fecha: '2026-12-03', tecnico_id: T1, estado: 'PREPARADA', notas: null }],
      paradas: [{ id: 70, salida_id: 7, orden: 1, plan_id: '9001-03-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null }],
    })
    montar(tablas, '/salidas/7')
    expect(await screen.findByRole('link', { name: 'Ruta con Google' })).toHaveAttribute('href', '/salidas/7/ruta')
  })

  it('salida nueva: sin enlace a la ruta hasta guardarla', async () => {
    montar(tablasSalida())
    await screen.findByRole('heading', { name: /Preparar salida/ })
    expect(screen.queryByRole('link', { name: 'Ruta con Google' })).toBeNull()
  })

  it('una parada guardada no se puede quitar; una nueva sí', async () => {
    const tablas = tablasSalida({
      salidas: [{ id: 7, fecha: '2026-12-03', tecnico_id: T1, estado: 'PREPARADA', notas: null }],
      paradas: [{ id: 70, salida_id: 7, orden: 1, plan_id: '9001-03-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null }],
    })
    montar(tablas, '/salidas/7')
    const u = userEvent.setup()
    await screen.findByRole('heading', { name: /Salida 7/ })
    expect(within(listaParadas()[0]).queryByRole('button', { name: 'Quitar' })).not.toBeInTheDocument()
    await u.click(within(candidato('9001-01-01')).getByRole('button', { name: 'Añadir' }))
    await waitFor(() => expect(listaParadas()).toHaveLength(2))
    await u.click(within(listaParadas()[1]).getByRole('button', { name: 'Quitar' }))
    expect(listaParadas()).toHaveLength(1)
  })

  it('sin técnico no se confirma', async () => {
    const tablas = tablasSalida({
      salidas: [{ id: 7, fecha: '2026-12-03', tecnico_id: null, estado: 'PREPARADA', notas: null }],
      paradas: [{ id: 70, salida_id: 7, orden: 1, plan_id: '9001-03-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null }],
    })
    montar(tablas, '/salidas/7')
    expect(await screen.findByRole('button', { name: 'Salida decidida' })).toBeDisabled()
  })

  it('una salida cerrada se ve pero no se cambia', async () => {
    montar(tablasSalida({ salidas: [{ id: 8, fecha: '2026-11-01', tecnico_id: T1, estado: 'CERRADA', notas: null }] }), '/salidas/8')
    await screen.findByRole('heading', { name: /Salida 8/ })
    expect(screen.queryByRole('button', { name: 'Guardar borrador' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Fecha')).toBeDisabled()
  })

  it('el rol oficina también prepara salidas; el técnico no', async () => {
    montar(tablasSalida(), '/salidas/nueva', 'oficina')
    expect(await screen.findByRole('heading', { name: /Preparar salida/ })).toBeInTheDocument()
    document.body.innerHTML = ''
    montar(tablasSalida(), '/salidas/nueva', 'tecnico')
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
  })

  it('lista de salidas desde hoy, con su técnico', async () => {
    const tablas = tablasSalida({ salidas: [
      { id: 9, fecha: '2099-01-01', tecnico_id: T1, estado: 'PREPARADA', notas: null },
      { id: 3, fecha: '2000-01-01', tecnico_id: T1, estado: 'CERRADA', notas: null },
    ], paradas: [{ id: 90, salida_id: 9, orden: 1, plan_id: '9001-01-01' }] })
    montar(tablas, '/salidas')
    const filas = (await screen.findAllByRole('row')).slice(1)
    expect(filas).toHaveLength(1)
    expect(filas[0]).toHaveTextContent('Técnico ficticio uno')
    expect(filas[0]).toHaveTextContent('Preparada')
  })
})

describe('Añadir planes: primero la misma zona, después P1 (#189)', () => {
  // Orden actual de la lista (ordenar): prioridad, después días y después plan. Sin conocerlo, el orden dentro de
  // cada grupo no se puede comprobar: por eso los días no siguen el orden de los planes.
  //   P1: 04-01 (1 día), 02-01 (30) · P2: 03-01 (3), 01-01 (10) · P3: 02-02 (2) · sin prioridad: 01-02 (5), 04-02 (50)
  const venc = (plan_id: string, centro_id: number, prioridad: string | null, dias: number) => ({
    plan_id, centro_id, situacion: 'ACTIVO', reclama: false, vencimiento: null, dias, estado: 'PRÓXIMO', prioridad, ultimo_servicio_vigente: null,
  })
  const ZONA: Record<number, string | null> = { 1: '99.01', 2: '99.02', 3: '99.03', 4: null }
  function tablasZonas() {
    const t = tablasSalida()
    const vista = [
      venc('9001-01-01', 1, 'P2', 10), venc('9001-01-02', 1, null, 5), venc('9001-02-01', 2, 'P1', 30), venc('9001-02-02', 2, 'P3', 2),
      venc('9001-03-01', 3, 'P2', 3), venc('9001-04-01', 4, 'P1', 1), venc('9001-04-02', 4, null, 50),
    ]
    return {
      ...t,
      v_vencimientos: vista,
      centros: [1, 2, 3, 4].map((id) => ({ id, nombre: `Centro ficticio 0${id}`, poblacion: 'Municipio ficticio', zona_codigo: ZONA[id],
        clientes: { nombre: 'Cliente ficticio 9001' } })),
      planes: vista.map((v) => ({ id: v.plan_id, donde_se_hace: 'TALLER' })),
      v_trabajos_progreso: [], trabajos: [],
    }
  }
  const planesDe = (grupo: string) => within(screen.getByRole('region', { name: grupo })).getAllByText(/^9001-\d\d-\d\d$/).map((x) => x.textContent)
  const titulos = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)

  it('sin paradas: primero los P1 y después el resto, cada grupo en el orden actual', async () => {
    montar(tablasZonas())
    await screen.findByRole('region', { name: 'Prioridad P1' })
    expect(titulos()).toEqual(['Prioridad P1', 'Otros planes'])
    expect(planesDe('Prioridad P1')).toEqual(['9001-04-01', '9001-02-01'])
    expect(planesDe('Otros planes')).toEqual(['9001-03-01', '9001-01-01', '9001-02-02', '9001-01-02', '9001-04-02'])
  })

  it('con paradas de dos zonas: la misma zona es la unión de ambas; cada grupo conserva el orden actual y no se pierde ningún plan', async () => {
    montar(tablasZonas())
    const u = userEvent.setup()
    await screen.findByRole('region', { name: 'Prioridad P1' })
    // Una parada (zona 99.01): solo sus planes van primero.
    await u.click(within(candidato('9001-01-01')).getByRole('button', { name: 'Añadir' }))
    await waitFor(() => expect(titulos()).toEqual(['Misma zona', 'Prioridad P1', 'Otros planes']))
    expect(planesDe('Misma zona')).toEqual(['9001-01-01', '9001-01-02'])
    expect(planesDe('Prioridad P1')).toEqual(['9001-04-01', '9001-02-01'])
    expect(planesDe('Otros planes')).toEqual(['9001-03-01', '9001-02-02', '9001-04-02'])
    // Otra parada de otra zona (99.03): la misma zona pasa a ser la de las dos paradas.
    await u.click(within(candidato('9001-03-01')).getByRole('button', { name: 'Añadir' }))
    await waitFor(() => expect(planesDe('Misma zona')).toEqual(['9001-03-01', '9001-01-01', '9001-01-02']))
    expect(planesDe('Prioridad P1')).toEqual(['9001-04-01', '9001-02-01'])
    expect(planesDe('Otros planes')).toEqual(['9001-02-02', '9001-04-02'])
    const todos = [...planesDe('Misma zona'), ...planesDe('Prioridad P1'), ...planesDe('Otros planes')]
    expect(todos.sort()).toEqual(['9001-01-01', '9001-01-02', '9001-02-01', '9001-02-02', '9001-03-01', '9001-04-01', '9001-04-02'])
  })

  it('la búsqueda filtra todos los grupos conservando el orden', async () => {
    montar(tablasZonas())
    const u = userEvent.setup()
    await screen.findByRole('region', { name: 'Prioridad P1' })
    await u.click(within(candidato('9001-01-01')).getByRole('button', { name: 'Añadir' }))
    await waitFor(() => expect(titulos()).toContain('Misma zona'))
    await u.type(screen.getByLabelText('Buscar'), '9001-0')
    expect(planesDe('Misma zona')).toEqual(['9001-01-01', '9001-01-02'])
    await u.clear(screen.getByLabelText('Buscar'))
    await u.type(screen.getByLabelText('Buscar'), '9001-02')
    await waitFor(() => expect(titulos()).toEqual(['Prioridad P1', 'Otros planes']))
    expect(planesDe('Prioridad P1')).toEqual(['9001-02-01'])
    expect(planesDe('Otros planes')).toEqual(['9001-02-02'])
  })

  it('#306 (P1 sobre 4ce045f): sin predeterminado activo se propone el de la última salida y se dice por qué', async () => {
    const previa = [{ id: 3, fecha: '2026-12-01', tecnico_id: T2, estado: 'CERRADA', notas: null }]
    for (const [pred, texto] of [
      [null, 'Sin técnico predeterminado configurado: se propone el técnico de la última salida. Puedes cambiarlo.'],
      ['baja', 'El técnico predeterminado de la empresa no está activo: se propone el técnico de la última salida. Puedes cambiarlo.'],
      [T1, 'Propuesto: técnico predeterminado de la empresa.'],
    ] as const) {
      const tablas = { ...tablasSalida({ tecnicos: 2, salidas: previa }), ajustes_empresa: [{ id: true, tecnico_predeterminado_id: pred }] }
      montar(tablas as never)
      const sel = await screen.findByLabelText(/^Técnico/)
      await waitFor(() => expect(sel).toHaveValue(pred === T1 ? T1 : T2))
      expect(sel).toHaveAccessibleDescription(texto)
      expect(screen.getByText(texto)).toBeVisible()
      // Al cambiar a mano, el motivo ya no aplica y deja de mostrarse.
      await userEvent.selectOptions(sel, pred === T1 ? T2 : T1)
      expect(screen.queryByText(texto)).toBeNull()
      cleanup()
    }
  })
})

