// «Nuevo trabajo» en el PC (PC-J, 15/12), con datos ficticios 9001. Hoy: Mantenimiento o Reparación con plan
// (fn_trabajo_abrir); Presupuesto, Remoto, Incidencia y «sin plan» visibles pero desactivados.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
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
    // La reparación 82 (9001-01-01, abierta) de los datos ficticios es la que estorba.
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true },
      rpc: async (fn: string) => { if (fn !== 'fn_trabajo_abrir') return ok(null); if (primera) { primera = false; return respuesta } return ok(503) } })
    render(<MemoryRouter initialEntries={['/trabajos/nuevo?plan=9001-01-01']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /><Ruta /></MemoryRouter>)
    await userEvent.click(await screen.findByRole('button', { name: /Reparación\s*REP/ }))
    const form = await formulario()
    await within(form).findByText(/^9001-01-01 · /)
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    const alerta = await within(form).findByRole('alert')
    expect(alerta).toHaveTextContent('Este plan ya tiene abierta una reparación: no se ha abierto otro.')
    expect(alerta).not.toHaveTextContent(/duplicate key|constraint/)
    expect(await within(alerta).findByRole('link', { name: 'T-00082' })).toHaveAttribute('href', '/trabajos/82')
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
    expect(screen.getByRole('button', { name: /Incidencia/ })).toBeDisabled()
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
    expect(await within(form).findByRole('link', { name: 'T-00082' })).toBeInTheDocument()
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
    expect(alerta).toHaveTextContent('Este plan ya tiene abierta una reparación')
    expect(await within(alerta).findByRole('link', { name: 'T-00082' })).toBeInTheDocument()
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
    await within(alerta).findByRole('link', { name: 'T-00082' })
    await userEvent.click(within(form).getByRole('button', { name: 'Cambiar' }))
    expect(within(form).queryByRole('alert')).toBeNull()
    expect(within(form).queryByRole('link', { name: 'T-00082' })).toBeNull()
    const buscar = within(form).getByLabelText('Buscar plan')
    await userEvent.clear(buscar)
    await userEvent.type(buscar, '9001-01-01')
    await userEvent.click(await within(form).findByRole('button', { name: /^9001-01-01 · / }))
    expect(within(form).queryByRole('alert')).toBeNull()
  })
})

