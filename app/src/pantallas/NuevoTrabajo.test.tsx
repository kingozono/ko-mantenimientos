// «Nuevo trabajo» en el PC (PC-J, 15/12), con datos ficticios 9001. Hoy: Mantenimiento o Reparación con plan
// (fn_trabajo_abrir); Presupuesto, Remoto, Incidencia y «sin plan» visibles pero desactivados.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { tablasAvisos } from '../pruebas/avisosFicticios'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { tablasFicha } from '../pruebas/fichaFicticia'
import { argsAbrir, avisosTipo, huellaNuevoTrabajo, nivelDetalle, tipoPorCodigo, validarNuevoTrabajo } from '../lib/nuevoTrabajo'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const YO = '00000000-0000-4000-8000-000000000001'
const ok = (data: unknown) => ({ data, error: null, status: 200 })
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>

function Ruta() { const l = useLocation(); return <output aria-label="ruta">{l.pathname}{l.search}</output> }
function montar(ruta: string, opciones: { rol?: string; rpc?: Rpc; plan?: Record<string, unknown>; equipos?: boolean | 'soloCentro'; equiposIlegibles?: boolean } = {}) {
  const tablas = { ...tablasPaneles(), ...tablasAvisos() } as Record<string, Record<string, unknown>[]>
  if (opciones.plan) Object.assign(tablas.planes[0], opciones.plan)
  if (opciones.equipos) Object.assign(tablas, equiposFicticios())
  // El centro tiene equipos, pero el plan no tiene ninguno identificado (como casi todos los planes).
  if (opciones.equipos === 'soloCentro') tablas.plan_equipos = tablas.plan_equipos.filter((x) => x.plan_id !== '9001-01-01')
  const f = clienteFalso({ sesionInicial: true, tablas, rpc: opciones.rpc ?? (async () => ok(501)),
    perfil: { nombre: 'Persona ficticia', rol: opciones.rol ?? 'oficina', activo: true } })
  if (opciones.equiposIlegibles) {
    // Solo falla la lectura de los equipos del plan; el resto de tablas responde normal.
    const de = f.cliente.from as unknown as { getMockImplementation(): (t: string) => unknown; mockImplementation(fn: (t: string) => unknown): void }
    const base = de.getMockImplementation()
    de.mockImplementation((t: string) => (t === 'plan_equipos' ? consultaFalsa([], 'fallo ficticio') : base(t)))
  }
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /><Ruta /></MemoryRouter>)
  return f
}
/**
 * Equipos ficticios del plan 9001-01-01 (centro 1): 11 y 12 en el plan; 16 estuvo en el plan (baja); 13 y 16, otros del
 * centro; 14 de baja (inactivo) y 15 de otro centro no salen.
 */
function equiposFicticios() {
  const eq = (id: number, centro_id: number, activo = true) => ({ id, centro_id, activo, modelo: `Modelo ficticio ${id}`, numero_serie: `FIC-${id}` })
  return {
    equipos: [eq(11, 1), eq(12, 1), eq(13, 1), eq(14, 1, false), eq(15, 2), eq(16, 1)],
    plan_equipos: [
      { id: 1, plan_id: '9001-01-01', equipo_id: 11, baja_en: null }, { id: 2, plan_id: '9001-01-01', equipo_id: 12, baja_en: null },
      { id: 3, plan_id: '9001-01-01', equipo_id: 16, baja_en: '2026-12-01' }, { id: 4, plan_id: '9001-01-02', equipo_id: 13, baja_en: null },
    ],
  } as Record<string, Record<string, unknown>[]>
}
const abrirLlamadas = (f: ReturnType<typeof clienteFalso>) => f.rpc.mock.calls.filter(([n]) => n === 'fn_trabajo_abrir').map(([, a]) => a)
const formulario = () => screen.findByRole('form', { name: 'Nuevo trabajo' })

