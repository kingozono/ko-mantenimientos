// Panel › «Entregas previstas» y «Terminados sin entrega asignada» (propuesta aprobada por administración el 22/12/2026).
// Datos ficticios 9001 (hoy es el 14/12/2026 en las pruebas). Sin datos reales.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { resumirEquipos } from '../lib/sinEntrega'
import { textoConfirmacion, textoEstadoVisita } from '../lib/seguimientoRuta'
import { clienteFalso } from '../pruebas/clienteFalso'
import { HOY_PANEL, tablasPanelPc } from '../pruebas/panelPcFicticio'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
type Tablas = Record<string, Record<string, unknown>[]>
const CENTRO = { nombre: 'Centro ficticio 01', poblacion: 'Municipio ficticio', zona_codigo: '99.01', clientes: { nombre: 'Cliente ficticio 9001' } }

function montar(ruta: string, tablas: Tablas = tablasPanelPc(), rol = 'oficina') {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}

/** Las tablas del Panel con dos trabajos del CENTRO listos (criterio de custodia de #554) y el detalle de equipos. */
function conCentro(): Tablas {
  const t = tablasPanelPc()
  const trab = (id: number, donde: string) => ({ id, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', donde_se_hace: donde,
    tecnico_id: null, abierto_en: '2026-12-12T09:00:00Z', centros: null, planes: { centros: CENTRO } })
  return {
    ...t,
    trabajos: [...t.trabajos.map((x) => (x.id === 82 ? { ...x, planes: { centros: CENTRO } } : x)), trab(89, 'CENTRO'), trab(90, 'CENTRO')],
    v_trabajos_progreso: [...t.v_trabajos_progreso,
      { trabajo_id: 89, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', completo: true, terminados: 3, pendientes_entrega: 3 },
      { trabajo_id: 90, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', completo: true, terminados: 1, pendientes_entrega: 1 }],
    trabajo_equipos: [
      { id: 1, trabajo_id: 82, equipo_id: 1, cantidad: 1, situacion: 'TERMINADO', anulado: false, recibido_en: null, equipos: { modelo: 'Generador ficticio B' } },
      { id: 2, trabajo_id: 82, equipo_id: null, cantidad: 1, situacion: 'TERMINADO', anulado: false, recibido_en: null, equipos: null },
      // 89: uno en el taller (cuenta) y dos mantenidos en el cliente (no se entregan).
      { id: 3, trabajo_id: 89, equipo_id: 3, cantidad: 1, situacion: 'TERMINADO', anulado: false, recibido_en: '2026-12-13T09:00:00Z', equipos: { modelo: 'Generador ficticio C' } },
      { id: 4, trabajo_id: 89, equipo_id: null, cantidad: 2, situacion: 'TERMINADO', anulado: false, recibido_en: null, equipos: null },
      // 90: todo mantenido en el cliente: no sale.
      { id: 5, trabajo_id: 90, equipo_id: null, cantidad: 1, situacion: 'TERMINADO', anulado: false, recibido_en: null, equipos: null },
    ],
  }
}

describe('Panel › entregas', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(HOY_PANEL) })
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('«Entregas previstas» lleva a solo las entregas de hoy, con su cita y si están hechas (sin aplazadas ni recogidas)', async () => {
    montar('/ruta?vista=seguimiento&accion=ENTREGA', tablasPanelPc(), 'administracion')
    expect(await screen.findByRole('heading', { name: 'Entregas de hoy' })).toBeInTheDocument()
    const tabla = await screen.findByRole('table')
    const filas = within(tabla).getAllByRole('row').slice(1)
    expect(filas).toHaveLength(2)   // la 1 (confirmada) y la 3 (pendiente); la 4 está aplazada y la 2 es una recogida
    expect(filas[0]).toHaveTextContent('Cita confirmada')
    expect(filas[0]).toHaveTextContent('Pendiente')
    expect(within(filas[0]).getByRole('link', { name: 'Registrar entrega' })).toHaveAttribute('href', '/trabajos/81/entrega')
    expect(filas[1]).toHaveTextContent('Pendiente de llamar')
    expect(screen.getByText(/2 previstas · 0 hechas · 1 con cita confirmada/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver todo el seguimiento de hoy' })).toHaveAttribute('href', '/ruta?vista=seguimiento')
    // Al cambiar de pestaña, el filtro no se arrastra.
    expect(screen.getByRole('link', { name: 'Seguimiento de hoy' }).getAttribute('href')).not.toContain('accion')
  })

  it('sin filtro, el seguimiento sigue como siempre (tarjetas por técnico)', async () => {
    montar('/ruta?vista=seguimiento', tablasPanelPc(), 'administracion')
    expect(await screen.findByRole('heading', { name: 'Seguimiento de hoy' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Cargando…')).toBeNull())
    expect(screen.queryByRole('heading', { name: 'Entregas de hoy' })).toBeNull()
  })

  it('la cifra «Terminados sin entrega asignada» y su lista coinciden, con el criterio de custodia en los trabajos del centro', async () => {
    montar('/', conCentro())
    const zona = await screen.findByRole('region', { name: 'Me toca decidir' })
    const cifra = within(zona).getByRole('link', { name: /Terminados sin entrega asignada/ })
    await waitFor(() => expect(cifra).not.toHaveTextContent('Leyendo'))
    // 82 (taller, en una salida ya cerrada) y 89 (centro, uno en el taller). 81 tiene entrega hoy; 90 no tiene nada en el taller.
    expect(cifra).toHaveTextContent(/^2Terminados sin entrega asignada/)
    expect(cifra).toHaveAttribute('href', '/trabajos/sin-entrega')
    await userEvent.click(cifra)
    expect(await screen.findByRole('heading', { name: 'Terminados sin entrega asignada' })).toBeInTheDocument()
    const lista = await screen.findAllByRole('listitem', { name: /^Trabajo / })
    expect(lista).toHaveLength(2)
    const [t82, t89] = lista
    expect(t82).toHaveTextContent('Cliente ficticio 9001')
    expect(t82).toHaveTextContent('Municipio ficticio · zona 99.01')
    expect(t82).toHaveTextContent('Generador ficticio B · Sin identificar')
    expect(t89).toHaveTextContent('Generador ficticio C')
    expect(t89).not.toHaveTextContent('Sin identificar')
    expect(t89).toHaveTextContent('1 por entregar')   // de los 3 terminados, solo 1 está en el taller
    expect(within(t82).getByRole('link', { name: 'Registrar la entrega' })).toHaveAttribute('href', '/trabajos/82/entrega')
    expect(within(t82).getByRole('link', { name: 'Abrir la ficha' })).toHaveAttribute('href', '/trabajos/82')
    // Salidas que aún se pueden editar, de hoy en adelante: la 2 (hoy) y la 3 (mañana); ni la 1 (en curso), ni la anulada, ni la cerrada.
    const sel = within(t82).getByRole('combobox', { name: 'Añadir a una salida' })
    await waitFor(() => expect(within(sel).getAllByRole('option')).toHaveLength(3))
    expect(within(sel).getAllByRole('option').map((o) => o.getAttribute('value'))).toEqual(['', '2', '3'])
  })

  it('un envío previsto en transportes cuenta como entrega asignada (en la cifra y en la lista)', async () => {
    const t = tablasPanelPc()
    t.transportes = [{ id: 1, trabajo_id: 82, sentido: 'SALIDA', contenido: 'EQUIPOS', estado: 'PREVISTO' }]
    montar('/trabajos/sin-entrega', t)
    expect(await screen.findByText('No hay trabajos terminados sin entrega asignada.')).toBeInTheDocument()
  })

  it('un envío ya recibido o anulado no cuenta: el trabajo sigue en la lista', async () => {
    const t = tablasPanelPc()
    t.transportes = [{ id: 1, trabajo_id: 82, sentido: 'SALIDA', contenido: 'EQUIPOS', estado: 'ANULADO' }]
    montar('/trabajos/sin-entrega', t)
    expect(await screen.findAllByRole('listitem', { name: /^Trabajo / })).toHaveLength(1)
  })

  it('si no se pueden leer las salidas, la lista lo dice (nunca «no hay»)', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: tablasPanelPc(), perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    const original = f.from.getMockImplementation()!
    const { consultaFalsa } = await import('../pruebas/consultaFalsa')
    f.from.mockImplementation((tb: string) => (tb === 'salidas' ? consultaFalsa([], 'permiso denegado') : original(tb)) as never)
    render(<MemoryRouter initialEntries={['/trabajos/sin-entrega']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    expect(await screen.findByText(/No se ha podido leer la lista: permiso denegado/)).toBeInTheDocument()
    expect(screen.queryByText('No hay trabajos terminados sin entrega asignada.')).toBeNull()
  })

  it('«Nueva salida con esta entrega» abre Editar salida con la entrega puesta', async () => {
    montar('/trabajos/sin-entrega')
    const [t82] = await screen.findAllByRole('listitem', { name: /^Trabajo / })
    await userEvent.click(within(t82).getByRole('button', { name: 'Nueva salida con esta entrega' }))
    expect(await screen.findByText('Añadida la entrega del trabajo 82. Revisa la salida y pulsa «Guardar».')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByRole('combobox', { name: 'Acción' }).map((s) => (s as HTMLSelectElement).value)).toEqual(['ENTREGA']))
  })

  it('a una salida existente que aún se puede cambiar, la entrega se añade; a una cerrada, no', async () => {
    montar('/salidas/3?entrega=82')
    expect(await screen.findByText('Añadida la entrega del trabajo 82. Revisa la salida y pulsa «Guardar».')).toBeInTheDocument()
    const acciones = screen.getAllByRole('combobox', { name: 'Acción' }).map((s) => (s as HTMLSelectElement).value)
    expect(acciones.filter((a) => a === 'ENTREGA')).toHaveLength(2)   // la que ya tenía (8) y la nueva
  })

  it('a una salida cerrada no se añade', async () => {
    montar('/salidas/5?entrega=81')
    expect(await screen.findByText(/esta salida ya no se puede cambiar/)).toBeInTheDocument()
  })
})

describe('lib/sinEntrega y textos del filtro', () => {
  it('resume los equipos terminados; en un trabajo del centro, solo los del taller', () => {
    const filas = [
      { trabajo_id: 1, cantidad: 2, situacion: 'TERMINADO', recibido_en: null, equipos: null },
      { trabajo_id: 1, cantidad: 1, situacion: 'TERMINADO', recibido_en: '2026-12-13T09:00:00Z', equipos: { modelo: 'Modelo ficticio' } },
      { trabajo_id: 1, cantidad: 1, situacion: 'ENTREGADO', recibido_en: null, equipos: { modelo: 'Modelo ficticio' } },
      { trabajo_id: 1, cantidad: 1, situacion: 'TERMINADO', anulado: true, recibido_en: null, equipos: { modelo: 'Modelo ficticio' } },
    ]
    expect(resumirEquipos(filas, false)).toEqual([{ texto: 'Modelo ficticio', cantidad: 1 }, { texto: 'Sin identificar', cantidad: 2 }])
    expect(resumirEquipos(filas, true)).toEqual([{ texto: 'Modelo ficticio', cantidad: 1 }])
  })
  it('textos de confirmación y estado', () => {
    expect(textoConfirmacion('CONFIRMADA')).toBe('Cita confirmada')
    expect(textoConfirmacion('SIN_RESPUESTA')).toBe('Sin respuesta')
    expect(textoConfirmacion('PENDIENTE')).toBe('Pendiente de llamar')
    expect(textoEstadoVisita({ estado: 'completa', detalle: null })).toBe('Hecha')
    expect(textoEstadoVisita({ estado: 'parcial', detalle: '1 de 2' })).toBe('Parcial · 1 de 2')
  })
})

describe('sinEntrega · lectura del detalle (P1 de Codex sobre df6521f)', () => {
  it('nombra la clave foránea de trabajo_equipos → equipos (hay dos: equipo_id y retirado_equipo_id)', async () => {
    const { readFileSync } = await import('node:fs')
    const { fileURLToPath } = await import('node:url')
    const fuente = readFileSync(fileURLToPath(new URL('../lib/sinEntrega.ts', import.meta.url)), 'utf8')
    expect(fuente).toContain('equipos!trabajo_equipos_equipo_id_fkey(modelo)')
    expect(fuente).not.toMatch(/[^!_]equipos\(modelo\)/)
  })
})
