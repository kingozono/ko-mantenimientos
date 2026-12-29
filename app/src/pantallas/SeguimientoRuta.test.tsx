// Seguimiento de rutas de hoy (PC, Administración y Oficina), con datos ficticios (planes 9001-xx-xx).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { RUTAS, MENU } from '../rutas/registro'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const T1 = '00000000-0000-4000-8000-0000000000a1'
const T2 = '00000000-0000-4000-8000-0000000000a2'

const par = (id: number, salida_id: number, orden: number, plan: string, extra: Record<string, unknown> = {}) => ({
  id, salida_id, orden, plan_id: plan, trabajo_id: id * 10, accion: 'RECOGIDA', confirmacion: 'CONFIRMADA', cita_hora: null,
  parada_origen_id: null, planes: { centros: { nombre: `Centro ficticio ${plan.slice(5, 7)}`, clientes: { nombre: 'Cliente ficticio' } } }, ...extra,
})
const ev = (trabajo: number, autor: string, hora: string, extra: Record<string, unknown> = {}) => ({
  tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: String(trabajo), datos: {}, origen: 'MOVIL', autor,
  ocurrido_en: `2026-12-14T${hora}:00+01:00`, registrado_en: `2026-12-14T${hora}:30+01:00`, ...extra,
})

function tablas() {
  return {
    usuarios: [{ id: T1, nombre: 'Técnico A ficticio' }, { id: T2, nombre: 'Técnico B ficticio' }],
    salidas: [
      { id: 1, fecha: '2026-12-14', estado: 'EN_CURSO', tecnico_id: T1 },
      { id: 2, fecha: '2026-12-14', estado: 'CONFIRMADA', tecnico_id: T1 },
      { id: 3, fecha: '2026-12-14', estado: 'CONFIRMADA', tecnico_id: T2 },
      { id: 4, fecha: '2026-12-15', estado: 'CONFIRMADA', tecnico_id: T2 },
    ],
    paradas: [
      par(1, 1, 1, '9001-01-01'), par(2, 1, 2, '9001-02-01', { confirmacion: 'APLAZADA' }), par(3, 1, 3, '9001-03-01'),
      par(4, 2, 1, '9001-02-01', { parada_origen_id: 2 }),
      par(5, 3, 1, '9001-05-01'),
      par(6, 4, 1, '9001-06-01'),
    ],
    eventos: [ev(10, T1, '09:58')],
    // Trabajo 10 con todo recogido: su recogida sale completa.
    trabajo_equipos: [{ trabajo_id: 10, cantidad: 1, situacion: 'RECOGIDO', anulado: false }],
    v_trabajos_progreso: [{ trabajo_id: 10, alcance_vigente: 1 }],
  }
}

function montar(rol: string, url = '/seguimiento-ruta', t: Record<string, Record<string, unknown>[]> = tablas()) {
  const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[url]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}

