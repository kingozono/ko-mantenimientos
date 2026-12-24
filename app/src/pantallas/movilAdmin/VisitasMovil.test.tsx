// Móvil de administración (24/12/2026): preparar salida, avisar visitas y registro de jornada. Oficina y PC, como estaban. Datos 9001.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../../App'
import { sitioDe } from '../../componentes/movilAdmin/useOrdenarConDedo'
import { clienteFalso } from '../../pruebas/clienteFalso'
import { T1, tablasSalida } from '../../pruebas/salidaFicticia'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
type Tablas = Record<string, Record<string, unknown>[]>
const pantalla = (estrecha: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({
  matches: q === '(max-width: 1023.98px)' ? estrecha : q === '(min-width: 1024px)' ? !estrecha : false, media: q, addEventListener() {}, removeEventListener() {},
}))
const parada = (id: number, orden: number, plan_id: string, extra = {}) =>
  ({ id, salida_id: 7, orden, plan_id, trabajo_id: null, accion: 'MANTENIMIENTO_CENTRO', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null, ...extra })
function montar(ruta: string, rol = 'administracion', extra: Tablas = {}) {
  const tablas = { ...(tablasSalida({ salidas: [{ id: 7, fecha: '2026-12-22', tecnico_id: T1, estado: 'PREPARADA', notas: null }],
    paradas: [parada(70, 1, '9001-01-01'), parada(71, 2, '9001-02-01'), parada(72, 3, '9001-03-01')] }) as unknown as Tablas), ...extra }
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const paradas = async () => { await screen.findByRole('listitem', { name: 'Parada 3' }); return screen.getAllByRole('listitem', { name: /^Parada \d$/ }) }
const planes = async () => (await paradas()).map((li) => li.textContent!.match(/9001-\d\d-\d\d/)![0])

beforeEach(() => pantalla(true))
afterEach(() => vi.unstubAllGlobals())

describe('Preparar salida en el móvil de administración', () => {
  it('guardar va abajo, en su barra, y una sola vez', async () => {
    montar('/salidas/7')
    const caja = await screen.findByRole('group', { name: 'Guardar la salida' })
    const guardar = screen.getAllByRole('button', { name: 'Guardar borrador' })
    expect(guardar).toHaveLength(1)
    expect(caja).toContainElement(guardar[0])
    expect(caja).toContainElement(screen.getByRole('button', { name: 'Salida decidida' }))
  })
  it('lo que pide confirmar «Salida decidida» sale en la misma barra, no a media página', async () => {
    montar('/salidas/7', 'administracion', { trabajos: [], paradas: [parada(70, 1, '9001-01-01', { accion: 'RECOGIDA' })] })
    const b = await screen.findByRole('button', { name: 'Salida decidida' })
    await screen.findByText(/Sin trabajo abierto/)
    fireEvent.click(b)
    const caja = screen.getByRole('group', { name: 'Guardar la salida' })
    expect(within(caja).getByRole('alertdialog', { name: 'Confirmar salida decidida' })).toBeInTheDocument()
  })
  it('se ordena con el dedo: la parada baja al final y queda por guardar', async () => {
    montar('/salidas/7')
    const antes = await planes()
    fireEvent.click(screen.getByRole('button', { name: 'Ordenar paradas' }))
    const li = await paradas()
    li.forEach((x, i) => { x.getBoundingClientRect = () => ({ top: i * 60, height: 60, bottom: i * 60 + 60, left: 0, right: 300, width: 300, x: 0, y: i * 60, toJSON() {} }) })
    const asa = screen.getByRole('button', { name: 'Mover parada 1' })
    expect(asa).toHaveAttribute('draggable', 'false')
    fireEvent.pointerDown(asa, { pointerId: 1, pointerType: 'touch', clientY: 30 })
    fireEvent.pointerMove(asa, { pointerId: 1, pointerType: 'touch', clientY: 155 })
    fireEvent.pointerUp(asa, { pointerId: 1, pointerType: 'touch', clientY: 155 })
    expect(await planes()).toEqual([antes[1], antes[2], antes[0]])
    expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeEnabled()
  })
  it('si el móvil corta el gesto, no cambia nada; y con los botones también se ordena', async () => {
    montar('/salidas/7')
    const antes = await planes()
    fireEvent.click(screen.getByRole('button', { name: 'Ordenar paradas' }))
    const asa = screen.getByRole('button', { name: 'Mover parada 1' })
    fireEvent.pointerDown(asa, { pointerId: 1, pointerType: 'touch', clientY: 30 })
    fireEvent.pointerMove(asa, { pointerId: 1, pointerType: 'touch', clientY: 500 })
    fireEvent.pointerCancel(asa, { pointerId: 1, pointerType: 'touch' })
    expect(await planes()).toEqual(antes)
    fireEvent.click(screen.getAllByRole('button', { name: 'Bajar' })[0])
    expect(await planes()).toEqual([antes[1], antes[0], antes[2]])
  })
  it('sitio según la altura del dedo', () => {
    expect([-50, 30, 80, 151, 900].map((y) => sitioDe([30, 90, 150], y))).toEqual([0, 0, 1, 2, 2])
  })
  it.each([['oficina en el móvil', true, 'oficina'], ['administración en el PC', false, 'administracion']])('%s: la pantalla de siempre', async (_n, estrecha, rol) => {
    pantalla(estrecha)
    montar('/salidas/7', rol)
    await paradas()
    expect(screen.queryByRole('group', { name: 'Guardar la salida' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ordenar paradas' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Mover parada 1' })).toHaveAttribute('draggable', 'true')
    expect(document.querySelector('.ma-salida')).toBeNull()
  })
})

describe('Registro de jornada', () => {
  const tablas = (): Tablas => ({ fichaje_ajustes: [{ id: true, activo: true, guardar_ubicacion: false }], fichaje_personas: [], fichaje_correcciones: [], fichajes: [] })
  it.each([[true, ['Persona', 'Papel', 'Ficha', 'Dónde empieza']], [false, [null, null, null, null]]])('«Quién ficha» con cada dato rotulado solo en el móvil (%s)', async (estrecha, esperado) => {
    pantalla(estrecha as boolean)
    montar('/registro-jornada', 'administracion', tablas())
    const casilla = (await screen.findAllByRole('checkbox', { name: / ficha$/ }))[0]
    await waitFor(() => expect([...casilla.closest('tr')!.querySelectorAll('td')].map((td) => td.getAttribute('data-etiqueta'))).toEqual(esperado))
  })
})

it('la casilla del borrador se puede tocar también en el móvil de la oficina', () => {
  const css = readFileSync('src/estilos/movil-admin.css', 'utf8')
  expect(css).toMatch(/@media \(max-width: 800px\) \{ \.fv-bf-tabla td\.fv-bf-c-marca \{ position: relative; z-index: 1; \} \}/)
})