describe('PC-N · MTO con los equipos del plan', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals(); try { localStorage.clear() } catch { /* nada */ } })
  const eq = (id: number, centro_id: number, serie: string, activo = true) => ({ id, centro_id, modelo: 'Generador ficticio', numero_serie: serie, activo })
  function tablasConEquipos() {
    return {
      ...tablasPaneles(), ...tablasAvisos(), eventos: [],
      equipos: [eq(701, 1, 'FIC-701'), eq(702, 1, 'FIC-702'), eq(703, 1, 'FIC-703'), eq(704, 1, 'FIC-704', false), eq(705, 1, 'FIC-705'), eq(706, 2, 'FIC-706')],
      plan_equipos: [
        { plan_id: '9001-01-01', equipo_id: 701, baja_en: null }, { plan_id: '9001-01-01', equipo_id: 702, baja_en: null },
        { plan_id: '9001-01-01', equipo_id: 705, baja_en: '2026-12-01' }, { plan_id: '9001-01-01', equipo_id: 704, baja_en: null },
      ],
    } as Record<string, Record<string, unknown>[]>
  }
  function montarCon(tablas: Record<string, Record<string, unknown>[]>, rpc: (fn: string, a: Record<string, unknown>) => Promise<unknown>) {
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true }, rpc: rpc as never })
    render(<MemoryRouter initialEntries={['/trabajos/nuevo?plan=9001-01-01']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /><Ruta /></MemoryRouter>)
    return f
  }
  const abrir = (f: ReturnType<typeof clienteFalso>) => f.rpc.mock.calls.filter(([n]) => n === 'fn_trabajo_abrir').map(([, a]) => a as Record<string, unknown>)
  async function mto() {
    await userEvent.click(await screen.findByRole('button', { name: /^Mantenimiento\s*MTO/ }))
    const form = await formulario()
    await within(form).findByText(/^9001-01-01 · /)
    return form
  }

  it('trae los equipos vigentes del plan, todos marcados; los del centro, aparte y sin marcar; sin bajas ni otros centros', async () => {
    montarCon(tablasConEquipos(), async () => ok(1))
    const form = await mto()
    const delPlan = await within(form).findByRole('group', { name: /Equipos del plan \(2 de 2 marcados\)/ })
    expect(within(delPlan).getAllByRole('checkbox').map((c) => [c.parentElement!.textContent!.trim(), (c as HTMLInputElement).checked]))
      .toEqual([['Generador ficticio · nº FIC-701', true], ['Generador ficticio · nº FIC-702', true]])
    const otros = within(form).getByRole('group', { name: 'Otros equipos del centro (para añadir)' })
    expect(within(otros).getAllByRole('checkbox').map((c) => [c.parentElement!.textContent!.trim(), (c as HTMLInputElement).checked]))
      .toEqual([['Generador ficticio · nº FIC-703', false], ['Generador ficticio · nº FIC-705', false]])
    expect(within(form).getByLabelText('Equipos que se esperan')).toHaveValue(2)
  })

  it('quitar y añadir antes de abrir: se envían los marcados como IDENTIFICADOS y la cantidad los sigue', async () => {
    const f = montarCon(tablasConEquipos(), async (fn) => (fn === 'fn_trabajo_abrir' ? ok(801) : ok(null)))
    const form = await mto()
    await within(form).findByRole('group', { name: /Equipos del plan/ })
    await userEvent.click(within(form).getByRole('checkbox', { name: /FIC-702/ }))   // quitar
    await userEvent.click(within(form).getByRole('checkbox', { name: /FIC-703/ }))   // añadir
    expect(within(form).getByLabelText('Equipos que se esperan')).toHaveValue(2)
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/801'))
    const [a] = abrir(f)
    expect(a).toMatchObject({ p_tipo: 'MANTENIMIENTO', p_nivel_detalle: 'IDENTIFICADOS', p_cantidad: 2 })
    expect([...(a.p_equipos as number[])].sort()).toEqual([701, 703])
  })

  it('si se esperan más de los marcados, va como MIXTO; menos de los marcados no se permite', async () => {
    const f = montarCon(tablasConEquipos(), async (fn) => (fn === 'fn_trabajo_abrir' ? ok(802) : ok(null)))
    const form = await mto()
    await within(form).findByRole('group', { name: /Equipos del plan/ })
    const cantidad = within(form).getByLabelText('Equipos que se esperan')
    await userEvent.clear(cantidad); await userEvent.type(cantidad, '1')
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Hay 2 equipos marcados: «Equipos que se esperan» no puede ser menos de 2.')
    expect(abrir(f)).toHaveLength(0)
    await userEvent.clear(cantidad); await userEvent.type(cantidad, '5')
    // La cantidad tocada a mano ya no sigue a las casillas.
    await userEvent.click(within(form).getByRole('checkbox', { name: /FIC-703/ }))
    expect(cantidad).toHaveValue(5)
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/802'))
    expect(abrir(f)[0]).toMatchObject({ p_nivel_detalle: 'MIXTO', p_cantidad: 5 })
    expect(abrir(f)[0].p_equipos).toHaveLength(3)
  })

  it('REP no arrastra equipos (por cantidad, como antes); un plan sin equipos abre por cantidad', async () => {
    const f = montarCon({ ...tablasConEquipos(), plan_equipos: [] }, async (fn) => (fn === 'fn_trabajo_abrir' ? ok(803) : ok(null)))
    const form = await mto()
    expect(await within(form).findByText('El plan no tiene equipos asociados: se abrirá por cantidad.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Reparación\s*REP/ }))
    expect(within(form).queryByRole('group', { name: /Equipos del plan/ })).toBeNull()
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/803'))
    expect(abrir(f)[0]).toMatchObject({ p_tipo: 'REPARACION', p_nivel_detalle: 'CANTIDAD', p_equipos: [] })
  })

  it('si no se pueden leer los equipos, lo dice y abre por cantidad', async () => {
    const f = montarCon(tablasConEquipos(), async (fn) => (fn === 'fn_trabajo_abrir' ? ok(804) : ok(null)))
    const impl = f.from.getMockImplementation()!
    f.from.mockImplementation(((t: string) => (t === 'plan_equipos' ? clienteFalso({ tablas: {}, errorTabla: 'permission denied' }).cliente.from('x') : impl(t))) as never)
    const form = await mto()
    expect(await within(form).findByText(/No se han podido leer los equipos del plan/)).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/804'))
    expect(abrir(f)[0]).toMatchObject({ p_nivel_detalle: 'CANTIDAD', p_equipos: [] })
  })

  it('respuesta perdida: el reintento repite los mismos equipos con la MISMA clave, también tras recargar', async () => {
    let n = 0
    const f = montarCon(tablasConEquipos(), async (fn) => {
      if (fn !== 'fn_trabajo_abrir') return ok(null)
      n++
      return n === 1 ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } : ok(805)
    })
    const form = await mto()
    await within(form).findByRole('group', { name: /Equipos del plan/ })
    await userEvent.click(within(form).getByRole('button', { name: 'Abrir trabajo' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('puede que no se haya guardado')
    expect(within(form).getByRole('checkbox', { name: /FIC-701/ })).toBeDisabled()
    cleanup()
    const g = montarCon(tablasConEquipos(), async (fn) => (fn === 'fn_trabajo_abrir' ? ok(805) : ok(null)))
    const form2 = await formulario()
    await userEvent.click(await within(form2).findByRole('button', { name: 'Comprobar y abrir' }))
    await waitFor(() => expect(screen.getByLabelText('ruta')).toHaveTextContent('/trabajos/805'))
    const [a1] = abrir(f); const [a2] = abrir(g)
    expect(a2.p_clave).toBe(a1.p_clave)
    expect(a2.p_equipos).toEqual(a1.p_equipos)
    expect(a2.p_nivel_detalle).toBe('IDENTIFICADOS')
  })

  it('la huella no cambia para un envío sin equipos (los pendientes de antes de PC-N siguen valiendo)', async () => {
    const { huellaNuevoTrabajo } = await import('../lib/nuevoTrabajo')
    expect(huellaNuevoTrabajo({ codigo: 'REP', plan_id: '9001-01-01', cantidad: 1, descripcion: ' x ' })).toBe('["REP","9001-01-01",1,"x"]')
    expect(huellaNuevoTrabajo({ codigo: 'MTO', plan_id: '9001-01-01', cantidad: 2, descripcion: '', equipos: [702, 701] })).toBe('["MTO","9001-01-01",2,"",[701,702]]')
  })
})
