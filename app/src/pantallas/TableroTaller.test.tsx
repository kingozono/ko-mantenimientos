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
function montar(ruta: string, rol = 'oficina', extra: Record<string, unknown[]> = {}) {
  const f = clienteFalso({ sesionInicial: true, tablas: { ...tablasPaneles(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS, ...extra },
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

describe('Tablero · trabajos sin plan (#403)', () => {
  const fila = (extra: Record<string, unknown>) => ({ situacion: 'EN_TALLER', cantidad: 1, dias_en_situacion: 2, trabajo_id: 7, trabajo_visible: true,
    trabajo_tipo: 'REPARACION', donde_se_hace: 'TALLER', plan_id: '9001-01-01', cliente: 'Cliente ficticio 9001', centro: 'Centro ficticio 01',
    poblacion: 'Municipio ficticio', zona_codigo: '99.01', ...extra }) as unknown as FilaEquipo

  it('tarjetas: una fila sin plan no rompe el orden; con los mismos días, los que tienen plan van antes', () => {
    const t = tarjetas([
      fila({ trabajo_id: 95, plan_id: null }), fila({ trabajo_id: 7, plan_id: '9001-02-01' }), fila({ trabajo_id: 8, plan_id: '9001-01-01' }),
      fila({ trabajo_id: 94, plan_id: null }),
    ])
    expect(t.map((x) => [x.trabajo_id, x.plan_id])).toEqual([[8, '9001-01-01'], [7, '9001-02-01'], [94, null], [95, null]])
  })

  it('tarjetas: sin plan, la fila por cantidad viene sin cliente ni centro y la tarjeta toma los del equipo identificado; nada inventado', () => {
    const t = tarjetas([
      fila({ trabajo_id: 95, plan_id: null, cliente: null, centro: null, poblacion: null, zona_codigo: null, cantidad: 2 }),
      fila({ trabajo_id: 95, plan_id: null, cliente: 'Cliente ficticio 9002', centro: 'Centro ficticio 02', zona_codigo: '99.02' }),
      fila({ trabajo_id: 96, plan_id: null, cliente: null, centro: null, poblacion: null, zona_codigo: null, cantidad: 4 }),
    ])
    expect(t.find((x) => x.trabajo_id === 95)).toMatchObject({ plan_id: null, cliente: 'Cliente ficticio 9002', centro: 'Centro ficticio 02', zona: '99.02', equipos: 3 })
    expect(t.find((x) => x.trabajo_id === 96)).toMatchObject({ plan_id: null, cliente: null, centro: null, zona: null, equipos: 4 })
  })

  it('tarjetas: con plan, igual que antes (sin regresión)', () => {
    const t = tarjetas([fila({}), fila({ situacion: 'TERMINADO', cantidad: 3, dias_en_situacion: 0 })])
    expect(t.map((x) => [x.columna, x.plan_id, x.cliente, x.equipos])).toEqual([
      ['taller', '9001-01-01', 'Cliente ficticio 9001', 1], ['entregar', '9001-01-01', 'Cliente ficticio 9001', 3]])
  })

  const sinPlan = () => {
    const t = tablasPaneles()
    const base = (t.v_equipos_situacion as Record<string, unknown>[])[0]
    // Reparación 95 sin plan: un equipo identificado (con su centro, por custodia) y una fila por cantidad sin centro.
    const extra = { trabajo_id: 95, trabajo_tipo: 'REPARACION', plan_id: null, vencimiento: null, dias_vencimiento: null, estado_plan: null, prioridad: null }
    return [...(t.v_equipos_situacion as Record<string, unknown>[]),
      { ...base, ...extra, equipo_id: 950, numero_serie: 'FIC-950', situacion: 'TERMINADO', cliente: 'Cliente ficticio 9002', centro: 'Centro ficticio 02' },
      { ...base, ...extra, equipo_id: null, fila_id: 951, modelo: null, numero_serie: null, situacion: 'EN_TALLER', cantidad: 2,
        cliente: null, cliente_codigo: null, centro: null, centro_id: null, centro_numero: null, poblacion: null, zona_codigo: null }]
  }

  it.each(['oficina', 'tecnico'] as const)('%s: el tablero se pinta con «Sin plan de mantenimiento», sin enlace a ningún plan y sin «null»', async (rol) => {
    montar('/equipos?vista=tablero', rol, { v_equipos_situacion: sinPlan() })
    const g = await screen.findByRole('group', { name: 'Tablero del taller' })
    const tarjetasSinPlan = within(g).getAllByText('Sin plan de mantenimiento · trabajo 95')
    expect(tarjetasSinPlan).toHaveLength(2)                                              // en el taller y por entregar
    expect(g).not.toHaveTextContent(/null|undefined/)
    expect(within(g).queryAllByRole('link').map((a) => a.getAttribute('href')).filter((h) => /planes\/(null|undefined)?$/.test(h ?? ''))).toEqual([])
    const tarjeta = tarjetasSinPlan[0].closest('li') as HTMLElement
    expect(within(tarjeta).queryByRole('link', { name: /9001/ })).toBeNull()
    expect(tarjeta).toHaveTextContent('Reparación')
    // Los trabajos con plan siguen igual: su código, y enlace a la ficha solo para la oficina.
    const conPlan = within(g).queryAllByRole('link', { name: '9001-01-01' })
    if (rol === 'oficina') expect(conPlan[0]).toHaveAttribute('href', '/planes/9001-01-01')
    else { expect(conPlan).toEqual([]); expect(g).toHaveTextContent('9001-01-01') }
  })

  it('oficina: el trabajo sin plan terminado también ofrece su entrega', async () => {
    montar('/equipos?vista=tablero', 'oficina', { v_equipos_situacion: sinPlan() })
    const g = await screen.findByRole('group', { name: 'Tablero del taller' })
    expect(within(g).getByRole('link', { name: 'Entregar trabajo 95' })).toHaveAttribute('href', '/trabajos/95/entrega')
  })
})
