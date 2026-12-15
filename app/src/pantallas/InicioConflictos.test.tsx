// Panel de inicio · lista «Conflictos por decidir» con un conflicto sin plan (#403). Datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { leerConflictos } from '../lib/paneles'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const conSinPlan = () => {
  const t = tablasPaneles()
  // Dos conflictos del plan 9001-02-01 (los de siempre), uno de otro plan y dos sin plan.
  t.v_conflictos_abiertos = [{ id: 3, plan_id: null, trabajo_id: 95 }, ...t.v_conflictos_abiertos, { id: 4, plan_id: '9001-01-01', trabajo_id: 81 },
    { id: 5, plan_id: null, trabajo_id: 95 }, { id: 6, plan_id: null, trabajo_id: 94 }, { id: 7, plan_id: null }]
  return t
}
function montar(tablas: Record<string, unknown[]>, rol = 'oficina') {
  const f = clienteFalso({ sesionInicial: true, tablas: { ...tablas, v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS },
    perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={['/']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
}
const lista = async () => (await screen.findByRole('heading', { name: 'Conflictos por decidir' })).parentElement as HTMLElement

describe('leerConflictos', () => {
  it('con plan, lo de siempre: un elemento por plan con su recuento', async () => {
    expect(await leerConflictos(clienteFalso({ tablas: tablasPaneles() }).cliente)).toEqual([{ plan_id: '9001-02-01', trabajo_id: null, n: 2 }])
  })
  it('los conflictos sin plan se cuentan aparte, con plan vacío y al final; nunca como un plan «null»', async () => {
    expect(await leerConflictos(clienteFalso({ tablas: conSinPlan() }).cliente)).toEqual([
      { plan_id: '9001-01-01', trabajo_id: null, n: 1 }, { plan_id: '9001-02-01', trabajo_id: null, n: 2 },
      { plan_id: null, trabajo_id: 94, n: 1 }, { plan_id: null, trabajo_id: 95, n: 2 }, { plan_id: null, trabajo_id: null, n: 1 },
    ])
  })
})

describe('Inicio · Conflictos por decidir', () => {
  it.each(['oficina', 'administracion'])('%s: el conflicto sin plan dice «Sin plan de mantenimiento» y enlaza a la ficha de su trabajo, nunca a /planes/null; los de plan enlazan a su ficha', async (rol) => {
    montar(conSinPlan(), rol)
    const l = await lista()
    const filas = within(l).getAllByRole('listitem')
    expect(filas.map((li) => li.textContent)).toEqual([
      '9001-01-01 · 1 conflicto: se decide en su ficha',
      '9001-02-01 · 2 conflictos: se decide en su ficha',
      'Sin plan de mantenimiento · T-00094 · 1 conflicto',
      'Sin plan de mantenimiento · T-00095 · 2 conflictos',
      'Sin plan de mantenimiento · 1 conflicto',                                   // sin trabajo conocido: sin enlace
    ])
    expect(within(filas[4]).queryByRole('link')).toBeNull()
    expect(within(l).getAllByRole('link').map((a) => a.getAttribute('href')))
      .toEqual(['/planes/9001-01-01', '/planes/9001-02-01', '/trabajos/94', '/trabajos/95'])
    expect(l).not.toHaveTextContent(/null|undefined/)
  })

  it('con plan (lo de hoy), igual que antes', async () => {
    montar(tablasPaneles())
    const l = await lista()
    expect(within(l).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['9001-02-01 · 2 conflictos: se decide en su ficha'])
    expect(within(l).getByRole('link', { name: '9001-02-01' })).toHaveAttribute('href', '/planes/9001-02-01')
    expect(l).not.toHaveTextContent('Sin plan de mantenimiento')
  })
})
