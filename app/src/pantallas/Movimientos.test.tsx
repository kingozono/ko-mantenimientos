// Movimientos: Recogidos, Recibidos y Entregados en una sola entrada del menú, con pestañas. Datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { filtrarRecibidos, leerRecibidos } from '../lib/recibidos'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TEC = '00000000-0000-0000-0000-0000000000a1'
const trabajo = (id: number, plan: string | null, extra: object = {}) => ({
  id, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: plan,
  planes: plan ? { centros: { numero: '01', nombre: 'Centro ficticio', poblacion: 'Pueblo ficticio', clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio' } } } : null,
  ...extra,
})
const rec = (id: number, fila: number, trabajoId: number, ocurrido: string, origen: string, extra: object = {}) =>
  ({ id, tipo: 'trabajo_recibir', registro_id: String(fila), autor: TEC, ocurrido_en: ocurrido, registrado_en: ocurrido,
    datos: { trabajo_id: trabajoId, fila_origen: fila, cantidad: 1, situacion_anterior: 'RECOGIDO', origen_entrada: origen, notas: null, ...extra } })

function tablas() {
  return {
    eventos: [
      rec(1, 10, 5, '2026-12-11T09:00:00Z', 'MENSAJERIA_CLIENTE'),
      rec(2, 11, 6, '2026-12-10T16:00:00Z', 'CLIENTE_EN_PERSONA', { cantidad: 3 }),
      rec(3, 12, 7, '2026-12-09T10:00:00Z', 'OTRO', { notas: 'Lo dejó un vecino (ficticio)' }),
      // Otros tipos no son recepciones; y una fuera de fechas.
      { id: 4, tipo: 'trabajo_recoger', registro_id: '5', datos: {}, autor: TEC, ocurrido_en: '2026-12-11T08:00:00Z', registrado_en: '2026-12-11T08:00:00Z' },
      rec(5, 13, 5, '2026-10-01T09:00:00Z', 'RECOGIDA_AGENCIA'),
    ],
    trabajos: [trabajo(5, '9001-01-01'), trabajo(6, null, { tipo: 'REPARACION' }), trabajo(7, '9001-03-01', { estado: 'CERRADO' })],
    trabajo_equipos: [{ id: 10, equipo_id: 70 }, { id: 11, equipo_id: null }, { id: 12, equipo_id: 71 }],
    equipos: [{ id: 70, modelo: 'MODELO FICTICIO', numero_serie: 'F-0001' }, { id: 71, modelo: 'MODELO FICTICIO', numero_serie: 'KO-00001' }],
    usuarios: [{ id: TEC, nombre: 'Técnico ficticio' }],
    trabajo_equipos_entregados: [],
  }
}

function Ruta() { const l = useLocation(); return <output aria-label="ruta">{l.pathname}{l.search}</output> }
function montar(url: string, rol = 'oficina') {
  const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[url]}><App config={configOk} cliente={f.cliente} /><Ruta /></MemoryRouter>)
  return f
}
const RANGO = '?desde=2026-12-01&hasta=2026-12-11'

describe('leerRecibidos / filtrarRecibidos', () => {
  it('lee las recepciones del rango, con equipo, cómo llegó, trabajo y quién; ignora otros tipos y fuera de fechas', async () => {
    const r = await leerRecibidos(clienteFalso({ tablas: tablas() }).cliente, '2026-12-01', '2026-12-11')
    expect(r.map((x) => [x.id, x.trabajo_id, x.origen, x.cantidad, x.equipo?.numero_serie ?? null, x.trabajo?.plan_id ?? null, x.autor_nombre])).toEqual([
      [1, 5, 'MENSAJERIA_CLIENTE', 1, 'F-0001', '9001-01-01', 'Técnico ficticio'],
      [2, 6, 'CLIENTE_EN_PERSONA', 3, null, null, 'Técnico ficticio'],
      [3, 7, 'OTRO', 1, 'KO-00001', '9001-03-01', 'Técnico ficticio'],
    ])
    expect(filtrarRecibidos(r, '', 'MENSAJERIA_CLIENTE').map((x) => x.id)).toEqual([1])
    expect(filtrarRecibidos(r, 'vecino', '').map((x) => x.id)).toEqual([3])
    expect(filtrarRecibidos(r, 'null', '')).toEqual([])
  })
})

describe('Movimientos', () => {
  it('la entrada del menú lleva a «Recogidos», con las tres pestañas', async () => {
    montar('/movimientos')
    const pestanas = await screen.findByRole('navigation', { name: 'Movimientos' })
    expect(within(pestanas).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Recogidos', '/movimientos/recogidos'], ['Recibidos', '/movimientos/recibidos'], ['Entregados', '/movimientos/entregados']])
    expect(screen.getByLabelText('ruta')).toHaveTextContent('/movimientos/recogidos')
    expect(await screen.findByRole('heading', { level: 1, name: 'Equipos recogidos' })).toBeInTheDocument()
  })

  it.each([['/recogidos', '/movimientos/recogidos'], ['/entregados', '/movimientos/entregados']])('la dirección antigua %s lleva a su pestaña, con los filtros', async (vieja, nueva) => {
    montar(`${vieja}${RANGO}`)
    await screen.findByRole('navigation', { name: 'Movimientos' })
    expect(screen.getByLabelText('ruta')).toHaveTextContent(`${nueva}${RANGO}`)
  })

  it('Recibidos: tabla con cómo llegó, sin plan dicho con texto, filtro por cómo llegó y cambio de pestaña conservando las fechas', async () => {
    montar(`/movimientos/recibidos${RANGO}`)
    expect(await screen.findByRole('heading', { level: 1, name: 'Equipos recibidos en el taller' })).toBeInTheDocument()
    expect(await screen.findByText('3 recepciones · 5 equipos entre el 01/12/2026 y el 11/12/2026')).toBeInTheDocument()
    const fila = (n: number) => screen.getByRole('row', { name: `Recepción ${n}` })
    expect(fila(1)).toHaveTextContent('Mensajería del cliente')
    expect(fila(1)).toHaveTextContent('MODELO FICTICIO · nº F-0001')
    expect(fila(2)).toHaveTextContent('Sin plan de mantenimiento')
    expect(fila(2)).toHaveTextContent('3 equipos sin identificar')
    expect(fila(3)).toHaveTextContent('Lo dejó un vecino (ficticio)')
    expect(within(fila(1)).getByRole('link', { name: 'Mantenimiento 5' })).toHaveAttribute('href', '/trabajos/5')
    expect(screen.getByRole('table')).not.toHaveTextContent(/null|undefined/)
    await userEvent.selectOptions(screen.getByLabelText('Cómo llegó'), 'MENSAJERIA_CLIENTE')
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(1)
    await userEvent.click(screen.getByRole('link', { name: 'Entregados' }))
    expect(screen.getByLabelText('ruta')).toHaveTextContent('/movimientos/entregados')
  })

  it('el técnico ve los movimientos sin enlaces a fichas de oficina', async () => {
    montar(`/movimientos/recibidos${RANGO}`, 'tecnico')
    await screen.findByText('3 recepciones · 5 equipos entre el 01/12/2026 y el 11/12/2026')
    expect(screen.queryByRole('link', { name: /Mantenimiento 5|9001-01-01/ })).toBeNull()
  })
})
