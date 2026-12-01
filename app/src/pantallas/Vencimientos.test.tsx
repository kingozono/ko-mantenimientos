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
  screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[2].textContent)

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
})
