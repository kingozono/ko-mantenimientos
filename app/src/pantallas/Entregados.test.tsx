// Historial de equipos entregados (#261), con datos ficticios (planes 9001-xx-xx).
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

const plan = (id: string, numero: string) => ({
  id: 1, tipo: 'MANTENIMIENTO', estado: 'CERRADO', plan_id: id,
  planes: { centros: { numero, nombre: 'Centro ficticio', poblacion: 'Pueblo ficticio', clientes: { codigo_erp: id.slice(0, 4), nombre: 'Cliente ficticio' } } },
})

function tablas() {
  return {
    trabajo_equipos: [
      // Bloque sin identificar de un trabajo cerrado: es justo lo que «Equipos» ya no enseña.
      { id: 1, trabajo_id: 5, equipo_id: null, cantidad: 3, situacion: 'ENTREGADO', anulado: false, terminado_en: '2026-11-20', entregado_en: '2026-11-25',
        trabajos: { ...plan('9001-01-01', '01'), id: 5 }, equipos: null },
      { id: 2, trabajo_id: 6, equipo_id: 70, cantidad: 1, situacion: 'ENTREGADO', anulado: false, terminado_en: '2026-12-01', entregado_en: '2026-12-03',
        trabajos: { ...plan('9001-02-01', '01'), id: 6, tipo: 'REPARACION', estado: 'ABIERTO' }, equipos: { modelo: 'MODELO FICTICIO', numero_serie: 'F-0001' } },
      // No salen: anulada, sin entregar y fuera de fechas.
      { id: 3, trabajo_id: 6, equipo_id: 71, cantidad: 1, situacion: 'ENTREGADO', anulado: true, terminado_en: '2026-12-01', entregado_en: '2026-12-03',
        trabajos: { ...plan('9001-02-01', '01'), id: 6 }, equipos: { modelo: 'MODELO FICTICIO', numero_serie: 'F-0002' } },
      { id: 4, trabajo_id: 6, equipo_id: 72, cantidad: 1, situacion: 'TERMINADO', anulado: false, terminado_en: '2026-12-01', entregado_en: null,
        trabajos: { ...plan('9001-02-01', '01'), id: 6 }, equipos: { modelo: 'MODELO FICTICIO', numero_serie: 'F-0003' } },
      { id: 5, trabajo_id: 7, equipo_id: null, cantidad: 2, situacion: 'ENTREGADO', anulado: false, terminado_en: '2026-06-01', entregado_en: '2026-06-02',
        trabajos: { ...plan('9001-03-01', '01'), id: 7 }, equipos: null },
    ],
  }
}

