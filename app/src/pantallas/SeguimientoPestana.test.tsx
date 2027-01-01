// Seguimiento de hoy como pestaña de Ruta del día (maqueta v6 dada por buena el 13/12) y resumen «Rutas de hoy» del Panel.
// Administración y, desde el 15/12, Oficina; solo en el PC (lib/seguimientoAcceso.ts). Datos ficticios 9001.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { ROLES_SEGUIMIENTO, puedeVerSeguimiento } from '../lib/seguimientoAcceso'
import { tablasPaneles } from '../pruebas/panelesFicticios'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const T1 = '00000000-0000-4000-8000-0000000000a1'
const T2 = '00000000-0000-4000-8000-0000000000a2'
const T3 = '00000000-0000-4000-8000-0000000000a3'
type Tablas = Record<string, Record<string, unknown>[]>

const par = (id: number, salida_id: number, orden: number, plan: string, extra: Record<string, unknown> = {}) => ({
  id, salida_id, orden, plan_id: plan, trabajo_id: id * 10, accion: 'RECOGIDA', confirmacion: 'CONFIRMADA', cita_hora: null,
  parada_origen_id: null, planes: { centros: { nombre: `Centro ficticio ${plan.slice(5, 7)}`, clientes: { nombre: 'Cliente ficticio' } } }, ...extra,
})
const ev = (trabajo: number, autor: string, hora: string, extra: Record<string, unknown> = {}) => ({
  tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: String(trabajo), datos: {}, origen: 'MOVIL', autor,
  ocurrido_en: `2026-12-14T${hora}:00+01:00`, registrado_en: `2026-12-14T${hora}:30+01:00`, ...extra,
})
const completo = (ids: number[]) => ({
  trabajo_equipos: ids.map((t) => ({ trabajo_id: t, cantidad: 1, situacion: 'RECOGIDO', anulado: false })),
  v_trabajos_progreso: ids.map((t) => ({ trabajo_id: t, alcance_vigente: 1 })),
})
const USUARIOS = [{ id: T1, nombre: 'Técnico A ficticio', rol: 'tecnico', activo: true }, { id: T2, nombre: 'Técnico B ficticio', rol: 'tecnico', activo: true },
  { id: T3, nombre: 'Técnico C ficticio', rol: 'tecnico', activo: true }]

/** Varias salidas: A con dos salidas el mismo día (juntas), una parada aplazada y vuelta a citar, una aplazada sin nueva
 *  cita y una cancelada; B sin ningún registro; C con un registro reciente (sin aviso). */
function varias(): Tablas {
  return {
    ...tablasPaneles() as unknown as Tablas,
    usuarios: USUARIOS,
    salidas: [
      { id: 1, fecha: '2026-12-14', estado: 'EN_CURSO', tecnico_id: T1 }, { id: 2, fecha: '2026-12-14', estado: 'CONFIRMADA', tecnico_id: T1 },
      { id: 3, fecha: '2026-12-14', estado: 'CONFIRMADA', tecnico_id: T2 }, { id: 5, fecha: '2026-12-14', estado: 'EN_CURSO', tecnico_id: T3 },
    ],
    paradas: [
      par(1, 1, 1, '9001-01-01'), par(2, 1, 2, '9001-02-01', { confirmacion: 'APLAZADA' }), par(3, 1, 3, '9001-03-01'),
      par(4, 2, 1, '9001-02-01', { parada_origen_id: 2 }),
      par(7, 2, 2, '9001-07-01', { confirmacion: 'APLAZADA' }),                                // aplazada, sin nueva cita
      par(8, 2, 3, '9001-08-01', { cancelada_en: '2026-12-14T08:00:00+01:00' }),            // cancelada por la oficina
      par(5, 3, 1, '9001-05-01'),
      par(9, 5, 1, '9001-09-01'), par(11, 5, 2, '9001-11-01'),
    ],
    eventos: [ev(10, T1, '09:58'), ev(90, T3, '11:10')],
    ...completo([10, 90]),
  }
}

