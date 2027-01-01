// Panel del PC (encargo 2, bloque 3; maqueta del 20/12) con datos ficticios 9001: tres zonas en orden, mantenimiento
// arriba y, debajo, comercial o fabricación donde toca, cada cifra a la pantalla donde se actúa y las lecturas que fallan, visibles. Sin datos reales.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { diasDesde, fechaLarga, leerVencidos } from '../lib/panelPc'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { HOY_PANEL, tablasPanelPc } from '../pruebas/panelPcFicticio'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(rol = 'oficina', opciones: { tablas?: Record<string, Record<string, unknown>[]>; falla?: string[] } = {}) {
  const f = clienteFalso({ sesionInicial: true, tablas: opciones.tablas ?? tablasPanelPc(), perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  if (opciones.falla) {
    const original = f.from.getMockImplementation()!
    f.from.mockImplementation((t: string) => (opciones.falla!.includes(t) ? consultaFalsa([], 'permiso denegado') : original(t)) as never)
  }
  render(<MemoryRouter initialEntries={['/']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const zona = (n: string) => screen.findByRole('region', { name: n })
/** «2» · «Rutas en marcha» · «4 paradas, 0 hechas», por el texto de la cifra. */
async function cifra(z: string, texto: RegExp | string) {
  const l = within(await zona(z)).getByRole('link', { name: typeof texto === 'string' ? new RegExp(texto) : texto })
  await waitFor(() => expect(l).not.toHaveTextContent('Leyendo'))
  return l
}

describe('Panel del PC', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(HOY_PANEL) })
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it.each(['oficina', 'administracion'])('%s: se llama Panel, con la fecha, y tres zonas en orden; mantenimiento arriba; comercial solo en «Me toca decidir» y fabricación solo en «Se escapa»', async (rol) => {
    montar(rol)
    expect(await screen.findByRole('heading', { level: 1, name: 'Panel' })).toBeInTheDocument()
    expect(screen.getByText('Lunes 14 de diciembre')).toBeInTheDocument()
    const zonas = [...document.querySelectorAll('.panel-pc-zona')].map((z) => z.querySelector('h2')?.textContent)
    expect(zonas).toEqual(['Hoy', 'Me toca decidir', 'Se escapa'])
    const grupos = async (z: string) => within(await zona(z)).getAllByRole('group').map((g) => g.getAttribute('aria-label'))
    expect(await grupos('Hoy')).toEqual(['Mantenimiento'])
    expect(await grupos('Me toca decidir')).toEqual(['Mantenimiento', 'Comercial'])
    expect(await grupos('Se escapa')).toEqual(['Mantenimiento', 'Fabricación'])
    // Una sola acción principal (Preparar salida); Nuevo aviso, en segundo plano. Sin las cifras sueltas de antes.
    const acciones = document.querySelector('.panel-pc-acciones') as HTMLElement
    expect(within(acciones).getByRole('link', { name: 'Preparar salida' })).toHaveAttribute('href', '/salidas/nueva')
    expect(within(acciones).getByRole('link', { name: 'Preparar salida' })).not.toHaveClass('secundario')
    expect(within(acciones).getByRole('link', { name: 'Nuevo aviso' })).toHaveClass('secundario')
    expect(screen.queryByText('Prioridad P1')).toBeNull()
    expect(screen.queryByText('Mantenimientos')).toBeNull()
  })

  it('Hoy: rutas en marcha, entregas de hoy (sin aplazadas) y visitas de mañana por confirmar (sin canceladas ni anuladas)', async () => {
    montar('administracion')
    const rutas = await cifra('Hoy', 'Rutas en marcha')
    await waitFor(() => expect(rutas).toHaveTextContent('2Rutas en marcha4 paradas, 0 hechas'))
    expect(rutas).toHaveAttribute('href', '/ruta?vista=seguimiento')
    const entregas = await cifra('Hoy', 'Entregas previstas')
    expect(entregas).toHaveTextContent('2Entregas previstas1 con cita confirmada')
    expect(entregas).toHaveAttribute('href', '/ruta?vista=seguimiento&accion=ENTREGA')
    const visitas = await cifra('Hoy', 'Visitas por confirmar')
    expect(visitas).toHaveTextContent('2Visitas por confirmarPara mañana · 1 sin respuesta')
    expect(visitas).toHaveAttribute('href', '/llamadas')
  })

  it('Me toca decidir: cada cifra lleva a donde se resuelve', async () => {
    montar()
    const sin = await cifra('Me toca decidir', 'Trabajos sin técnico')
    // 82, 83, 87 y 88; el más antiguo, el 82 (25/11).
    expect(sin).toHaveTextContent('4Trabajos sin técnicoEl más antiguo, de hace 19 días')
    expect(sin).toHaveAttribute('href', '/trabajos?sin_tecnico=1')
    // 23/12: lo que pide una decisión, destacado. Lo de hoy no se tinta.
    expect(sin).toHaveClass('pide')
    expect(await cifra('Hoy', 'Rutas en marcha')).not.toHaveClass('pide')
    // Listos para entregar: el 81 ya tiene entrega hoy; el 82 solo en una salida pasada → sin entrega asignada.
    const entrega = await cifra('Me toca decidir', 'Terminados sin entrega asignada')
    expect(entrega).toHaveTextContent('1Terminados sin entrega asignada2 equipos listos en el taller')
    expect(entrega).toHaveAttribute('href', '/trabajos/sin-entrega')
    expect(await cifra('Me toca decidir', 'Ficheros de pedidos sin importar')).toHaveAttribute('href', '/pedidos')
    // Los dos conflictos son de un solo plan: a su ficha, donde se deciden.
    const conf = await cifra('Me toca decidir', 'Conflictos por decidir')
    expect(conf).toHaveTextContent(/^2Conflictos/)
    expect(conf).toHaveAttribute('href', '/planes/9001-02-01')
    // Presupuestos enviados hace más de 7 días y aún abiertos: 2 (ni el reciente, ni el sin enviar, ni el cerrado).
    const pre = await cifra('Me toca decidir', 'Presupuestos sin respuesta')
    expect(pre).toHaveTextContent(/^2Presupuestos sin respuesta/)
    expect(pre).toHaveAttribute('href', '/avisos?tipo=PRESUPUESTO')
  })

  it('Se escapa: recogidos sin entrar al taller (al Taller, no a Equipos), trabajos y fabricación de más de 10 días', async () => {
    montar()
    const rec = await cifra('Se escapa', 'Equipos recogidos sin entrar al taller')
    expect(rec).toHaveTextContent('1Equipos recogidos sin entrar al tallerEl que más, 16 días')
    expect(rec).toHaveAttribute('href', '/trabajos?estado=tablero&columna=camino')
    const quietos = await cifra('Se escapa', 'Trabajos abiertos hace más de 10 días')
    expect(quietos).toHaveTextContent('4Trabajos abiertos hace más de 10 díasEl mayor, 24 días')
    expect(quietos).toHaveAttribute('href', '/trabajos')
    const fab = await cifra('Se escapa', 'Fabricación abierta')
    expect(fab).toHaveTextContent('1Fabricación abierta hace más de 10 díasLa mayor, 24 días')
    expect(fab).toHaveAttribute('href', '/trabajos?tipo=FAB')
  })

  it('los vencimientos son una sola línea que lleva a la Agenda, sin presentarse como tarea', async () => {
    montar()
    const linea = await screen.findByRole('link', { name: /Abrir Planes SAT/ })
    expect(linea).toHaveAttribute('href', '/vencimientos')
    await waitFor(() => expect(linea).toHaveTextContent('6 planes vencen en los próximos 45 días · 1 vencido y 1 más a recuperar: se revisan uno a uno en Planes SAT'))
  })

  it('vencidos: los activos, aparte de los que están a recuperar o son dudosos', async () => {
    const tablas = tablasPanelPc()
    tablas.v_vencimientos = [
      { plan_id: '9001-01-01', situacion: 'ACTIVO', estado: 'VENCIDO' }, { plan_id: '9001-01-02', situacion: 'ACTIVO', estado: 'VENCIDO' },
      { plan_id: '9001-01-03', situacion: 'DUDOSO', estado: 'VENCIDO' }, { plan_id: '9001-01-04', situacion: 'A RECUPERAR', estado: 'VENCIDO' },
      { plan_id: '9001-01-05', situacion: 'A RECUPERAR', estado: 'VENCIDO' }, { plan_id: '9001-01-06', situacion: 'ACTIVO', estado: 'AL DÍA' },
    ]
    expect(await leerVencidos(clienteFalso({ tablas }).cliente)).toEqual({ activos: 2, otros: { DUDOSO: 1, 'A RECUPERAR': 2 } })
    montar('oficina', { tablas })
    const linea = await screen.findByRole('link', { name: /Abrir Planes SAT/ })
    await waitFor(() => expect(linea).toHaveTextContent('2 vencidos y 3 más a recuperar o dudosos:'))
  })

  it('si no se pueden leer los vencidos, se dice y no se da ninguna cifra', async () => {
    montar('oficina', { falla: ['v_vencimientos'] })
    const linea = await screen.findByRole('link', { name: /Abrir Planes SAT/ })
    await waitFor(() => expect(linea).toHaveTextContent('No se han podido leer los vencidos: permiso denegado'))
    expect(linea).toHaveTextContent('6 planes vencen')
  })

  it('una lectura que falla se ve («—» y el motivo), nunca como un cero; las demás cifras salen', async () => {
    montar('oficina', { falla: ['trabajos', 'v_avisos'] })
    expect(await screen.findByRole('alert')).toHaveTextContent('Algunas cifras no se han podido leer')
    for (const [z, t] of [['Me toca decidir', 'Trabajos sin técnico'], ['Se escapa', 'Trabajos abiertos hace'], ['Se escapa', 'Fabricación'],
      ['Me toca decidir', 'Presupuestos sin respuesta']] as const) {
      const c = await cifra(z, t)
      expect(c).toHaveTextContent(/^—/)
      expect(c).toHaveTextContent('No se ha podido leer: permiso denegado')
    }
    expect(await cifra('Hoy', 'Entregas previstas')).toHaveTextContent(/^2Entregas/)
  })

  it('si no se pueden leer las salidas, «Terminados sin entrega asignada» tampoco se da por cero', async () => {
    montar('oficina', { falla: ['salidas'] })
    const c = await cifra('Me toca decidir', 'Terminados sin entrega asignada')
    expect(c).toHaveTextContent(/^—/)
    expect(c).toHaveTextContent('No se ha podido leer')
  })

  it('varios planes con conflictos: la cifra lleva a la lista, y cada uno a su ficha', async () => {
    const tablas = tablasPanelPc()
    tablas.v_conflictos_abiertos = [...tablas.v_conflictos_abiertos, { id: 9, plan_id: '9001-03-01' }]
    montar('oficina', { tablas })
    expect(await cifra('Me toca decidir', 'Conflictos por decidir')).toHaveAttribute('href', '#conflictos')
    const lista = await screen.findByRole('group', { name: 'Conflictos por decidir' })
    expect(within(lista).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/planes/9001-02-01', '/planes/9001-03-01'])
  })

  it('en el móvil, la oficina sigue con el panel de siempre', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }))
    montar('oficina')
    expect(await screen.findByText('Las cifras clave de hoy. Pulsa una para ver el detalle.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Hoy' })).toBeNull()
  })
})

describe('lib/panelPc', () => {
  it('días naturales de España; nunca negativos', () => {
    expect(diasDesde('2026-12-04', '2026-12-14')).toBe(10)
    expect(diasDesde('2026-12-13T23:30:00Z', '2026-12-14')).toBe(0)   // 00:30 del 14 en España
    expect(diasDesde('2026-12-20', '2026-12-14')).toBe(0)
  })
  it('fecha de la cabecera', () => {
    expect(fechaLarga('2026-12-21')).toBe('Lunes 21 de diciembre')
  })
})
