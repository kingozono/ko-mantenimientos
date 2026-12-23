// Datos → Clientes, Centros y Planes en árbol (23/12/2026), con datos ficticios (solo 9001).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { tablasDatos } from '../pruebas/datosFicticios'
import { arbolDatos, buscarEnArbol, contar, type Lecturas, type NodoDatos } from '../lib/arbolDatos'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
type T = Record<string, Record<string, unknown>[]>

/** Centro 01: plan con el 501 y el 502 (de baja); sin plan, el 503; de baja y sin plan, el 504. El 505 (centro 02) tiene plan del 01. */
function tablas(): T {
  const d = tablasDatos() as unknown as T
  const e = d.equipos[0]
  const eq = (id: number, serie: string, mas = {}) => ({ ...e, id, numero_serie: serie, ...mas })
  d.equipos = [e, eq(502, 'FIC-0002', { activo: false }), eq(503, 'FIC-0003'), eq(504, 'FIC-0004', { activo: false }), eq(505, 'FIC-0005', { centro_id: 2 })]
  d.planes[0] = { ...d.planes[0], nivel_detalle: 'IDENTIFICADOS', cantidad_prevista: null, modalidad_sat: 'RUTA_TALLER' }
  d.plan_equipos = [501, 502, 505].map((n) => ({ id: n, plan_id: '9001-01-01', equipo_id: n, baja_en: null }))
  d.plan_equipos.push({ id: 9, plan_id: '9001-01-01', equipo_id: 503, baja_en: '2026-12-01' })
  d.v_vencimientos = [{ plan_id: '9001-01-01', estado: 'PRÓXIMO', vencimiento: '2027-01-10', dias: 18, periodicidad_aplicada: 6 }]
  return d
}
function montar(ruta: string, t = tablas(), falla: string[] = [], rol = 'administracion') {
  const f = clienteFalso({ sesionInicial: true, tablas: t, maxFilas: 1000, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  const original = f.from.getMockImplementation()!
  f.from.mockImplementation((x: string) => (falla.includes(x) ? consultaFalsa([], 'fallo ficticio') : original(x)))
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return { f, falla }
}
const abrir = (n: RegExp) => userEvent.click(screen.getByRole('button', { name: n }))
const item = (n: string | RegExp) => screen.getByRole('listitem', { name: n })
const lecturas = (t: T): Lecturas => ({ clientes: t.clientes, centros: t.centros, planes: t.planes, equipos: t.equipos,
  asignaciones: t.plan_equipos.filter((x) => !x.baja_en), vencimientos: t.v_vencimientos, zonas: t.zonas })
const todos = (l: NodoDatos[]): NodoDatos[] => l.flatMap((n) => [n, ...todos(n.hijos)])
afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

describe('Datos en árbol', () => {
  it('Clientes: cliente → centros → planes → equipos, con el recuento, las bajas aparte y cada nombre a su ficha', async () => {
    montar('/datos?tabla=clientes')
    const cli = await screen.findByRole('listitem', { name: 'Cliente 9001 · Cliente ficticio 9001' })
    expect(await within(cli).findByText('3 centros · 1 plan · 3 equipos (+2 de baja)')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '9001-01 · Centro ficticio 01' })).toBeNull()
    await abrir(/^Abrir 9001 · Cliente/)
    expect(screen.getByRole('link', { name: '9001-01 · Centro ficticio 01' })).toHaveAttribute('href', '/datos/centros/1')
    await abrir(/^Abrir 9001-01 · /)
    expect(screen.getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/datos/planes/9001-01-01')
    const plan = item('Plan 9001-01-01')
    for (const t of ['SAT Ruta Taller', 'PRÓXIMO', '2 equipos en el plan · 1 equipo de baja · Cada 6 meses · Vence 10/01/2027 (en 18 días)']) expect(within(plan).getByText(t)).toBeInTheDocument()
    await abrir(/^Abrir plan 9001-01-01/)
    expect(within(plan).getByRole('link', { name: 'Generador ficticio A · nº FIC-0001' })).toHaveAttribute('href', '/equipos/501')
    expect(within(item(/FIC-0002/)).getByText('De baja')).toBeInTheDocument()
    expect(item(/FIC-0005/)).toHaveTextContent('Está en otro centro: 9001-02 · Centro ficticio 02')
    await abrir(/^Abrir Sin plan/)
    expect(within(item('Sin plan')).getAllByRole('link').map((a) => a.textContent)).toEqual(['Generador ficticio A · nº FIC-0003'])
    await abrir(/^Abrir Equipos de baja/)
    expect(within(item('Equipos de baja')).getByRole('link', { name: /FIC-0004/ })).toBeInTheDocument()
    await abrir(/^Abrir 9001-02 · /)
    expect(within(item('Centro 9001-02 · Centro ficticio 02')).getByText('Con plan de otro centro')).toBeInTheDocument()
  })

  it('Centros y Planes: cliente, centro, localidad, zona y equipos en la línea', async () => {
    montar('/datos?tabla=centros')
    const c = await screen.findByRole('listitem', { name: 'Centro 9001-01 · Centro ficticio 01' })
    expect(within(c).getByRole('link', { name: 'Cliente ficticio 9001' })).toHaveAttribute('href', '/datos/clientes/1')
    await userEvent.click(screen.getByRole('link', { name: 'Planes' }))
    const p = await screen.findByRole('listitem', { name: 'Plan 9001-01-01' })
    expect(await within(p).findByRole('link', { name: 'Cliente ficticio 9001' })).toHaveAttribute('href', '/datos/clientes/1')
    expect(within(p).getByRole('link', { name: 'Centro ficticio 01' })).toHaveAttribute('href', '/datos/centros/1')
    expect(p).toHaveTextContent('Municipio ficticio · Zona 99.01 Sector ficticio')
    expect(p).toHaveTextContent('2 equipos en el plan')
  })

  it('«Abrir todo», «Cerrar todo» y el teclado, sin perder el foco', async () => {
    montar('/datos?tabla=clientes')
    await screen.findByText(/3 equipos/, { selector: '.nodo-datos' })
    await abrir(/^Abrir todo$/)
    expect(screen.getByRole('link', { name: /FIC-0003/ })).toBeInTheDocument()
    await abrir(/^Cerrar todo$/)
    expect(screen.queryByRole('link', { name: /FIC-0003/ })).toBeNull()
    screen.getByRole('button', { name: /^Abrir 9001 · / }).focus()
    await userEvent.keyboard('{Enter}')
    const b = screen.getByRole('button', { name: /^Cerrar 9001 · / })
    expect(b).toHaveFocus()
    expect(b).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById(b.getAttribute('aria-controls')!)).toBeInTheDocument()
    await userEvent.keyboard(' ')
    expect(screen.getByRole('button', { name: /^Abrir 9001 · / })).toHaveAttribute('aria-expanded', 'false')
  })

  it('buscar un nº de serie abre su rama y lo resalta; por localidad también; el código del cliente no abre todo', async () => {
    montar('/datos?tabla=clientes&q=FIC-0002')
    const e = await screen.findByRole('listitem', { name: /FIC-0002/ })
    expect(within(e).getByText('FIC-0002', { selector: 'mark' })).toBeInTheDocument()
    expect(e).toHaveClass('coincide')
    expect(screen.getByText('1 resultado en 1 cliente.')).toBeInTheDocument()
    const q = screen.getByLabelText('Buscar')
    await userEvent.clear(q)
    await userEvent.type(q, 'MUNICIPIO')
    expect(await screen.findByText('3 resultados en 1 cliente.')).toBeInTheDocument()
    await userEvent.clear(q)
    await userEvent.type(q, '9001')
    expect(await screen.findByRole('button', { name: /^Abrir 9001 · / })).toBeInTheDocument()
    await abrir(/^Abrir 9001 · /)                                         // y al abrir lo que coincide se ve todo lo suyo
    expect(screen.getByRole('link', { name: '9001-03 · Centro ficticio 03' })).toBeInTheDocument()
    await userEvent.clear(q)
    await userEvent.type(q, 'nada')
    expect(await screen.findByText('Nada coincide.')).toBeInTheDocument()
  })

  it('un nivel que no se puede leer se dice (nunca vacío) y «Reintentar» lee solo ese', async () => {
    const { f, falla } = montar('/datos?tabla=clientes&q=FIC-0001', tablas(), ['equipos'])
    expect(await screen.findByRole('alert')).toHaveTextContent('No se han podido leer los equipos.')
    expect(await screen.findByText('Nada coincide en lo que se ha podido leer.', { exact: false })).toHaveTextContent('No se ha podido buscar en: los equipos.')
    await userEvent.clear(screen.getByLabelText('Buscar'))
    await abrir(/^Abrir todo$/)
    expect(within(item('Plan 9001-01-01')).getByText('No se han podido leer los equipos.')).toBeInTheDocument()
    expect(screen.queryByText(/sin equipos/)).toBeNull()
    falla.length = 0
    f.from.mockClear()
    await abrir(/^Reintentar$/)
    expect(await screen.findByRole('link', { name: /FIC-0001/ })).toBeInTheDocument()
    expect(f.from.mock.calls.map(([t]) => t)).toEqual(['equipos'])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('sin saber de qué plan es cada equipo, no se dice «Sin plan»', () => {
    const n = todos(arbolDatos('centros', { ...lecturas(tablas()), asignaciones: { error: 'fallo ficticio' } }))
    expect(n.some((x) => x.titulo === 'Sin plan')).toBe(false)
    expect(n.find((x) => x.titulo === 'Equipos del centro')?.datos[0].texto).toBe('2 equipos (+2 de baja) · no se ha podido leer de qué plan es cada uno')
    expect(n.find((x) => x.tipo === 'plan')?.hijos[0]).toMatchObject({ tipo: 'aviso', error: true })
  })

  it('el conmutador «Lista» enseña la lista de siempre y se recuerda; sin almacenamiento no falla', async () => {
    montar('/datos?tabla=planes')
    await userEvent.click(await screen.findByRole('button', { name: 'Lista' }))
    expect(screen.getByText('1 registro.')).toBeInTheDocument()
    cleanup()
    montar('/datos?tabla=centros')
    expect(await screen.findByText('3 registros.')).toBeInTheDocument()
    cleanup()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('lleno') })
    montar('/datos?tabla=centros')
    await userEvent.click(await screen.findByRole('button', { name: 'Árbol' }))
    expect(await screen.findByRole('button', { name: /^Abrir 9001-01 / })).toBeInTheDocument()
  })

  it('oficina ve el árbol sin «Nuevo cliente»', async () => {
    montar('/datos?tabla=clientes', tablas(), [], 'oficina')
    expect(await screen.findByRole('button', { name: /^Abrir 9001 · / })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Nuevo/ })).toBeNull()
  })

  it('con mucho volumen: lee por páginas (no por fila), pinta de 100 en 100 y busca en todo', async () => {
    const t = tablas()
    for (let i = 2; i <= 300; i++) t.clientes.push({ ...t.clientes[0], id: i, nombre: `Cliente ficticio ${i}` })
    for (let i = 1000; i < 2500; i++) t.equipos.push({ ...t.equipos[0], id: i, centro_id: 3, numero_serie: `FIC-${i}` })
    const { f } = montar('/datos?tabla=clientes', t)
    expect(await screen.findByText(/^300 clientes\./)).toHaveTextContent('Se ven de 100 en 100')
    await screen.findByText(/1503 equipos/, { selector: '.nodo-datos' })
    const veces = f.from.mock.calls.map(([x]) => x)
    expect(veces.filter((x) => x === 'equipos')).toHaveLength(2)
    expect(veces.filter((x) => ['clientes', 'centros', 'planes', 'plan_equipos', 'v_vencimientos', 'zonas'].includes(x))).toHaveLength(6)
    expect(screen.queryByRole('link', { name: /Cliente ficticio 101$/ })).toBeNull()
    await abrir(/^Mostrar 100 más$/)
    expect(screen.getByRole('link', { name: /Cliente ficticio 101$/ })).toHaveFocus()
    await userEvent.type(screen.getByLabelText('Buscar'), 'FIC-2499')
    expect(await screen.findByRole('link', { name: /FIC-2499/ })).toBeInTheDocument()
  }, 30_000)
})

