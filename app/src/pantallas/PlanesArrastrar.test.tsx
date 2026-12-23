// Planes SAT · mover planes de un mes a otro arrastrando con el ratón (encargo del 23/12). Solo datos ficticios 9001.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'
import { avisosArrastre, fechaEnMes, fechaPropuesta } from '../lib/arrastrePlanes'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
type Plan = { id: string; fecha_programada: string | null; cantidad_prevista: number | null }

function montar(planes: Plan[], extra: Record<string, unknown> = {}, opciones: Record<string, unknown> = {}, ruta = '/vencimientos?vista=meses&anio=2027&periodo=4') {
  const f = clienteFalso({
    sesionInicial: true,
    tablas: { v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS, planes, ...extra },
    rpc: async (fn: string, a: Record<string, unknown>) => {
      if (fn === 'fn_dato_editar') Object.assign(planes.find((p) => p.id === a.p_registro)!, a.p_cambios as object)
      return { data: '1', error: null, status: 200 }
    },
    ...opciones,
  } as never)
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const editadas = (f: ReturnType<typeof clienteFalso>) =>
  f.rpc.mock.calls.filter(([n]) => n === 'fn_dato_editar').map(([, a]) => a as Record<string, unknown>)

/** DataTransfer de mentira (jsdom no lo trae). */
const dt = () => { const d: Record<string, string> = {}; return { setData: (k: string, v: string) => { d[k] = v }, getData: (k: string) => d[k], effectAllowed: '', dropEffect: '' } }
const filaDe = async (plan: string) => (await screen.findByRole('link', { name: plan })).closest('tr')!
const tarjetaMes = (i: number) => within(screen.getByRole('list', { name: 'Meses de 2027' })).getAllByRole('listitem')[i]
/** Arrastra la fila del plan hasta la tarjeta del mes (0 = enero) y la suelta allí. */
async function arrastrar(plan: string, mes: number) {
  const fila = await filaDe(plan)
  const d = dt()
  fireEvent.dragStart(fila, { dataTransfer: d })
  fireEvent.dragOver(tarjetaMes(mes), { dataTransfer: d })
  fireEvent.drop(tarjetaMes(mes), { dataTransfer: d })
  fireEvent.dragEnd(fila, { dataTransfer: d })
}
const enPc = (pc: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: pc && q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))

