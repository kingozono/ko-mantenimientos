// Tablero del taller (vista de Equipos). Datos ficticios 9001-xx-xx.
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'
import { columnaDe, tarjetas } from './TableroTaller'
import type { FilaEquipo } from '../lib/paneles'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
function montar(ruta: string, rol = 'oficina') {
  const f = clienteFalso({ sesionInicial: true, tablas: { ...tablasPaneles(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS },
    perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
}
const columna = (n: string) => screen.getByRole('region', { name: n })

describe('columnaDe', () => {
  it('cada situación va a su columna; el terminado en el centro y lo entregado no salen', () => {
    expect(columnaDe({ situacion: 'EN_CLIENTE', donde_se_hace: 'TALLER' })).toBe('previsto')
    expect(columnaDe({ situacion: 'RECOGIDO', donde_se_hace: 'TALLER' })).toBe('camino')
    expect(columnaDe({ situacion: 'EN_TALLER', donde_se_hace: 'TALLER' })).toBe('taller')
    expect(columnaDe({ situacion: 'PARCIAL', donde_se_hace: 'TALLER' })).toBe('taller')
    expect(columnaDe({ situacion: 'TERMINADO', donde_se_hace: 'TALLER' })).toBe('entregar')
    expect(columnaDe({ situacion: 'TERMINADO', donde_se_hace: 'CENTRO' })).toBeNull()
    expect(columnaDe({ situacion: 'ENTREGADO', donde_se_hace: 'TALLER' })).toBeNull()
  })
  it('un trabajo con equipos en dos situaciones sale en las dos columnas, sumando cantidades', () => {
    const f = (situacion: string, cantidad: number, dias: number) => ({ situacion, cantidad, dias_en_situacion: dias, trabajo_id: 7, trabajo_visible: true,
      trabajo_tipo: 'MANTENIMIENTO', donde_se_hace: 'TALLER', plan_id: '9001-01-01', cliente: 'Cliente ficticio', centro: null, poblacion: null, zona_codigo: null }) as unknown as FilaEquipo
    const t = tarjetas([f('EN_TALLER', 2, 1), f('PARCIAL', 1, 4), f('TERMINADO', 3, 0)])
    expect(t.map((x) => [x.columna, x.equipos, x.dias])).toEqual([['taller', 3, 4], ['entregar', 3, 0]])
  })
})

describe('Equipos · Tablero', () => {
  it('por defecto es la lista; «Tablero» enseña las columnas con sus trabajos', async () => {
    montar('/equipos')
    await screen.findByText('Generador ficticio B · nº FIC-903')
    expect(screen.queryByRole('group', { name: 'Tablero del taller' })).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tablero' }))
    expect(await screen.findByRole('group', { name: 'Tablero del taller' })).toBeInTheDocument()
    expect(columna('Recogido, de camino')).toHaveTextContent('9001-01-01')            // el recogido (B, reparación 82)
    expect(columna('Recogido, de camino')).toHaveTextContent('Reparación')
    expect(columna('Por entregar')).toHaveTextContent('1 equipo')                      // A terminado en el taller
    expect(within(columna('En el taller')).getAllByRole('listitem').length).toBeGreaterThan(0)
  })

  it('la vista viaja en la dirección y las cabeceras cuentan', async () => {
    montar('/equipos?vista=tablero')
    const g = await screen.findByRole('group', { name: 'Tablero del taller' })
    expect(within(g).getByRole('heading', { name: /En el cliente/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tablero' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('el filtro de zona ofrece las zonas de los trabajos en marcha', async () => {
    montar('/equipos?vista=tablero')
    await screen.findByRole('group', { name: 'Tablero del taller' })
    const zonas = within(screen.getByLabelText('Zona')).getAllByRole('option').map((o) => o.getAttribute('value')).filter(Boolean)
    expect(zonas.length).toBeGreaterThan(0)
  })
})