describe('Nuevo trabajo (PC-J)', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals(); try { localStorage.clear() } catch { /* nada */ } })

  it('PC-T · validación y argumentos según las reglas del catálogo (plan, centro o nada); origen OFICINA', () => {
    expect(validarNuevoTrabajo({})).toBe('Elige el tipo de trabajo.')
    expect(validarNuevoTrabajo({ codigo: 'MTO', plan_id: null, cantidad: 1 })).toBe('Elige el plan.')
    expect(validarNuevoTrabajo({ codigo: 'REP', plan_id: null, cantidad: 1 })).toBe('Elige el plan o, sin plan, el cliente y el centro.')
    expect(validarNuevoTrabajo({ codigo: 'MTP', plan_id: null, cantidad: 1 })).toBe('Elige el cliente y el centro.')
    expect(validarNuevoTrabajo({ codigo: 'MTP', plan_id: '9001-01-01', cantidad: 1 })).toBe('Mantenimiento puntual no lleva plan.')
    expect(validarNuevoTrabajo({ codigo: 'REP', plan_id: '9001-01-01', cantidad: 0 })).toMatch(/cuántos equipos/)
    expect(validarNuevoTrabajo({ codigo: 'REP', plan_id: '9001-01-01', cantidad: 2, descripcion: '' })).toBeNull()
    expect(validarNuevoTrabajo({ codigo: 'INC', plan_id: null, centro_id: 2, cantidad: 1, descripcion: '' })).toBeNull()
    expect(validarNuevoTrabajo({ codigo: 'FAB', plan_id: null, cantidad: 1, descripcion: '' })).toBeNull()
    // La regla que manda es la leída: un tipo desactivado en el catálogo no se abre.
    expect(validarNuevoTrabajo({ codigo: 'INC', plan_id: '9001-01-01', cantidad: 1 }, { ...tipoPorCodigo('INC')!, activo: false })).toBe('Incidencia no está habilitado.')
    expect(argsAbrir('k', YO, { plan_id: '9001-01-01', codigo: 'MTO', cantidad: 3, descripcion: '  ' })).toEqual({
      p_clave: 'k', p_plan_id: '9001-01-01', p_tipo: 'MANTENIMIENTO', p_nivel_detalle: 'CANTIDAD', p_cantidad: 3,
      p_descripcion: null, p_equipos: [], p_autor: YO, p_origen: 'OFICINA', p_centro_id: null })
    expect(argsAbrir('k', YO, { plan_id: '9001-01-01', codigo: 'REP', cantidad: 1, descripcion: 'x' }).p_tipo).toBe('REPARACION')
    expect(argsAbrir('k', YO, { plan_id: null, centro_id: 2, codigo: 'INC', cantidad: 1, descripcion: '' })).toMatchObject({ p_plan_id: null, p_tipo: 'INC', p_centro_id: 2 })
    expect(argsAbrir('k', YO, { plan_id: null, codigo: 'INT', cantidad: 1, descripcion: '' })).toMatchObject({ p_plan_id: null, p_tipo: 'INT', p_centro_id: null })
    // Con plan, el centro no se manda aunque venga (lo pone la base de datos desde el plan).
    expect(argsAbrir('k', YO, { plan_id: '9001-01-01', centro_id: 2, codigo: 'REP', cantidad: 1, descripcion: '' }).p_centro_id).toBeNull()
    // Huella: con plan, como antes; sin plan, lleva el centro.
    expect(huellaNuevoTrabajo({ plan_id: '9001-01-01', codigo: 'REP', cantidad: 1, descripcion: '' })).toBe(JSON.stringify(['REP', '9001-01-01', 1, '']))
    expect(huellaNuevoTrabajo({ plan_id: null, centro_id: 2, codigo: 'INC', cantidad: 1, descripcion: '' }))
      .not.toBe(huellaNuevoTrabajo({ plan_id: null, centro_id: 1, codigo: 'INC', cantidad: 1, descripcion: '' }))
  })

  it('PC-T · lo que la base aún no hace se dice por tipo (sin bloquear)', () => {
    const a = (c: string, conPlan: boolean) => avisosTipo(tipoPorCodigo(c)!, conPlan).join(' | ')
    expect(a('MTO', true)).toBe('')
    expect(a('REP', true)).toBe('')
    expect(a('REP', false)).toMatch(/Una reparación sin plan aún no lleva pedido.*queda «en el taller»/)
    expect(a('INS', true)).toMatch(/registrar su resultado y cerrarlo aún no están.*Llevará pedido/)
    expect(a('INC', true)).not.toMatch(/pedido/)
    expect(a('FAB', false)).toMatch(/Sin cliente ni centro/)
  })

  it.each(['oficina', 'administracion'])('%s: el botón está en Trabajos abiertos y lleva al formulario (el Panel del PC tiene Preparar salida y Nuevo aviso)', async (rol) => {
    montar('/', { rol })
    await screen.findByRole('region', { name: 'Hoy' })
    expect(screen.queryByRole('link', { name: 'Nuevo trabajo' })).toBeNull()
    cleanup()
    montar('/trabajos', { rol })
    await userEvent.click(await screen.findByRole('link', { name: 'Nuevo trabajo' }))
    expect(await screen.findByRole('heading', { name: 'Nuevo trabajo' })).toBeInTheDocument()
    expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/nuevo')
  })

  it('X12 y PC-T: los 13 tipos del catálogo leído, en sus 5 grupos y con su código; ninguno dice ya «pendiente»', async () => {
    const f = montar('/trabajos/nuevo')
    await screen.findByRole('group', { name: 'Mantenimiento' })
    expect(f.from.mock.calls.some(([t]) => t === 'trabajo_tipos')).toBe(true)
    const grupos: [string, string[]][] = [
      ['Mantenimiento', ['MTO', 'MTP']], ['Servicio técnico', ['INC', 'DIA', 'REP', 'REM']], ['Presupuestos y estudios', ['PRE', 'EST']],
      ['Instalaciones', ['INS', 'DES']], ['Producción y trabajos internos', ['FAB', 'ALQ', 'INT']],
    ]
    for (const [g, codigos] of grupos) {
      const botones = within(screen.getByRole('group', { name: g })).getAllByRole('button')
      expect(botones.map((b) => b.querySelector('.codigo-tipo')!.textContent)).toEqual(codigos)
      for (const b of botones) {
        expect(b).toHaveAttribute('aria-pressed', 'false')
        expect(b).not.toBeDisabled()
        expect(b.querySelector('svg[data-icono-tipo]')).not.toBeNull()
        expect(b.textContent).not.toMatch(/pendiente/)
      }
    }
    expect(document.querySelectorAll('.tarjeta-tipo')).toHaveLength(13)
    expect(document.body.textContent).not.toMatch(/pendiente de la base de datos/)
  })

  it('X12: se elige con el teclado (Tab y Enter o Espacio) y el elegido lleva aria-pressed y su check', async () => {
    montar('/trabajos/nuevo')
    await screen.findByRole('group', { name: 'Mantenimiento' })
    const tarjetas = [...document.querySelectorAll<HTMLButtonElement>('.tarjeta-tipo')]
    const codigos: string[] = []
    for (let i = 0; i < 13; i++) {
      await userEvent.tab()
      // Puede haber otros elementos enfocables antes (menú lateral): se avanza hasta la primera tarjeta.
      while (!(document.activeElement as HTMLElement).classList.contains('tarjeta-tipo')) await userEvent.tab()
      codigos.push((document.activeElement as HTMLElement).dataset.codigo!)
    }
    expect(codigos).toEqual(['MTO', 'MTP', 'INC', 'DIA', 'REP', 'REM', 'PRE', 'EST', 'INS', 'DES', 'FAB', 'ALQ', 'INT'])
    // El foco está en INT: Enter la elige; luego Espacio sobre REP.
    await userEvent.keyboard('{Enter}')
    expect(tarjetas[12]).toHaveAttribute('aria-pressed', 'true')
    tarjetas[4].focus()
    await userEvent.keyboard(' ')
    expect(tarjetas[4]).toHaveAttribute('aria-pressed', 'true')
    expect(tarjetas[12]).toHaveAttribute('aria-pressed', 'false')
    expect(tarjetas.filter((t) => t.getAttribute('aria-pressed') === 'true')).toHaveLength(1)
    expect(await screen.findByRole('heading', { name: 'REP · Reparación' })).toBeInTheDocument()
  })

  it('PC-T · reglas del catálogo en el formulario: plan obligatorio en MTO; MTP con cliente y centro; con o sin plan en REP; FAB, INT y ALQ sin nada; REM con sus campos que aún no se guardan', async () => {
    montar('/trabajos/nuevo')
    await screen.findByRole('group', { name: 'Mantenimiento' })
    const tarjeta = async (c: string) => { await userEvent.click(document.querySelector<HTMLButtonElement>(`.tarjeta-tipo[data-codigo="${c}"]`)!); return screen.findByRole('form', { name: 'Nuevo trabajo' }) }
    let form = await tarjeta('MTO')
    expect(within(form).getByRole('group', { name: 'Plan (obligatorio)' })).toBeInTheDocument()
    expect(within(form).queryByRole('group', { name: '¿Con plan?' })).toBeNull()
    expect(within(form).getByText('Plan obligatorio.')).toBeInTheDocument()
    form = await tarjeta('MTP')
    expect(within(form).queryByRole('group', { name: /^Plan/ })).toBeNull()
    expect(within(form).getByRole('group', { name: 'Cliente y centro (obligatorio)' })).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: 'Abrir trabajo' })).toBeEnabled()
    form = await tarjeta('REP')
    const conPlan = within(form).getByRole('group', { name: '¿Con plan?' })
    expect(within(conPlan).getByLabelText('Con plan')).toBeChecked()
    expect(within(form).getByRole('group', { name: 'Plan (obligatorio)' })).toBeInTheDocument()
    await userEvent.click(within(conPlan).getByLabelText('Sin plan: elegir cliente y centro'))
    expect(within(form).queryByRole('group', { name: 'Plan (obligatorio)' })).toBeNull()
    expect(within(form).getByRole('group', { name: 'Cliente y centro (obligatorio)' })).toBeInTheDocument()
    for (const c of ['FAB', 'INT', 'ALQ']) {
      form = await tarjeta(c)
      expect(within(form).queryByRole('group', { name: /^Plan|Cliente y centro|¿Con plan\?/ })).toBeNull()
      expect(within(form).getByText('Sin cliente ni centro: es un trabajo de la empresa.')).toBeInTheDocument()
      expect(within(form).getByRole('button', { name: 'Abrir trabajo' })).toBeEnabled()
    }
    form = await tarjeta('REM')
    for (const etiqueta of ['Canal', 'Minutos (estimados o reales)', 'Resultado', 'Tratamiento económico']) {
      expect(within(form).getByLabelText(etiqueta)).toBeDisabled()
    }
    expect(within(form).getByText(/aún no se guardan/)).toBeInTheDocument()
    form = await tarjeta('MTO')
    expect(within(form).queryByLabelText('Canal')).toBeNull()
  })

  it('PC-T · sin plan: se elige cliente y centro y se manda p_centro_id', async () => {
    const f = montar('/trabajos/nuevo', { rpc: async (fn) => (fn === 'fn_trabajo_abrir' ? ok(701) : ok(null)) })
    await userEvent.click(await screen.findByRole('button', { name: /Incidencia\s*INC/ }))
    const form = await formulario()
    expect(within(form).getByRole('list', { name: 'Lo que este tipo aún no hace' })).toHaveTextContent('registrar su resultado y cerrarlo')
    await userEvent.click(within(form).getByLabelText('Sin plan: elegir cliente y centro'))
    expect(within(form).getByRole('list', { name: 'Lo que este tipo aún no hace' })).toHaveTextContent('queda «en el taller»')
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Elige el plan o, sin plan, el cliente y el centro.')
    await userEvent.type(within(form).getByLabelText('Buscar cliente o centro'), 'centro ficticio 02')
    await userEvent.click(await within(form).findByRole('button', { name: /^9001-02 · / }))
    expect(within(form).getByText(/Cliente y centro:/)).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/701'))
    expect(abrirLlamadas(f)[0]).toMatchObject({ p_plan_id: null, p_centro_id: 2, p_tipo: 'INC', p_nivel_detalle: 'CANTIDAD', p_cantidad: 1 })
  })

  it('PC-T · sin plan y respuesta perdida: al volver se repite con el MISMO centro y la misma clave', async () => {
    let perder = true
    const f = montar('/trabajos/nuevo', { rpc: async (fn) => {
      if (fn !== 'fn_trabajo_abrir') return ok(null)
      if (perder) { perder = false; return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } }
      return ok(703)
    } })
    await userEvent.click(await screen.findByRole('button', { name: /Diagnóstico\s*DIA/ }))
    const form = await formulario()
    await userEvent.click(within(form).getByLabelText('Sin plan: elegir cliente y centro'))
    await userEvent.type(within(form).getByLabelText('Buscar cliente o centro'), 'centro ficticio 02')
    await userEvent.click(await within(form).findByRole('button', { name: /^9001-02 · / }))
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('puede que no se haya guardado')
    cleanup()
    const g = montar('/trabajos/nuevo', { rpc: async (fn) => (fn === 'fn_trabajo_abrir' ? ok(703) : ok(null)) })
    const form2 = await formulario()
    expect(await within(form2).findByText(/Cliente y centro:/)).toBeInTheDocument()
    expect(within(form2).getByLabelText('Sin plan: elegir cliente y centro')).toBeChecked()
    await userEvent.click(within(form2).getByRole('button', { name: 'Comprobar y abrir' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/703'))
    const [a1] = abrirLlamadas(f); const [a2] = abrirLlamadas(g)
    expect(a2).toMatchObject({ p_clave: a1.p_clave, p_plan_id: null, p_centro_id: 2, p_tipo: 'DIA' })
  })

  it('PC-T · FAB sin cliente ni centro: se abre con plan y centro vacíos', async () => {
    const f = montar('/trabajos/nuevo', { rpc: async (fn) => (fn === 'fn_trabajo_abrir' ? ok(702) : ok(null)) })
    await userEvent.click(await screen.findByRole('button', { name: /Fabricación\s*FAB/ }))
    const form = await formulario()
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/702'))
    expect(abrirLlamadas(f)[0]).toMatchObject({ p_plan_id: null, p_centro_id: null, p_tipo: 'FAB' })
  })

  it('PC-T · si no se puede leer el catálogo, no se ofrece ningún tipo ni se abre nada', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { ...tablasPaneles(), ...tablasAvisos(), trabajo_tipos: [] } as Record<string, Record<string, unknown>[]>,
      perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/trabajos/nuevo']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /><Ruta /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveTextContent('No se ha podido leer el catálogo de tipos de trabajo')
    expect(document.querySelectorAll('.tarjeta-tipo')).toHaveLength(0)
  })

  it('PC-T · un tipo desactivado en el catálogo se ve «no habilitado» y no se puede abrir', async () => {
    const tablas = { ...tablasPaneles(), ...tablasAvisos() } as Record<string, Record<string, unknown>[]>
    tablas.trabajo_tipos.find((t) => t.codigo === 'PRE')!.activo = false
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/trabajos/nuevo']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /><Ruta /></MemoryRouter>)
    const pre = await screen.findByRole('button', { name: /Presupuesto\s*PRE/ })
    expect(pre).toHaveTextContent('no habilitado')
    await userEvent.click(pre)
    const form = await formulario()
    expect(within(form).getByRole('status')).toHaveTextContent('no está habilitado')
    expect(within(form).getByRole('button', { name: 'Abrir trabajo' })).toBeDisabled()
  })

  it('X13: al pasar a un tipo que prohíbe plan, el plan elegido no se arrastra', async () => {
    montar('/trabajos/nuevo?plan=9001-01-01')
    await userEvent.click(await screen.findByRole('button', { name: /^Mantenimiento\s*MTO/ }))
    expect(await within(await formulario()).findByText(/^9001-01-01 · /)).toBeInTheDocument()
    // R-038: antes de descartar el plan se pregunta; «Seguir» no cambia nada.
    await userEvent.click(screen.getByRole('button', { name: /Mantenimiento puntual/ }))
    const dialogo = screen.getByRole('alertdialog', { name: 'Cambiar de tipo' })
    expect(dialogo).toHaveTextContent('se descartará el plan elegido 9001-01-01. ¿Cambiar de tipo?')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Seguir con Mantenimiento' }))
    expect(screen.getByRole('button', { name: /^Mantenimiento\s*MTO/ })).toHaveAttribute('aria-pressed', 'true')
    expect(document.querySelector('.destino-elegido')).not.toBeNull()
    // Confirmado: pasa a MTP y el plan no se arrastra.
    await userEvent.click(screen.getByRole('button', { name: /Mantenimiento puntual/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar y descartar el plan' }))
    expect(screen.getByRole('button', { name: /Mantenimiento puntual/ })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: /^Mantenimiento\s*MTO/ }))
    await formulario()
    expect(document.querySelector('.destino-elegido')).toBeNull()   // vuelve a pedir el plan
  })

  it.each([
    ['409 de PostgREST', { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "trabajos_uno_abierto_idx"' }, status: 409 }],
    ['23505 sin código HTTP', { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "trabajos_uno_abierto_idx"' }, status: 400 }],
  ])('PC-M (P1 de R-039): «ya hay uno abierto» (%s) es definitivo: lo dice en castellano, enlaza el trabajo, olvida la clave y no bloquea', async (_n, respuesta) => {
    let primera = true
    const tablas = { ...tablasPaneles(), ...tablasAvisos() } as Record<string, Record<string, unknown>[]>
    // El mantenimiento 81 (9001-01-01, abierto) de los datos ficticios es el que estorba (el índice solo limita el MTO).
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true },
      rpc: async (fn: string) => { if (fn !== 'fn_trabajo_abrir') return ok(null); if (primera) { primera = false; return respuesta } return ok(503) } })
    render(<MemoryRouter initialEntries={['/trabajos/nuevo?plan=9001-01-01']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /><Ruta /></MemoryRouter>)
    await userEvent.click(await screen.findByRole('button', { name: /Reparación\s*REP/ }))
    const form = await formulario()
    await within(form).findByText(/^9001-01-01 · /)
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    const alerta = await within(form).findByRole('alert')
    expect(alerta).toHaveTextContent('Este plan ya tiene abierto un mantenimiento: no se ha abierto otro.')
    expect(alerta).not.toHaveTextContent(/duplicate key|constraint/)
    expect(await within(alerta).findByRole('link', { name: 'T-00081' })).toHaveAttribute('href', '/trabajos/81')
    expect(screen.queryByText(/Hay un trabajo sin confirmar/)).toBeNull()
    expect(localStorage.getItem(`ko-mto-trabajo-nuevo:${YO}`)).toBeNull()
    // Nada queda bloqueado: los tipos, «Cambiar» y los campos siguen activos; otro intento lleva una clave nueva.
    expect(screen.getByRole('button', { name: /Incidencia/ })).toBeEnabled()
    expect(within(form).getByRole('button', { name: 'Cambiar' })).toBeEnabled()
    expect(within(form).getByLabelText('Descripción')).toBeEnabled()
    await userEvent.type(within(form).getByLabelText('Descripción'), 'Otra cosa')
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/503'))
    const [a1, a2] = f.rpc.mock.calls.filter(([n]) => n === 'fn_trabajo_abrir').map(([, a]) => a as Record<string, unknown>)
    expect(a2.p_clave).not.toBe(a1.p_clave)
  })

  it('un 409 de OTRO índice no se toma por «ya abierto»: queda como hasta ahora (sin confirmar)', async () => {
    const { esYaAbierto } = await import('../lib/nuevoTrabajo')
    expect(esYaAbierto({ error: { code: '23505', message: 'duplicate key value violates unique constraint "otro_idx"' }, status: 409 })).toBe(false)
    expect(esYaAbierto({ error: { message: 'TypeError: Failed to fetch' }, status: 0 })).toBe(false)
    expect(esYaAbierto({ error: null, status: 200 })).toBe(false)
  })

  it('salida para una clave ya bloqueada (guardada antes del arreglo): al entrar se puede descartar', async () => {
    localStorage.setItem(`ko-mto-trabajo-nuevo:${YO}`, JSON.stringify({ clave: '00000000-0000-4000-8000-00000000c1a0', huella: '["REP","9001-01-01",1,""]',
      borrador: { codigo: 'REP', plan_id: '9001-01-01', cantidad: 1, descripcion: '' } }))
    const f = montar('/trabajos/nuevo')
    expect(await screen.findByText(/Hay un trabajo sin confirmar/)).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /Incidencia/ })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'descarta ese envío' }))
    expect(screen.queryByText(/Hay un trabajo sin confirmar/)).toBeNull()
    expect(screen.getByRole('button', { name: /Incidencia/ })).toBeEnabled()
    expect(localStorage.getItem(`ko-mto-trabajo-nuevo:${YO}`)).toBeNull()
    expect(f.rpc.mock.calls.filter(([n]) => n === 'fn_trabajo_abrir')).toHaveLength(0)
  })

  it('P2 de R-039: no se ofrecen planes de baja', async () => {
    const tablas = { ...tablasPaneles(), ...tablasAvisos() } as Record<string, Record<string, unknown>[]>
    tablas.planes = [...tablas.planes, { id: '9001-02-01', centro_id: 2, situacion: 'BAJA', activo: false }]
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true }, rpc: async () => ok(1) })
    render(<MemoryRouter initialEntries={['/trabajos/nuevo']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    await userEvent.click(await screen.findByRole('button', { name: /Reparación\s*REP/ }))
    const form = await formulario()
    await userEvent.type(within(form).getByLabelText('Buscar plan'), '9001')
    expect(await within(form).findByRole('button', { name: /^9001-01-01 · / })).toBeInTheDocument()
    expect(within(form).queryByRole('button', { name: /9001-02-01/ })).toBeNull()
    expect(within(form).queryByText(/de baja/)).toBeNull()
  })

  it('abre una reparación con el plan elegido, llama a fn_trabajo_abrir una vez y lleva a la ficha del trabajo', async () => {
    const f = montar('/trabajos/nuevo')
    await userEvent.click(await screen.findByRole('button', { name: /Reparación\s*REP/ }))
    const form = await formulario()
    const buscar = within(form).getByLabelText('Buscar plan')
    await userEvent.clear(buscar)
    await userEvent.type(buscar, '9001-01-01')
    await userEvent.click(await within(form).findByRole('button', { name: /^9001-01-01 · / }))
    // Los centros sin plan no se ofrecen: abrir sin plan aún no existe.
    expect(within(form).queryByRole('button', { name: /sin plan/ })).toBeNull()
    await userEvent.clear(within(form).getByLabelText('Equipos que se esperan'))
    await userEvent.type(within(form).getByLabelText('Equipos que se esperan'), '2')
    await userEvent.type(within(form).getByLabelText('Descripción'), 'Avería ficticia')
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/501'))
    const [a] = abrirLlamadas(f)
    expect(abrirLlamadas(f)).toHaveLength(1)
    expect(a).toMatchObject({ p_plan_id: '9001-01-01', p_tipo: 'REPARACION', p_nivel_detalle: 'CANTIDAD', p_cantidad: 2,
      p_descripcion: 'Avería ficticia', p_equipos: [], p_origen: 'OFICINA' })
  })

  it('Mantenimiento: propone la cantidad prevista del plan y la enseña; lo escrito a mano no se pisa; en Reparación vuelve a 1', async () => {
    const f = montar('/trabajos/nuevo?plan=9001-01-01', { plan: { cantidad_prevista: 4, descripcion_equipos: 'Generadores ficticios' } })
    await userEvent.click(await screen.findByRole('button', { name: /Mantenimiento\s*MTO/ }))
    const form = await formulario()
    const cantidad = () => within(form).getByLabelText('Equipos que se esperan')
    await waitFor(() => expect(cantidad()).toHaveValue(4))
    expect(within(form).getByText(/El plan tiene previstos 4 equipos: Generadores ficticios\./)).toBeInTheDocument()
    // En Reparación no se propone la cantidad del plan.
    await userEvent.click(screen.getByRole('button', { name: /Reparación\s*REP/ }))
    await waitFor(() => expect(cantidad()).toHaveValue(1))
    expect(within(form).queryByText(/El plan tiene previstos/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /Mantenimiento\s*MTO/ }))
    await waitFor(() => expect(cantidad()).toHaveValue(4))
    // Lo escrito a mano manda y se avisa de la diferencia.
    await userEvent.clear(cantidad())
    await userEvent.type(cantidad(), '3')
    expect(within(form).getByText(/Has puesto 3\./)).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/501'))
    expect(abrirLlamadas(f)).toHaveLength(1)
    expect(abrirLlamadas(f)[0]).toMatchObject({ p_plan_id: '9001-01-01', p_tipo: 'MANTENIMIENTO', p_nivel_detalle: 'CANTIDAD', p_cantidad: 3, p_equipos: [] })
  })

  it('Mantenimiento: un plan sin cantidad prevista deja 1 y no enseña la línea del plan', async () => {
    montar('/trabajos/nuevo?plan=9001-01-01')
    await userEvent.click(await screen.findByRole('button', { name: /Mantenimiento\s*MTO/ }))
    const form = await formulario()
    await within(form).findByText(/^Plan:/)
    expect(within(form).getByLabelText('Equipos que se esperan')).toHaveValue(1)
    expect(within(form).queryByText(/El plan tiene previstos/)).toBeNull()
  })

  it('Asistencia remota: los canales son teléfono, WhatsApp y videollamada (sin correo)', async () => {
    montar('/trabajos/nuevo')
    await screen.findByRole('group', { name: 'Mantenimiento' })
    await userEvent.click(document.querySelector<HTMLButtonElement>('.tarjeta-tipo[data-codigo="REM"]')!)
    const form = await formulario()
    expect(within(within(form).getByLabelText('Canal')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Teléfono', 'WhatsApp', 'Videollamada'])
  })

  it('desde la ficha del plan: el plan ya viene elegido', async () => {
    montar('/trabajos/nuevo?plan=9001-01-01')
    await userEvent.click(await screen.findByRole('button', { name: /Reparación\s*REP/ }))
    const form = await formulario()
    expect(await within(form).findByText(/^9001-01-01 · /)).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: 'Cambiar' })).toBeInTheDocument()
  })

  it('sin plan o sin tipo, no se envía y dice qué falta', async () => {
    const f = montar('/trabajos/nuevo')
    expect(screen.queryByRole('form', { name: 'Nuevo trabajo' })).toBeNull()   // sin tipo no hay formulario
    await userEvent.click(await screen.findByRole('button', { name: /Reparación\s*REP/ }))
    const form = await formulario()
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    // PC-T: la reparación admite plan o, sin plan, cliente y centro.
    expect(within(form).getByRole('alert')).toHaveTextContent('Elige el plan o, sin plan, el cliente y el centro.')
    expect(abrirLlamadas(f)).toHaveLength(0)
  })

  it('respuesta perdida: el reintento lleva la misma clave y no abre dos trabajos', async () => {
    let perder = true
    const f = montar('/trabajos/nuevo?plan=9001-01-01', { rpc: async (fn) => {
      if (fn !== 'fn_trabajo_abrir') return ok(null)
      if (perder) { perder = false; return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } }
      return ok(502)
    } })
    await userEvent.click(await screen.findByRole('button', { name: /^Mantenimiento\s*MTO/ }))
    const form = await formulario()
    await within(form).findByText(/^9001-01-01 · /)
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('puede que no se haya guardado')
    await userEvent.click(await within(form).findByRole('button', { name: 'Comprobar y abrir' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/502'))
    const [a1, a2] = abrirLlamadas(f)
    expect(a2.p_clave).toBe(a1.p_clave)
  })

  it.each([['oficina', true], ['administracion', true], ['tecnico', false]])('ficha del plan · %s: botón «Nuevo trabajo» con el plan puesto: %s', async (rol, ve) => {
    const f = clienteFalso({ sesionInicial: true, tablas: tablasFicha(), perfil: { nombre: 'Persona ficticia', rol, activo: true } })
    render(<MemoryRouter initialEntries={['/planes/9001-01-01']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    await screen.findByRole('heading', { level: 1 })
    if (ve) await screen.findByRole('heading', { name: /9001-01-01/ })
    const b = screen.queryByRole('link', { name: 'Nuevo trabajo' })
    if (ve) expect(b).toHaveAttribute('href', '/trabajos/nuevo?plan=9001-01-01')
    else expect(b).toBeNull()
  })

  it('el técnico no puede abrir la pantalla', async () => {
    montar('/trabajos/nuevo', { rol: 'tecnico' })
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Nuevo trabajo' })).toBeNull()
    expect(document.querySelectorAll('.tarjeta-tipo')).toHaveLength(0)
  })
})

describe('PC-M · R-044: transiciones protegidas durante el envío', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals(); try { localStorage.clear() } catch { /* nada */ } })
  const CLAVE_GUARDADA = `ko-mto-trabajo-nuevo:${YO}`
  /** Una respuesta que se decide desde la prueba. */
  function diferida() {
    let resolver!: (v: unknown) => void
    const promesa = new Promise((r) => { resolver = r })
    return { promesa, resolver }
  }
  const perdida = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
  const tablasBase = () => ({ ...tablasPaneles(), ...tablasAvisos(), eventos: [] as Record<string, unknown>[] }) as Record<string, Record<string, unknown>[]>
  function montarCon(tablas: Record<string, Record<string, unknown>[]>, rpc: (fn: string, a: Record<string, unknown>) => Promise<unknown>, ruta: string) {
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true }, rpc: rpc as never })
    render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /><Ruta /></MemoryRouter>)
    return f
  }
  const llamadasAbrir = (f: ReturnType<typeof clienteFalso>) => f.rpc.mock.calls.filter(([n]) => n === 'fn_trabajo_abrir').map(([, a]) => a as Record<string, unknown>)

  it('P1-1: «descarta ese envío» no actúa mientras se reenvía; el reintento siguiente lleva la MISMA clave', async () => {
    localStorage.setItem(CLAVE_GUARDADA, JSON.stringify({ clave: '00000000-0000-4000-8000-00000000c1a1', huella: '["REP","9001-01-01",1,""]',
      borrador: { codigo: 'REP', plan_id: '9001-01-01', cantidad: 1, descripcion: '' } }))
    const d = diferida()
    let n = 0
    const f = montarCon(tablasBase(), async (fn) => { if (fn !== 'fn_trabajo_abrir') return ok(null); n++; return n === 1 ? d.promesa : perdida }, '/trabajos/nuevo')
    const form = await formulario()
    await userEvent.click(await within(form).findByRole('button', { name: 'Comprobar y abrir' }))
    const descartar = screen.getByRole('button', { name: 'descarta ese envío' })
    expect(descartar).toBeDisabled()
    descartar.click()   // aunque llegara el clic, el manejador no hace nada
    expect(localStorage.getItem(CLAVE_GUARDADA)).toContain('00000000-0000-4000-8000-00000000c1a1')
    d.resolver(perdida)
    await userEvent.click(await within(form).findByRole('button', { name: 'Comprobar y abrir' }))
    await within(form).findByRole('alert')
    const [a1, a2] = llamadasAbrir(f)
    expect(a1.p_clave).toBe('00000000-0000-4000-8000-00000000c1a1')
    expect(a2.p_clave).toBe(a1.p_clave)
  })

  it('P1-2: con el aviso de cambio de tipo abierto, guardar lo cierra; ni durante el envío ni sin confirmar se cambia de tipo o de plan', async () => {
    const d = diferida()
    const f = montarCon(tablasBase(), async (fn) => (fn === 'fn_trabajo_abrir' ? d.promesa : ok(null)), '/trabajos/nuevo?plan=9001-01-01')
    await userEvent.click(await screen.findByRole('button', { name: /^Mantenimiento\s*MTO/ }))
    const form = await formulario()
    await within(form).findByText(/^9001-01-01 · /)
    await userEvent.click(screen.getByRole('button', { name: /Mantenimiento puntual/ }))
    const confirmar = screen.getByRole('button', { name: 'Cambiar y descartar el plan' })
    expect(document.activeElement).toBe(confirmar)   // P2: el foco va al aviso
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    // Durante el envío: el aviso se cierra, las tarjetas y «Cambiar» están desactivados.
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByRole('button', { name: /Mantenimiento puntual/ })).toBeDisabled()
    expect(within(form).getByRole('button', { name: 'Cambiar' })).toBeDisabled()
    d.resolver(perdida)
    // Sin confirmar: sigue sin poderse cambiar; el plan sigue a la vista y «Comprobar y abrir» funciona.
    expect(await within(form).findByRole('button', { name: 'Comprobar y abrir' })).toBeEnabled()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByRole('button', { name: /Mantenimiento puntual/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Mantenimiento\s*MTO/ })).toHaveAttribute('aria-pressed', 'true')
    expect(within(form).getByText(/^9001-01-01 · /)).toBeInTheDocument()
    expect(llamadasAbrir(f)).toHaveLength(1)
  })

  it('P1-3: un 23505 de trabajos_uno_abierto_idx cuyo trabajo lo creó la MISMA clave se trata como abierto con éxito', async () => {
    const tablas = tablasBase()
    const f = montarCon(tablas, async (fn, a) => {
      if (fn !== 'fn_trabajo_abrir') return ok(null)
      // Otra petición con la misma clave ganó la carrera (sin el cerrojo 20261215130000): su evento ya está.
      tablas.eventos.push({ id: 900, clave_operacion: a.p_clave, tipo: 'trabajo_abrir', tabla: 'trabajos', registro_id: '601', autor: YO })
      return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "trabajos_uno_abierto_idx"' }, status: 409 }
    }, '/trabajos/nuevo?plan=9001-01-01')
    await userEvent.click(await screen.findByRole('button', { name: /Reparación\s*REP/ }))
    const form = await formulario()
    await within(form).findByText(/^9001-01-01 · /)
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/601'))
    expect(screen.queryByText(/ya tiene abierta/)).toBeNull()
    expect(localStorage.getItem(CLAVE_GUARDADA)).toBeNull()
    expect(llamadasAbrir(f)).toHaveLength(1)
  })

  it.each([
    ['el plan', (t: Record<string, Record<string, unknown>[]>) => { t.planes[0].activo = false }],
    ['el centro', (t: Record<string, Record<string, unknown>[]>) => { t.centros[0].activo = false }],
    ['el cliente', (t: Record<string, Record<string, unknown>[]>) => { (t.centros[0].clientes as Record<string, unknown>).activo = false }],
  ])('P2: ?plan= de un plan con baja efectiva (%s de baja) no se preselecciona ni se ofrece', async (_q, baja) => {
    const tablas = tablasBase()
    baja(tablas)
    montarCon(tablas, async () => ok(1), '/trabajos/nuevo?plan=9001-01-01')
    await userEvent.click(await screen.findByRole('button', { name: /Reparación\s*REP/ }))
    const form = await formulario()
    expect(await within(form).findByLabelText('Buscar plan')).toBeInTheDocument()
    expect(document.querySelector('.destino-elegido')).toBeNull()
    expect(within(form).queryByRole('button', { name: /^9001-01-01 · / })).toBeNull()
  })
})