describe('Planes SAT · arrastrar un plan a otro mes (PC)', () => {
  beforeEach(() => { localStorage.clear(); enPc(true); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-12T10:00:00Z')) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('soltar en junio abre el diálogo (mismo día del mes) y al confirmar guarda con la misma acción que «Mover a…»', async () => {
    const planes: Plan[] = [{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }]
    const f = montar(planes)
    expect(await filaDe('9001-02-02')).toHaveAttribute('draggable', 'true')
    await arrastrar('9001-02-02', 5)
    const dialogo = await screen.findByRole('dialog', { name: 'Mover 9001-02-02 a junio' })
    expect(dialogo).toHaveTextContent('Fecha actual01/05/2027')
    expect(within(dialogo).getByLabelText('Fecha nueva')).toHaveValue('2027-06-01')
    expect(editadas(f)).toEqual([])                                   // sin confirmar no se mueve nada
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await u.click(await within(dialogo).findByRole('button', { name: 'Mover al 01/06/2027' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(editadas(f)).toEqual([{ p_clave: expect.any(String), p_tabla: 'planes', p_registro: '9001-02-02',
      p_cambios: { fecha_programada: '2027-06-01' }, p_antes: { fecha_programada: null } }])
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Meses de 2027' })).getAllByRole('button')[5]).toHaveTextContent(/Visitas\s*1/))
  })

  it('la fecha propuesta se puede cambiar antes de confirmar', async () => {
    const planes: Plan[] = [{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }]
    const f = montar(planes)
    await arrastrar('9001-02-02', 6)
    const dialogo = await screen.findByRole('dialog')
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const campo = within(dialogo).getByLabelText('Fecha nueva')
    await u.clear(campo); await u.type(campo, '2027-07-14')
    await u.click(await within(dialogo).findByRole('button', { name: 'Mover al 14/07/2027' }))
    await waitFor(() => expect(editadas(f)).toHaveLength(1))
    expect(editadas(f)[0]).toMatchObject({ p_cambios: { fecha_programada: '2027-07-14' } })
  })

  it('«Cancelar», Esc o pulsar fuera del diálogo no mueven nada', async () => {
    const planes: Plan[] = [{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }]
    const f = montar(planes)
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await arrastrar('9001-02-02', 5)
    await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await arrastrar('9001-02-02', 5)
    await screen.findByRole('dialog')
    await u.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    await arrastrar('9001-02-02', 5)
    fireEvent.mouseDown((await screen.findByRole('dialog')).parentElement!)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(editadas(f)).toEqual([])
  })

  it('soltar fuera de un mes (o en el mismo mes) no abre nada', async () => {
    const planes: Plan[] = [{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }]
    const f = montar(planes)
    const fila = await filaDe('9001-02-02')
    const d = dt()
    fireEvent.dragStart(fila, { dataTransfer: d })
    expect(tarjetaMes(5).querySelector('.agenda-tarjeta')).toHaveClass('recibe')
    fireEvent.dragEnd(fila, { dataTransfer: d })                       // Esc o soltar fuera: el navegador no suelta
    expect(tarjetaMes(5).querySelector('.agenda-tarjeta')).not.toHaveClass('recibe')
    await arrastrar('9001-02-02', 4)                                   // mayo → mayo
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(editadas(f)).toEqual([])
  })

  it('avisos: trabajo abierto, en una salida preparada, visita confirmada (llama al cliente) y lejos del vencimiento', async () => {
    const planes: Plan[] = [{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }]
    montar(planes, {
      trabajos: [{ id: 9001, plan_id: '9001-02-02', tipo: 'MANTENIMIENTO', estado: 'ABIERTO' }, { id: 9002, plan_id: '9001-02-02', tipo: 'MANTENIMIENTO', estado: 'CERRADO' }],
      paradas: [
        { id: 1, plan_id: '9001-02-02', trabajo_id: null, confirmacion: 'CONFIRMADA', cancelada_en: null, salidas: { fecha: '2027-04-28', estado: 'PREPARADA' } },
        { id: 2, plan_id: '9001-02-02', trabajo_id: null, confirmacion: 'CONFIRMADA', cancelada_en: null, salidas: { fecha: '2027-01-10', estado: 'CERRADA' } },
      ],
    })
    await arrastrar('9001-02-02', 9)                                   // octubre: 153 días después del vencimiento (01/05)
    const avisos = await screen.findByRole('list', { name: 'Avisos antes de mover' })
    await waitFor(() => expect(avisos).toHaveTextContent('Tiene un trabajo abierto (nº 9001)'))
    expect(avisos).toHaveTextContent('Está en una salida (28/04/2027, preparada)')
    expect(avisos).toHaveTextContent('llama al cliente para volver a confirmarla')
    expect(avisos).toHaveTextContent('a 153 días después del vencimiento (01/05/2027): más de 90')
    expect(avisos).toHaveTextContent('Pasa del vencimiento')
    expect(avisos).not.toHaveTextContent('9002')
  })

  it('el botón «Mover a…» sigue estando (teclado y accesibilidad)', async () => {
    montar([{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }])
    expect(await screen.findByRole('button', { name: 'Mover 9001-02-02 a otro día' })).toBeInTheDocument()
  })
})

describe('Planes SAT · quién NO puede arrastrar', () => {
  beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-12T10:00:00Z')) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear() })
  const sinArrastre = async () => {
    const fila = await filaDe('9001-02-02')
    expect(fila).not.toHaveAttribute('draggable')
    fireEvent.dragStart(fila, { dataTransfer: dt() })
    fireEvent.drop(tarjetaMes(5), { dataTransfer: dt() })
    expect(screen.queryByRole('dialog')).toBeNull()
  }

  it('oficina (sin permiso para mover) no puede arrastrar', async () => {
    enPc(true)
    montar([{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }], {}, { perfil: { nombre: 'Oficina ficticia', rol: 'oficina', activo: true } })
    await sinArrastre()
  })

  it('administración en la vista prestada (solo lectura) no puede arrastrar', async () => {
    enPc(true)
    localStorage.setItem('ko-mto-vista', JSON.stringify({ usuarioId: '00000000-0000-4000-8000-000000000001', vista: 'oficina' }))
    const f = montar([{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }])
    await screen.findByText(/Estás viendo la app como/)
    await sinArrastre()
    expect(editadas(f)).toEqual([])
  })

  it('técnico no ve la agenda para arrastrar', async () => {
    enPc(true)
    montar([{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }], {}, { perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } })
    await screen.findByRole('navigation', { name: 'Principal' })
    expect(document.querySelector('tr[draggable="true"]')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('en el móvil, ni administración arrastra (sigue el botón «Mover a…»)', async () => {
    enPc(false)
    montar([{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }])
    expect(await screen.findByRole('button', { name: 'Mover 9001-02-02 a otro día' })).toBeInTheDocument()
    await sinArrastre()
  })
})

describe('arrastrePlanes: día propuesto y avisos', () => {
  it('mismo día del mes de destino, ajustado a fin de mes y nunca antes de hoy', () => {
    expect(fechaEnMes('2027-01-31', 2027, 1)).toBe('2027-02-28')
    expect(fechaEnMes('2028-01-31', 2028, 1)).toBe('2028-02-29')
    expect(fechaEnMes('2027-05-15', 2027, 8)).toBe('2027-09-15')
    expect(fechaPropuesta('2027-05-20', 2026, 11, '2026-12-23')).toBe('2026-12-23')
  })
  it('sin situación leída solo avisa de la distancia al vencimiento; un fallo de lectura se dice', () => {
    expect(avisosArrastre(null, '2027-05-01', '2027-06-01')).toEqual([])
    expect(avisosArrastre(null, '2027-05-01', '2027-01-15').map((a) => a.clave)).toEqual(['lejos'])
    expect(avisosArrastre({ trabajos: [], paradas: [], error: 'sin red' }, null, '2027-06-01')[0]).toMatchObject({ clave: 'lectura' })
  })
})
