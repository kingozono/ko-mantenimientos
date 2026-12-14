// Historial de recogidas (#324), con datos ficticios (planes 9001-xx-xx).
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { diaEnEspana, horaEnEspana } from '../lib/recogidos'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TEC = '00000000-0000-0000-0000-0000000000a1'

const trabajo = (id: number, plan: string, extra: object = {}) => ({
  id, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: plan,
  planes: { centros: { numero: '01', nombre: 'Centro ficticio', poblacion: 'Pueblo ficticio', clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio' } } },
  ...extra,
})
const ev = (id: number, trabajoId: number, ocurrido: string, datos: object, registrado = ocurrido) =>
  ({ id, tipo: 'trabajo_recoger', registro_id: String(trabajoId), datos, autor: TEC, ocurrido_en: ocurrido, registrado_en: registrado })

function tablas() {
  return {
    eventos: [
      // Recogido hoy por la mañana; hoy mismo ya está en el taller.
      ev(1, 5, '2026-12-11T08:30:00Z', { fecha: '2026-12-11', filas: 1, equipos: [{ fila: 10, equipo_id: 70, cantidad: 1 }] }),
      // Bloque sin identificar de un trabajo ya cerrado y entregado; se hizo sin cobertura y llegó más tarde.
      ev(2, 6, '2026-12-10T15:00:00Z', { fecha: '2026-12-10', filas: 1, equipos: [{ fila: 11, equipo_id: null, cantidad: 3 }] }, '2026-12-10T17:45:00Z'),
      // Evento anterior al detalle.
      ev(3, 7, '2026-12-09T09:00:00Z', { fecha: '2026-12-09', filas: 2 }),
      // 23:30 en España del 11/12 es 22:30Z: cuenta como 11/12, no 12/12. Y 00:30 del 09/12 en España es 23:30Z del 08/12.
      ev(4, 7, '2026-12-08T23:30:00Z', { fecha: '2026-12-09', filas: 1, equipos: [{ fila: 12, equipo_id: 71, cantidad: 1 }] }),
      ev(7, 8, '2026-12-08T10:00:00Z', { fecha: '2026-12-08', filas: 1, equipos: [{ fila: 13, equipo_id: null, cantidad: 3 }] }),
      // Otros eventos no son recogidas.
      { id: 5, tipo: 'trabajo_entregar', registro_id: '5', datos: {}, autor: TEC, ocurrido_en: '2026-12-11T10:00:00Z', registrado_en: '2026-12-11T10:00:00Z' },
      // Fuera de fechas.
      ev(6, 5, '2026-10-01T08:00:00Z', { fecha: '2026-10-01', filas: 1, equipos: [] }),
    ],
    trabajos: [trabajo(5, '9001-01-01'), trabajo(6, '9001-02-01', { estado: 'CERRADO', tipo: 'REPARACION' }), trabajo(7, '9001-03-01'), trabajo(8, '9001-04-01')],
    usuarios: [{ id: TEC, nombre: 'Técnico ficticio' }],
    trabajo_equipos: [{ id: 10, situacion: 'EN_TALLER', cantidad: 1, anulado: false }, { id: 11, situacion: 'ENTREGADO', cantidad: 3, anulado: false },
      { id: 12, situacion: 'RECOGIDO', cantidad: 1, anulado: false },
      // Bloque de 3 recogido el 08/12; luego se recibió 1 en el taller: la fila original se quedó con 2 (P1 sobre e5d8f78).
      { id: 13, situacion: 'RECOGIDO', cantidad: 2, anulado: false }, { id: 14, situacion: 'EN_TALLER', cantidad: 1, anulado: false }],
    equipos: [{ id: 70, modelo: 'MODELO FICTICIO', numero_serie: 'F-0001' }, { id: 71, modelo: 'MODELO FICTICIO', numero_serie: 'KO-00001' }],
  }
}

function montar(url: string, rol = 'oficina') {
  const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[url]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const filas = () => screen.getAllByRole('row').slice(1)

describe('Hora en España', () => {
  it('convierte el instante al día y la hora de Madrid', () => {
    expect(diaEnEspana('2026-12-11T23:30:00Z')).toBe('2026-12-12')
    expect(horaEnEspana('2026-12-11T08:30:00Z')).toBe('09:30')
    expect(horaEnEspana('2026-07-01T08:30:00Z')).toBe('10:30')
  })
})

describe('Equipos recogidos (#324)', () => {
  it('lista cada recogida con su hora, aunque el equipo ya esté en el taller o entregado y el trabajo cerrado', async () => {
    montar('/recogidos?desde=2026-12-10&hasta=2026-12-11')
    expect(await screen.findByRole('heading', { name: 'Equipos recogidos' })).toBeInTheDocument()
    expect(await screen.findByText(/2 recogidas · 4 equipos entre el 10\/12\/2026 y el 11\/12\/2026/)).toBeInTheDocument()
    expect(filas()).toHaveLength(2)
    const [hoy, ayer] = filas()
    expect(within(hoy).getByText('11/12/2026')).toBeInTheDocument()
    expect(within(hoy).getByText('09:30')).toBeInTheDocument()
    expect(within(hoy).getByText(/MODELO FICTICIO · nº F-0001/)).toBeInTheDocument()
    expect(within(hoy).getByText('Ahora: En taller')).toBeInTheDocument()
    expect(within(hoy).getByText('Técnico ficticio')).toBeInTheDocument()
    expect(within(hoy).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/planes/9001-01-01')
    expect(within(ayer).getByText(/3 equipos sin identificar/)).toBeInTheDocument()
    expect(within(ayer).getByText('Ahora: Entregado')).toBeInTheDocument()
    expect(within(ayer).getByText(/Reparación 6/)).toBeInTheDocument()
    expect(within(ayer).getByText('Cerrado')).toBeInTheDocument()
    expect(within(ayer).getByText('10/12/2026')).toBeInTheDocument()
    expect(within(ayer).getByText('16:00')).toBeInTheDocument()
    expect(within(ayer).getByText('Llegó al servidor: 18:45')).toBeInTheDocument()
    expect(within(hoy).queryByText(/Llegó al servidor/)).not.toBeInTheDocument()
    expect(within(screen.getByRole('table')).queryAllByRole('button')).toHaveLength(0)
  })

  it('corta por el día de España y avisa de las recogidas sin detalle', async () => {
    montar('/recogidos?desde=2026-12-09&hasta=2026-12-09')
    expect(await screen.findByText(/2 recogidas · 1 equipo entre el 09\/12\/2026 y el 09\/12\/2026/)).toBeInTheDocument()
    expect(screen.getByText(/1 recogida es anterior al detalle por equipo/)).toBeInTheDocument()
    expect(screen.getByText('2 filas · sin detalle')).toBeInTheDocument()
    expect(screen.getByText('00:30')).toBeInTheDocument()
  })

  it('un bloque dividido después (1 de 3 recibido en taller) sigue contando 3 y no se le atribuye la situación de una parte', async () => {
    montar('/recogidos?desde=2026-12-08&hasta=2026-12-08')
    expect(await screen.findByText(/1 recogida · 3 equipos/)).toBeInTheDocument()
    const [fila] = filas()
    expect(within(fila).getByText(/3 equipos sin identificar/)).toBeInTheDocument()
    expect(within(fila).getByText('Ahora: repartido (ver «Equipos»)')).toBeInTheDocument()
    expect(within(fila).queryByText('Ahora: Recogido')).toBeNull()
  })

  it('«Hoy» pone las dos fechas en hoy; la búsqueda filtra por nº de serie y por técnico', async () => {
    montar('/recogidos?desde=2026-12-08&hasta=2026-12-11')
    expect(await screen.findByText(/5 recogidas/)).toBeInTheDocument()
    await userEvent.type(screen.getByRole('searchbox'), 'ko-00001')
    expect(await screen.findByText(/1 recogida · 1 equipo .* \(de 5 sin el filtro de búsqueda\)/)).toBeInTheDocument()
    await userEvent.clear(screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), 'tecnico ficticio')
    expect(await screen.findByText(/^5 recogidas/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Hoy' }))
    expect(screen.getByLabelText(/Recogidos desde/)).toHaveValue(screen.getByLabelText(/hasta/).getAttribute('value'))
  })

  it('sin recogidas en las fechas, lo dice; con «desde» posterior a «hasta», avisa sin leer', async () => {
    montar('/recogidos?desde=2026-11-01&hasta=2026-11-30')
    expect(await screen.findByText('No hay recogidas en esas fechas que puedas ver.')).toBeInTheDocument()
  })

  it('fechas al revés: avisa', async () => {
    montar('/recogidos?desde=2026-12-11&hasta=2026-12-01')
    expect(await screen.findByRole('alert')).toHaveTextContent('La fecha «desde» no puede ser posterior a «hasta».')
  })
})

describe('Recogidos · trabajo sin plan (#403)', () => {
  const montarCon = (rol: string) => {
    const t = tablas()
    t.trabajos = [trabajo(5, '9001-01-01'), { ...trabajo(6, '9001-02-01', { estado: 'CERRADO', tipo: 'REPARACION' }), plan_id: null as unknown as string, planes: null as never }, trabajo(7, '9001-03-01'), trabajo(8, '9001-04-01')]
    const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
    render(<MemoryRouter initialEntries={['/recogidos?desde=2026-12-10&hasta=2026-12-11']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  }

  it.each(['oficina', 'tecnico'])('%s: la recogida de una reparación sin plan dice «Sin plan de mantenimiento», sin enlace a /planes/null; con plan, igual que antes', async (rol) => {
    montarCon(rol)
    const sinPlan = (await screen.findByText(/Reparación 6/)).closest('tr') as HTMLElement
    expect(within(sinPlan).getByText('Sin plan de mantenimiento')).toBeInTheDocument()
    expect(within(sinPlan).queryAllByRole('link').map((a) => a.getAttribute('href')).filter((h) => h?.startsWith('/planes/'))).toEqual([])
    expect(screen.getByRole('table')).not.toHaveTextContent(/null|undefined/)
    const conPlan = screen.getAllByRole('row').find((tr) => tr.textContent?.includes('9001-01-01'))!
    expect(conPlan).not.toHaveTextContent('Sin plan de mantenimiento')
    const enlace = within(conPlan).queryByRole('link', { name: '9001-01-01' })
    if (rol === 'oficina') expect(enlace).toHaveAttribute('href', '/planes/9001-01-01')
    else expect(enlace).toBeNull()
  })
})