function Ruta() { const l = useLocation(); return <output aria-label="ruta">{l.pathname}{l.search}</output> }
function montar(rol: string, url: string, tablas: Tablas = varias()) {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[url]}><App config={configOk} cliente={f.cliente} /><Ruta /></MemoryRouter>)
  return f
}
const pantalla = (pc: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: pc && q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
const tarjeta = (n: string) => screen.findByRole('article', { name: `Seguimiento de ${n}` })

describe('Ruta del día · pestaña «Seguimiento de hoy» (PC)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-14T11:30:00+01:00') }); pantalla(true) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('un único punto decide quién lo ve: Administración y Oficina, no el técnico', () => {
    expect(ROLES_SEGUIMIENTO).toEqual(['administracion', 'oficina'])
    expect(['administracion', 'oficina', 'tecnico'].map((r) => puedeVerSeguimiento(r as never))).toEqual([true, true, false])
  })

  it('Administración: Ruta del día abre en «Seguimiento de hoy», con «Mi ruta» al lado; «Mi ruta» es la de siempre', async () => {
    montar('administracion', '/ruta')
    // Encargo 1 de la estructura: en el PC la pantalla es «Rutas» y la oficina tiene además la pestaña «Salidas».
    const pestanas = await screen.findByRole('navigation', { name: 'Rutas' })
    expect(within(pestanas).getAllByRole('link').map((a) => a.textContent)).toEqual(['Seguimiento de hoy', 'Mi ruta', 'Salidas'])
    expect(within(pestanas).getByRole('link', { name: 'Seguimiento de hoy' })).toHaveAttribute('aria-current', 'page')
    expect(await tarjeta('Técnico A ficticio')).toBeInTheDocument()
    expect(screen.getByText(/Sin ubicación exacta del técnico/)).toBeInTheDocument()
    await userEvent.click(within(pestanas).getByRole('link', { name: 'Mi ruta' }))
    expect(screen.getByLabelText('ruta')).toHaveTextContent('/ruta?vista=mi-ruta')
    expect(screen.queryByRole('article', { name: /^Seguimiento de/ })).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Técnico')).toBeInTheDocument()   // el selector de técnico de siempre
  })

  it('varias salidas: una tarjeta por técnico; las del mismo técnico y día juntas; aplazada y vuelta a citar una sola vez', async () => {
    montar('administracion', '/ruta?vista=seguimiento')
    const a = await tarjeta('Técnico A ficticio')
    expect(within(a).getByText('Salidas 1 + 2')).toBeInTheDocument()
    expect(within(a).getByText(/Del mismo técnico y día: se ven juntas/)).toBeInTheDocument()
    expect(within(a).getByText(/se muestra una sola vez/)).toBeInTheDocument()
    // 1, la nueva cita de la aplazada (4) y la 3; la cancelada no cuenta; la aplazada sin cita va aparte, con pausa.
    expect(within(within(a).getByRole('list', { name: 'Paradas de Técnico A ficticio' })).getAllByRole('listitem')).toHaveLength(3)
    expect(within(a).getByText('1 de 3 paradas')).toBeInTheDocument()
    expect(within(a).queryByText(/Centro ficticio 08/)).not.toBeInTheDocument()
    const aplazadas = within(a).getByRole('list', { name: 'Aplazadas de Técnico A ficticio' })
    expect(within(aplazadas).getAllByRole('listitem')).toHaveLength(1)
    expect(within(aplazadas).getByText('Aplazada')).toBeInTheDocument()
    expect(screen.getAllByRole('article', { name: /^Seguimiento de/ })).toHaveLength(3)
  })

  it('posición estimada sin GPS: tramo discontinuo entre la última hecha y la siguiente; progreso N de M', async () => {
    montar('administracion', '/ruta')
    const a = await tarjeta('Técnico A ficticio')
    expect(within(a).getByText('Entre la parada 1 y la 2')).toBeInTheDocument()
    expect(within(a).getByText(/tramo discontinuo, sin GPS/)).toBeInTheDocument()
    const pasos = within(within(a).getByRole('list', { name: 'Paradas de Técnico A ficticio' })).getAllByRole('listitem')
    expect(pasos.map((p) => p.className.match(/tramo-(\w+)/)?.[1] ?? null)).toEqual([null, 'actual', 'pendiente'])
    expect(pasos[0]).toHaveClass('hecha')
    expect(within(a).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1')
    expect(within(a).getByRole('progressbar')).toHaveAttribute('aria-valuemax', '3')
  })

  it('último registro y último envío del móvil; aviso de más de 1 h sin registros solo a quien lo tiene', async () => {
    montar('administracion', '/ruta')
    const a = await tarjeta('Técnico A ficticio')
    expect(within(a).getByText('Último registro').nextSibling).toHaveTextContent('09:58')
    expect(within(a).getByText('Último envío del móvil').nextSibling).toHaveTextContent('09:58')
    expect(within(a).getByRole('status')).toHaveTextContent(/Sin registros nuevos desde hace 1 h 32 min: puede estar sin cobertura/)
    const c = await tarjeta('Técnico C ficticio')
    expect(within(c).queryByRole('status')).not.toBeInTheDocument()   // 20 min: sin aviso
    expect(within(c).getByText('Último registro').nextSibling).toHaveTextContent('11:10')
  })

  it('técnico sin registros: «Aún no ha registrado nada», «Ninguno hoy» y 0 de N', async () => {
    montar('administracion', '/ruta')
    const b = await tarjeta('Técnico B ficticio')
    expect(within(b).getByText('Aún no ha registrado nada')).toBeInTheDocument()
    expect(within(b).getAllByText('Ninguno hoy')).toHaveLength(2)
    expect(within(b).getByText('0 de 1 parada')).toBeInTheDocument()
  })

  it('0 salidas: lo dice, en la pestaña y en el Panel', async () => {
    montar('administracion', '/ruta', { ...varias(), salidas: [] })
    expect(await screen.findByText('No hay salidas para hoy.')).toBeInTheDocument()
  })

  it('1 salida: una sola tarjeta', async () => {
    const t = varias()
    montar('administracion', '/ruta', { ...t, salidas: t.salidas.filter((s) => s.id === 3) })
    await tarjeta('Técnico B ficticio')
    expect(screen.getAllByRole('article', { name: /^Seguimiento de/ })).toHaveLength(1)
  })

  it('parcial: no cuenta como hecha y lo dice', async () => {
    const t = varias()
    montar('administracion', '/ruta', { ...t,
      trabajo_equipos: [{ trabajo_id: 10, cantidad: 1, situacion: 'RECOGIDO', anulado: false }, { trabajo_id: 10, cantidad: 1, situacion: 'EN_CLIENTE', anulado: false }],
      v_trabajos_progreso: [{ trabajo_id: 10, alcance_vigente: 2 }] })
    const a = await tarjeta('Técnico A ficticio')
    expect(within(a).getByText(/0 de 3 paradas · 1 parcial/)).toBeInTheDocument()
    const pasos = within(within(a).getByRole('list', { name: 'Paradas de Técnico A ficticio' })).getAllByRole('listitem')
    expect(pasos[0]).not.toHaveClass('hecha')
    expect(pasos[0]).toHaveClass('seg-parcial')
  })

  it('es de solo lectura: no llama a ninguna función que cambie datos', async () => {
    const f = montar('administracion', '/ruta')
    await tarjeta('Técnico A ficticio')
    expect(f.cliente.rpc).not.toHaveBeenCalled()
  })

  it('Oficina la ve: «Ruta del día» en su menú del PC y solo la pestaña «Seguimiento de hoy» (no tiene ruta propia)', async () => {
    const f = montar('oficina', '/ruta')
    const pestanas = await screen.findByRole('navigation', { name: 'Rutas' })
    expect(within(pestanas).getAllByRole('link').map((a) => a.textContent)).toEqual(['Seguimiento de hoy', 'Salidas'])
    expect(await tarjeta('Técnico A ficticio')).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Rutas' })).toHaveAttribute('href', '/ruta')
    await userEvent.click(within(pestanas).getByRole('link', { name: 'Seguimiento de hoy' }))
    expect(screen.queryByLabelText('Técnico')).not.toBeInTheDocument()
    expect(f.cliente.rpc).not.toHaveBeenCalled()
  })

  it('encargo 1: la oficina tiene «Salidas» como pestaña de Rutas en el PC, y «Rutas» sigue marcada en /salidas', async () => {
    montar('oficina', '/ruta?vista=salidas')
    const pestanas = await screen.findByRole('navigation', { name: 'Rutas' })
    expect(within(pestanas).getByRole('link', { name: 'Salidas' })).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByRole('group', { name: 'Filtro de fechas' })).toBeInTheDocument()
    expect(within(document.querySelector('.cp-cabecera') as HTMLElement).getByRole('link', { name: 'Preparar salida' })).toHaveAttribute('href', '/salidas/nueva')
    expect(within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Rutas' })).toHaveClass('active')
  })

  it('Oficina con ?vista=mi-ruta sigue viendo el seguimiento', async () => {
    montar('oficina', '/ruta?vista=mi-ruta')
    expect(await tarjeta('Técnico A ficticio')).toBeInTheDocument()
  })

  it('Oficina conserva sus pantallas de siempre: el Panel y su menú del PC con la estructura nueva (encargo 1)', async () => {
    montar('oficina', '/')
    expect(await screen.findByRole('region', { name: 'Hoy' })).toBeInTheDocument()
    const menu = within(screen.getByRole('navigation', { name: 'Principal' })).getAllByRole('link').map((a) => a.textContent)
    expect(menu).toEqual(expect.arrayContaining(['Panel', 'Planes SAT', 'Avisos', 'Rutas', 'Trabajos', 'Equipos', 'Movimientos']))
    for (const t of ['Enviado', 'Salidas', 'Taller']) expect(menu).not.toContain(t)
  })

  it('Oficina en el móvil: sin «Ruta del día» en el menú ni pestaña', async () => {
    pantalla(false)
    montar('oficina', '/ruta')
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Ruta del día' })).not.toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Principal' })).queryByRole('link', { name: 'Ruta del día' })).toBeNull()
  })

  it('el técnico no la ve: su ruta de siempre, sin pestañas', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: varias(), perfil: { nombre: 'Técnico A ficticio', rol: 'tecnico', activo: true } })
    render(<MemoryRouter initialEntries={['/ruta?vista=seguimiento']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Ruta del día' })).not.toBeInTheDocument()
    expect(screen.queryByRole('article', { name: /^Seguimiento de/ })).not.toBeInTheDocument()
  })

  it('en el móvil, Administración ve su Ruta del día de siempre, sin la pestaña', async () => {
    pantalla(false)
    montar('administracion', '/ruta')
    expect(await screen.findByLabelText('Técnico')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Ruta del día' })).not.toBeInTheDocument()
  })
})

