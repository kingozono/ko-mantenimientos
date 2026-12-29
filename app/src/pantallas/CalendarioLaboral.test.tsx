// Calendario laboral y aviso al preparar una salida. Datos ficticios (años 2031 y 2032).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AvisoNoLaborable } from '../componentes/AvisoNoLaborable'
import { fechaConDia, noSeTrabaja, semanasDelMes, siguienteLaborable, type DiaNoLaborable } from '../lib/calendario'
import { clienteFalso } from '../pruebas/clienteFalso'

const T = '00000000-0000-4000-8000-0000000000a1'
const fila = (id: number, persona: string | null, desde: string, hasta = desde, nombre: string | null = null): DiaNoLaborable & { quitado_en: string | null } =>
  ({ id, persona, desde, hasta, nombre, quitado_en: null })
// 2031: el 1 de enero es miércoles.
const DIAS = [fila(1, null, '2031-01-01', undefined, 'Año Nuevo ficticio'), fila(2, null, '2031-01-06', undefined, 'Festivo ficticio'), fila(3, T, '2031-01-02', '2031-01-03')]

describe('reglas del calendario', () => {
  it('dice por qué no se trabaja y el siguiente día de trabajo de esa persona', () => {
    expect(noSeTrabaja(DIAS, T, '2030-12-31')).toBeNull()
    expect(noSeTrabaja(DIAS, T, '2031-01-01')).toEqual({ tipo: 'empresa', texto: 'Año Nuevo ficticio' })
    expect(noSeTrabaja(DIAS, T, '2031-01-02')?.tipo).toBe('persona')
    expect(noSeTrabaja(DIAS, null, '2031-01-02')).toBeNull()
    expect(noSeTrabaja(DIAS, T, '2031-01-04')).toEqual({ tipo: 'finde', texto: 'sábado' })
    expect(siguienteLaborable(DIAS, T, '2031-01-01')).toBe('2031-01-07')
    expect(siguienteLaborable(DIAS, null, '2031-01-01')).toBe('2031-01-02')
    expect(siguienteLaborable([fila(9, null, '2031-01-01', '2032-01-02', 'Cierre')], null, '2031-01-01')).toBeNull()
    expect(fechaConDia('2031-01-07')).toBe('martes 07/01/2031')
  })
  it('monta los meses de lunes a domingo', () => {
    const enero = semanasDelMes(2031, 1)
    expect(enero[0]).toEqual([null, null, '2031-01-01', '2031-01-02', '2031-01-03', '2031-01-04', '2031-01-05'])
    expect(enero.flat().filter(Boolean)).toHaveLength(31)
    expect(semanasDelMes(2032, 2).flat().filter(Boolean)).toHaveLength(29)
  })
})

describe('aviso al preparar una salida', () => {
  const poner = (fecha: string, tablas: Record<string, Record<string, unknown>[]>, alCambiar = vi.fn()) => {
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true } })
    return { alCambiar, ...render(<AvisoNoLaborable cliente={f.cliente} fecha={fecha} tecnicoId={T} tecnico="Técnico ficticio" alCambiar={alCambiar} />) }
  }
  it('avisa y ofrece el siguiente día de trabajo', async () => {
    const { alCambiar } = poner('2031-01-02', { dias_no_laborables: DIAS })
    expect(await screen.findByRole('status')).toHaveTextContent('Técnico ficticio no trabaja el jueves 02/01/2031. El siguiente día de trabajo es el martes 07/01/2031.')
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar a ese día' }))
    expect(alCambiar).toHaveBeenCalledWith('2031-01-07')
  })
  it('un día de trabajo no dice nada', async () => {
    const { container } = poner('2031-01-07', { dias_no_laborables: DIAS })
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })
})

describe('Configurar → Calendario laboral', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2031-01-02T10:00:00+01:00') }); vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  const montar = (rol: string) => {
    const llamadas: [string, Record<string, unknown>][] = []
    const f = clienteFalso({ sesionInicial: true, tablas: { dias_no_laborables: DIAS, usuarios: [{ id: T, nombre: 'Técnico ficticio', activo: true }] }, perfil: { nombre: 'Persona ficticia', rol, activo: true },
      rpc: async (fn: string, a: Record<string, unknown>) => { llamadas.push([fn, a]); return { data: 1, error: null, status: 200 } } } as Parameters<typeof clienteFalso>[0])
    render(<MemoryRouter initialEntries={['/calendario-laboral']}><App config={{ ok: true, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }} cliente={f.cliente} /></MemoryRouter>)
    return llamadas
  }
  it('administración ve a cada persona, añade un cierre con nombre y días de una persona sin motivo, y quita', async () => {
    const llamadas = montar('administracion')
    expect(await screen.findByRole('heading', { name: 'Calendario laboral 2031' })).toBeInTheDocument()
    const lista = await screen.findByRole('region', { name: 'Días guardados' })
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2)
    const form = () => screen.getByRole('form', { name: 'Añadir días' })
    await userEvent.type(within(form()).getByLabelText('Desde *'), '2031-08-01')
    await userEvent.click(within(form()).getByRole('button', { name: 'Añadir' }))
    expect(await within(form()).findByRole('alert')).toHaveTextContent('Ponle un nombre')
    await userEvent.type(within(form()).getByLabelText('Nombre *'), 'Cierre ficticio')
    await userEvent.click(within(form()).getByRole('button', { name: 'Añadir' }))
    expect(await screen.findByText('Días guardados.')).toBeInTheDocument()
    expect(llamadas.at(-1)).toEqual(['fn_calendario_anadir', { p_clave: expect.any(String), p_dias: [{ persona: null, desde: '2031-08-01', hasta: '2031-08-01', nombre: 'Cierre ficticio' }] }])
    await userEvent.selectOptions(await screen.findByLabelText('Ver'), T)
    expect(await screen.findByText('Siguiente día de trabajo: martes 07/01/2031.')).toBeInTheDocument()
    expect(within(form()).queryByLabelText('Nombre *')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /^Quitar No trabaja Técnico ficticio/ }))
    await waitFor(() => expect(llamadas.at(-1)).toEqual(['fn_calendario_quitar', { p_clave: expect.any(String), p_id: 3 }]))
  })
  it('la oficina lo ve y no lo cambia', async () => {
    montar('oficina')
    expect(await screen.findByRole('region', { name: 'Días guardados' })).toHaveTextContent('Festivo ficticio')
    expect(screen.queryByRole('form', { name: 'Añadir días' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Quitar/ })).toBeNull()
  })
})
