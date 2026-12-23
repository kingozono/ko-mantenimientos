// Centros a revisar (#40) con datos ficticios: columnas, filtro por motivo, enlace a la ficha y permisos.
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { CENTROS_REVISAR } from '../pruebas/centrosRevisarFicticios'
import { filtrarPorMotivo, motivosPresentes } from '../lib/centrosRevisar'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(rol = 'oficina', ruta = '/centros-revisar', extra: Parameters<typeof clienteFalso>[0] = {}) {
  const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol, activo: true },
    tablas: { v_centros_revisar: CENTROS_REVISAR }, ...extra })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const filas = () => screen.getAllByRole('row').slice(1)

describe('Centros a revisar', () => {
  it('lee la vista y muestra cliente, centro, dirección, CP, población, estado, zona, motivos y planes', async () => {
    const f = montar()
    expect(await screen.findByText('4 centros')).toBeInTheDocument()
    expect(f.from).toHaveBeenCalledWith('v_centros_revisar')
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(
      ['Cliente y centro', 'Dirección, CP y población', 'Estado de la dirección', 'Zona', 'Motivos', 'Planes'])
    const [c1, c2, c3, c4] = filas()                 // por cliente y número de centro
    expect(c1).toHaveTextContent('Centro ficticio 01')
    expect(c1).toHaveTextContent('Calle Ficticia 1')
    expect(c1).toHaveTextContent('Cliente ficticio 9001')
    expect(c1).toHaveTextContent('99001 · Municipio ficticio')
    expect(c1).toHaveTextContent('Por confirmar')
    expect(c1).toHaveTextContent('99.01.01 Propuesta')
    expect(within(c1).getByText('Dirección por confirmar')).toHaveClass('insignia')
    expect(within(c2).getByText('Zona a revisar')).toBeInTheDocument()
    expect(c3).toHaveTextContent('Sin dirección')
    expect(within(c4).getByText('Dirección a revisar')).toBeInTheDocument()
    expect(within(c4).getByText('Sin zona', { selector: '.insignia' })).toBeInTheDocument()
    expect(c4).toHaveTextContent('Centro 04')                         // sin nombre: su número
  })

  it('cada plan enlaza a su ficha', async () => {
    montar()
    await screen.findByText('4 centros')
    const c1 = filas()[0]
    expect(within(c1).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      [['9001-01-01', '/planes/9001-01-01'], ['9001-01-02', '/planes/9001-01-02']])
  })

  it('filtra por motivo (y el filtro va en la dirección)', async () => {
    montar()
    await screen.findByText('4 centros')
    const u = userEvent.setup()
    const motivo = screen.getByLabelText('Motivo')
    expect(within(motivo).getAllByRole('option').map((o) => o.textContent)).toEqual(
      ['Todos', 'Dirección por confirmar', 'Dirección a revisar', 'Sin dirección', 'Zona a revisar', 'Sin zona'])
    await u.selectOptions(motivo, 'SIN ZONA')
    expect(screen.getByText('1 de 4 centros')).toBeInTheDocument()
    expect(filas()).toHaveLength(1)
    expect(filas()[0]).toHaveTextContent('Calle Ficticia 4')
  })

  it('abre con el filtro de la dirección', async () => {
    montar('administracion', '/centros-revisar?motivo=ZONA%20A%20REVISAR')
    expect(await screen.findByText('1 de 4 centros')).toBeInTheDocument()
    expect(filas()[0]).toHaveTextContent('Centro ficticio 02')
  })

  it('las tarjetas cuentan los centros de cada motivo y, al pulsarlas, ponen el mismo filtro que el desplegable', async () => {
    const f = montar()
    await screen.findByText('4 centros')
    const lecturas = f.from.mock.calls.length
    const u = userEvent.setup()
    const grupo = screen.getByRole('group', { name: 'Filtrar por motivo' })
    expect(within(grupo).getAllByRole('button').map((b) => b.textContent)).toEqual(
      ['Todos 4', 'Dirección por confirmar 1', 'Dirección a revisar 1', 'Sin dirección 1', 'Zona a revisar 1', 'Sin zona 1'])
    expect(within(grupo).getByRole('button', { name: 'Todos 4' })).toHaveAttribute('aria-pressed', 'true')
    const sinDireccion = within(grupo).getByRole('button', { name: 'Sin dirección 1' })
    await u.click(sinDireccion)
    expect(sinDireccion).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Motivo')).toHaveValue('SIN DIRECCION')
    expect(screen.getByText('1 de 4 centros')).toBeInTheDocument()
    expect(filas()[0]).toHaveTextContent('Centro ficticio 03')
    await u.click(sinDireccion)                                        // otra vez: se quita
    expect(screen.getByText('4 centros')).toBeInTheDocument()
    await u.selectOptions(screen.getByLabelText('Motivo'), 'SIN ZONA')   // y al revés: el desplegable marca la tarjeta
    expect(within(grupo).getByRole('button', { name: 'Sin zona 1' })).toHaveAttribute('aria-pressed', 'true')
    await u.click(within(grupo).getByRole('button', { name: 'Todos 4' }))
    expect(filas()).toHaveLength(4)
    expect(f.from.mock.calls.length).toBe(lecturas)                      // filtrar no vuelve a leer
  })

  it('un nombre larguísimo se recorta a la vista, con el texto entero en la página y al pasar el ratón', async () => {
    const cliente = 'Cliente ficticio 9001 con un nombre larguísimo '.repeat(4).trim()
    montar('oficina', '/centros-revisar', { tablas: { v_centros_revisar: [{ ...CENTROS_REVISAR[0], cliente }] } })
    expect(await screen.findByText(cliente)).toHaveAttribute('title', cliente)
  })

  it('lista vacía: lo dice y no saca tarjetas', async () => {
    montar('oficina', '/centros-revisar', { tablas: { v_centros_revisar: [] } })
    expect(await screen.findByText('No hay centros por revisar.')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Filtrar por motivo' })).toBeNull()
  })

  it('solo lectura: sin botones para cambiar datos', async () => {
    montar()
    await screen.findByText('4 centros')
    // Las tarjetas de recuento solo filtran; no hay ningún otro botón.
    const tarjetas = within(screen.getByRole('group', { name: 'Filtrar por motivo' })).getAllByRole('button')
    expect(screen.getAllByRole('button').filter((b) => !tarjetas.includes(b)).map((b) => b.textContent)).toEqual(['Cerrar sesión', 'Actualizar'])
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('error de lectura: lo dice', async () => {
    montar('oficina', '/centros-revisar', { errorTabla: 'permission denied for view v_centros_revisar' })
    expect(await screen.findByRole('alert')).toHaveTextContent('No se ha podido leer la lista')
  })

  it('el técnico no la ve (ni en el menú)', async () => {
    montar('tecnico')
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Revisar' })).toBeNull()
  })

  it('motivos presentes en su orden y filtro sin motivo = todos', () => {
    expect(motivosPresentes(CENTROS_REVISAR)).toEqual(
      ['DIRECCION POR CONFIRMAR', 'DIRECCION REVISAR', 'SIN DIRECCION', 'ZONA A REVISAR', 'SIN ZONA'])
    expect(filtrarPorMotivo(CENTROS_REVISAR, '')).toHaveLength(4)
    expect(filtrarPorMotivo(CENTROS_REVISAR, 'SIN DIRECCION').map((c) => c.numero)).toEqual(['03'])
  })
})
