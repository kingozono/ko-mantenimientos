// E-12: la pantalla de trabajos enseña también los cerrados. Encargo 2: rejilla de tipos y «Parado». Repositorio público: sin datos reales.
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { TOPE_CERRADOS } from '../lib/paneles'
import { CATALOGO_TIPOS } from '../lib/nuevoTrabajo'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function tablas() {
  const t = tablasPaneles()
  t.trabajos.push({ id: 70, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'CERRADO', donde_se_hace: 'TALLER',
    tecnico_id: null, abierto_en: '2026-10-01T09:00:00Z', cerrado_en: '2026-12-15T10:00:00Z',
    planes: { centros: { nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } } })
  // Con el dato del cierre aparece el filtro «Listos para cerrar», que es el del fallo.
  t.v_trabajos_progreso = t.v_trabajos_progreso.map((v) => ({ ...v, se_puede_cerrar: false, motivo_no_cerrable: 'Falta terminar' }))
  t.v_trabajos_progreso.push({ trabajo_id: 70, estado: 'CERRADO', alcance_vigente: 1, pendientes: 0, pendientes_entrega: 0,
    se_puede_cerrar: false, motivo_no_cerrable: 'El trabajo ya está cerrado' })
  t.v_trabajos_progreso[0] = { ...t.v_trabajos_progreso[0], se_puede_cerrar: true, motivo_no_cerrable: null }
  // Un tercer tipo activo en la base, con un trabajo cerrado suyo: el desplegable tiene que ofrecerlo.
  t.trabajos.push({ id: 71, plan_id: '9001-01-01', tipo: 'INS', estado: 'CERRADO', donde_se_hace: 'CENTRO',
    tecnico_id: null, abierto_en: '2026-10-02T09:00:00Z', cerrado_en: '2026-12-16T10:00:00Z',
    planes: { centros: { nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } } })
  t.v_trabajos_progreso.push({ trabajo_id: 71, estado: 'CERRADO', alcance_vigente: 1, pendientes: 0, pendientes_entrega: 0,
    se_puede_cerrar: false, motivo_no_cerrable: 'El trabajo ya está cerrado' })
  // El catálogo de la base, con un nombre propio para INS: la pantalla tiene que usar ese, no el que lleva la app.
  const catalogo = CATALOGO_TIPOS.map((x) => (x.codigo === 'INS' ? { ...x, nombre: 'Instalación ficticia' } : { ...x }))
  return { ...t, trabajo_tipos: catalogo, ajustes_empresa: [{ tecnico_predeterminado_id: null }] }
}

/** La pestaña «Cerrados» está elegida y su lista, leída. */
const enCerrados = async () => {
  await waitFor(() => expect(screen.getByRole('tab', { name: 'Cerrados' })).toHaveAttribute('aria-selected', 'true'))
  await screen.findByText(/\d+ trabajos cerrados/)
}