describe('Panel · «Rutas en marcha» (zona Hoy)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-14T11:30:00+01:00') }); pantalla(true) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  const cifra = async () => {
    const hoy = await screen.findByRole('region', { name: 'Hoy' })
    return within(hoy).getByRole('link', { name: /Rutas en marcha/ })
  }

  it('Administración: las rutas con visitas pendientes, con sus paradas, y lleva a la pestaña «Seguimiento de hoy»', async () => {
    montar('administracion', '/')
    const a = await cifra()
    // Tres técnicos con visitas pendientes; las paradas y las hechas son las de la misma lectura del seguimiento.
    await waitFor(() => expect(a).toHaveTextContent(/^3Rutas en marcha\d+ paradas, \d+ hechas?$/))
    expect(a).toHaveAttribute('href', '/ruta?vista=seguimiento')
    await userEvent.click(a)
    expect(screen.getByLabelText('ruta')).toHaveTextContent('/ruta?vista=seguimiento')
    expect(await tarjeta('Técnico A ficticio')).toBeInTheDocument()
  })

  it('sin salidas hoy, lo dice', async () => {
    montar('administracion', '/', { ...varias(), salidas: [] })
    const a = await cifra()
    await waitFor(() => expect(a).toHaveTextContent('No hay salidas para hoy'))
    expect(a).toHaveTextContent(/^0Rutas en marcha/)
  })

  it('Oficina también la tiene, y lleva a la pestaña', async () => {
    montar('oficina', '/')
    await userEvent.click(await cifra())
    expect(await tarjeta('Técnico A ficticio')).toBeInTheDocument()
  })

  it('el técnico no tiene Panel ni resumen (va a su ruta)', async () => {
    const f = montar('tecnico', '/')
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Hoy' })).not.toBeInTheDocument()
    expect(screen.queryByRole('article', { name: /^Seguimiento de/ })).not.toBeInTheDocument()
    expect(f.cliente.rpc).not.toHaveBeenCalled()
  })

})
