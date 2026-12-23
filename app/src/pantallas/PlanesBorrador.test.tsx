// Planes SAT · borrador de fechas que autoriza administración (23/12/2026). Solo datos ficticios 9001.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const YO = '00000000-0000-4000-8000-000000000001'
const cab = (o = {}) => ({ id: 1, nombre: 'Rutas ficticias', estado: 'BORRADOR', creado_por: 'otra', creado_por_nombre: 'Oficina ficticia', creado_en: '2026-12-11T09:00:00Z',
  autorizado_por_nombre: null, autorizado_en: null, deshecho_por_nombre: null, deshecho_en: null, descartado_por_nombre: null, descartado_en: null,
  planes: 2, marcados: 2, movidos: 0, devueltos: 0, no_devueltos: 0, primera_fecha: '2027-04-10', ultima_fecha: '2027-04-10', ...o })
const fila = (n: number, plan_id: string, o = {}) => ({ id: n, borrador_id: 1, borrador_estado: 'BORRADOR', plan_id, cliente: 'Cliente ficticio', centro_id: 2, centro: 'Centro ficticio 02', poblacion: 'Municipio B',
  zona_codigo: '48.02', zona_nombre: 'Zona ficticia dos', zona_estado: 'CONFIRMADA', vencimiento: '2027-05-01', margen_dias: 90, plan_estado: 'AL DÍA', fecha_anterior: null, fecha_partida: '2027-05-01',
  fecha_propuesta: '2027-04-10', fecha_actual: null, desplazamiento: -21, origen: 'MANUAL', motivo: null, marcada: true, resultado: null, resultado_motivo: null, fuera_de_margen: false, pasa_del_vencimiento: false,
  trabajos_abiertos: [], salidas: [], visita_confirmada: false, sin_zona: false, zona_por_confirmar: false, periodicidad_sin_confirmar: false, otros_borradores: [], cambios: [], fecha_pasada: false, no_se_devuelve: null, ...o })

type Tablas = Record<string, Record<string, unknown>[]>
type Rpc = (fn: string, a: Record<string, unknown>) => { data?: unknown; error?: unknown; status?: number } | void
function montar(ruta: string, tablas: Tablas = {}, rol = 'administracion', rpc?: Rpc) {
  const planes = [{ id: '9001-02-02', fecha_programada: null, cantidad_prevista: 1 }, { id: '9001-01-01', fecha_programada: null, cantidad_prevista: 1 }]
  const f = clienteFalso({
    sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol, activo: true },
    tablas: { v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS, planes, v_planes_borradores: [], v_planes_borradores_filas: [], planes_borradores_filas: [], ...tablas },
    rpc: async (fn: string, a: Record<string, unknown>) => ({ data: fn === 'fn_planes_borrador_crear' ? 7 : 1, error: null, status: 200, ...(rpc?.(fn, a) ?? {}) }),
  } as never)
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const llamadas = (f: ReturnType<typeof clienteFalso>, fn: string) => f.rpc.mock.calls.filter(([n]) => n === fn).map(([, a]) => a as Record<string, unknown>)
const dt = () => { const d: Record<string, string> = {}; return { setData: (k: string, v: string) => { d[k] = v }, getData: (k: string) => d[k], effectAllowed: '', dropEffect: '' } }
async function arrastrarAJunio() {
  const f = (await screen.findByRole('link', { name: '9001-02-02' })).closest('tr')!
  await waitFor(() => expect(f).toHaveAttribute('draggable', 'true'))
  const d = dt(), mes = within(screen.getByRole('list', { name: 'Meses de 2027' })).getAllByRole('listitem')[5]
  fireEvent.dragStart(f, { dataTransfer: d }); fireEvent.dragOver(mes, { dataTransfer: d }); fireEvent.drop(mes, { dataTransfer: d }); fireEvent.dragEnd(f, { dataTransfer: d })
  return screen.findByRole('dialog')
}
const MAYO = '/vencimientos?vista=meses&anio=2027&periodo=4'
const DETALLE = '/vencimientos?vista=borradores&borrador=1'
const usuario = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

