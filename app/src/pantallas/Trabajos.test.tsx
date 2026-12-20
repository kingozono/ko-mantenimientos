// E-12: la pantalla de trabajos enseña también los cerrados. Repositorio público: sin datos reales.
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { TOPE_CERRADOS } from '../lib/paneles'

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
  return { ...t, trabajo_tipos: [{ tipo_valor: 'INS', nombre: 'Instalación ficticia' }], ajustes_empresa: [{ tecnico_predeterminado_id: null }] }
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
    await screen.findByRole('heading', { name: 'Trabajos cerrados' })
    expect(screen.getAllByText('Sin técnico').length).toBeGreaterThan(0)
    expect(screen.queryAllByRole('button', { name: /Asignar técnico/ })).toHaveLength(0)
  })

  // Dictamen de #526 · P1: las listas de opciones salen de la base, no del código (regla de la casa).
  it('el filtro «Tipo» ofrece los tipos que hay, con el nombre del catálogo de la base', async () => {
    montar()
    await screen.findByText(/3 trabajos abiertos/)
    await userEvent.click(screen.getByRole('tab', { name: 'Cerrados' }))
    await screen.findByRole('heading', { name: 'Trabajos cerrados' })
    const tipo = screen.getByLabelText('Tipo')
    await waitFor(() => expect(within(tipo).getByRole('option', { name: 'Instalación ficticia' })).toBeInTheDocument())
    await userEvent.selectOptions(tipo, 'INS')
    expect(await screen.findByText('1 de 3 trabajos cerrados')).toBeInTheDocument()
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
    await screen.findByRole('heading', { name: 'Trabajos cerrados' })
    expect(await screen.findByText(new RegExp(`Solo se han leído los ${TOPE_CERRADOS} cerrados más recientes`))).toBeInTheDocument()
  })

  it('la pestaña «Cerrados» enseña los cerrados, con su fecha de cierre y sin ofrecer cerrarlos', async () => {
    montar()
    expect(await screen.findByText(/3 trabajos abiertos/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Cerrados' }))
    expect(await screen.findByRole('heading', { name: 'Trabajos cerrados' })).toBeInTheDocument()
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
    expect(await screen.findByRole('heading', { name: 'Trabajos cerrados' })).toBeInTheDocument()
    expect(screen.queryByText('Todavía no hay ningún trabajo cerrado.')).toBeNull()
    expect(screen.queryByText('Ningún trabajo cumple los filtros.')).toBeNull()
    expect(screen.getByRole('table')).toBeInTheDocument()
  })

  it('al volver a «Abiertos» tampoco queda el filtro puesto de antes', async () => {
    montar()
    await screen.findByText(/3 trabajos abiertos/)
    await userEvent.click(screen.getByRole('checkbox', { name: /Listos para cerrar/ }))
    await userEvent.click(screen.getByRole('tab', { name: 'Cerrados' }))
    await screen.findByRole('heading', { name: 'Trabajos cerrados' })
    await userEvent.click(screen.getByRole('tab', { name: 'Abiertos' }))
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

  it('sin esta parte en la base de datos, la lista sale como siempre', async () => {
    montar()
    await screen.findByText(/3 trabajos abiertos/)
    expect(screen.queryByText('Urgente')).toBeNull()
    expect(document.querySelector('.con-urgencia')).toBeNull()
  })
})