describe('PC-M · R-045: conciliación tras «ya abierto» (bloqueo hasta el final y clave sin confirmar)', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals(); try { localStorage.clear() } catch { /* nada */ } })
  const CLAVE_GUARDADA = `ko-mto-trabajo-nuevo:${YO}`
  const CLAVE = '00000000-0000-4000-8000-00000000c2a1'
  const yaAbierto = { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "trabajos_uno_abierto_idx"' }, status: 409 }
  type Resp = { data: unknown; error: unknown; status: number }
  function diferida<T>() {
    let resolver!: (v: T) => void
    const promesa = new Promise<T>((r) => { resolver = r })
    return { promesa, resolver }
  }
  const tablasBase = () => ({ ...tablasPaneles(), ...tablasAvisos(), eventos: [] as Record<string, unknown>[] }) as Record<string, Record<string, unknown>[]>
  function montarCon(tablas: Record<string, Record<string, unknown>[]>, rpc: (fn: string, a: Record<string, unknown>) => Promise<unknown>, ruta = '/trabajos/nuevo?plan=9001-01-01') {
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true }, rpc: rpc as never })
    const vista = render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /><Ruta /></MemoryRouter>)
    return { f, vista }
  }
  /** Sustituye la lectura de una tabla: `respuesta` decide qué devuelve (o lanza), cuando la prueba quiera. */
  function leerCon(f: ReturnType<typeof clienteFalso>, tabla: string, respuesta: (normal: () => PromiseLike<unknown>) => Promise<unknown>) {
    const impl = f.from.getMockImplementation()!
    f.from.mockImplementation(((t: string) => {
      if (t !== tabla) return impl(t)
      const real = impl(t) as Record<string, unknown>
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'neq', 'in', 'is', 'order', 'limit', 'range']) q[m] = (...a: unknown[]) => { (real[m] as (...x: unknown[]) => unknown)(...a); return q }
      q.then = (ok: (v: unknown) => unknown, mal: (e: unknown) => unknown) => respuesta(() => real as unknown as PromiseLike<unknown>).then(ok, mal)
      return q
    }) as never)
  }
  const llamadasAbrir = (f: ReturnType<typeof clienteFalso>) => f.rpc.mock.calls.filter(([n]) => n === 'fn_trabajo_abrir').map(([, a]) => a as Record<string, unknown>)
  async function abrirReparacion() {
    await userEvent.click(await screen.findByRole('button', { name: /Reparación\s*REP/ }))
    const form = await formulario()
    await within(form).findByText(/^9001-01-01 · /)
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    return form
  }
  const guardarPendiente = () => localStorage.setItem(CLAVE_GUARDADA, JSON.stringify({ clave: CLAVE, huella: '["REP","9001-01-01",1,""]',
    borrador: { codigo: 'REP', plan_id: '9001-01-01', cantidad: 1, descripcion: '' } }))

  it('trabajoDeClave distingue ENCONTRADO, NO_EXISTE e INDETERMINADO, y exige tipo trabajo_abrir, tabla, autor e id', async () => {
    const { trabajoDeClave } = await import('../lib/nuevoTrabajo')
    const con = (filas: Record<string, unknown>[], error: string | null = null) =>
      clienteFalso({ sesionInicial: true, tablas: { eventos: filas }, errorTabla: error ?? undefined }).cliente
    const ev = { clave_operacion: CLAVE, tipo: 'trabajo_abrir', tabla: 'trabajos', registro_id: '601', autor: YO }
    expect(await trabajoDeClave(con([ev]), CLAVE, YO)).toEqual({ estado: 'ENCONTRADO', id: 601 })
    expect(await trabajoDeClave(con([]), CLAVE, YO)).toEqual({ estado: 'NO_EXISTE' })
    expect(await trabajoDeClave(con([{ ...ev, tipo: 'trabajo_cerrar' }]), CLAVE, YO)).toEqual({ estado: 'NO_EXISTE' })
    expect(await trabajoDeClave(con([{ ...ev, autor: '00000000-0000-4000-8000-000000000002' }]), CLAVE, YO)).toEqual({ estado: 'NO_EXISTE' })
    expect(await trabajoDeClave(con([{ ...ev, tabla: 'servicios' }]), CLAVE, YO)).toEqual({ estado: 'NO_EXISTE' })
    expect(await trabajoDeClave(con([{ ...ev, registro_id: 'x' }]), CLAVE, YO)).toEqual({ estado: 'NO_EXISTE' })
    expect(await trabajoDeClave(con([ev], 'permission denied for table eventos'), CLAVE, YO)).toEqual({ estado: 'INDETERMINADO' })
    const lanza = { from: () => { throw new Error('sin red') } } as never
    expect(await trabajoDeClave(lanza, CLAVE, YO)).toEqual({ estado: 'INDETERMINADO' })
  })

  it('consulta demorada: el bloqueo dura hasta acabar la conciliación (evento y trabajo abierto), y solo entonces se libera', async () => {
    const ev = diferida<void>(); const tr = diferida<void>()
    const { f } = montarCon(tablasBase(), async (fn) => (fn === 'fn_trabajo_abrir' ? yaAbierto : ok(null)))
    leerCon(f, 'eventos', async (normal) => { await ev.promesa; return normal() })
    leerCon(f, 'trabajos', async (normal) => { await tr.promesa; return normal() })
    const form = await abrirReparacion()
    // Leyendo el evento: todo sigue bloqueado.
    await waitFor(() => expect(f.from.mock.calls.some(([t]) => t === 'eventos')).toBe(true))
    expect(within(form).getByRole('button', { name: 'Guardando…' })).toBeDisabled()
    expect(within(form).getByRole('button', { name: 'Cambiar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Incidencia/ })).toBeDisabled()
    ev.resolver()
    // Leyendo el trabajo abierto (para el enlace): sigue bloqueado.
    await waitFor(() => expect(f.from.mock.calls.some(([t]) => t === 'trabajos')).toBe(true))
    expect(within(form).getByRole('button', { name: 'Guardando…' })).toBeDisabled()
    expect(within(form).getByRole('button', { name: 'Cambiar' })).toBeDisabled()
    tr.resolver()
    expect(await within(form).findByRole('link', { name: 'T-00081' })).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: 'Abrir trabajo' })).toBeEnabled()
    expect(within(form).getByRole('button', { name: 'Cambiar' })).toBeEnabled()
  })

  it.each([
    ['error de la consulta', async () => ({ data: null, error: { message: 'permission denied for table eventos' }, status: 403 })],
    ['excepción', async () => { throw new Error('TypeError: Failed to fetch') }],
  ])('fallo de consulta (%s): INDETERMINADO conserva la clave, dice «sin confirmar» y permite volver a comprobar con la MISMA clave', async (_n, falla) => {
    let n = 0
    const { f } = montarCon(tablasBase(), async (fn) => { if (fn !== 'fn_trabajo_abrir') return ok(null); n++; return n === 1 ? yaAbierto : ok(601) })
    leerCon(f, 'eventos', falla as () => Promise<Resp>)
    const form = await abrirReparacion()
    expect(await within(form).findByRole('alert')).toHaveTextContent('No se ha podido comprobar si este envío llegó a abrir el trabajo')
    expect(within(form).queryByText(/ya tiene abierta/)).toBeNull()
    expect(screen.getByText(/Hay un trabajo sin confirmar/)).toBeInTheDocument()
    const guardada = localStorage.getItem(CLAVE_GUARDADA)
    expect(guardada).toContain(String(llamadasAbrir(f)[0].p_clave))
    await userEvent.click(within(form).getByRole('button', { name: 'Comprobar y abrir' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/601'))
    const [a1, a2] = llamadasAbrir(f)
    expect(a2.p_clave).toBe(a1.p_clave)
  })

  it('evento encontrado (trabajo_abrir, trabajos, este autor): se abrió bien, se olvida la clave y se va a la ficha', async () => {
    const tablas = tablasBase()
    const { f } = montarCon(tablas, async (fn, a) => {
      if (fn !== 'fn_trabajo_abrir') return ok(null)
      tablas.eventos.push({ clave_operacion: a.p_clave, tipo: 'trabajo_abrir', tabla: 'trabajos', registro_id: '602', autor: YO })
      return yaAbierto
    })
    await abrirReparacion()
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/602'))
    expect(localStorage.getItem(CLAVE_GUARDADA)).toBeNull()
    expect(llamadasAbrir(f)).toHaveLength(1)
  })

  it.each([
    ['ausencia confirmada (ningún evento)', null],
    ['evento de otro tipo', { tipo: 'trabajo_cerrar' }],
    ['evento de otro autor', { autor: '00000000-0000-4000-8000-000000000002' }],
  ])('%s: es «ya hay uno abierto»: se olvida la clave y se enlaza el que estorba', async (_n, cambio) => {
    const tablas = tablasBase()
    montarCon(tablas, async (fn, a) => {
      if (fn !== 'fn_trabajo_abrir') return ok(null)
      if (cambio) tablas.eventos.push({ clave_operacion: a.p_clave, tipo: 'trabajo_abrir', tabla: 'trabajos', registro_id: '603', autor: YO, ...cambio })
      return yaAbierto
    })
    const form = await abrirReparacion()
    const alerta = await within(form).findByRole('alert')
    expect(alerta).toHaveTextContent('Este plan ya tiene abierto un mantenimiento')
    expect(await within(alerta).findByRole('link', { name: 'T-00081' })).toBeInTheDocument()
    expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/nuevo')
    expect(localStorage.getItem(CLAVE_GUARDADA)).toBeNull()
    expect(screen.queryByText(/Hay un trabajo sin confirmar/)).toBeNull()
  })

  it('bloqueo de descarte: mientras se comprueba el evento, «descarta ese envío» no actúa; con INDETERMINADO la clave sigue', async () => {
    guardarPendiente()
    const ev = diferida<void>()
    const { f } = montarCon(tablasBase(), async (fn) => (fn === 'fn_trabajo_abrir' ? yaAbierto : ok(null)), '/trabajos/nuevo')
    leerCon(f, 'eventos', async () => { await ev.promesa; return { data: null, error: { message: 'timeout' }, status: 504 } })
    const form = await formulario()
    await userEvent.click(await within(form).findByRole('button', { name: 'Comprobar y abrir' }))
    await waitFor(() => expect(f.from.mock.calls.some(([t]) => t === 'eventos')).toBe(true))
    const descartar = screen.getByRole('button', { name: 'descarta ese envío' })
    expect(descartar).toBeDisabled()
    descartar.click()
    expect(localStorage.getItem(CLAVE_GUARDADA)).toContain(CLAVE)
    ev.resolver()
    expect(await within(form).findByRole('alert')).toHaveTextContent('No se ha podido comprobar')
    expect(localStorage.getItem(CLAVE_GUARDADA)).toContain(CLAVE)
    expect(screen.getByRole('button', { name: 'descarta ese envío' })).toBeEnabled()
  })

  it('recuperación tras recarga: con la consulta INDETERMINADA, al volver a entrar sigue «sin confirmar» y el reintento lleva la MISMA clave', async () => {
    const r1 = montarCon(tablasBase(), async (fn) => (fn === 'fn_trabajo_abrir' ? yaAbierto : ok(null)))
    leerCon(r1.f, 'eventos', async () => ({ data: null, error: { message: 'timeout' }, status: 504 }))
    const form1 = await abrirReparacion()
    await within(form1).findByText(/No se ha podido comprobar/)
    const clave1 = String(llamadasAbrir(r1.f)[0].p_clave)
    cleanup()   // «recarga»: la pantalla se desmonta; solo queda lo guardado
    const r2 = montarCon(tablasBase(), async (fn) => (fn === 'fn_trabajo_abrir' ? ok(604) : ok(null)), '/trabajos/nuevo')
    expect(await screen.findByText(/Hay un trabajo sin confirmar/)).toBeInTheDocument()
    const form2 = await formulario()
    await userEvent.click(within(form2).getByRole('button', { name: 'Comprobar y abrir' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/604'))
    expect(llamadasAbrir(r2.f)[0].p_clave).toBe(clave1)
    expect(localStorage.getItem(CLAVE_GUARDADA)).toBeNull()
  })

  it('lectura tardía: si la pantalla se cierra mientras se comprueba el evento, la respuesta que llega luego no toca la clave ni navega', async () => {
    guardarPendiente()
    const ev = diferida<void>()
    const tablas = tablasBase()
    tablas.eventos.push({ clave_operacion: CLAVE, tipo: 'trabajo_abrir', tabla: 'trabajos', registro_id: '605', autor: YO })
    const { f, vista } = montarCon(tablas, async (fn) => (fn === 'fn_trabajo_abrir' ? yaAbierto : ok(null)), '/trabajos/nuevo')
    leerCon(f, 'eventos', async (normal) => { await ev.promesa; return normal() })
    const form = await formulario()
    await userEvent.click(await within(form).findByRole('button', { name: 'Comprobar y abrir' }))
    await waitFor(() => expect(f.from.mock.calls.some(([t]) => t === 'eventos')).toBe(true))
    vista.unmount()
    ev.resolver()
    await new Promise((r) => setTimeout(r, 20))
    // Sin el descarte, ENCONTRADO habría olvidado la clave: al volver se vería otra vez «sin confirmar» y se comprobaría.
    expect(localStorage.getItem(CLAVE_GUARDADA)).toContain(CLAVE)
  })

  it('P2 de Claude personal: «Cambiar» el plan quita el mensaje y el enlace del intento anterior', async () => {
    montarCon(tablasBase(), async (fn) => (fn === 'fn_trabajo_abrir' ? yaAbierto : ok(null)))
    const form = await abrirReparacion()
    const alerta = await within(form).findByRole('alert')
    await within(alerta).findByRole('link', { name: 'T-00081' })
    await userEvent.click(within(form).getByRole('button', { name: 'Cambiar' }))
    expect(within(form).queryByRole('alert')).toBeNull()
    expect(within(form).queryByRole('link', { name: 'T-00081' })).toBeNull()
    const buscar = within(form).getByLabelText('Buscar plan')
    await userEvent.clear(buscar)
    await userEvent.type(buscar, '9001-01-01')
    await userEvent.click(await within(form).findByRole('button', { name: /^9001-01-01 · / }))
    expect(within(form).queryByRole('alert')).toBeNull()
  })

  describe('equipos del plan (decisión del 15/12, #475)', () => {
    const grupo = (form: HTMLElement, nombre: string) => within(form).getByRole('group', { name: nombre })
    const casilla = (form: HTMLElement, id: number) => within(form).getByRole('checkbox', { name: new RegExp(`Modelo ficticio ${id} `) })
    async function abrirMto(opciones: Parameters<typeof montar>[1] = {}) {
      const f = montar('/trabajos/nuevo?plan=9001-01-01', { equipos: true, ...opciones })
      await userEvent.click(await screen.findByRole('button', { name: /^Mantenimiento\s*MTO/ }))
      const form = await formulario()
      await within(form).findByRole('group', { name: 'Equipos del plan' })
      return { f, form }
    }
    const enviar = async (f: ReturnType<typeof clienteFalso>, form: HTMLElement) => {
      await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
      await waitFor(() => expect(abrirLlamadas(f)).toHaveLength(1))
      return abrirLlamadas(f)[0]
    }

    it('nivel, validación y huella', () => {
      expect(nivelDetalle(3, 0)).toBe('CANTIDAD')
      expect(nivelDetalle(2, 2)).toBe('IDENTIFICADOS')
      expect(nivelDetalle(3, 2)).toBe('MIXTO')
      expect(validarNuevoTrabajo({ codigo: 'MTO', plan_id: '9001-01-01', cantidad: 1, descripcion: '', equipos: [11, 12] })).toMatch(/Has marcado 2 equipos/)
      expect(validarNuevoTrabajo({ codigo: 'REP', plan_id: '9001-01-01', cantidad: 2, descripcion: '', equipos: [11] })).toMatch(/Solo se marcan equipos/)
      expect(argsAbrir('k', YO, { plan_id: '9001-01-01', codigo: 'MTO', cantidad: 3, descripcion: '', equipos: [12, 11] }))
        .toMatchObject({ p_nivel_detalle: 'MIXTO', p_cantidad: 3, p_equipos: [11, 12] })
      const base = { plan_id: '9001-01-01', codigo: 'MTO' as const, cantidad: 2, descripcion: '' }
      // Sin equipos, la huella es la de antes; con equipos, cambia y no depende del orden.
      expect(huellaNuevoTrabajo(base)).toBe(JSON.stringify(['MTO', '9001-01-01', 2, '']))
      expect(huellaNuevoTrabajo({ ...base, equipos: [12, 11] })).toBe(huellaNuevoTrabajo({ ...base, equipos: [11, 12] }))
      expect(huellaNuevoTrabajo({ ...base, equipos: [11] })).not.toBe(huellaNuevoTrabajo({ ...base, equipos: [11, 12] }))
    })

    it('(de #480) mientras se leen los equipos no se puede abrir: se enviaría sin ellos', async () => {
      let soltar!: () => void
      const espera = new Promise<void>((r) => { soltar = r })
      const f = montar('/trabajos/nuevo?plan=9001-01-01', { equipos: true })
      const de = f.cliente.from as unknown as { getMockImplementation(): (t: string) => { then: (...a: unknown[]) => unknown }; mockImplementation(fn: (t: string) => unknown): void }
      const base = de.getMockImplementation()
      de.mockImplementation((t: string) => {
        const q = base(t)
        if (t !== 'plan_equipos') return q
        const then = q.then.bind(q)
        q.then = ((ok: unknown, mal: unknown) => espera.then(() => then(ok, mal))) as typeof q.then
        return q
      })
      await userEvent.click(await screen.findByRole('button', { name: /^Mantenimiento\s*MTO/ }))
      const form = await formulario()
      await within(form).findByText(/^9001-01-01 · /)
      const boton = within(form).getByRole('button', { name: 'Leyendo los equipos…' })
      expect(boton).toBeDisabled()
      soltar()
      await within(form).findByRole('group', { name: 'Equipos del plan' })
      expect(within(form).getByRole('button', { name: 'Abrir trabajo' })).toBeEnabled()
      expect(abrirLlamadas(f)).toHaveLength(0)
    })

    it('todos los del plan salen marcados; los otros del centro, aparte y sin marcar; IDENTIFICADOS al abrir', async () => {
      const { f, form } = await abrirMto({ plan: { cantidad_prevista: 2 } })
      const delPlan = within(grupo(form, 'Equipos del plan')).getAllByRole('checkbox')
      expect(delPlan.map((c) => (c.closest('label')!.textContent ?? '').trim())).toEqual(['Modelo ficticio 11 · nº FIC-11', 'Modelo ficticio 12 · nº FIC-12'])
      for (const c of delPlan) expect(c).toBeChecked()
      // 16 tuvo baja en el plan: sale como «otro»; 14 (inactivo) y 15 (otro centro) no salen.
      const otros = within(grupo(form, 'Otros equipos del centro')).getAllByRole('checkbox')
      expect(otros.map((c) => (c.closest('label')!.textContent ?? '').trim())).toEqual(['Modelo ficticio 13 · nº FIC-13', 'Modelo ficticio 16 · nº FIC-16'])
      for (const c of otros) expect(c).not.toBeChecked()
      expect(within(form).getByLabelText('Equipos que se esperan')).toHaveValue(2)
      expect(await enviar(f, form)).toMatchObject({ p_tipo: 'MANTENIMIENTO', p_nivel_detalle: 'IDENTIFICADOS', p_cantidad: 2, p_equipos: [11, 12] })
    })

    it('desmarcar uno: MIXTO (uno identificado y otro sin identificar)', async () => {
      const { f, form } = await abrirMto({ plan: { cantidad_prevista: 2 } })
      await userEvent.click(casilla(form, 12))
      expect(casilla(form, 12)).not.toBeChecked()
      expect(within(form).getByText('1 marcados y 1 sin identificar.')).toBeInTheDocument()
      expect(await enviar(f, form)).toMatchObject({ p_nivel_detalle: 'MIXTO', p_cantidad: 2, p_equipos: [11] })
    })

    it('desmarcar todos: CANTIDAD, sin equipos', async () => {
      const { f, form } = await abrirMto({ plan: { cantidad_prevista: 2 } })
      await userEvent.click(casilla(form, 11))
      await userEvent.click(casilla(form, 12))
      expect(within(form).getByText(/Ningún equipo marcado/)).toBeInTheDocument()
      expect(await enviar(f, form)).toMatchObject({ p_nivel_detalle: 'CANTIDAD', p_cantidad: 2, p_equipos: [] })
    })

    it('añadir uno de «Otros equipos del centro»: la cantidad sube a los marcados y se avisa', async () => {
      const { f, form } = await abrirMto({ plan: { cantidad_prevista: 2 } })
      await userEvent.click(casilla(form, 13))
      expect(casilla(form, 13)).toBeChecked()
      expect(within(form).getByLabelText('Equipos que se esperan')).toHaveValue(3)
      expect(within(form).getByText(/los equipos que se esperan suben a 3/)).toBeInTheDocument()
      expect(await enviar(f, form)).toMatchObject({ p_nivel_detalle: 'IDENTIFICADOS', p_cantidad: 3, p_equipos: [11, 12, 13] })
    })

    it('la cantidad del plan menor que sus equipos sube a los marcados; una cantidad mayor queda (MIXTO)', async () => {
      const { form } = await abrirMto()   // sin cantidad prevista: se partiría de 1
      await waitFor(() => expect(within(form).getByLabelText('Equipos que se esperan')).toHaveValue(2))
      expect(within(form).getByText(/suben a 2/)).toBeInTheDocument()
      cleanup()
      const { f, form: form2 } = await abrirMto({ plan: { cantidad_prevista: 5 } })
      await waitFor(() => expect(within(form2).getByLabelText('Equipos que se esperan')).toHaveValue(5))
      expect(within(form2).queryByText(/suben a/)).toBeNull()
      expect(await enviar(f, form2)).toMatchObject({ p_nivel_detalle: 'MIXTO', p_cantidad: 5, p_equipos: [11, 12] })
    })

    it('escribir menos equipos que los marcados no se envía', async () => {
      const { f, form } = await abrirMto({ plan: { cantidad_prevista: 2 } })
      const cantidad = within(form).getByLabelText('Equipos que se esperan')
      await userEvent.clear(cantidad)
      await userEvent.type(cantidad, '1')
      await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
      expect(within(form).getByRole('alert')).toHaveTextContent('Has marcado 2 equipos')
      expect(abrirLlamadas(f)).toHaveLength(0)
    })

    it('plan sin equipos identificados: salen los del centro sin marcar (Administración 18:39) y sin marcar se abre por cantidad', async () => {
      const g = montar('/trabajos/nuevo?plan=9001-01-01', { equipos: 'soloCentro', plan: { cantidad_prevista: 3 } })
      await userEvent.click(await screen.findByRole('button', { name: /^Mantenimiento\s*MTO/ }))
      const form = await formulario()
      await waitFor(() => expect(within(form).getByLabelText('Equipos que se esperan')).toHaveValue(3))
      expect(within(form).queryByRole('group', { name: 'Equipos del plan' })).toBeNull()
      const otros = await within(form).findByRole('group', { name: 'Otros equipos del centro' })
      const casillas = within(otros).getAllByRole('checkbox')
      expect(casillas.length).toBeGreaterThan(0)
      for (const c of casillas) expect(c).not.toBeChecked()
      expect(await enviar(g, form)).toMatchObject({ p_nivel_detalle: 'CANTIDAD', p_cantidad: 3, p_equipos: [] })
    })

    it('si no se pueden leer los equipos, avisa y se abre solo por cantidad', async () => {
      const g = montar('/trabajos/nuevo?plan=9001-01-01', { equipos: true, equiposIlegibles: true, plan: { cantidad_prevista: 2 } })
      await userEvent.click(await screen.findByRole('button', { name: /^Mantenimiento\s*MTO/ }))
      const form = await formulario()
      expect(await within(form).findByText('No se han podido leer los equipos del plan: se abre solo por cantidad.')).toBeInTheDocument()
      expect(within(form).queryAllByRole('checkbox')).toHaveLength(0)
      expect(await enviar(g, form)).toMatchObject({ p_nivel_detalle: 'CANTIDAD', p_cantidad: 2, p_equipos: [] })
    })

    it('Reparación no cambia: sin listas y sin equipos', async () => {
      const f = montar('/trabajos/nuevo?plan=9001-01-01', { equipos: true })
      await userEvent.click(await screen.findByRole('button', { name: /Reparación\s*REP/ }))
      const form = await formulario()
      await within(form).findByText(/^9001-01-01 · /)
      expect(within(form).queryAllByRole('checkbox')).toHaveLength(0)
      expect(await enviar(f, form)).toMatchObject({ p_tipo: 'REPARACION', p_nivel_detalle: 'CANTIDAD', p_cantidad: 1, p_equipos: [] })
    })

    it('respuesta perdida: el reintento repite la misma clave con los mismos equipos marcados', async () => {
      let perder = true
      const { f, form } = await abrirMto({ plan: { cantidad_prevista: 3 }, rpc: async (fn) => {
        if (fn !== 'fn_trabajo_abrir') return ok(null)
        if (perder) { perder = false; return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } }
        return ok(503)
      } })
      await userEvent.click(casilla(form, 12))
      await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
      expect(await within(form).findByRole('alert')).toHaveTextContent('puede que no se haya guardado')
      // Mientras está sin confirmar no se puede cambiar la selección.
      expect(casilla(form, 11)).toBeDisabled()
      await userEvent.click(await within(form).findByRole('button', { name: 'Comprobar y abrir' }))
      await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/503'))
      const [a1, a2] = abrirLlamadas(f)
      expect(a2).toEqual(a1)
      expect(a1).toMatchObject({ p_nivel_detalle: 'MIXTO', p_cantidad: 3, p_equipos: [11] })
    })
  })
})

// Encargo 2: la tarjeta de un tipo en Trabajos lleva aquí con ese tipo ya elegido. Sin datos reales.
describe('Nuevo trabajo con el tipo elegido desde Trabajos (?tipo=)', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals(); try { localStorage.clear() } catch { /* nada */ } })

  it('llega con Incidencia elegida y su formulario abierto', async () => {
    montar('/trabajos/nuevo?tipo=INC')
    await screen.findByRole('group', { name: 'Servicio técnico' })
    await waitFor(() => expect(document.querySelector('.tarjeta-tipo[data-codigo="INC"]')).toHaveAttribute('aria-pressed', 'true'))
    expect(document.querySelectorAll('.tarjeta-tipo[aria-pressed="true"]')).toHaveLength(1)
    expect(await formulario()).toBeInTheDocument()
  })

  it('un código que no es del catálogo no elige nada', async () => {
    montar('/trabajos/nuevo?tipo=ZZZ')
    await screen.findByRole('group', { name: 'Mantenimiento' })
    expect(document.querySelectorAll('.tarjeta-tipo[aria-pressed="true"]')).toHaveLength(0)
    expect(screen.queryByRole('form', { name: 'Nuevo trabajo' })).toBeNull()
  })
})