beforeEach(() => { localStorage.clear(); vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-12T10:00:00Z')) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('Añadir al borrador', () => {
  it('arrastrar: la acción principal es «Añadir al borrador», crea uno con nombre y NO mueve el plan', async () => {
    const f = montar(MAYO)
    const dialogo = await arrastrarAJunio()
    const nombre = within(dialogo).getByLabelText('Nombre del borrador nuevo')
    expect(nombre).toHaveValue('Rutas junio de 2027')
    const u = usuario()
    await u.clear(nombre); await u.type(nombre, 'Rutas junio · Bizkaia')
    await u.click(within(dialogo).getByRole('button', { name: 'Añadir al borrador' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(llamadas(f, 'fn_planes_borrador_crear')).toEqual([{ p_clave: expect.any(String), p_nombre: 'Rutas junio · Bizkaia' }])
    expect(llamadas(f, 'fn_planes_borrador_anadir')).toEqual([{ p_clave: expect.any(String), p_borrador_id: 7, p_filas: [{ plan_id: '9001-02-02', antes: null, fecha: '2027-06-01' }] }])
    expect(llamadas(f, 'fn_dato_editar')).toEqual([])
    expect(screen.getByText('Ningún plan ha cambiado de fecha todavía.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Revisar el borrador' })).toHaveAttribute('href', '/vencimientos?vista=borradores&borrador=7')
  })
  it('administración conserva «Mover ahora», como acción secundaria', async () => {
    const f = montar(MAYO)
    const dialogo = await arrastrarAJunio()
    const ya = await within(dialogo).findByRole('button', { name: 'Mover ahora' })
    expect(ya).toHaveClass('secundario')
    await waitFor(() => expect(ya).toBeEnabled())
    await usuario().click(ya)
    await waitFor(() => expect(llamadas(f, 'fn_dato_editar')).toHaveLength(1))
    expect(llamadas(f, 'fn_planes_borrador_anadir')).toEqual([])
  })
  it('oficina puede ponerlo en un borrador abierto, pero no tiene «Mover ahora»', async () => {
    const f = montar(MAYO, { v_planes_borradores: [cab()], planes_borradores_filas: [{ id: 1, plan_id: '9001-02-02', borrador_id: 1, fecha_propuesta: '2027-04-10', quitada_en: null }] }, 'oficina')
    expect(await screen.findByRole('link', { name: 'En borrador: 10/04/2027' })).toBeInTheDocument()
    const dialogo = await arrastrarAJunio()
    expect(within(dialogo).queryByRole('button', { name: 'Mover ahora' })).toBeNull()
    await usuario().click(within(dialogo).getByRole('button', { name: 'Añadir al borrador' }))
    await waitFor(() => expect(llamadas(f, 'fn_planes_borrador_anadir')).toHaveLength(1))
    expect(llamadas(f, 'fn_planes_borrador_anadir')[0]).toMatchObject({ p_borrador_id: 1 })
    expect(llamadas(f, 'fn_planes_borrador_crear')).toEqual([])
  })
  it('varios planes de la lista a un mes: cada uno conserva su día', async () => {
    const f = montar('/vencimientos')
    const u = usuario()
    await u.click(await screen.findByRole('checkbox', { name: 'Elegir 9001-02-02' }))
    await u.click(screen.getByRole('checkbox', { name: 'Elegir 9001-01-01' }))
    await u.click(await screen.findByRole('button', { name: 'Cambiar fecha… (2)' }))
    const d = screen.getByRole('dialog', { name: 'Cambiar la fecha de 2 planes' })
    await u.selectOptions(within(d).getByLabelText('Mes'), '2027-03')
    await u.click(within(d).getByRole('button', { name: 'Añadir 2 al borrador' }))
    await waitFor(() => expect(llamadas(f, 'fn_planes_borrador_anadir')).toHaveLength(1))
    expect((llamadas(f, 'fn_planes_borrador_anadir')[0].p_filas as { plan_id: string; fecha: string }[]).map((x) => [x.plan_id, x.fecha]).sort())
      .toEqual([['9001-01-01', '2027-03-15'], ['9001-02-02', '2027-03-01']])
  })
  it('sin la migración: no se ofrece, se explica y «Mover a…» sigue como antes', async () => {
    montar(MAYO, { v_planes_borradores: undefined as never })
    expect(await screen.findByText(/El borrador de fechas todavía no está activado/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Borradores/ })).toBeNull()
    await usuario().click(screen.getByRole('button', { name: 'Mover 9001-02-02 a otro día' }))
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Añadir al borrador' })).toBeNull()
  })
})

describe('Revisar y autorizar', () => {
  const dos = () => ({ v_planes_borradores: [cab()], v_planes_borradores_filas: [fila(1, '9001-02-02', { visita_confirmada: true }), fila(2, '9001-01-01', { fecha_anterior: '2027-01-08' })] })

  it('desmarcar uno y autorizar: confirma con el resumen y manda solo lo marcado, con la fecha de antes', async () => {
    const f = montar(DETALLE, dos(), 'administracion', (fn) => (fn === 'fn_planes_borrador_autorizar' ? { data: { borrador_id: 1, movidos: 1 } } : undefined))
    const u = usuario()
    expect(await screen.findByRole('button', { name: 'Autorizar y mover 2 planes' })).toBeInTheDocument()
    await u.click(screen.getByRole('checkbox', { name: 'Autorizar 9001-01-01' }))
    expect(llamadas(f, 'fn_planes_borrador_filas_cambiar')[0]).toMatchObject({ p_planes: ['9001-01-01'], p_cambios: { marcada: false } })
    const boton = screen.getByRole('button', { name: 'Autorizar y mover 1 plan' })
    await waitFor(() => expect(boton).toBeEnabled())
    await u.click(boton)
    const d = screen.getByRole('dialog', { name: '¿Mover 1 plan de fecha?' })
    expect(d).toHaveTextContent('hay que llamar al cliente')
    expect(llamadas(f, 'fn_planes_borrador_autorizar')).toEqual([])
    await u.click(within(d).getByRole('button', { name: 'Autorizar y mover 1 plan' }))
    expect(await screen.findByText('Hecho: 1 plan movido de fecha.')).toBeInTheDocument()
    expect(llamadas(f, 'fn_planes_borrador_autorizar')).toEqual([{ p_clave: expect.any(String), p_borrador_id: 1, p_filas: [{ plan_id: '9001-02-02', antes: null, fecha: '2027-04-10' }] }])
  })
  it('una fila cambiada bloquea la autorización y se puede dar por revisada', async () => {
    const t = dos(); t.v_planes_borradores_filas[1] = fila(2, '9001-01-01', { cambios: ['FECHA'], fecha_actual: '2027-02-02' })
    const f = montar(DETALLE, t)
    expect(await screen.findByRole('button', { name: 'Autorizar y mover 2 planes' })).toBeDisabled()
    expect(screen.getByText('Ha cambiado: ahora tiene fecha 02/02/2027')).toBeInTheDocument()
    await usuario().click(screen.getByRole('button', { name: 'Lo he visto: mantener la propuesta' }))
    await waitFor(() => expect(llamadas(f, 'fn_planes_borrador_filas_cambiar')).toHaveLength(1))
    expect(llamadas(f, 'fn_planes_borrador_filas_cambiar')[0]).toMatchObject({ p_planes: ['9001-01-01'], p_cambios: { revisada: true } })
  })
  it('sin respuesta del servidor, volver a autorizar lleva la MISMA clave; si algo cambió, se dice', async () => {
    let n = 0
    const f = montar(DETALLE, dos(), 'administracion', (fn) => {
      if (fn !== 'fn_planes_borrador_autorizar') return
      return ++n === 1 ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
        : { data: null, error: { code: '40001', message: 'No se ha movido nada: han cambiado desde que se pusieron en el borrador: 9001-01-01. Revísalos o quítalos' }, status: 500 }
    })
    const u = usuario()
    for (let i = 0; i < 2; i++) {
      const b = await screen.findByRole('button', { name: 'Autorizar y mover 2 planes' })
      await waitFor(() => expect(b).toBeEnabled())
      await u.click(b)
      await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Autorizar y mover 2 planes' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    expect(await screen.findByText(/^No se ha movido nada: han cambiado/)).toHaveAttribute('role', 'alert')
    const [a, b] = llamadas(f, 'fn_planes_borrador_autorizar')
    expect(a.p_clave).toBe(b.p_clave)
  })
  it('editar la fecha y quitar una fila', async () => {
    const f = montar(DETALLE, dos())
    const u = usuario()
    fireEvent.change(await screen.findByLabelText('Fecha propuesta de 9001-02-02'), { target: { value: '2027-04-20' } })
    await u.click(await screen.findByRole('button', { name: 'Guardar fecha' }))
    await waitFor(() => expect(llamadas(f, 'fn_planes_borrador_filas_cambiar')).toHaveLength(1))
    expect(llamadas(f, 'fn_planes_borrador_filas_cambiar')[0]).toMatchObject({ p_planes: ['9001-02-02'], p_cambios: { fecha: '2027-04-20' } })
    const quitar = screen.getByRole('button', { name: 'Quitar 9001-01-01 del borrador' })
    await waitFor(() => expect(quitar).toBeEnabled())
    await u.click(quitar)
    await waitFor(() => expect(llamadas(f, 'fn_planes_borrador_filas_quitar')).toHaveLength(1))
  })
  it('oficina revisa pero no tiene botón de autorizar, ni de descartar el borrador de otra persona', async () => {
    montar(DETALLE, dos(), 'oficina')
    expect(await screen.findByText('Lo autoriza administración. Aquí puedes prepararlo.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Autorizar y mover/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Descartar el borrador' })).toBeNull()
  })
  it('descartar pide confirmación y no mueve planes', async () => {
    const f = montar(DETALLE, { ...dos(), v_planes_borradores: [cab({ creado_por: YO })] }, 'oficina')
    const u = usuario()
    await u.click(await screen.findByRole('button', { name: 'Descartar el borrador' }))
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Descartar' }))
    await waitFor(() => expect(llamadas(f, 'fn_planes_borrador_descartar')).toHaveLength(1))
    expect(llamadas(f, 'fn_dato_editar')).toEqual([])
  })
  it('deshacer: dice antes cuáles no se pueden devolver', async () => {
    const f = montar(DETALLE, { v_planes_borradores: [cab({ estado: 'AUTORIZADO', autorizado_por_nombre: 'Persona ficticia', autorizado_en: '2026-12-12T09:00:00Z', movidos: 2 })],
      v_planes_borradores_filas: [fila(1, '9001-02-02', { borrador_estado: 'AUTORIZADO', resultado: 'MOVIDA', fecha_actual: '2027-04-10' }),
        fila(2, '9001-01-01', { borrador_estado: 'AUTORIZADO', resultado: 'MOVIDA', no_se_devuelve: 'FECHA' })] }, 'administracion',
      (fn) => (fn === 'fn_planes_borrador_deshacer' ? { data: { borrador_id: 1, devueltos: 1, no_devueltos: [{ plan_id: '9001-01-01', motivo: 'FECHA' }] } } : undefined))
    const u = usuario()
    await u.click(await screen.findByRole('button', { name: 'Deshacer este lote' }))
    const d = screen.getByRole('dialog', { name: '¿Deshacer este lote?' })
    expect(within(d).getByRole('list', { name: 'Planes que no se devuelven' })).toHaveTextContent('9001-01-01alguien cambió su fecha después')
    await u.click(within(d).getByRole('button', { name: 'Deshacer el lote' }))
    expect(await screen.findByText('Deshecho: 1 plan ha vuelto a su fecha. No se han devuelto: 9001-01-01.')).toBeInTheDocument()
    expect(llamadas(f, 'fn_planes_borrador_deshacer')).toHaveLength(1)
  })
  it('lista e historial, y propuesta por zonas que solo va al borrador', async () => {
    const f = montar('/vencimientos?vista=borradores', { v_planes_borradores: [cab(), cab({ id: 2, nombre: 'Lote viejo', estado: 'DESCARTADO', descartado_en: '2026-12-11T10:00:00Z' })],
      v_vencimientos: VISTA.map((v) => ({ ...v, centro_id: 2, vencimiento: v.plan_id === '9001-01-01' ? '2027-01-20' : v.plan_id === '9001-02-02' ? '2027-02-01' : v.vencimiento })),
      v_vencimientos_ciclo: VISTA.map((v) => ({ plan_id: v.plan_id, fecha_visita: null, margen_dias: 90, ciclo_por_decidir: false })) })
    const u = usuario()
    expect(await screen.findByRole('region', { name: 'Por autorizar' })).toHaveTextContent('Rutas ficticias')
    expect(screen.getByRole('region', { name: 'Historial' })).toHaveTextContent('Lote viejo')
    await u.click(screen.getByRole('button', { name: 'Proponer por zonas' }))
    const p = screen.getByRole('region', { name: 'Propuesta por zonas' })
    expect(within(p).getByLabelText('Máximo por día')).toHaveValue(8)
    expect(within(p).getByRole('checkbox', { name: 'No tocar los que ya tienen fecha puesta' })).toBeChecked()
    expect(within(p).getByRole('list', { name: 'Días propuestos' })).toHaveTextContent('miércoles 20/01/2027 · zona 48.02')
    await u.click(within(p).getByRole('button', { name: 'Añadir 2 al borrador' }))
    await waitFor(() => expect(llamadas(f, 'fn_planes_borrador_anadir')).toHaveLength(1))
    expect(llamadas(f, 'fn_planes_borrador_anadir')[0].p_filas).toMatchObject([{ origen: 'PROPUESTA', fecha: '2027-01-20', motivo: expect.stringContaining('Zona 48.02') }, { origen: 'PROPUESTA' }])
    expect(llamadas(f, 'fn_dato_editar')).toEqual([])
  })
  it('el técnico no ve borradores ni se le leen', async () => {
    const f = montar(DETALLE, dos(), 'tecnico')
    await screen.findByRole('navigation', { name: 'Principal' })
    expect(screen.queryByText('Rutas ficticias')).toBeNull()
    expect(f.from.mock.calls.some(([t]) => String(t).includes('borradores'))).toBe(false)
  })
})
