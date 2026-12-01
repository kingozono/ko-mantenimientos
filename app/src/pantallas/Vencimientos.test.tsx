import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const tablas = { v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS }

function montar(opciones: Parameters<typeof clienteFalso>[0], ruta = '/vencimientos') {
  const f = clienteFalso({ sesionInicial: true, tablas, ...opciones })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const planesEnPantalla = () =>
  screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[3].textContent)

describe('Pantalla de vencimientos', () => {
  it('lista los planes ordenados por prioridad y días, leyendo la vista', async () => {
    const f = montar({})
    expect(await screen.findByText('6 planes')).toBeInTheDocument()
    expect(planesEnPantalla()).toEqual(['9001-01-02', '9001-03-01', '9001-01-01', '9001-03-02', '9001-02-02', '9001-02-01'])
    expect(f.from).toHaveBeenCalledWith('v_vencimientos')
    expect(screen.getAllByText('Reclama')).toHaveLength(1)
  })

  it('cifras del resumen: vencidos, en 7 días, P1 y reclaman (de todos los planes, no de los filtrados)', async () => {
    montar({}, '/vencimientos?estado=AL%20D%C3%8DA')
    const resumen = await screen.findByLabelText('Resumen de vencimientos')
    const cifra = (texto: string) => within(resumen).getByText(texto).nextElementSibling?.textContent
    expect(cifra('Vencidos')).toBe('2')
    expect(cifra('Vencen en 7 días')).toBe('0')
    expect(cifra('Prioridad P1')).toBe('2')
    expect(cifra('Reclaman')).toBe('1')
  })

  it('zona: desplegable agrupado por provincia; elegir la provincia filtra todas sus zonas (árbol ficticio 99)', async () => {
    const vista = [
      { ...VISTA[0], plan_id: '9001-11-01', centro_id: 11 }, { ...VISTA[0], plan_id: '9001-12-01', centro_id: 12 },
      { ...VISTA[0], plan_id: '9001-13-01', centro_id: 13 },
    ]
    const centros = [
      { id: 11, nombre: 'Centro ficticio 11', poblacion: 'Municipio A', zona_codigo: '99.01.01', clientes: { nombre: 'Cliente ficticio' } },
      { id: 12, nombre: 'Centro ficticio 12', poblacion: 'Municipio A', zona_codigo: '99.02', clientes: { nombre: 'Cliente ficticio' } },
      { id: 13, nombre: 'Centro ficticio 13', poblacion: 'Municipio A', zona_codigo: null, clientes: { nombre: 'Cliente ficticio' } },
    ]
    const zonas = [{ codigo: '99', nombre: 'Provincia ficticia' }, { codigo: '99.01', nombre: 'Sector ficticio uno' },
      { codigo: '99.02', nombre: 'Sector ficticio dos' }]
    montar({ tablas: { v_vencimientos: vista, centros, zonas } })
    await screen.findByText('3 planes')
    const zona = screen.getByLabelText('Zona')
    const grupo = within(zona).getByRole('group', { name: '99 · Provincia ficticia' })
    expect(within(grupo).getAllByRole('option').map((o) => o.textContent)).toEqual(
      ['99 · Provincia ficticia (todas sus zonas)', '99.01 · Sector ficticio uno', '99.02 · Sector ficticio dos'])
    expect(within(zona).getByRole('option', { name: 'Sin zona' })).toBeInTheDocument()
    const u = userEvent.setup()
    await u.selectOptions(zona, '99')
    expect(planesEnPantalla().sort()).toEqual(['9001-11-01', '9001-12-01'])
    await u.selectOptions(zona, '99.02')
    expect(planesEnPantalla()).toEqual(['9001-12-01'])
    await u.selectOptions(zona, 'sin')
    expect(planesEnPantalla()).toEqual(['9001-13-01'])
  })

  it('filtra por estado, prioridad y zona; los filtros van en la dirección', async () => {
    montar({})
    await screen.findByText('6 planes')
    const u = userEvent.setup()
    await u.selectOptions(screen.getByLabelText('Estado'), 'VENCIDO')
    expect(screen.getByText('2 de 6 planes')).toBeInTheDocument()
    await u.selectOptions(screen.getByLabelText('Zona'), '48.01')
    expect(planesEnPantalla()).toEqual(['9001-01-02'])
    await u.click(screen.getByRole('button', { name: 'Quitar filtros' }))
    await u.selectOptions(screen.getByLabelText('Prioridad'), 'sin')
    expect(planesEnPantalla()).toEqual(['9001-02-02', '9001-02-01'])
  })

  it('abre con los filtros de la dirección', async () => {
    montar({}, '/vencimientos?prioridad=P1')
    expect(await screen.findByText('2 de 6 planes')).toBeInTheDocument()
  })

  it('error de lectura: lo dice', async () => {
    montar({ errorTabla: 'permiso denegado' })
    expect(await screen.findByRole('alert')).toHaveTextContent('No se han podido leer los vencimientos: permiso denegado')
  })

  it('sin planes visibles: lo dice', async () => {
    montar({ tablas: {} })
    expect(await screen.findByText('No hay planes que puedas ver.')).toBeInTheDocument()
  })

  it('el técnico no ve la pantalla ni el enlace', async () => {
    montar({ perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } })
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Vencimientos' })).not.toBeInTheDocument()
  })

  describe('casillas: Mayús + clic y «Marcar todo lo visible»', () => {
    const casilla = (id: string) => screen.getByRole('checkbox', { name: `Elegir ${id}` })
    const marcados = () => screen.getAllByRole('checkbox', { name: /^Elegir / }).filter((c) => (c as HTMLInputElement).checked)
      .map((c) => c.getAttribute('aria-label')!.slice(7))

    it('Mayús + clic marca el rango entre la última pulsada y esta; y lo desmarca igual', async () => {
      montar({})
      await screen.findByText('6 planes')
      const u = userEvent.setup()
      await u.click(casilla('9001-01-02'))
      await u.keyboard('{Shift>}')
      await u.click(casilla('9001-03-02'))
      await u.keyboard('{/Shift}')
      expect(marcados()).toEqual(['9001-01-02', '9001-03-01', '9001-01-01', '9001-03-02'])
      expect(screen.getByText('4 planes elegidos')).toBeInTheDocument()
      await u.keyboard('{Shift>}')
      await u.click(casilla('9001-03-01'))                                   // desmarca de 9001-03-02 a 9001-03-01
      await u.keyboard('{/Shift}')
      expect(marcados()).toEqual(['9001-01-02'])
      await u.click(casilla('9001-02-01'))                                   // sin Mayús, solo esa
      expect(marcados()).toEqual(['9001-01-02', '9001-02-01'])
    })

    it('«Marcar todo lo visible» respeta los filtros y no toca lo oculto; a medias se ve', async () => {
      montar({}, '/vencimientos?estado=VENCIDO')
      await screen.findByText('2 de 6 planes')
      const u = userEvent.setup()
      const todo = () => screen.getByRole('checkbox', { name: 'Marcar todo lo visible' })
      await u.click(todo())
      expect(marcados()).toEqual(['9001-01-02', '9001-03-02'])
      expect(todo()).toBeChecked()
      await u.click(screen.getByRole('button', { name: 'Quitar filtros' }))
      await screen.findByText('6 planes')
      expect(marcados()).toEqual(['9001-01-02', '9001-03-02'])               // sin filtros, siguen esas dos
      expect(todo()).not.toBeChecked()
      expect(todo()).toHaveAttribute('aria-checked', 'mixed')
      expect((todo() as HTMLInputElement).indeterminate).toBe(true)
      await u.click(todo())
      expect(marcados()).toHaveLength(6)
      await u.click(todo())
      expect(marcados()).toHaveLength(0)
    })
  })
})
