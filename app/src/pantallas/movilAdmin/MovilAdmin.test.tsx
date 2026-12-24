// Móvil de administración (23/12/2026): barra propia, Hoy, Rutas, Trabajos, Buscar, Más y autorizar un borrador. Oficina, técnico y PC,
// como estaban. Solo datos ficticios 9001.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../../App'
import { AlmacenMemoria } from '../../lib/cola/almacen'
import { BARRA_ADMIN, gruposMasAdmin } from '../../lib/movilAdmin'
import { MENU, RUTAS, veEnMenu, veEnlace } from '../../rutas/registro'
import { clienteFalso } from '../../pruebas/clienteFalso'
import { consultaFalsa } from '../../pruebas/consultaFalsa'
import { HOY_PANEL, tablasPanelPc } from '../../pruebas/panelPcFicticio'
import { saludo } from './HoyMovil'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
type Tablas = Record<string, Record<string, unknown>[]>

/** Móvil: cumple «(max-width: 1023.98px)» y no «(min-width: 1024px)». PC: al revés. */
const pantalla = (estrecha: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({
  matches: q === '(max-width: 1023.98px)' ? estrecha : q === '(min-width: 1024px)' ? !estrecha : false, media: q, addEventListener() {}, removeEventListener() {},
}))
function montar(ruta: string, { rol = 'administracion', tablas = {}, falla = [], sinRed = false }: { rol?: string; tablas?: Tablas; falla?: string[]; sinRed?: boolean } = {}) {
  const f = clienteFalso({ sesionInicial: true, tablas: { ...tablasPanelPc(), ...tablas }, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  const original = f.from.getMockImplementation()!
  f.from.mockImplementation((t: string) => (falla.includes(t) ? consultaFalsa([], 'permiso denegado')
    : sinRed && t !== 'usuarios' ? consultaFalsa([], 'TypeError: Failed to fetch', 0) : original(t)) as never)
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const barra = async () => within(await screen.findByRole('navigation', { name: 'Principal' })).getAllByRole('link').map((a) => a.textContent)
const usuario = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

beforeEach(() => { pantalla(true); vi.useFakeTimers({ toFake: ['Date'], now: new Date(HOY_PANEL) }) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('quién lo ve', () => {
  it('administración: Hoy · Rutas · Trabajos · Buscar · Más, con la pestaña de cada pantalla marcada', async () => {
    montar('/trabajos')
    expect(await barra()).toEqual(['Hoy', 'Rutas', 'Trabajos', 'Buscar', 'Más'])
    expect(screen.getByRole('link', { name: 'Trabajos', current: 'page' })).toHaveAttribute('href', '/trabajos')
    expect(screen.queryByLabelText('Ver la app como')).toBeNull()      // va en «Más»
    expect(document.querySelector('.marco')).toHaveClass('con-barra-admin')
    expect(document.querySelector('.marco')).not.toHaveClass('con-barra')
  })
  it('oficina: su menú y sus pantallas de siempre', async () => {
    montar('/', { rol: 'oficina' })
    expect(await screen.findByRole('heading', { name: 'Mantenimientos' })).toBeInTheDocument()
    expect((await barra()).slice(0, 3)).toEqual(['Panel', 'Mi jornada', 'Planes SAT'])
    expect(document.querySelector('.con-barra-admin')).toBeNull()
  })
  it('técnico: su barra V1.2 de siempre', async () => {
    montar('/', { rol: 'tecnico' })
    expect(await barra()).toEqual(['Trabajos', 'Ruta', 'Equipos', 'Más'])
    expect(document.querySelector('.con-barra-admin')).toBeNull()
  })
  it('PC: el menú lateral y el Panel de siempre', async () => {
    pantalla(false)
    montar('/')
    expect(await screen.findByRole('heading', { name: 'Panel' })).toBeInTheDocument()
    expect(document.querySelector('.con-barra-admin')).toBeNull()
  })
  it.each([['/buscar'], ['/menu']])('%s en el PC o con oficina lleva al inicio', async (ruta) => {
    montar(ruta, { rol: 'oficina' })
    expect(await screen.findByRole('heading', { name: 'Mantenimientos' })).toBeInTheDocument()
  })
})

describe('Más', () => {
  it('ninguna pantalla del menú se queda sin acceso (ni las del móvil ni las del PC), y ninguna sale dos veces', () => {
    const rol = { oficina: true, tecnico: false, campo: true }
    const antes = [...MENU.filter((m) => veEnlace(m.para, { ...rol, pc: false }) && veEnMenu(m, false)), ...MENU.filter((m) => veEnlace(m.para, { ...rol, pc: true }) && veEnMenu(m, true))].map((m) => m.a)
    const ahora = [...BARRA_ADMIN.map((p) => p.a), ...gruposMasAdmin().flatMap((g) => g.items.map((m) => m.a))]
    // /enviados es la misma pantalla que /anotaciones.
    for (const a of antes) expect(ahora, a).toContain(a === '/enviados' ? '/anotaciones' : a)
    expect(new Set(ahora).size).toBe(ahora.length)
    for (const a of ahora) expect(RUTAS.map((r) => `/${r.ruta}`)).toContain(a.split('?')[0])
  })
  it('por apartados, con el trabajo de técnico, «Ver como» y «Cerrar sesión»', async () => {
    montar('/menu')
    expect(await screen.findByRole('heading', { name: 'Más' })).toBeInTheDocument()
    expect(gruposMasAdmin().map((g) => g.titulo)).toEqual(['Mi día', 'Planificar', 'Seguir', 'Facturar', 'Configurar', 'Hacer trabajo de técnico'])
    expect(within(screen.getByRole('region', { name: 'Hacer trabajo de técnico' })).getByRole('link', { name: /Hacer una ruta/ })).toHaveAttribute('href', '/ruta?vista=mi-ruta')
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument()
  })
  it('«Ver como» técnico: el móvil del técnico, y se puede volver', async () => {
    montar('/menu')
    await usuario().selectOptions(await screen.findByLabelText('Ver la app como'), 'tecnico')
    await waitFor(async () => expect(await barra()).toEqual(['Trabajos', 'Ruta', 'Equipos', 'Más']))
    await usuario().click(screen.getByRole('button', { name: 'Volver a mi vista' }))
    await waitFor(async () => expect(await barra()).toEqual(['Hoy', 'Rutas', 'Trabajos', 'Buscar', 'Más']))
    // Vuelve a «Hoy», no a una pantalla del técnico.
    expect(await screen.findByRole('region', { name: 'Me toca decidir' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Solo para el técnico' })).toBeNull()
  })
})

describe('Hoy', () => {
  const borrador = { id: 1, nombre: 'Rutas ficticias', estado: 'BORRADOR', planes: 3, marcados: 3 }
  it('primero lo que toca decidir, después las rutas y lo que se escapa; cada fila lleva a su sitio', async () => {
    montar('/', { tablas: { v_planes_borradores: [borrador] } })
    const z = await screen.findByRole('region', { name: 'Me toca decidir' })
    expect(await within(z).findByRole('link', { name: /Cambio de fechas por autorizar.*3 planes/ })).toHaveAttribute('href', '/vencimientos?vista=borradores&borrador=1')
    expect(within(z).getByRole('link', { name: /Trabajos sin técnico/ })).toHaveAttribute('href', '/trabajos?situacion=sin_tecnico')
    expect(within(z).getByRole('link', { name: /Terminados sin entrega asignada/ })).toHaveAttribute('href', '/trabajos/sin-entrega')
    expect(within(z).getByRole('link', { name: /Conflictos por decidir/ })).toHaveAttribute('href', '/planes/9001-02-01')
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Me toca decidir', 'Rutas de hoy', 'Se escapa'])
    const r = screen.getByRole('region', { name: 'Rutas de hoy' })
    expect(within(r).getByRole('link', { name: 'Ruta de Técnico A ficticio: 0 de 3 paradas' })).toHaveTextContent('Siguiente Centro ficticio 01')
    expect(within(screen.getByRole('navigation', { name: 'Acciones rápidas' })).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/avisos?nuevo=1', '/llamadas', '/salidas/nueva'])
  })
  it('lo que está a cero no sale: se dice que no hay nada', async () => {
    montar('/', { tablas: { v_conflictos_abiertos: [], trabajos: [], v_trabajos_progreso: [], v_avisos: [], salidas: [], v_equipos_situacion: [], v_panel_oficina: [{}] } })
    expect(await screen.findByText('Nada espera por ti ahora mismo.')).toBeInTheDocument()
    expect(screen.getByText('Hoy no hay ninguna salida.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Se escapa' })).toBeNull())
    expect(document.querySelectorAll('.ma-cifra')).toHaveLength(0)
  })
  it('una lectura que falla se dice y no se da por cero', async () => {
    montar('/', { falla: ['trabajos'], tablas: { v_conflictos_abiertos: [], v_trabajos_progreso: [], v_avisos: [], v_panel_oficina: [{}] } })
    expect(await screen.findByRole('alert')).toHaveTextContent(/los trabajos.*permiso denegado/)
    expect(await screen.findByText('No se sabe: falta algo por leer.')).toBeInTheDocument()
    expect(screen.queryByText('Nada espera por ti ahora mismo.')).toBeNull()
  })
  it('sin conexión se dice así', async () => {
    montar('/', { sinRed: true })
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión.')
  })
  it('el saludo va con la hora de España', () => {
    expect([['2026-12-14T07:00:00Z'], ['2026-12-14T15:00:00Z'], ['2026-12-14T22:30:00Z']].map(([d]) => saludo(new Date(d)))).toEqual(['Buenos días', 'Buenas tardes', 'Buenas noches'])
  })
})

describe('Rutas', () => {
  const contacto = { id: 1, nombre: 'Centro ficticio 01', telefono: '000 000 000', direccion: 'Calle Ficticia 1', poblacion: 'Municipio A', clientes: { nombre: 'Cliente ficticio 9001' } }
  const conContacto = () => ({ paradas: tablasPanelPc().paradas.map((p) => ({ ...p, planes: { centros: contacto } })) })
  it('paradas con estado, «Llamar» (con la corrección vigente) y «Cómo llegar»', async () => {
    montar('/ruta', { tablas: { ...conContacto(), correcciones_centro: [{ centro_id: 1, campo: 'telefono', valor: '000 000 099', estado: 'VIGENTE' }] } })
    const r = await screen.findByRole('region', { name: 'Ruta de Técnico A ficticio' })
    const paradas = within(r).getAllByRole('listitem')
    expect(paradas).toHaveLength(3)
    expect(paradas[0]).toHaveAttribute('aria-current', 'step')
    expect(paradas[0]).toHaveTextContent('Cita confirmada')
    expect((await within(paradas[0]).findByRole('link', { name: 'Llamar a Centro ficticio 01' }))).toHaveAttribute('href', 'tel:000000099')
    expect(within(paradas[0]).getByRole('link', { name: 'Cómo llegar a Centro ficticio 01' }).getAttribute('href')).toContain('google.com/maps/dir')
    expect(within(paradas[0]).getByRole('link', { name: 'Centro ficticio 01: abrir el trabajo T-00081' })).toHaveAttribute('href', '/trabajos/81')
  })
  it('cambia de día y dice cuándo no hay salidas', async () => {
    montar('/ruta', { tablas: conContacto() })
    await screen.findByRole('region', { name: 'Ruta de Técnico A ficticio' })
    await usuario().click(screen.getByRole('button', { name: 'Día siguiente' }))
    expect(await screen.findByText(/Martes 15 de diciembre · 0 de 3 paradas/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Elegir día'), { target: { value: '2026-06-01' } })
    expect(await screen.findByText('Ese día no hay ninguna salida.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Preparar salida' })).toHaveAttribute('href', '/salidas/nueva')
  })
  it('hacer la ruta de un técnico sigue siendo la pantalla de siempre', async () => {
    montar('/ruta?vista=mi-ruta', { tablas: conContacto() })
    expect(await screen.findByRole('heading', { name: /Ruta del 14\/12\/2026/ })).toBeInTheDocument()
  })
  it('al hacer la ruta, cambiar de día no saca de ella ni cambia de técnico', async () => {
    montar('/ruta?vista=mi-ruta&tecnico=00000000-0000-4000-8000-0000000000a2', { tablas: conContacto() })
    const u = usuario()
    await u.click(await screen.findByRole('button', { name: /Día siguiente/ }))
    expect(await screen.findByRole('heading', { name: /Ruta del 15\/12\/2026/ })).toBeInTheDocument()
    expect(screen.getByLabelText('Técnico')).toHaveValue('00000000-0000-4000-8000-0000000000a2')
    await u.click(screen.getByRole('button', { name: 'Hoy' }))
    expect(await screen.findByRole('heading', { name: /Ruta del 14\/12\/2026/ })).toBeInTheDocument()
  })
})

describe('Trabajos', () => {
  const tarjetas = () => within(screen.getByRole('list', { name: 'Trabajos abiertos' })).getAllByRole('link', { name: /Abrir el trabajo/ }).map((a) => a.textContent)
  it('filtra por situación, solo enseña las que tienen algo y vale el enlace del PC (?sin_tecnico=1)', async () => {
    montar('/trabajos?sin_tecnico=1')
    await screen.findByRole('list', { name: 'Trabajos abiertos' })
    const grupo = screen.getByRole('group', { name: 'Situación' })
    const boton = within(grupo).getByRole('button', { name: /^Sin técnico/ })
    expect(boton).toHaveAttribute('aria-pressed', 'true')
    const n = tarjetas().length
    expect(boton).toHaveTextContent(String(n))
    for (const b of within(grupo).getAllByRole('button')) expect(b.textContent).not.toMatch(/\s0$/)
    await usuario().click(within(grupo).getByRole('button', { name: /^Todos/ }))
    expect(tarjetas().length).toBeGreaterThan(n)
  })
  it('al volver de Taller sigue estando «Actualizar», y vuelve a leer los trabajos', async () => {
    const f = montar('/trabajos')
    const u = usuario()
    await screen.findByRole('list', { name: 'Trabajos abiertos' })
    await u.click(screen.getByRole('button', { name: 'Taller' }))
    expect(await screen.findByRole('heading', { name: 'Taller' })).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Abiertos' }))
    await screen.findByRole('list', { name: 'Trabajos abiertos' })
    const veces = () => f.from.mock.calls.filter(([t]) => t === 'trabajos').length, antes = veces()
    await u.click(await screen.findByRole('button', { name: 'Actualizar' }))
    await waitFor(() => expect(veces()).toBeGreaterThan(antes))
  })
  it('sin resultados: lo dice y deja quitar los filtros', async () => {
    montar('/trabajos?buscar=zzzz')
    await usuario().click(await screen.findByRole('button', { name: 'Quitar filtros' }))
    expect(await screen.findByRole('list', { name: 'Trabajos abiertos' })).toBeInTheDocument()
  })
})

describe('Autorizar un borrador', () => {
  const cab = { id: 1, nombre: 'Rutas ficticias', estado: 'BORRADOR', creado_por: 'otra', creado_por_nombre: 'Oficina ficticia', creado_en: '2026-12-11T09:00:00Z', planes: 1, marcados: 1, movidos: 0, devueltos: 0, no_devueltos: 0 }
  const fila = { id: 1, borrador_id: 1, borrador_estado: 'BORRADOR', plan_id: '9001-02-01', cliente: 'Cliente ficticio', centro_id: 2, centro: 'Centro ficticio 02', vencimiento: '2027-05-01', margen_dias: 90,
    fecha_anterior: null, fecha_partida: '2027-05-01', fecha_propuesta: '2027-04-10', fecha_actual: null, desplazamiento: -21, origen: 'MANUAL', motivo: null, marcada: true, resultado: null,
    trabajos_abiertos: [], salidas: [], visita_confirmada: true, otros_borradores: [], cambios: [], fecha_pasada: false, no_se_devuelve: null }
  it('un solo botón, abajo; pide confirmación con los avisos y no mueve nada hasta confirmar', async () => {
    const f = montar('/vencimientos?vista=borradores&borrador=1', { tablas: { v_planes_borradores: [cab], v_planes_borradores_filas: [fila] } })
    const u = usuario(), autorizar = () => f.rpc.mock.calls.filter(([n]) => n === 'fn_planes_borrador_autorizar')
    const b = await screen.findByRole('button', { name: 'Autorizar y mover 1 plan' })
    expect(b.closest('.ma-autorizar')).not.toBeNull()
    await u.click(b)
    const d = screen.getByRole('dialog', { name: '¿Mover 1 plan de fecha?' })
    expect(d).toHaveTextContent('con la visita ya confirmada: hay que llamar al cliente')
    expect(autorizar()).toHaveLength(0)
    await u.click(within(d).getByRole('button', { name: 'Cancelar' }))
    expect(autorizar()).toHaveLength(0)
    await u.click(screen.getByRole('button', { name: 'Autorizar y mover 1 plan' }))
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Autorizar y mover 1 plan' }))
    await waitFor(() => expect(autorizar()).toHaveLength(1))
  })
})

describe('Buscar', () => {
  const cliente9001 = { codigo_erp: '9001', nombre: 'Almacén ficticio' }
  const tablas = (): Tablas => ({
    clientes: [{ id: 1, codigo_erp: '9001', nombre: 'Almacén ficticio', activo: true }],
    centros: [{ id: 5, cliente_id: 1, numero: '05', nombre: 'Centro ficticio 05', poblacion: 'Municipio E', telefono: '000 000 000', activo: true, clientes: cliente9001 }],
    planes: [{ id: '9001-05-01', centro_id: 5, activo: true }],
    trabajos: [{ id: 12, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-05-01', centro_id: 5 }, { id: 7, tipo: 'REPARACION', estado: 'CERRADO', plan_id: null, centro_id: 5, centros: { id: 5, nombre: 'Centro ficticio 05', clientes: cliente9001 } }],
    equipos: [{ id: 3, centro_id: 5, modelo: 'Modelo ficticio', numero_serie: 'FIC-00003', activo: true, centros: { nombre: 'Centro ficticio 05', clientes: cliente9001 } }, { id: 4, centro_id: 5, modelo: 'Modelo ficticio', numero_serie: 'KO-00001', activo: false }],
    correcciones_centro: [],
  })
  const veces = (f: ReturnType<typeof clienteFalso>, t: string) => f.from.mock.calls.filter(([x]) => x === t).length
  it('sin acentos, agrupado, cada resultado a su ficha y con «Llamar»; las tablas se leen una sola vez', async () => {
    const f = montar('/buscar', { tablas: tablas() })
    const u = usuario()
    await u.type(await screen.findByRole('searchbox', { name: 'Buscar' }), 'almacen')
    const de = async (g: string) => within(await screen.findByRole('region', { name: g }))
    expect((await de('Clientes')).getByRole('link', { name: /^Almacén ficticio/ })).toHaveAttribute('href', '/datos/clientes/1')
    expect((await de('Centros')).getByRole('link', { name: /Centro ficticio 05.*Municipio E/ })).toHaveAttribute('href', '/datos/centros/5')
    expect((await de('Planes')).getByRole('link', { name: /9001-05-01.*Almacén/ })).toHaveAttribute('href', '/planes/9001-05-01')
    expect((await de('Trabajos')).getByRole('link', { name: /T-00012 · Mantenimiento/ })).toHaveAttribute('href', '/trabajos/12')
    expect((await de('Centros')).getByRole('link', { name: 'Llamar: Centro ficticio 05' })).toHaveAttribute('href', 'tel:000000000')
    expect([veces(f, 'clientes'), veces(f, 'centros'), veces(f, 'planes')]).toEqual([1, 1, 1])
    await waitFor(() => expect(veces(f, 'equipos')).toBe(1))      // siete letras, una sola pregunta
  })
  it('un T-nnnnn cerrado, un número de serie y una pegatina', async () => {
    montar('/buscar?q=t-7', { tablas: tablas() })
    expect(await screen.findByRole('link', { name: /T-00007 · Reparación.*Cerrado/ })).toHaveAttribute('href', '/trabajos/7')
    const caja = screen.getByRole('searchbox', { name: 'Buscar' })
    fireEvent.change(caja, { target: { value: 'fic-00003' } })
    expect(await screen.findByRole('link', { name: /Modelo ficticio.*nº FIC-00003/ })).toHaveAttribute('href', '/equipos/3')
    fireEvent.change(caja, { target: { value: 'ko 1' } })
    expect(await screen.findByRole('link', { name: /pegatina 00001.*De baja/ })).toHaveAttribute('href', '/equipos/4')
  })
  it('sin nada escrito, explica; sin resultados, lo dice; si falla, no dice que no hay nada', async () => {
    montar('/buscar', { tablas: tablas(), falla: ['equipos'] })
    expect(await screen.findByText(/Escribe parte del nombre/)).toBeVisible()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar' }), { target: { value: 'zzzz' } })
    expect(await screen.findByRole('alert')).toHaveTextContent('No se han podido buscar los equipos')
    expect(screen.queryByText('Nada coincide con «zzzz».')).toBeNull()
  })
  it('sin resultados', async () => {
    montar('/buscar?q=zzzz', { tablas: tablas() })
    expect(await screen.findByText('Nada coincide con «zzzz».')).toBeInTheDocument()
  })
})