function montar(url: string, rol = 'oficina') {
  const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[url]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const filas = () => screen.getAllByRole('row').slice(1)

describe('Equipos entregados (#261)', () => {
  it('lista lo entregado entre dos fechas, también bloques sin identificar de trabajos cerrados, de lo más reciente a lo más antiguo', async () => {
    montar('/entregados?desde=2026-11-01&hasta=2026-12-07')
    expect(await screen.findByRole('heading', { name: 'Equipos entregados' })).toBeInTheDocument()
    expect(await screen.findByText(/4 equipos entregados entre el 01\/11\/2026 y el 07\/12\/2026/)).toBeInTheDocument()
    expect(filas()).toHaveLength(2)
    expect(within(filas()[0]).getByText('MODELO FICTICIO · nº F-0001')).toBeInTheDocument()
    expect(within(filas()[0]).getByText('03/12/2026')).toBeInTheDocument()
    expect(within(filas()[0]).getByText(/Reparación 6/)).toBeInTheDocument()
    expect(within(filas()[0]).getByText('Abierto')).toBeInTheDocument()
    expect(within(filas()[1]).getByText('3 equipos sin identificar')).toBeInTheDocument()
    expect(within(filas()[1]).getByText('Cerrado')).toBeInTheDocument()
    expect(within(filas()[1]).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/planes/9001-01-01')
    // Solo consulta: ningún botón de acción en las filas.
    expect(within(screen.getByRole('table')).queryAllByRole('button')).toHaveLength(0)
  })

  it('el rango de fechas decide lo que se lee', async () => {
    montar('/entregados?desde=2026-06-01&hasta=2026-06-30')
    expect(await screen.findByText(/2 equipos entregados/)).toBeInTheDocument()
    expect(within(filas()[0]).getByRole('link', { name: '9001-03-01' })).toBeInTheDocument()
  })

  it('buscar por plan, cliente o nº de serie', async () => {
    montar('/entregados?desde=2026-11-01&hasta=2026-12-07')
    await screen.findByText(/4 equipos entregados/)
    await userEvent.type(screen.getByRole('searchbox'), 'f-0001')
    expect(await screen.findByText(/1 equipo entregado .*de 4 sin el filtro de búsqueda/)).toBeInTheDocument()
    expect(filas()).toHaveLength(1)
    await userEvent.clear(screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), '9001-01')
    expect(await screen.findByText(/3 equipos entregados/)).toBeInTheDocument()
  })

  it('«desde» posterior a «hasta» avisa y no lee', async () => {
    const f = montar('/entregados?desde=2026-12-05&hasta=2026-12-01')
    expect(await screen.findByRole('alert')).toHaveTextContent('La fecha «desde» no puede ser posterior a «hasta».')
    expect(screen.queryByRole('table')).toBeNull()
    expect(f.cliente).toBeTruthy()
  })

  it('el técnico ve el historial sin enlace a la ficha del plan', async () => {
    montar('/entregados?desde=2026-11-01&hasta=2026-12-07', 'tecnico')
    await screen.findByText(/4 equipos entregados/)
    expect(within(filas()[1]).getByText('9001-01-01')).toBeInTheDocument()
    expect(within(filas()[1]).queryByRole('link', { name: '9001-01-01' })).toBeNull()
  })
})

describe('Equipos entregados · consulta (#261)', () => {
  it('indica la relación con equipos: trabajo_equipos tiene dos (equipo_id y retirado_equipo_id) y sin ella el servidor la rechaza por ambigua', async () => {
    const { COLUMNAS_ENTREGADOS } = await import('../lib/entregados')
    expect(COLUMNAS_ENTREGADOS).toContain('equipos!trabajo_equipos_equipo_id_fkey(modelo, numero_serie)')
  })
})

describe('Entregados · trabajo sin plan (#403)', () => {
  const montarCon = (rol: string) => {
    const t = tablas()
    // La entrega 2 pasa a ser de una reparación sin plan (sin cliente ni centro por esa vía).
    const fila = t.trabajo_equipos[1] as unknown as { trabajos: Record<string, unknown> }
    fila.trabajos = { ...fila.trabajos, plan_id: null, planes: null }
    const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
    render(<MemoryRouter initialEntries={['/entregados?desde=2026-11-01&hasta=2026-12-07']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  }

  it.each(['oficina', 'tecnico'])('%s: «Sin plan de mantenimiento», sin enlace a /planes/null y sin «null»; con plan, igual que antes', async (rol) => {
    montarCon(rol)
    const sinPlan = (await screen.findByText(/F-0001/)).closest('tr') as HTMLElement
    expect(within(sinPlan).getByText('Sin plan de mantenimiento')).toBeInTheDocument()
    expect(within(sinPlan).queryAllByRole('link').map((a) => a.getAttribute('href')).filter((h) => h?.startsWith('/planes/'))).toEqual([])
    expect(screen.getByRole('table')).not.toHaveTextContent(/null|undefined/)
    const conPlan = filas().find((tr) => tr.textContent?.includes('9001-01-01'))!
    expect(conPlan).not.toHaveTextContent('Sin plan de mantenimiento')
    const enlace = within(conPlan).queryByRole('link', { name: '9001-01-01' })
    if (rol === 'oficina') expect(enlace).toHaveAttribute('href', '/planes/9001-01-01')
    else expect(enlace).toBeNull()
  })

  it('buscar no falla con un trabajo sin plan ni lo encuentra por «null»', async () => {
    montarCon('oficina')
    await screen.findByText(/F-0001/)
    await userEvent.type(screen.getByRole('searchbox'), 'null')
    expect(screen.queryByText(/F-0001/)).toBeNull()
    expect(screen.queryByText('9001-01-01')).toBeNull()
  })
})
