// 22/12 (administración): en la ficha del centro, cada plan lleva Tipo de SAT, vencimiento (de v_vencimientos),
// equipos, periodicidad, dónde se hace, situación, trabajo abierto y último mantenimiento. Solo datos ficticios (9001).
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasDatos } from '../pruebas/datosFicticios'
import { textoDias, textoEquiposPlan } from '../lib/planesCentro'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(tablas: Record<string, Record<string, unknown>[]>, opciones: { sinTablas?: string[] } = {}) {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true } })
  if (opciones.sinTablas) {
    const from = f.cliente.from.bind(f.cliente)
    ;(f.cliente as unknown as { from: (t: string) => unknown }).from = (t: string) => {
      if (!opciones.sinTablas!.includes(t)) return from(t)
      const roto = { then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'sin permiso' } }).then(ok) }
      const q: Record<string, unknown> = { ...roto }
      for (const m of ['select', 'in', 'is', 'eq', 'order']) q[m] = () => q
      return q
    }
  }
  render(<MemoryRouter initialEntries={['/datos/centros/1']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
}

function tablas() {
  const d = tablasDatos() as unknown as Record<string, Record<string, unknown>[]>
  const base = d.planes[0]
  d.planes = [
    // Por cantidad: 3 previstas; SAT Ruta Taller; vencido P1; trabajo abierto.
    { ...base, id: '9001-01-01', modalidad_sat: 'RUTA_TALLER', nivel_detalle: 'CANTIDAD', cantidad_prevista: 3, periodicidad_meses: 12, donde_se_hace: 'TALLER' },
    // Identificados: 2 vigentes (uno de baja no cuenta); sin Tipo de SAT; A RECUPERAR; en el centro.
    { ...base, id: '9001-01-02', modalidad_sat: null, nivel_detalle: 'IDENTIFICADOS', cantidad_prevista: null, periodicidad_meses: 6,
      donde_se_hace: 'CENTRO', situacion: 'A RECUPERAR' },
  ]
  return {
    ...d,
    v_vencimientos: [
      { plan_id: '9001-01-01', estado: 'VENCIDO', prioridad: 'P1', vencimiento: '2026-11-30', dias: -22, ultimo_servicio_vigente: '2025-11-30', periodicidad_aplicada: 12 },
      // La periodicidad confirmada en el último servicio (4) gana a la del plan (6).
      { plan_id: '9001-01-02', estado: 'AL DÍA', prioridad: 'P3', vencimiento: '2027-03-01', dias: 69, ultimo_servicio_vigente: '2026-11-01', periodicidad_aplicada: 4 },
    ],
    plan_equipos: [
      { id: 1, plan_id: '9001-01-02', equipo_id: 501, alta_en: '2026-01-01', baja_en: null },
      { id: 2, plan_id: '9001-01-02', equipo_id: 502, alta_en: '2026-01-01', baja_en: null },
      { id: 3, plan_id: '9001-01-02', equipo_id: 503, alta_en: '2026-01-01', baja_en: '2026-06-01' },
    ],
    trabajos: [
      { id: 9001, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO' },
      { id: 9002, plan_id: '9001-01-02', tipo: 'MANTENIMIENTO', estado: 'CERRADO' },
    ],
  }
}

const filaDe = (id: string) => screen.getByRole('link', { name: id }).closest('li') as HTMLElement

describe('Ficha del centro: planes con detalle (22/12)', () => {
  it('cada plan: número en negrita (enlace), Tipo de SAT, vencimiento con estado y prioridad, equipos y demás', async () => {
    montar(tablas())
    await screen.findByRole('heading', { name: '9001-01 · Centro ficticio 01' })
    const lista = await screen.findByRole('list', { name: 'Planes del centro' })
    await within(lista).findAllByText('Vence')

    const p1 = filaDe('9001-01-01')
    expect(within(p1).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/datos/planes/9001-01-01')
    expect(within(p1).getByRole('link', { name: '9001-01-01' })).toHaveClass('plan-centro-num')
    expect(p1).toHaveTextContent('SAT Ruta Taller')
    expect(p1).toHaveTextContent('Vence 30/11/2026 (hace 22 días) VENCIDO P1')
    expect(p1).toHaveTextContent('Equipos 3 equipos por cantidad')
    expect(p1).toHaveTextContent('Cada 12 meses')
    expect(p1).toHaveTextContent('Dónde En taller')
    expect(p1).toHaveTextContent('Último mto. 30/11/2025')
    expect(within(p1).getByRole('link', { name: 'T-09001' })).toHaveAttribute('href', '/trabajos/9001')
    expect(p1).not.toHaveTextContent('ACTIVO')

    const p2 = filaDe('9001-01-02')
    expect(p2).toHaveTextContent('Sin definir')
    expect(p2).toHaveTextContent('A RECUPERAR')
    expect(p2).toHaveTextContent('Vence 01/03/2027 (en 69 días) AL DÍA P3')
    expect(p2).toHaveTextContent('Equipos 2 equipos en el plan')
    expect(p2).toHaveTextContent('Cada 4 meses')
    expect(p2).toHaveTextContent('Dónde En el centro')
    // El trabajo cerrado no sale.
    expect(p2).not.toHaveTextContent('T-09002')
    expect(p2).not.toHaveTextContent('Trabajo abierto')
  })

  it('si no se pueden leer vencimientos, equipos y trabajos, el plan sale igual con lo que tiene', async () => {
    montar(tablas(), { sinTablas: ['v_vencimientos', 'plan_equipos', 'trabajos'] })
    await screen.findByRole('heading', { name: '9001-01 · Centro ficticio 01' })
    await screen.findByRole('list', { name: 'Planes del centro' })
    await within(await screen.findByRole('list', { name: 'Planes del centro' })).findAllByText('Cada')
    const p1 = filaDe('9001-01-01')
    expect(p1).toHaveTextContent('SAT Ruta Taller')
    expect(p1).toHaveTextContent('Cada 12 meses')
    expect(p1).toHaveTextContent('Equipos 3 equipos por cantidad')
    expect(p1).not.toHaveTextContent('Vence')
    expect(p1).not.toHaveTextContent('Trabajo abierto')
    // Identificados sin poder leer plan_equipos: no se inventa la cantidad.
    expect(filaDe('9001-01-02')).not.toHaveTextContent('Equipos')
  })
})

describe('textoEquiposPlan y textoDias', () => {
  it('dice de dónde sale la cantidad', () => {
    expect(textoEquiposPlan('CANTIDAD', 1, 0)).toBe('1 equipo por cantidad')
    expect(textoEquiposPlan('CANTIDAD', null, 0)).toBe('Por cantidad, sin unidades')
    expect(textoEquiposPlan('IDENTIFICADOS', null, 0)).toBe('0 equipos en el plan')
    expect(textoEquiposPlan('MIXTO', 4, 2)).toBe('2 equipos en el plan + 4 equipos por cantidad')
    expect(textoEquiposPlan('SIN_CANTIDAD', null, 0)).toBe('Sin cantidad')
    expect(textoEquiposPlan('SIN_CANTIDAD', null, 1)).toBe('1 equipo en el plan')
    expect(textoEquiposPlan('IDENTIFICADOS', null, null)).toBeNull()
  })
  it('días en palabras', () => {
    expect(textoDias(0)).toBe('hoy')
    expect(textoDias(-1)).toBe('hace 1 día')
    expect(textoDias(45)).toBe('en 45 días')
    expect(textoDias(null)).toBeNull()
  })
})