describe('Árbol de datos: montaje y búsqueda', () => {
  it('contar: singular, plural y bajas aparte', () => {
    expect([contar(1, 0, 'plan', 'planes'), contar(2, 1, 'plan', 'planes'), contar(0, 0, 'plan', 'planes'), contar(0, 2, 'plan', 'planes')])
      .toEqual(['1 plan', '2 planes (+1 de baja)', 'sin planes', '0 planes (+2 de baja)'])
  })
  it('la baja heredada del centro no cuenta como plan activo', () => {
    const t = tablas()
    t.planes[0].centros = { nombre: 'Centro ficticio 01', activo: false, clientes: { nombre: 'Cliente ficticio 9001' } }
    const [cli] = arbolDatos('clientes', lecturas(t))
    expect(cli.datos.map((d) => d.texto)).toContain('0 planes (+1 de baja)')
  })
  it('buscar un plan por su código abre cliente y centro; un equipo en dos planes cuenta una vez', () => {
    const t = tablas()
    t.planes.push({ ...t.planes[0], id: '9001-01-02' })
    t.plan_equipos.push({ id: 20, plan_id: '9001-01-02', equipo_id: 501, baja_en: null })
    const a = arbolDatos('clientes', lecturas(t))
    expect([...buscarEnArbol(a, '9001-01-02').coinciden]).toEqual(['/k1/c1/p9001-01-02'])
    expect([...buscarEnArbol(a, '9001-01-02').abiertas].sort()).toEqual(['/k1', '/k1/c1'])
    expect(buscarEnArbol(a, 'fic-0001')).toMatchObject({ registros: 1 })
    expect(buscarEnArbol(a, 'fic-0001').coinciden.size).toBe(2)
  })
})
