// «Nuevo trabajo» en el PC (PC-J, 15/12), con datos ficticios 9001. Hoy: Mantenimiento o Reparación con plan
// (fn_trabajo_abrir); Presupuesto, Remoto, Incidencia y «sin plan» visibles pero desactivados.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasAvisos } from '../pruebas/avisosFicticios'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { tablasFicha } from '../pruebas/fichaFicticia'
import { argsAbrir, validarNuevoTrabajo } from '../lib/nuevoTrabajo'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const YO = '00000000-0000-4000-8000-000000000001'
const ok = (data: unknown) => ({ data, error: null, status: 200 })
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>

function Ruta() { const l = useLocation(); return <output aria-label="ruta">{l.pathname}{l.search}</output> }
function montar(ruta: string, opciones: { rol?: string; rpc?: Rpc } = {}) {
  const tablas = { ...tablasPaneles(), ...tablasAvisos() } as Record<string, Record<string, unknown>[]>
  const f = clienteFalso({ sesionInicial: true, tablas, rpc: opciones.rpc ?? (async () => ok(501)),
    perfil: { nombre: 'Persona ficticia', rol: opciones.rol ?? 'oficina', activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /><Ruta /></MemoryRouter>)
  return f
}
const abrirLlamadas = (f: ReturnType<typeof clienteFalso>) => f.rpc.mock.calls.filter(([n]) => n === 'fn_trabajo_abrir').map(([, a]) => a)
const formulario = () => screen.findByRole('form', { name: 'Nuevo trabajo' })

describe('Nuevo trabajo (PC-J)', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals(); try { localStorage.clear() } catch { /* nada */ } })

  it('validación y argumentos: alcance por cantidad, sin equipos, origen OFICINA', () => {
    expect(validarNuevoTrabajo({})).toBe('Elige el plan.')
    expect(validarNuevoTrabajo({ plan_id: '9001-01-01' })).toBe('Elige el tipo de trabajo.')
    expect(validarNuevoTrabajo({ plan_id: '9001-01-01', tipo: 'REMOTO', cantidad: 1 })).toMatch(/pendiente de la base de datos/)
    expect(validarNuevoTrabajo({ plan_id: '9001-01-01', tipo: 'REPARACION', cantidad: 0 })).toMatch(/cuántos equipos/)
    expect(validarNuevoTrabajo({ plan_id: '9001-01-01', tipo: 'REPARACION', cantidad: 2, descripcion: '' })).toBeNull()
    expect(argsAbrir('k', YO, { plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', cantidad: 3, descripcion: '  ' })).toEqual({
      p_clave: 'k', p_plan_id: '9001-01-01', p_tipo: 'MANTENIMIENTO', p_nivel_detalle: 'CANTIDAD', p_cantidad: 3,
      p_descripcion: null, p_equipos: [], p_autor: YO, p_origen: 'OFICINA' })
  })

  it.each(['oficina', 'administracion'])('%s: el botón está en el Panel y en Trabajos abiertos y lleva al formulario', async (rol) => {
    montar('/', { rol })
    const enPanel = await screen.findByRole('link', { name: 'Nuevo trabajo' })
    expect(enPanel).toHaveAttribute('href', '/trabajos/nuevo')
    cleanup()
    montar('/trabajos', { rol })
    await userEvent.click(await screen.findByRole('link', { name: 'Nuevo trabajo' }))
    expect(await formulario()).toBeInTheDocument()
    expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/nuevo')
  })

  it('tipos: Mantenimiento y Reparación activos; Presupuesto, Remoto e Incidencia y «sin plan» desactivados con la nota', async () => {
    montar('/trabajos/nuevo')
    const form = await formulario()
    const tipos = within(within(form).getByRole('group', { name: 'Tipo (obligatorio)' })).getAllByRole('radio')
    expect(tipos.map((r) => [r.closest('label')!.textContent!.replace(/\s+/g, ' ').trim(), (r as HTMLInputElement).disabled])).toEqual([
      ['Mantenimiento', false], ['Reparación', false],
      ['Presupuesto (pendiente de la base de datos)', true], ['Remoto (pendiente de la base de datos)', true], ['Incidencia (pendiente de la base de datos)', true]])
    const sinPlan = within(form).getByRole('radio', { name: /Sin plan: elegir cliente o centro/ })
    expect(sinPlan).toBeDisabled()
    expect(sinPlan.closest('label')).toHaveTextContent('pendiente de la base de datos')
  })

  it('abre una reparación con el plan elegido, llama a fn_trabajo_abrir una vez y lleva a la ficha del trabajo', async () => {
    const f = montar('/trabajos/nuevo')
    const form = await formulario()
    await userEvent.type(within(form).getByLabelText('Buscar plan'), '9001-01-01')
    await userEvent.click(await within(form).findByRole('button', { name: /^9001-01-01 · / }))
    // Los centros sin plan no se ofrecen: abrir sin plan aún no existe.
    expect(within(form).queryByRole('button', { name: /sin plan/ })).toBeNull()
    await userEvent.click(within(form).getByRole('radio', { name: 'Reparación' }))
    await userEvent.clear(within(form).getByLabelText('Equipos que se esperan'))
    await userEvent.type(within(form).getByLabelText('Equipos que se esperan'), '2')
    await userEvent.type(within(form).getByLabelText('Descripción'), 'Avería ficticia')
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    expect(await screen.findByLabelText('ruta')).toHaveTextContent('/trabajos/501')
    const [a] = abrirLlamadas(f)
    expect(abrirLlamadas(f)).toHaveLength(1)
    expect(a).toMatchObject({ p_plan_id: '9001-01-01', p_tipo: 'REPARACION', p_nivel_detalle: 'CANTIDAD', p_cantidad: 2,
      p_descripcion: 'Avería ficticia', p_equipos: [], p_origen: 'OFICINA' })
  })

  it('desde la ficha del plan: el plan ya viene elegido', async () => {
    montar('/trabajos/nuevo?plan=9001-01-01')
    const form = await formulario()
    expect(await within(form).findByText(/^9001-01-01 · /)).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: 'Cambiar' })).toBeInTheDocument()
  })

  it('sin plan o sin tipo, no se envía y dice qué falta', async () => {
    const f = montar('/trabajos/nuevo')
    const form = await formulario()
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Elige el plan.')
    expect(abrirLlamadas(f)).toHaveLength(0)
  })

  it('respuesta perdida: el reintento lleva la misma clave y no abre dos trabajos', async () => {
    let perder = true
    const f = montar('/trabajos/nuevo?plan=9001-01-01', { rpc: async (fn) => {
      if (fn !== 'fn_trabajo_abrir') return ok(null)
      if (perder) { perder = false; return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } }
      return ok(502)
    } })
    const form = await formulario()
    await within(form).findByText(/^9001-01-01 · /)
    await userEvent.click(within(form).getByRole('radio', { name: 'Mantenimiento' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('puede que no se haya guardado')
    await userEvent.click(await within(form).findByRole('button', { name: 'Comprobar y abrir' }))
    expect(await screen.findByLabelText('ruta')).toHaveTextContent('/trabajos/502')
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
  })
})
