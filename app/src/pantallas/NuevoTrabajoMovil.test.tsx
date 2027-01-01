// Encargo 3A (21/12/2026) y 01/01/2027: «Nuevo trabajo» del técnico en el móvil (guarda por la cola; sin la migración, no crea nada) y «Actualizar» en la
// cabecera común del móvil del técnico. Datos ficticios.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { CATALOGO_TIPOS } from '../lib/nuevoTrabajo'
import { clienteFalso } from '../pruebas/clienteFalso'
import { TEXTO_PROXIMAMENTE } from './NuevoTrabajoMovil'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const YO = '00000000-0000-4000-8000-000000000001'

/** El catálogo de la base: con un nombre cambiado (para ver que sale de ahí y no de la app) y un tipo dado de baja. */
const CATALOGO_BASE = CATALOGO_TIPOS.map((t) => ({
  ...t,
  nombre: t.codigo === 'INS' ? 'Instalación (de la base)' : t.nombre,
  activo: t.codigo !== 'ALQ',
}))

function montar(ruta: string, rol = 'tecnico', tablas: Record<string, Record<string, unknown>[]> = {}, conMigracion = false,
  rpc?: NonNullable<Parameters<typeof clienteFalso>[0]>['rpc']) {
  const almacen = new AlmacenMemoria()
  const f = clienteFalso({ sesionInicial: true, rpc, sinColumna: conMigracion ? undefined : { tabla: 'trabajos_por_confirmar', columna: 'trabajo_id' }, perfil: { nombre: 'Técnico ficticio', rol, activo: true },
    tablas: { trabajo_tipos: CATALOGO_BASE, centros: [{ id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } }], ...tablas } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { ...f, almacen }
}
beforeEach(() => { localStorage.clear(); vi.stubEnv('VITE_SUPABASE_URL', 'https://ejemplo.supabase.co') })
afterEach(() => { localStorage.clear(); vi.unstubAllEnvs() })

describe('Nuevo trabajo (técnico, móvil)', () => {
  it('«Mis trabajos» lleva arriba el botón «Nuevo trabajo», a la pantalla nueva del técnico (no a la de la oficina)', async () => {
    montar('/mis-trabajos')
    const cabecera = (await screen.findByRole('heading', { level: 1, name: 'Mis trabajos' })).parentElement as HTMLElement
    expect(within(cabecera).getByRole('link', { name: 'Nuevo trabajo' })).toHaveAttribute('href', '/mis-trabajos/nuevo')
    await userEvent.click(within(cabecera).getByRole('link', { name: 'Nuevo trabajo' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Nuevo trabajo' })).toBeInTheDocument()
  })

  it('solo los 4 tipos del técnico, en orden: Reparación, Diagnóstico, Instalación y Trabajo interno (nombres del catálogo); sin «Otros tipos»', async () => {
    montar('/mis-trabajos/nuevo')
    const grupo = await screen.findByRole('group', { name: 'Tipos de trabajo' })
    await waitFor(() => expect(grupo).toHaveTextContent('Instalación (de la base)'))   // el nombre sale de la base, no de la app
    expect([...grupo.querySelectorAll('[data-tipo]')].map((b) => b.getAttribute('data-tipo'))).toEqual(['REP', 'DIA', 'INS', 'INT'])
    expect(within(grupo).getAllByRole('button').map((b) => b.querySelector('strong')?.textContent))
      .toEqual(['Reparación', 'Diagnóstico', 'Instalación (de la base)', 'Trabajo interno'])
    expect(within(grupo).getByRole('button', { name: /Diagnóstico/ })).toHaveTextContent('Abre una Reparación en fase de diagnóstico')
    expect(grupo.querySelector('[data-tipo="REP"]')).not.toHaveTextContent('Abre')
    expect(screen.queryByRole('region', { name: 'Otros tipos' })).toBeNull()
    expect(screen.queryByText('Otros tipos')).toBeNull()
    expect(document.querySelectorAll('[data-tipo]')).toHaveLength(4)
    // Iconos de los tipos: los de siempre (IconoTipoTrabajo).
    expect(grupo.querySelector('[data-tipo="INT"] svg')?.getAttribute('data-icono-tipo')).toBe('INT')
  })

  it('fuera del móvil (23/12): ni Presupuesto (oficina), ni Incidencia (Expediente SAT), ni Mantenimiento ni el resto, aunque estén activos', async () => {
    for (const c of ['PRE', 'INC', 'MTO', 'MTP']) expect(CATALOGO_BASE.find((t) => t.codigo === c)?.activo).toBe(true)
    montar('/mis-trabajos/nuevo')
    const grupo = await screen.findByRole('group', { name: 'Tipos de trabajo' })
    await waitFor(() => expect(grupo).toHaveTextContent('Instalación (de la base)'))
    for (const c of ['PRE', 'INC', 'MTO', 'MTP', 'REM', 'EST', 'DES', 'FAB', 'ALQ']) expect(document.querySelector(`[data-tipo="${c}"]`)).toBeNull()
    expect(screen.queryByRole('button', { name: /Presupuesto|Incidencia|Mantenimiento/ })).toBeNull()
  })

  it('no simula éxito: elegir un tipo no escribe nada y «Crear trabajo» sigue desactivado con la explicación', async () => {
    const f = montar('/mis-trabajos/nuevo')
    await screen.findByText(TEXTO_PROXIMAMENTE)
    const crear = screen.getByRole('button', { name: 'Crear trabajo' })
    expect(crear).toBeDisabled()
    expect(crear).toHaveAccessibleDescription(TEXTO_PROXIMAMENTE)
    expect(TEXTO_PROXIMAMENTE).toMatch(/^Próximamente: falta ponerlo en marcha/)
    const diagnostico = within(screen.getByRole('group', { name: 'Tipos de trabajo' })).getByRole('button', { name: /Diagnóstico/ })
    await userEvent.click(diagnostico)
    expect(diagnostico).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Crear trabajo' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Crear trabajo' }))
    // Nada a la base ni a la cola, y ningún «creado».
    expect(f.rpc.mock.calls.filter(([fn]) => fn !== 'fn_capacidad_justificantes')).toEqual([])
    expect(await f.almacen.todas()).toEqual([])
    expect(screen.queryByText(/creado|abierto el trabajo/i)).toBeNull()
  })

  it('es del técnico: la oficina no la ve; y `trabajos/nuevo` sigue siendo solo de la oficina', async () => {
    montar('/mis-trabajos/nuevo', 'oficina')
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
  })

  it('el técnico sigue sin poder abrir la pantalla de la oficina (`trabajos/nuevo`)', async () => {
    montar('/trabajos/nuevo')
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
  })
})

describe('Nuevo trabajo (técnico, móvil): guardar', () => {
  const CENTROS = [
    { id: 1, numero: '01', nombre: 'Obrador ficticio', poblacion: 'Villaficticia', activo: true, clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio', activo: true } },
    { id: 2, numero: '02', nombre: 'Tienda ficticia', poblacion: 'Villaficticia', activo: true, clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio', activo: true } },
  ]
  const PLANES = [{ id: '9001-01-01', centro_id: 1, situacion: 'ACTIVO', activo: true }]
  const EQUIPOS = [{ id: 51, modelo: 'Modelo ficticio', numero_serie: 'FIC-1', centro_id: 1, activo: true }, { id: 52, modelo: 'Modelo ficticio', numero_serie: 'FIC-2', centro_id: 1, activo: true }]
  const tablas = { centros: CENTROS, planes: PLANES, equipos: EQUIPOS, trabajos_por_confirmar: [] }
  const envios = (f: ReturnType<typeof montar>) => f.rpc.mock.calls.filter(([fn]) => fn === 'fn_movil_enviar').map(([, a]) => a as { p_operacion: string; p_args: Record<string, unknown> })
  const elegir = async (tipo: RegExp) => userEvent.click(within(await screen.findByRole('group', { name: 'Tipos de trabajo' })).getByRole('button', { name: tipo }))
  const elegirCentro = async (texto: string, boton: RegExp) => {
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Cliente o centro' }), texto)
    await userEvent.click(await screen.findByRole('button', { name: boton }))
  }

  it('diagnóstico de un equipo del centro: se abre como Reparación, con su plan, y lo dice en la descripción', async () => {
    const f = montar('/mis-trabajos/nuevo', 'tecnico', tablas, true)
    await elegir(/Diagnóstico/)
    await elegirCentro('obrador', /Obrador ficticio/)
    expect(await screen.findByRole('combobox', { name: 'Plan de mantenimiento' })).toHaveValue('9001-01-01')
    await userEvent.click(await screen.findByRole('checkbox', { name: /nº FIC-1/ }))
    expect(screen.getByRole('spinbutton')).toHaveValue(0)
    await userEvent.click(screen.getByRole('button', { name: 'Crear trabajo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Escribe qué pasa')
    expect(envios(f)).toEqual([])
    await userEvent.type(screen.getByRole('textbox', { name: '¿Qué hay que mirar?' }), 'Hace ruido')
    await userEvent.click(screen.getByRole('button', { name: 'Crear trabajo' }))
    await waitFor(() => expect(envios(f)).toHaveLength(1))
    expect(envios(f)[0]).toMatchObject({ p_operacion: 'trabajo_abrir', p_args: { plan_id: '9001-01-01', tipo: 'REPARACION', nivel_detalle: 'IDENTIFICADOS', cantidad: 1,
      descripcion: 'Diagnóstico: Hace ruido', equipos: [51], centro_id: null } })
  })

  it('reparación en un centro sin plan: por cantidad y con su centro; al confirmarlo el servidor dice el número', async () => {
    const f = montar('/mis-trabajos/nuevo', 'tecnico', tablas, true,
      async (fn) => ({ data: fn === 'fn_movil_enviar' ? { estado: 'APLICADA', resultado: 77, conflicto_id: null } : null, error: null, status: 200 }))
    await elegir(/^Reparación/)
    await elegirCentro('tienda', /Tienda ficticia/)
    expect(screen.queryByRole('combobox', { name: 'Plan de mantenimiento' })).toBeNull()
    await userEvent.type(screen.getByRole('textbox', { name: '¿Qué le pasa?' }), 'No enciende')
    await userEvent.click(screen.getByRole('button', { name: 'Crear trabajo' }))
    expect(await screen.findByText(/Abierto: T-00077/)).toBeInTheDocument()
    expect(envios(f)[0].p_args).toMatchObject({ plan_id: null, tipo: 'REPARACION', cantidad: 1, centro_id: 2 })
    expect(envios(f)).toHaveLength(1)
  })

  it('trabajo interno: sin centro ni equipos', async () => {
    const f = montar('/mis-trabajos/nuevo', 'tecnico', tablas, true)
    await elegir(/Trabajo interno/)
    expect(screen.queryByRole('searchbox', { name: 'Cliente o centro' })).toBeNull()
    await userEvent.type(await screen.findByRole('textbox', { name: '¿Qué hay que hacer?' }), 'Ordenar el almacén')
    await userEvent.click(screen.getByRole('button', { name: 'Crear trabajo' }))
    await waitFor(() => expect(envios(f)).toHaveLength(1))
    expect(envios(f)[0].p_args).toMatchObject({ plan_id: null, centro_id: null, tipo: 'INT', nivel_detalle: 'SIN_CANTIDAD', cantidad: null, equipos: [] })
  })

  it('si el servidor lo rechaza, lo dice y deja corregirlo', async () => {
    montar('/mis-trabajos/nuevo', 'tecnico', tablas, true,
      async (fn) => (fn === 'fn_movil_enviar' ? { data: null, error: { code: 'P0001', message: 'Ese equipo está en otro trabajo' }, status: 400 } : { data: null, error: null, status: 200 }))
    await elegir(/Trabajo interno/)
    await userEvent.type(await screen.findByRole('textbox', { name: '¿Qué hay que hacer?' }), 'Ordenar')
    await userEvent.click(screen.getByRole('button', { name: 'Crear trabajo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ese equipo está en otro trabajo')
    await userEvent.click(screen.getByRole('button', { name: 'Corregirlo' }))
    expect(screen.getByRole('textbox', { name: '¿Qué hay que hacer?' })).toHaveValue('Ordenar')
  })
})

describe('«Actualizar» en la cabecera (técnico, móvil)', () => {
  it('va arriba a la derecha, relanza la lectura de la pantalla y la pantalla ya no pinta el suyo', async () => {
    const f = montar('/mis-trabajos', 'tecnico', { trabajos: [{ id: 71, tipo: 'INC', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO }] })
    await screen.findByRole('listitem', { name: 'Trabajo T-00071' })
    const cabecera = document.querySelector('.cabecera-derecha') as HTMLElement
    const boton = within(cabecera).getByRole('button', { name: 'Actualizar' })
    expect(boton.querySelector('svg')?.getAttribute('data-icono')).toBe('actualizar')
    expect(screen.getAllByRole('button', { name: 'Actualizar' })).toEqual([boton])        // uno solo
    const lecturas = () => f.from.mock.calls.filter(([t]) => t === 'trabajos').length
    const antes = lecturas()
    await userEvent.click(boton)
    await waitFor(() => expect(lecturas()).toBeGreaterThan(antes))
    expect(await screen.findByRole('listitem', { name: 'Trabajo T-00071' })).toBeInTheDocument()
  })

  it('en «Más» (que no lee datos) no hay «Actualizar»', async () => {
    montar('/mas')
    await screen.findByRole('heading', { level: 1, name: 'Más' })
    expect(screen.queryByRole('button', { name: 'Actualizar' })).toBeNull()
  })

  it('la oficina conserva el «Actualizar» de cada pantalla, sin botón en la cabecera', async () => {
    montar('/equipos', 'oficina')
    expect(await screen.findByRole('button', { name: 'Actualizar' })).toBeInTheDocument()
    expect(document.querySelector('.actualizar-cabecera')).toBeNull()
  })
})
