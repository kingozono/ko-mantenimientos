// Recibidos, Recogidos y Entregados dicen el nombre REAL del tipo (leído del catálogo `trabajo_tipos`), no «Mantenimiento» para todo
// lo que no sea reparación; y un trabajo sin plan (FAB, INT, ALQ) enseña su propio centro. Datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { leerCatalogoTipos, nombreTipo } from '../lib/tiposTrabajo'
import { textoEnMarcha } from '../lib/enMarcha'
import { cargarTrabajo } from '../lib/recogida'
import { TrabajosDelPlan } from '../componentes/TrabajosDelPlan'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TEC = '00000000-0000-0000-0000-0000000000a1'
const centro = { numero: '07', nombre: 'Centro propio ficticio', poblacion: 'Pueblo ficticio', clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio' } }
// Fabricación SIN plan: el centro viene del propio trabajo (`centros`), no de un plan.
const fab = { id: 90, tipo: 'FAB', estado: 'ABIERTO', plan_id: null, centros: centro, planes: null }
const rep = { id: 91, tipo: 'REPARACION', estado: 'ABIERTO', plan_id: '9001-01-01', planes: { centros: centro } }
const mto = { id: 92, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-02-01', planes: { centros: centro } }
const CATALOGO = [{ tipo_valor: 'FAB', nombre: 'Fabricación' }, { tipo_valor: 'REPARACION', nombre: 'Reparación' }, { tipo_valor: 'MANTENIMIENTO', nombre: 'Mantenimiento' }]
const T = '2026-12-10T09:00:00Z'

const recibir = (id: number, trabajo: number) => ({ id, tipo: 'trabajo_recibir', registro_id: String(100 + id), datos: { trabajo_id: trabajo, cantidad: 1 }, autor: TEC, ocurrido_en: T, registrado_en: T })
const recoger = (id: number, trabajo: number) => ({ id, tipo: 'trabajo_recoger', registro_id: String(trabajo), datos: { fecha: '2026-12-10', filas: 1, equipos: [] }, autor: TEC, ocurrido_en: T, registrado_en: T })
const entregada = (id: number, t: object & { id: number }) => ({ id, trabajo_id: t.id, equipo_id: null, cantidad: 1, situacion: 'ENTREGADO', anulado: false, terminado_en: '2026-12-09', entregado_en: '2026-12-10', trabajos: t, equipos: null })

function montar(url: string, tablas: Record<string, unknown[]>) {
  const f = clienteFalso({ sesionInicial: true, tablas: { usuarios: [{ id: TEC, nombre: 'Técnico ficticio' }], trabajo_equipos: [], equipos: [], ...tablas }, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
  render(<MemoryRouter initialEntries={[url]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
}
const RANGO = '?desde=2026-12-10&hasta=2026-12-10'

describe('nombreTipo y catálogo', () => {
  it('usa el nombre del catálogo y, sin él, el que lleva la app; un tipo desconocido se dice tal cual', () => {
    expect(nombreTipo('FAB', new Map([['FAB', 'Fabricación (catálogo)']]))).toBe('Fabricación (catálogo)')
    expect(nombreTipo('FAB')).toBe('Fabricación')
    expect(nombreTipo('MANTENIMIENTO')).toBe('Mantenimiento')
    expect(nombreTipo('REPARACION')).toBe('Reparación')
    expect(nombreTipo('ALQ')).toBe('Alquiler y cesión')
    expect(nombreTipo('XYZ')).toBe('XYZ')
    expect(nombreTipo(undefined)).toBe('Trabajo')
  })
  it('leerCatalogoTipos lee la tabla y, si falla, no lanza y devuelve el catálogo de la app', async () => {
    const bueno = clienteFalso({ tablas: { trabajo_tipos: [{ tipo_valor: 'INT', nombre: 'Trabajo interno (catálogo)' }] } }).cliente
    expect((await leerCatalogoTipos(bueno)).get('INT')).toBe('Trabajo interno (catálogo)')
    const malo = clienteFalso({ errorTabla: 'trabajo_tipos' }).cliente
    expect((await leerCatalogoTipos(malo)).get('FAB')).toBe('Fabricación')
  })
})

describe('Recibidos, Recogidos y Entregados con el nombre real del tipo', () => {
  it('Recibidos', async () => {
    montar(`/movimientos/recibidos${RANGO}`, { eventos: [recibir(1, 90), recibir(2, 91), recibir(3, 92)], trabajos: [fab, rep, mto], trabajo_tipos: CATALOGO })
    await screen.findByText(/3 recepciones/)
    const filas = screen.getAllByRole('row').slice(1).map((r) => r.textContent ?? '')
    expect(filas.some((t) => /Fabricación 90/.test(t))).toBe(true)
    expect(filas.some((t) => /Reparación 91/.test(t))).toBe(true)
    expect(filas.some((t) => /Mantenimiento 92/.test(t))).toBe(true)
    expect(filas.some((t) => /Mantenimiento 90/.test(t))).toBe(false)
    // sin plan: se dice y se ve su propio centro
    const f = screen.getAllByRole('row').find((r) => /Fabricación 90/.test(r.textContent ?? ''))!
    expect(within(f).getByText(/Centro propio ficticio/)).toBeInTheDocument()
  })
  it('Recogidos', async () => {
    montar(`/movimientos/recogidos${RANGO}`, { eventos: [recoger(1, 90), recoger(2, 92)], trabajos: [fab, mto], trabajo_tipos: CATALOGO })
    await waitFor(() => expect(screen.getAllByRole('row').length).toBeGreaterThan(2))
    const texto = screen.getAllByRole('row').map((r) => r.textContent ?? '').join('|')
    expect(texto).toMatch(/Fabricación 90/)
    expect(texto).toMatch(/Mantenimiento 92/)
    expect(texto).not.toMatch(/Mantenimiento 90/)
    expect(texto).toMatch(/Centro propio ficticio/)
  })
  it('Entregados', async () => {
    montar(`/movimientos/entregados${RANGO}`, { trabajo_equipos: [entregada(1, fab), entregada(2, mto)], trabajo_tipos: CATALOGO })
    await waitFor(() => expect(screen.getAllByRole('row').length).toBeGreaterThan(2))
    const texto = screen.getAllByRole('row').map((r) => r.textContent ?? '').join('|')
    expect(texto).toMatch(/Fabricación 90/)
    expect(texto).toMatch(/Mantenimiento 92/)
    expect(texto).not.toMatch(/Mantenimiento 90/)
  })
  it('el nombre sale del catálogo de la base, no de un texto fijo', async () => {
    montar(`/movimientos/recibidos${RANGO}`, { eventos: [recibir(1, 90)], trabajos: [fab], trabajo_tipos: [{ tipo_valor: 'FAB', nombre: 'Fabricación propia' }] })
    expect(await screen.findByText(/Fabricación propia 90/)).toBeInTheDocument()
  })
  it('sin catálogo legible, la pantalla sigue con los nombres de la app (nunca «Mantenimiento» para FAB)', async () => {
    montar(`/movimientos/recibidos${RANGO}`, { eventos: [recibir(1, 90)], trabajos: [fab], trabajo_tipos: [] })
    expect(await screen.findByText(/Fabricación 90/)).toBeInTheDocument()
  })
})

describe('Otros rótulos de tipo', () => {
  it('«en marcha» nombra el tipo real y nunca «undefined»', () => {
    const t = (id: number, tipo: string) => ({ id, tipo, donde_se_hace: 'TALLER' as const, equipos: { EN_TALLER: 1 }, salida: null })
    expect(textoEnMarcha({ trabajos: [t(9, 'MANTENIMIENTO'), t(10, 'REPARACION'), t(11, 'ALQ')], salidaPlan: null }))
      .toBe('Mantenimiento 9: 1 en el taller; Reparación 10: 1 en el taller; Alquiler y cesión 11: 1 en el taller')
  })
  it('«Trabajos del plan» nombra el tipo con el catálogo', async () => {
    const f = clienteFalso({ tablas: { trabajos: [{ id: 5, plan_id: '9001-01-01', tipo: 'INC', estado: 'ABIERTO', donde_se_hace: 'TALLER', abierto_en: '2026-12-01', cerrado_en: null }],
      v_trabajos_progreso: [], trabajo_tipos: [{ tipo_valor: 'INC', nombre: 'Incidencia' }] } })
    render(<TrabajosDelPlan cliente={f.cliente} planId="9001-01-01" />)
    expect(await screen.findByText(/Incidencia 5/)).toBeInTheDocument()
    expect(screen.queryByText(/INC 5/)).toBeNull()
  })
})

describe('Recogida: el tipo real del trabajo', () => {
  it('cargarTrabajo conserva el tipo (no convierte todo lo que no es reparación en mantenimiento) y, sin el dato, es mantenimiento', async () => {
    const vista = (tipo?: string) => ({ trabajo_id: 5, plan_id: '9001-01-01', ...(tipo ? { tipo } : {}), estado: 'ABIERTO', nivel_detalle: 'CANTIDAD', alcance_vigente: 1, identificados: 0, sin_identificar: 1 })
    const de = async (v: object) => (await cargarTrabajo(clienteFalso({ tablas: { v_trabajos_progreso: [v], trabajo_equipos: [], planes: [], trabajos: [] } }).cliente, 5))!.tipo
    expect(await de(vista('FAB'))).toBe('FAB')
    expect(await de(vista('REPARACION'))).toBe('REPARACION')
    expect(await de(vista())).toBe('MANTENIMIENTO')
  })
})