const montar = () => {
  const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true } })
  render(<MemoryRouter initialEntries={['/trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}

describe('Trabajos: abiertos y cerrados (E-12)', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals() })

  // Dictamen de #526 · P1: la función de la base rechaza asignar técnico a un trabajo que no esté
  // ABIERTO, así que ofrecerlo en los cerrados es prometer algo que no se puede guardar.
  it('en «Cerrados» no se ofrece asignar técnico, aunque el trabajo no tenga ninguno', async () => {
    montar()
    await screen.findByText(/3 trabajos abiertos/)
    // En abiertos sí se ofrece: así se ve que la diferencia es la pestaña, no que falten técnicos.
    expect((await screen.findAllByRole('button', { name: /Asignar técnico/ })).length).toBeGreaterThan(0)

    await userEvent.click(screen.getByRole('tab', { name: 'Cerrados' }))
    await enCerrados()
    expect(screen.getAllByText('Sin técnico').length).toBeGreaterThan(0)
    expect(screen.queryAllByRole('button', { name: /Asignar técnico/ })).toHaveLength(0)
  })

  // Dictamen de #526 · P1: las listas de opciones salen de la base, no del código (regla de la casa). Desde el Encargo 2,
  // el tipo se elige en la rejilla de tarjetas, que sale del catálogo: un tipo sin abiertos también está (atenuado).
  it('la rejilla ofrece los tipos del catálogo de la base, con su nombre, también los que no tienen abiertos', async () => {
    montar()
    await screen.findByText(/3 trabajos abiertos/)
    await userEvent.click(screen.getByRole('tab', { name: 'Cerrados' }))
    await enCerrados()
    const sin = await screen.findByRole('list', { name: 'Sin abiertos:' })
    await userEvent.click(within(sin).getByRole('link', { name: 'Instalación ficticia: 0 abiertos' }))
    expect(await screen.findByText('1 de 3 trabajos cerrados · Instalación ficticia')).toBeInTheDocument()
  })

  // Dictamen de #526 · P1: el texto remitía al buscador para los antiguos, pero el buscador solo
  // filtra lo leído. Ahora al buscar se lee más y, si aun así se topa, la pantalla lo dice.
  it('cuando la lista llega al tope, lo dice en vez de dar a entender que no hay más', async () => {
    const t = tablas()
    for (let i = 0; i < TOPE_CERRADOS; i++) {
      t.trabajos.push({ id: 1000 + i, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'CERRADO', donde_se_hace: 'TALLER',
        tecnico_id: null, abierto_en: '2026-01-01T09:00:00Z', cerrado_en: `2026-11-${String((i % 28) + 1).padStart(2, '0')}T10:00:00Z`,
        planes: { centros: { nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } } })
    }
    const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true } })
    render(<MemoryRouter initialEntries={['/trabajos?estado=cerrados']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    await enCerrados()
    expect(await screen.findByText(new RegExp(`Solo se han leído los ${TOPE_CERRADOS} cerrados más recientes`))).toBeInTheDocument()
  })

  it('la pestaña «Cerrados» enseña los cerrados, con su fecha de cierre y sin ofrecer cerrarlos', async () => {
    montar()
    expect(await screen.findByText(/3 trabajos abiertos/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Cerrados' }))
    await enCerrados()
    expect(await screen.findByText(/trabajos cerrados/)).toBeInTheDocument()
    const tabla = screen.getByRole('table')
    expect(within(tabla).getByRole('columnheader', { name: 'Cerrado' })).toBeInTheDocument()
    expect(within(tabla).queryByRole('columnheader', { name: 'Cerrar' })).toBeNull()
  })

  // Dictamen de #526 (P1): con «Listos para cerrar» marcado, la pestaña de cerrados salía vacía.
  // Un trabajo cerrado nunca está «listo para cerrar», así que el filtro arrastrado lo escondía todo.
  it('al pasar a «Cerrados» se suelta el filtro «Listos para cerrar» y la lista no sale vacía', async () => {
    montar()
    await screen.findByText(/3 trabajos abiertos/)
    await userEvent.click(screen.getByRole('checkbox', { name: /Listos para cerrar/ }))
    expect(await screen.findByText(/1 de 3 trabajos abiertos/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Cerrados' }))
    await enCerrados()
    expect(screen.queryByText('Todavía no hay ningún trabajo cerrado.')).toBeNull()
    expect(screen.queryByText('Ningún trabajo cumple los filtros.')).toBeNull()
    expect(screen.getByRole('table')).toBeInTheDocument()
  })

  it('al volver a «Abiertos» tampoco queda el filtro puesto de antes', async () => {
    montar()
    await screen.findByText(/3 trabajos abiertos/)
    await userEvent.click(screen.getByRole('checkbox', { name: /Listos para cerrar/ }))
    await userEvent.click(screen.getByRole('tab', { name: 'Cerrados' }))
    await enCerrados()
    await userEvent.click(screen.getByRole('tab', { name: /^Abiertos/ }))
    expect(await screen.findByText(/3 trabajos abiertos/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Listos para cerrar/ })).not.toBeChecked()
  })
})

describe('#540 · urgencia en la lista de Trabajos', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals() })
  const catalogo = [
    { codigo: 'URGENTE', nombre: 'Urgente', orden: 1, admite_caducidad: true },
    { codigo: 'ALTA', nombre: 'Alta', orden: 2, admite_caducidad: true },
    { codigo: 'NORMAL', nombre: 'Normal', orden: 3, admite_caducidad: false },
  ]
  const codigos = () => screen.getAllByRole('link', { name: /^Abrir el trabajo/ }).map((a) => a.textContent)

  it('lo urgente sale primero y marcado; una urgencia caducada cuenta como Normal', async () => {
    const t = tablas()
    const abiertos = t.trabajos.filter((x) => x.estado === 'ABIERTO')
    const [a, b, c] = abiertos.map((x) => x.id)
    t.trabajos = t.trabajos.map((x) => ({ ...x, urgencia: x.id === c ? 'URGENTE' : x.id === b ? 'ALTA' : 'NORMAL',
      urgencia_hasta: x.id === b ? '2000-01-01' : null }))
    const f = clienteFalso({ sesionInicial: true, tablas: { ...t, trabajo_urgencias: catalogo }, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    await screen.findByText(/3 trabajos abiertos/)
    await waitFor(() => expect(screen.getByText('Urgente')).toBeInTheDocument())
    const orden = codigos()
    // El urgente, el primero; los demás, en el orden de siempre.
    expect(orden[0]).toContain(String(c))
    expect(screen.getByText('Urgente').closest('tr')).toHaveClass('con-urgencia', 'urgente')
    // La «Alta» de b caducó: no se marca.
    expect(screen.queryByText(/^Alta/)).toBeNull()
    expect(orden.slice(1).map((x) => x?.replace(/\D/g, '').replace(/^0+/, ''))).toEqual([a, b].map(String))
  })

  it('P1 del revisor: si la urgencia no se puede leer, la lista sale pero avisa (no se da a entender que nada es urgente)', async () => {
    const t = tablas()
    t.trabajos = t.trabajos.map((x) => ({ ...x, urgencia: 'URGENTE', urgencia_hasta: null }))
    const f = clienteFalso({ sesionInicial: true, tablas: { ...t, trabajo_urgencias: catalogo }, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    const de = f.from as unknown as { getMockImplementation(): (t: string) => unknown; mockImplementation(fn: (t: string) => unknown): void }
    const base = de.getMockImplementation()
    de.mockImplementation((x: string) => (x === 'trabajo_urgencias' ? consultaFalsa([], 'TypeError: Failed to fetch', 0) : base(x)))
    render(<MemoryRouter initialEntries={['/trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    await screen.findByText(/3 trabajos abiertos/)
    expect(await screen.findByText(/No se ha podido comprobar la urgencia de los trabajos/)).toBeInTheDocument()
    expect(screen.queryByText('Urgente')).toBeNull()
  })

  it('sin esta parte en la base de datos, la lista sale como siempre', async () => {
    montar()
    await screen.findByText(/3 trabajos abiertos/)
    expect(screen.queryByText('Urgente')).toBeNull()
    expect(document.querySelector('.con-urgencia')).toBeNull()
  })
})

// Encargo 2 · bloque 1 (maqueta «Trabajos» del 20/12). Repositorio público: sin datos reales.
describe('Trabajos: rejilla de tipos, «Parado» y trabajos sin plan (Encargo 2)', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals() })

  const T1 = '00000000-0000-4000-8000-000000000001'
  function tablasRejilla() {
    const t = tablas()
    t.trabajos.push(
      // Incidencia sin plan, con su centro propio (trabajos.centro_id → centros → clientes).
      { id: 85, plan_id: null, tipo: 'INC', estado: 'ABIERTO', donde_se_hace: 'CENTRO', tecnico_id: T1, abierto_en: '2026-12-01T09:00:00Z',
        centro_id: 4, planes: null, centros: { nombre: 'Centro ficticio 04', clientes: { nombre: 'Cliente ficticio 9002' } } },
      // Trabajo interno, sin centro: no se le inventa cliente ni centro (AUD-10).
      { id: 86, plan_id: null, tipo: 'INT', estado: 'ABIERTO', donde_se_hace: 'TALLER', tecnico_id: T1, abierto_en: '2026-12-02T09:00:00Z',
        centro_id: null, planes: null, centros: null },
    )
    t.v_trabajos_progreso.push(
      { trabajo_id: 85, estado: 'ABIERTO', alcance_vigente: null, pendientes: 0, pendientes_entrega: 0, se_puede_cerrar: false, motivo_no_cerrable: 'x' },
      { trabajo_id: 86, estado: 'ABIERTO', alcance_vigente: null, pendientes: 0, pendientes_entrega: 0, se_puede_cerrar: false, motivo_no_cerrable: 'x' },
    )
    // El 81 se movió hace poco; el 82, el más olvidado (solo su apertura, en noviembre).
    return { ...t, trabajo_equipos: [{ id: 1, trabajo_id: 81, cantidad: 1, situacion: 'EN_TALLER', anulado: false, actualizado_en: new Date().toISOString() }] }
  }
  const montarCon = (t: Record<string, unknown[]>, ruta = '/trabajos', rol = 'oficina') => {
    const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
    render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    return f
  }

  it('una tarjeta por tipo del catálogo con sus abiertos; los que no tienen, aparte y al final; cada una abre uno de su tipo', async () => {
    montarCon(tablasRejilla())
    await screen.findByText('5 trabajos abiertos')
    const nav = screen.getByRole('navigation', { name: 'Tipos de trabajo' })
    const sin = within(nav).getByRole('list', { name: 'Sin abiertos:' })
    const con = within(nav).getAllByRole('list').find((l) => l !== sin)!
    // Con abiertos, en el orden del catálogo: Mantenimiento (2), Incidencia (1), Reparación (1), Trabajo interno (1).
    expect(within(con).getAllByRole('link', { name: /abiertos?$/ }).map((a) => a.getAttribute('aria-label')))
      .toEqual(['Mantenimiento: 2 abiertos', 'Incidencia: 1 abierto', 'Reparación: 1 abierto', 'Trabajo interno: 1 abierto'])
    // Los otros nueve, atenuados y al final, también con su botón de abrir uno.
    expect(within(sin).getAllByRole('listitem')).toHaveLength(9)
    expect(within(sin).getByRole('link', { name: 'Instalación ficticia: 0 abiertos' }).closest('li')).toHaveClass('sin-abiertos')
    expect(within(con).getByRole('link', { name: 'Nuevo trabajo de Incidencia' })).toHaveAttribute('href', '/trabajos/nuevo?tipo=INC')
    expect(within(sin).getByRole('link', { name: 'Nuevo trabajo de Instalación ficticia' })).toHaveAttribute('href', '/trabajos/nuevo?tipo=INS')
    // Iconos del componente común, no dibujados aquí.
    expect(con.querySelector('svg[data-icono-tipo="INC"]')).not.toBeNull()
  })

  it('al pulsar un tipo salen sus abiertos; «Todos los tipos», debajo, vuelve a todos', async () => {
    montarCon(tablasRejilla())
    await screen.findByText('5 trabajos abiertos')
    await userEvent.click(screen.getByRole('link', { name: 'Mantenimiento: 2 abiertos' }))
    expect(await screen.findByText('2 de 5 trabajos abiertos · Mantenimiento')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Mantenimiento: 2 abiertos' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('tab', { name: 'Abiertos · 2' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(screen.getByRole('link', { name: /Todos los tipos · 5 abiertos/ }))
    expect(await screen.findByText('5 trabajos abiertos')).toBeInTheDocument()
  })

  it('los trabajos sin plan enseñan su cliente y su centro; al interno sin centro no se le inventa ninguno', async () => {
    montarCon(tablasRejilla())
    await screen.findByText('5 trabajos abiertos')
    const fila = (c: string) => screen.getByText(c).closest('tr') as HTMLElement
    expect(fila('T-00085')).toHaveTextContent('Cliente ficticio 9002')
    expect(fila('T-00085')).toHaveTextContent('Centro ficticio 04')
    expect(fila('T-00085')).toHaveTextContent('Sin plan de mantenimiento')
    expect(fila('T-00086')).toHaveTextContent('Sin cliente ni centro')
    expect(fila('T-00086')).not.toHaveTextContent('Cliente ficticio')
    expect(fila('T-00086')).not.toHaveTextContent('Centro ficticio')
  })

  it('la lista dice cuánto lleva parado cada trabajo, en días, y pone arriba lo más olvidado', async () => {
    montarCon(tablasRejilla())
    await screen.findByText('5 trabajos abiertos')
    const tabla = screen.getByRole('table')
    expect(within(tabla).getByRole('columnheader', { name: 'Parado' })).toBeInTheDocument()
    const codigos = within(tabla).getAllByText(/^T-\d{5}$/).map((x) => x.textContent)
    // El 82 (abierto el 25/11, sin movimientos) va antes que el 81 (se movió hoy), aunque se abrió después.
    expect(codigos.indexOf('T-00082')).toBeLessThan(codigos.indexOf('T-00081'))
    expect(codigos[codigos.length - 1]).toBe('T-00081')
    expect((screen.getByText('T-00081').closest('tr') as HTMLElement)).toHaveTextContent('Hoy')
    expect((screen.getByText('T-00082').closest('tr') as HTMLElement)).toHaveTextContent(/\d+ días/)
  })

  it('si los equipos no se pueden leer, «Parado» dice que no se sabe (no se inventa con la fecha de apertura)', async () => {
    const f = montarCon(tablasRejilla())
    const de = f.cliente.from as unknown as { getMockImplementation(): (t: string) => unknown; mockImplementation(fn: (t: string) => unknown): void }
    const base = de.getMockImplementation()
    de.mockImplementation((t: string) => (t === 'trabajo_equipos' ? consultaFalsa([], 'fallo ficticio') : base(t)))
    cleanup()
    render(<MemoryRouter initialEntries={['/trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    await screen.findByText('5 trabajos abiertos')
    expect((screen.getByText('T-00082').closest('tr') as HTMLElement)).toHaveTextContent('No se sabe')
  })

  it('una lectura que falla se ve: ni lista vacía ni cifras a cero', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: tablasRejilla(), errorTabla: 'fallo ficticio de lectura',
      perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    expect(await screen.findByText(/No se han podido leer los trabajos: fallo ficticio de lectura/)).toBeInTheDocument()
    expect(screen.getByText(/No se ha podido leer el catálogo de tipos de trabajo/)).toBeInTheDocument()
    expect(screen.queryByText('No hay trabajos abiertos.')).toBeNull()
    expect(screen.queryByText(/0 trabajos abiertos/)).toBeNull()
  })

  it('«Taller» sigue siendo una pestaña de Trabajos que monta la pantalla de siempre, sin la rejilla', async () => {
    montarCon(tablasRejilla(), '/trabajos?estado=taller', 'administracion')
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Taller' })).toHaveAttribute('aria-selected', 'true'))
    expect(screen.queryByRole('table', { name: /trabajos/i })).toBeNull()
    expect(screen.queryByLabelText('Buscar')?.getAttribute('placeholder') ?? '').not.toMatch(/T-00009/)
  })
})
