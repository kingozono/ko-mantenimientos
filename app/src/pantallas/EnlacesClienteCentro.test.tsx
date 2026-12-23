// 21/12 (administración): desde la ficha del plan, la Agenda Planes (lista) y Datos › Centros, el nombre del cliente
// lleva a su ficha y el del centro a la suya, también si están de baja. Solo datos ficticios (cliente 9001).
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasDatos } from '../pruebas/datosFicticios'
import { tablasFicha } from '../pruebas/fichaFicticia'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(ruta: string, tablas: Record<string, Record<string, unknown>[]>) {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
}

/** Las fichas del cliente y del centro (DatoFicha) con el centro 1 de baja, para seguir los enlaces. */
function maestrosConCentroDeBaja() {
  const d = tablasDatos()
  Object.assign(d.centros[0], { activo: false, baja_en: '2026-11-30T10:00:00Z' })
  return d
}

describe('Enlaces al cliente y al centro (21/12)', () => {
  it('ficha del plan: el cliente y el centro (de baja) enlazan a su ficha, y se llega a ellas', async () => {
    const d = maestrosConCentroDeBaja()
    const t = tablasFicha() as unknown as Record<string, Record<string, unknown>[]>
    Object.assign(t.planes[0].centros as Record<string, unknown>, { id: 1, cliente_id: 1, activo: false })
    montar('/planes/9001-01-01', { ...t, clientes: d.clientes, centros: d.centros, eventos: [] })
    await screen.findByRole('heading', { level: 1, name: '9001-01-01' })
    const enlaceCliente = screen.getByRole('link', { name: 'Cliente ficticio 9001' })
    expect(enlaceCliente).toHaveAttribute('href', '/datos/clientes/1')
    const enlaceCentro = screen.getByRole('link', { name: 'Centro ficticio 01' })
    expect(enlaceCentro).toHaveAttribute('href', '/datos/centros/1')
    // La dirección sigue a continuación, como texto.
    expect(enlaceCentro.closest('p')).toHaveTextContent('Centro ficticio 01 · Calle Ficticia 1 · 00001 Municipio ficticio')

    await userEvent.click(enlaceCentro)
    expect(await screen.findByRole('heading', { name: '9001-01 · Centro ficticio 01' })).toBeInTheDocument()
  })

  it('ficha del plan: sin número de cliente o de centro, el nombre queda como texto (no se inventa el enlace)', async () => {
    montar('/planes/9001-01-01', tablasFicha() as unknown as Record<string, Record<string, unknown>[]>)
    await screen.findByRole('heading', { level: 1, name: '9001-01-01' })
    expect(screen.getByText('Cliente ficticio 9001')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Cliente ficticio 9001' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Centro ficticio 01' })).toBeNull()
    expect(screen.getByText('Centro ficticio 01 · Calle Ficticia 1 · 00001 Municipio ficticio')).toBeInTheDocument()
  })

  it('Agenda Planes (lista): cliente y centro, dos enlaces separados; el del plan sigue igual', async () => {
    const centros = CENTROS.map((c) => ({ ...c, cliente_id: 1, ...(c.id === 2 ? { activo: false } : {}) }))
    montar('/vencimientos', { v_vencimientos: VISTA, centros, zonas: ZONAS })
    await screen.findByText('6 planes')
    const fila = screen.getByRole('checkbox', { name: 'Elegir 9001-02-01' }).closest('tr') as HTMLElement
    const celdas = within(fila).getAllByRole('cell')
    expect(within(celdas[3]).getByRole('link', { name: '9001-02-01' })).toHaveAttribute('href', '/planes/9001-02-01')
    const enlaces = within(celdas[4]).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])
    expect(enlaces).toEqual([['Cliente ficticio', '/datos/clientes/1'], ['Centro ficticio 02', '/datos/centros/2']])
    expect(celdas[4]).toHaveTextContent('Cliente ficticio · Centro ficticio 02')
  })

  it('Agenda Planes (lista): sin cliente conocido, el centro enlaza igual y el cliente queda como texto', async () => {
    montar('/vencimientos', { v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS })
    await screen.findByText('6 planes')
    const fila = screen.getByRole('checkbox', { name: 'Elegir 9001-01-01' }).closest('tr') as HTMLElement
    const celda = within(fila).getAllByRole('cell')[4]
    expect(within(celda).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/datos/centros/1'])
    expect(celda).toHaveTextContent('Cliente ficticio · Centro ficticio 01')
  })

  it('Datos › Centros: el cliente enlaza a su ficha (también en un centro de baja) y el centro, como antes, a la suya', async () => {
    const d = maestrosConCentroDeBaja()
    montar('/datos?tabla=centros', d as unknown as Record<string, Record<string, unknown>[]>)
    const centro = await screen.findByRole('link', { name: '9001-01 · Centro ficticio 01' })
    expect(centro).toHaveAttribute('href', '/datos/centros/1')
    const fila = centro.closest('li') as HTMLElement
    expect(fila).toHaveTextContent('De baja')
    expect(within(fila).getByRole('link', { name: 'Cliente ficticio 9001' })).toHaveAttribute('href', '/datos/clientes/1')
    expect(fila).toHaveTextContent('Cliente ficticio 9001 · Municipio ficticio')
    // Las tres filas llevan su enlace al cliente.
    expect(screen.getAllByRole('link', { name: 'Cliente ficticio 9001' })).toHaveLength(3)

    await userEvent.click(within(fila).getByRole('link', { name: 'Cliente ficticio 9001' }))
    expect(await screen.findByRole('heading', { name: '9001 · Cliente ficticio 9001' })).toBeInTheDocument()
  })

  it('Datos › Centros: con el cliente de baja, el enlace funciona igual y se rotula la baja heredada', async () => {
    const d = tablasDatos()
    Object.assign(d.clientes[0], { activo: false })
    for (const c of d.centros) (c.clientes as Record<string, unknown>).activo = false
    montar('/datos?tabla=centros', d as unknown as Record<string, Record<string, unknown>[]>)
    const fila = (await screen.findByRole('link', { name: '9001-02 · Centro ficticio 02' })).closest('li') as HTMLElement
    expect(within(fila).getByRole('link', { name: 'Cliente ficticio 9001' })).toHaveAttribute('href', '/datos/clientes/1')
    expect(fila).toHaveTextContent('Cliente ficticio 9001 · Municipio ficticio')
    expect(within(fila).getByText('De baja por su cliente')).toBeInTheDocument()
    // En la lista de siempre, el mismo texto de siempre.
    await userEvent.click(screen.getByRole('button', { name: 'Lista' }))
    expect(screen.getByRole('link', { name: '9001-02 · Centro ficticio 02' }).closest('li')).toHaveTextContent('Cliente ficticio 9001 · Municipio ficticio · De baja por su cliente')
    localStorage.clear()
  })
})