describe('Seguimiento de hoy (PC)', () => {
  // PC: ≥ 1024 px (lib/pantalla.ts). Sin matchMedia se toma como móvil.
  const pantalla = (pc: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: pc && q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-14T11:30:00+01:00') }); pantalla(true) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('salida preparada antes de abrir los trabajos: sin enlace, cuenta lo registrado; y dice empezada, sin registrar y siguiente (29/12)', async () => {
    const plan = (n: number) => `9001-0${n}-01`
    const reg = (trabajo: number, parada_id: number, hora: string) => ev(trabajo, T1, hora, { datos: { parada_id, equipos: [{ cantidad: 1 }] } })
    montar('administracion', undefined, {
      ...tablas(),
      salidas: [{ id: 1, fecha: '2026-12-14', estado: 'PREPARADA', tecnico_id: T1 }],
      paradas: [1, 2, 3, 4, 5, 6].map((n) => par(n, 1, n, plan(n), { trabajo_id: null, resuelta_como: null })),
      trabajos: [1, 2, 3, 4, 5, 6].map((n) => ({ id: n * 10, plan_id: plan(n), estado: 'ABIERTO' })),
      eventos: [reg(10, 1, '09:07'), ev(20, T1, '09:42', { tipo: 'trabajo_identificar', tabla: 'equipos', registro_id: '7', datos: { parada_id: 2, trabajo_id: 20 } }),
        reg(40, 4, '11:03')],
      trabajo_equipos: [1, 2, 3, 4, 5, 6].map((n) => ({ trabajo_id: n * 10, cantidad: 1, situacion: n === 1 || n === 4 ? 'RECOGIDO' : 'EN_CLIENTE', anulado: false })),
      v_trabajos_progreso: [1, 2, 3, 4, 5, 6].map((n) => ({ trabajo_id: n * 10, alcance_vigente: 1 })),
    })
    const a = await screen.findByRole('article', { name: 'Seguimiento de Técnico A ficticio' })
    const estados = [...a.querySelectorAll('.seg-paso-estado')].map((x) => x.textContent)
    expect(estados).toEqual(['Registrada 09:07', 'Empezada 09:42', 'Sin registrar', 'Registrada 11:03', 'Siguiente', 'Pendiente'])
    expect(a).toHaveTextContent('2 de 6 paradas')
    expect(a).toHaveTextContent('Salida 1 · En curso')
    expect(a).toHaveTextContent('Ha seguido la ruta sin terminar de registrar las paradas 2 y 3.')
    expect(a).toHaveTextContent('Equipo identificado; falta registrar la recogida')
  })

  it('el trabajo deducido de una visita no quita su registro a otra que sí lo tiene enlazado', async () => {
    montar('administracion', undefined, {
      ...tablas(),
      salidas: [{ id: 1, fecha: '2026-12-14', estado: 'EN_CURSO', tecnico_id: T1 }],
      paradas: [par(1, 1, 1, '9001-01-01'), par(2, 1, 2, '9001-01-01', { trabajo_id: null })],
      trabajos: [{ id: 10, plan_id: '9001-01-01', estado: 'ABIERTO' }],
      eventos: [ev(10, T1, '09:00', { datos: { equipos: [{ cantidad: 1 }] } })],   // sin parada_id
      trabajo_equipos: [{ trabajo_id: 10, cantidad: 1, situacion: 'RECOGIDO', anulado: false }, { trabajo_id: 10, cantidad: 1, situacion: 'EN_CLIENTE', anulado: false }],
      v_trabajos_progreso: [{ trabajo_id: 10, alcance_vigente: 2 }],
    })
    const a = await screen.findByRole('article', { name: 'Seguimiento de Técnico A ficticio' })
    expect([...a.querySelectorAll('.seg-paso-estado')].map((x) => x.textContent)).toEqual(['Parcial 09:00', 'Pendiente'])
  })

  it('Administración ve una tarjeta por técnico con progreso, último registro y último envío del móvil', async () => {
    montar('administracion')
    expect(await screen.findByRole('heading', { name: 'Seguimiento de hoy' })).toBeInTheDocument()
    const a = await screen.findByRole('article', { name: 'Seguimiento de Técnico A ficticio' })
    // Salidas 1 y 2 juntas; la aplazada y vuelta a citar cuenta una sola vez: 3 visitas (la 1, la nueva cita y la 3).
    expect(within(a).getByText('Salidas 1 + 2')).toBeInTheDocument()
    expect(within(a).getByText('1 de 3 paradas')).toBeInTheDocument()
    expect(within(a).getByText('Último registro').nextSibling).toHaveTextContent('09:58')
    expect(within(a).getByText('Último envío del móvil').nextSibling).toHaveTextContent('09:58')
    expect(within(a).getByText('Entre la parada 1 y la 2')).toBeInTheDocument()
    expect(within(a).getByText(/aplazada antes/)).toBeInTheDocument()
    expect(within(a).getByText(/se muestra una sola vez/)).toBeInTheDocument()
    expect(within(a).getAllByRole('listitem')).toHaveLength(3)
    expect(within(a).getByRole('status')).toHaveTextContent(/Sin registros nuevos desde hace 1 h 32 min/)
    const b = screen.getByRole('article', { name: 'Seguimiento de Técnico B ficticio' })
    expect(within(b).getByText('0 de 1 parada')).toBeInTheDocument()
    expect(within(b).getByText('Aún no ha registrado nada')).toBeInTheDocument()
    expect(within(b).getAllByText('Ninguno hoy')).toHaveLength(2)
  })

  it('no muestra la salida de otro día y no enseña ubicación ni mapas', async () => {
    montar('administracion')
    await screen.findByRole('article', { name: 'Seguimiento de Técnico B ficticio' })
    expect(screen.queryByText(/Centro ficticio 06/)).not.toBeInTheDocument()
    // En la pantalla (el menú lateral tiene «Mapa de Planes SAT», que no es un mapa del técnico).
    expect(within(screen.getByRole('main')).queryByRole("link", { name: /Navegar|mapa/i })).not.toBeInTheDocument()
    expect(screen.getByText(/No muestra su ubicación/)).toBeInTheDocument()
  })

  it('Oficina también lo ve (decisión del administrador, 15/12)', async () => {
    montar('oficina')
    expect(await screen.findByRole('article', { name: 'Seguimiento de Técnico A ficticio' })).toBeInTheDocument()
  })

  it('el técnico no lo ve', async () => {
    montar('tecnico')
    expect(await screen.findByRole('heading', { name: 'Solo para Administración y Oficina' })).toBeInTheDocument()
    expect(screen.getByText('Esta pantalla es de Administración y de la Oficina.')).toBeInTheDocument()
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
  })

  it('es de solo lectura: no hay botones que cambien datos y no escribe en la base', async () => {
    const f = montar('administracion')
    await screen.findByRole('article', { name: 'Seguimiento de Técnico A ficticio' })
    const pantalla = screen.getByRole('heading', { name: 'Seguimiento de hoy' }).closest('section')!
    // Dentro de la pantalla solo hay un botón: «Actualizar» (leer de nuevo). Nada guarda, confirma ni aplaza.
    expect(within(pantalla).getAllByRole('button').map((b) => b.textContent)).toEqual(['Actualizar'])
    expect(f.cliente.rpc).not.toHaveBeenCalled()
  })

  it('sin salidas hoy, lo dice', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { ...tablas(), salidas: [] }, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true } })
    render(<MemoryRouter initialEntries={['/seguimiento-ruta']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    expect(await screen.findByText('No hay salidas para hoy.')).toBeInTheDocument()
  })

  it('una recogida parcial se ve parcial en la tarjeta, con sus unidades, y no cuenta como parada hecha', async () => {
    const t = tablas()
    const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true },
      tablas: { ...t,
        trabajo_equipos: [
          { trabajo_id: 10, cantidad: 1, situacion: 'RECOGIDO', anulado: false },
          { trabajo_id: 10, cantidad: 1, situacion: 'EN_CLIENTE', anulado: false },
        ],
        v_trabajos_progreso: [{ trabajo_id: 10, alcance_vigente: 2 }],
      } })
    render(<MemoryRouter initialEntries={['/seguimiento-ruta']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    const a = await screen.findByRole('article', { name: 'Seguimiento de Técnico A ficticio' })
    expect(within(a).getByText('Recogida registrada (1 de 2)')).toBeInTheDocument()
    expect(within(a).getByText(/^Parcial/)).toBeInTheDocument()
    expect(within(a).getByText(/0 de 3 paradas · 1 parcial/)).toBeInTheDocument()
    expect(within(a).getByText('En la parada 1: registro parcial, faltan unidades')).toBeInTheDocument()
    expect(within(a).queryByText(/^Registrada 09:58$/)).not.toBeInTheDocument()
  })

  it('con registro en la última parada y una anterior pendiente, la tarjeta no dice que ha registrado todas', async () => {
    const t = tablas()
    const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true },
      tablas: { ...t,
        salidas: [{ id: 3, fecha: '2026-12-14', estado: 'EN_CURSO', tecnico_id: T2 }],
        paradas: [par(5, 3, 1, '9001-05-01'), par(6, 3, 2, '9001-06-01', { trabajo_id: 60 })],
        eventos: [ev(60, T2, '10:15')],
        trabajo_equipos: [{ trabajo_id: 60, cantidad: 1, situacion: 'RECOGIDO', anulado: false }],
        v_trabajos_progreso: [{ trabajo_id: 60, alcance_vigente: 1 }],
      } })
    render(<MemoryRouter initialEntries={['/seguimiento-ruta']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    const b = await screen.findByRole('article', { name: 'Seguimiento de Técnico B ficticio' })
    expect(within(b).getByText('Queda sin completar la parada 1')).toBeInTheDocument()
    expect(within(b).queryByText('Ha registrado todas las paradas')).not.toBeInTheDocument()
    expect(within(b).getByText('1 de 2 paradas')).toBeInTheDocument()
  })

  it('en el móvil, Administración no ve la pantalla ni se lee nada de la base', async () => {
    pantalla(false)
    const f = montar('administracion')
    expect(await screen.findByRole('heading', { name: 'Solo en PC' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Seguimiento de hoy' })).not.toBeInTheDocument()
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(f.cliente.from).not.toHaveBeenCalledWith('eventos')
    expect(f.cliente.from).not.toHaveBeenCalledWith('paradas')
  })

  it('la pantalla no entra en el menú hasta integrar #375', () => {
    expect(RUTAS.some((r) => r.ruta === 'seguimiento-ruta')).toBe(true)
    expect(MENU.some((m) => m.a === '/seguimiento-ruta')).toBe(false)
  })
})

// P1 de R13 sobre f7bb7e0: la CARGA real solo leía eventos de los técnicos, así que una operación posterior de
// Administración (otro autor) no llegaba nunca al cálculo y el acumulado del trabajo completaba la visita 1/3.
describe('Seguimiento de hoy: carga real de eventos con una operación posterior de Administración', () => {
  const pantalla = () => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-14T11:30:00+01:00') }); pantalla() })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  const ADMIN = '00000000-0000-4000-8000-0000000000ad'
  const montarCon = (eventos: Record<string, unknown>[]) => {
    const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true },
      tablas: {
        usuarios: [{ id: T1, nombre: 'Técnico A ficticio' }, { id: ADMIN, nombre: 'Admin ficticia' }],
        salidas: [{ id: 1, fecha: '2026-12-14', estado: 'EN_CURSO', tecnico_id: T1 }],
        paradas: [par(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), par(2, 1, 2, '9001-01-01', { trabajo_id: 10 })],
        eventos,
        // Acumulado del trabajo: ya hay 3 de 3 recogidos (1 en la visita 1 y 2 por una operación posterior).
        trabajo_equipos: [{ trabajo_id: 10, cantidad: 3, situacion: 'RECOGIDO', anulado: false }],
        v_trabajos_progreso: [{ trabajo_id: 10, alcance_vigente: 3 }],
      } })
    render(<MemoryRouter initialEntries={['/seguimiento-ruta']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    return f
  }
  const visita1 = { datos: { parada_id: 1, equipos: [{ fila: 1, equipo_id: 1, cantidad: 1 }] } }

  it('la visita 1/3 conserva «parcial» aunque Administración haya registrado después, sin parada, el resto del trabajo', async () => {
    montarCon([ev(10, T1, '09:00', visita1), ev(10, ADMIN, '10:00', { origen: 'PC', datos: { equipos: [{ fila: 2, equipo_id: 2, cantidad: 2 }] } })])
    const a = await screen.findByRole('article', { name: 'Seguimiento de Técnico A ficticio' })
    expect(within(a).getByText('Recogidas 1 de 3 en esta visita')).toBeInTheDocument()
    expect(within(a).queryByText('Ha registrado todas las paradas')).not.toBeInTheDocument()
    expect(within(a).getByText(/0 de 2 paradas/)).toBeInTheDocument()   // la parcial no cuenta como hecha
    expect(within(a).getByText(/1 parcial/)).toBeInTheDocument()
  })

  it('control positivo: sin operación posterior, esa misma visita con el trabajo ya entero sí sale completa', async () => {
    montarCon([ev(10, T1, '09:00', { datos: { parada_id: 1, equipos: [{ fila: 1, equipo_id: 1, cantidad: 3 }] } })])
    const a = await screen.findByRole('article', { name: 'Seguimiento de Técnico A ficticio' })
    expect(await within(a).findByText('1 de 2 paradas')).toBeInTheDocument()
    expect(within(a).queryByText('Recogidas 1 de 3 en esta visita')).not.toBeInTheDocument()
  })
  // Dot: si la segunda lectura (operaciones de cualquier autor) falla, la ausencia de eventos no puede certificar cierre.
  it('si falla la segunda lectura de operaciones, la visita 1/3 NO sale «hecha»: se conserva Parcial', async () => {
    const tablasDe = {
      usuarios: [{ id: T1, nombre: 'Técnico A ficticio' }, { id: ADMIN, nombre: 'Admin ficticia' }],
      salidas: [{ id: 1, fecha: '2026-12-14', estado: 'EN_CURSO', tecnico_id: T1 }],
      paradas: [par(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), par(2, 1, 2, '9001-01-01', { trabajo_id: 10 })],
      eventos: [ev(10, T1, '09:00', visita1), ev(10, ADMIN, '10:00', { origen: 'PC', datos: { equipos: [{ fila: 2, equipo_id: 2, cantidad: 2 }] } })],
      trabajo_equipos: [{ trabajo_id: 10, cantidad: 3, situacion: 'RECOGIDO', anulado: false }],
      v_trabajos_progreso: [{ trabajo_id: 10, alcance_vigente: 3 }],
    }
    const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true }, tablas: tablasDe })
    // La segunda consulta a «eventos» (la de operaciones de cualquier autor) devuelve un error de la base de datos.
    let consultasEventos = 0
    const desde = f.cliente.from.bind(f.cliente)
    ;(f.cliente as unknown as { from: unknown }).from = (t: string) => {
      const q = desde(t)
      if (t !== 'eventos' || ++consultasEventos !== 2) return q
      return { select: () => ({ in: () => ({ gte: () => ({ order: () => ({ limit: () => Promise.resolve({ data: null, error: { message: 'fallo simulado' } }) }) }) }) }) }
    }
    render(<MemoryRouter initialEntries={['/seguimiento-ruta']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    const a = await screen.findByRole('article', { name: 'Seguimiento de Técnico A ficticio' })
    expect(consultasEventos).toBe(2)
    expect(within(a).getByText('Recogidas 1 de 3 en esta visita')).toBeInTheDocument()
    expect(within(a).getByText(/0 de 2 paradas/)).toBeInTheDocument()
    expect(within(a).queryByText('Ha registrado todas las paradas')).not.toBeInTheDocument()
  })
  // #383, dictamen de 1746bcd (P1): la carga real debe LEER `cancelada_en`; sin esa columna una cancelada no se distingue.
  it('la carga pide «cancelada_en» y una parada cancelada no cuenta ni deja la ruta abierta', async () => {
    const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true },
      tablas: {
        usuarios: [{ id: T1, nombre: 'Técnico A ficticio' }],
        salidas: [{ id: 1, fecha: '2026-12-14', estado: 'EN_CURSO', tecnico_id: T1 }],
        paradas: [par(1, 1, 1, '9001-01-01', { trabajo_id: 10 }), par(2, 1, 2, '9001-02-01', { trabajo_id: 20, cancelada_en: '2026-12-14T08:00:00+01:00' })],
        eventos: [ev(10, T1, '09:58')],
        trabajo_equipos: [{ trabajo_id: 10, cantidad: 1, situacion: 'RECOGIDO', anulado: false }],
        v_trabajos_progreso: [{ trabajo_id: 10, alcance_vigente: 1 }],
      } })
    const selects: string[] = []
    const desde = f.cliente.from.bind(f.cliente)
    ;(f.cliente as unknown as { from: unknown }).from = (t: string) => {
      const q = desde(t) as unknown as { select: (c?: string) => unknown }
      if (t !== 'paradas') return q
      const sel = q.select.bind(q)
      q.select = (c?: string) => { selects.push(String(c)); return sel(c) }
      return q
    }
    render(<MemoryRouter initialEntries={['/seguimiento-ruta']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    const a = await screen.findByRole('article', { name: 'Seguimiento de Técnico A ficticio' })
    expect(selects.some((c) => c.includes('cancelada_en'))).toBe(true)
    expect(within(a).getByText('1 de 1 parada')).toBeInTheDocument()
    expect(within(a).getByText('Ha registrado todas las paradas')).toBeInTheDocument()
  })
})
