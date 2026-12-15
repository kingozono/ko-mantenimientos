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
import { CATALOGO_TIPOS, argsAbrir, tipoDisponible, validarNuevoTrabajo } from '../lib/nuevoTrabajo'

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

  it('validación y argumentos: solo MTO y REP con plan; alcance por cantidad, sin equipos, origen OFICINA', () => {
    expect(validarNuevoTrabajo({})).toBe('Elige el tipo de trabajo.')
    expect(validarNuevoTrabajo({ codigo: 'REM', plan_id: '9001-01-01', cantidad: 1 })).toMatch(/Asistencia remota aún no se puede abrir \(pendiente de la base de datos\)/)
    expect(validarNuevoTrabajo({ codigo: 'REP' })).toBe('Elige el plan.')
    expect(validarNuevoTrabajo({ codigo: 'REP', plan_id: '9001-01-01', cantidad: 0 })).toMatch(/cuántos equipos/)
    expect(validarNuevoTrabajo({ codigo: 'REP', plan_id: '9001-01-01', cantidad: 2, descripcion: '' })).toBeNull()
    expect(argsAbrir('k', YO, { plan_id: '9001-01-01', codigo: 'MTO', cantidad: 3, descripcion: '  ' })).toEqual({
      p_clave: 'k', p_plan_id: '9001-01-01', p_tipo: 'MANTENIMIENTO', p_nivel_detalle: 'CANTIDAD', p_cantidad: 3,
      p_descripcion: null, p_equipos: [], p_autor: YO, p_origen: 'OFICINA' })
    expect(argsAbrir('k', YO, { plan_id: '9001-01-01', codigo: 'REP', cantidad: 1, descripcion: 'x' }).p_tipo).toBe('REPARACION')
    expect(CATALOGO_TIPOS.filter((t) => tipoDisponible(t.codigo)).map((t) => t.codigo)).toEqual(['MTO', 'REP'])
  })

  it.each(['oficina', 'administracion'])('%s: el botón está en el Panel y en Trabajos abiertos y lleva al formulario', async (rol) => {
    montar('/', { rol })
    const enPanel = await screen.findByRole('link', { name: 'Nuevo trabajo' })
    expect(enPanel).toHaveAttribute('href', '/trabajos/nuevo')
    cleanup()
    montar('/trabajos', { rol })
    await userEvent.click(await screen.findByRole('link', { name: 'Nuevo trabajo' }))
    expect(await screen.findByRole('heading', { name: 'Nuevo trabajo' })).toBeInTheDocument()
    expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/nuevo')
  })

  it('X12: los 13 tipos, en sus 5 grupos y con su código; MTO y REP se pueden abrir, los otros 11 dicen «pendiente de la base de datos»', async () => {
    montar('/trabajos/nuevo')
    await screen.findByRole('group', { name: 'Mantenimiento' })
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
        const pendiente = !['MTO', 'REP'].includes(b.querySelector('.codigo-tipo')!.textContent!)
        expect(b.textContent!.includes('pendiente de la base de datos')).toBe(pendiente)
      }
    }
    expect(document.querySelectorAll('.tarjeta-tipo')).toHaveLength(13)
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

  it('reglas del catálogo en el formulario: plan obligatorio en MTO, oculto en MTP/FAB/INT; cliente y centro ocultos en FAB/INT; REM con sus campos solo visibles', async () => {
    montar('/trabajos/nuevo')
    await screen.findByRole('group', { name: 'Mantenimiento' })
    const tarjeta = async (c: string) => { await userEvent.click(document.querySelector<HTMLButtonElement>(`.tarjeta-tipo[data-codigo="${c}"]`)!); return screen.findByRole('form', { name: 'Nuevo trabajo' }) }
    let form = await tarjeta('MTO')
    expect(within(form).getByRole('group', { name: 'Plan (obligatorio)' })).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: 'Abrir trabajo' })).toBeEnabled()
    for (const c of ['MTP', 'FAB', 'INT']) {
      form = await tarjeta(c)
      expect(within(form).queryByLabelText(/Plan/)).toBeNull()
      expect(within(form).queryByRole('group', { name: /Plan/ })).toBeNull()
      expect(within(form).getByRole('button', { name: 'Abrir trabajo' })).toBeDisabled()
      expect(within(form).getByRole('status')).toHaveTextContent('pendiente de la base de datos')
    }
    for (const c of ['FAB', 'INT']) {
      form = await tarjeta(c)
      expect(within(form).queryByLabelText(/Cliente o centro/)).toBeNull()
    }
    form = await tarjeta('MTP')
    expect(within(form).getByLabelText(/Cliente o centro \(obligatorio\)/)).toBeDisabled()
    form = await tarjeta('REM')
    for (const etiqueta of ['Canal', 'Minutos (estimados o reales)', 'Resultado', 'Tratamiento económico']) {
      expect(within(form).getByLabelText(etiqueta)).toBeDisabled()
    }
    expect(within(form).getByRole('button', { name: 'Abrir trabajo' })).toBeDisabled()
    form = await tarjeta('MTO')
    expect(within(form).queryByLabelText('Canal')).toBeNull()
  })

  it('X19: un tipo pendiente no simula éxito: no se puede enviar y no llama a la base', async () => {
    const f = montar('/trabajos/nuevo?plan=9001-01-01')
    await userEvent.click(await screen.findByRole('button', { name: /Presupuesto/ }))
    const form = await formulario()
    expect(within(form).getByRole('button', { name: 'Abrir trabajo' })).toBeDisabled()
    expect(abrirLlamadas(f)).toHaveLength(0)
    expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/nuevo')
  })

  it('X13: al pasar a un tipo que prohíbe plan, el plan elegido no se arrastra', async () => {
    montar('/trabajos/nuevo?plan=9001-01-01')
    await userEvent.click(await screen.findByRole('button', { name: /^Mantenimiento\s*MTO/ }))
    expect(await within(await formulario()).findByText(/^9001-01-01 · /)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Mantenimiento puntual/ }))
    await userEvent.click(screen.getByRole('button', { name: /^Mantenimiento\s*MTO/ }))
    await formulario()
    expect(document.querySelector('.destino-elegido')).toBeNull()   // vuelve a pedir el plan
  })

  it('abre una reparación con el plan elegido, llama a fn_trabajo_abrir una vez y lleva a la ficha del trabajo', async () => {
    const f = montar('/trabajos/nuevo')
    await userEvent.click(await screen.findByRole('button', { name: /Reparación\s*REP/ }))
    const form = await formulario()
    await userEvent.type(within(form).getByLabelText('Buscar plan'), '9001-01-01')
    await userEvent.click(await within(form).findByRole('button', { name: /^9001-01-01 · / }))
    // Los centros sin plan no se ofrecen: abrir sin plan aún no existe.
    expect(within(form).queryByRole('button', { name: /sin plan/ })).toBeNull()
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
    await userEvent.click(await screen.findByRole('button', { name: /^Mantenimiento\s*MTO/ }))
    const form = await formulario()
    await within(form).findByText(/^9001-01-01 · /)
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
    expect(document.querySelectorAll('.tarjeta-tipo')).toHaveLength(0)
  })
})
