// 23/12 (18:29) · Lista de Trabajos: botón según dónde están los equipos, anular en rojo y diseño nuevo sin perder nada.
// Datos ficticios 9001. Repositorio público.
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { hoyEnEspana, sumarDias } from '../lib/fechas'
import { CATALOGO_TIPOS } from '../lib/nuevoTrabajo'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const hoy = hoyEnEspana(), manana = sumarDias(hoy, 1), ayer = sumarDias(hoy, -1)
const dm = (f: string) => `${f.slice(8)}/${f.slice(5, 7)}`
const TEC = '00000000-0000-4000-8000-0000000000aa'
const T = (id: number, plan: string | null, tecnico: string | null = TEC) => ({ id, plan_id: plan, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', donde_se_hace: 'TALLER',
  tecnico_id: tecnico, abierto_en: `${sumarDias(hoy, -5)}T09:00:00Z`, cerrado_en: null, notas: null,
  planes: plan ? { centros: { id: 7, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } } : null })
const E = (id: number, trabajo_id: number, situacion: string, cantidad = 1) => ({ id, trabajo_id, equipo_id: null, cantidad, situacion, anulado: false, actualizado_en: `${ayer}T09:00:00Z` })
const tablas = () => ({
  trabajos: [T(81, '9001-01-01'), T(82, '9001-02-01'), T(83, '9001-03-01'), T(84, null, null), T(85, '9001-05-01')] as Record<string, unknown>[],
  trabajo_equipos: [E(1, 81, 'EN_CLIENTE', 2), E(2, 82, 'EN_CLIENTE'), E(3, 83, 'RECOGIDO', 2), E(4, 84, 'EN_CLIENTE'), E(5, 85, 'TERMINADO', 3)],
  v_trabajos_progreso: [81, 82, 83, 84, 85].map((id) => ({ trabajo_id: id, estado: 'ABIERTO', alcance_vigente: 3, pendientes: id === 85 ? 0 : 3, pendientes_entrega: id === 85 ? 3 : 0,
    completo: id === 85, se_puede_cerrar: false, motivo_no_cerrable: 'Falta registrar el resultado REALIZADO' })),
  paradas: [{ id: 1, plan_id: '9001-02-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'CONFIRMADA', salidas: { id: 72, fecha: manana, estado: 'CONFIRMADA' } },
    { id: 2, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'APLAZADA', aplazada_en: `${ayer}T10:00:00Z`, aplazada_motivo: 'CENTRO_CERRADO',
      salidas: { id: 71, fecha: ayer, estado: 'CERRADA' } }],
  usuarios: [{ id: TEC, nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }], trabajo_tipos: CATALOGO_TIPOS.map((x) => ({ ...x })),
  ajustes_empresa: [{ tecnico_predeterminado_id: null }], eventos: [],
})
function montar(ruta = '/trabajos', { rol = 'administracion', fallaParadas = false } = {}) {
  const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: { nombre: 'Persona ficticia', rol, activo: true },
    rpc: async (fn) => (fn === 'fn_trabajo_anular' ? { data: null, error: { code: 'P0001', message: 'Falta la clave de la operación' }, status: 400 } : { data: null, error: null, status: 200 }) })
  if (fallaParadas) {
    const de = f.from as unknown as { getMockImplementation(): (t: string) => unknown; mockImplementation(fn: (t: string) => unknown): void }
    const base = de.getMockImplementation()
    de.mockImplementation((x: string) => (x === 'paradas' ? consultaFalsa([], 'fallo ficticio') : base(x)))
  }
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const fila = (c: string) => within(screen.getByRole('link', { name: `Abrir el trabajo ${c}` }).closest('tr') as HTMLElement)

beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
afterEach(() => { vi.unstubAllGlobals() })

describe('El botón principal según dónde están los equipos', () => {
  it('en la lista, cada fila lo suyo, con una sola lectura de paradas', async () => {
    const f = montar()
    await screen.findByText('5 trabajos abiertos')
    const programar = await fila('T-00081').findByRole('link', { name: 'Programar recogida' })
    expect(programar).toHaveAttribute('href', '/salidas/nueva?planes=9001-01-01')
    expect(fila('T-00081').getByText(`Recogida aplazada el ${dm(ayer)}: centro cerrado`)).toBeInTheDocument()
    expect(fila('T-00081').getByRole('link', { name: 'Han llegado al taller' })).toHaveClass('secundario')
    expect(fila('T-00082').getByRole('link', { name: `Ver la salida del ${dm(manana)}` })).toHaveAttribute('href', '/salidas/72')
    expect(fila('T-00083').getByRole('link', { name: 'Dar entrada al taller (2)' })).toHaveAttribute('href', '/trabajos/83/recogida')
    expect(fila('T-00084').getByRole('link', { name: 'Han llegado al taller' })).not.toHaveClass('secundario')
    expect(fila('T-00084').queryByRole('link', { name: 'Programar recogida' })).toBeNull()
    expect(fila('T-00084').getByText(/Trabajo sin plan/)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Dar entrada/ })).toHaveLength(1)
    expect(f.from.mock.calls.filter(([x]) => x === 'paradas')).toHaveLength(1)
  })
  it('si las salidas no se pueden leer, no ofrece programar y lo dice', async () => {
    montar('/trabajos', { fallaParadas: true })
    await screen.findByText('5 trabajos abiertos')
    expect(await fila('T-00081').findByText(/No se han podido leer las salidas/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Programar recogida' })).toBeNull()
    expect(fila('T-00081').getByRole('link', { name: 'Han llegado al taller' })).toBeInTheDocument()
  })
  it('la ficha enseña lo mismo en «Qué toca ahora»', async () => {
    montar('/trabajos/82', { rol: 'oficina' })
    const ahora = await screen.findByRole('group', { name: 'Siguiente paso' })
    expect(await within(ahora).findByRole('link', { name: `Ver la salida del ${dm(manana)}` })).toBeInTheDocument()
    expect(within(ahora).getByRole('link', { name: 'Han llegado al taller' })).toHaveAttribute('href', '/trabajos/82/recogida')
  })
})

describe('Diseño nuevo de la lista: no se pierde nada', () => {
  it('cabecera con lo útil, tipos con su «+», pestañas, filtros, buscador y los datos de cada fila', async () => {
    montar()
    await screen.findByText('5 trabajos abiertos')
    const dato = (e: string) => screen.getByText(e, { selector: 'dt' }).closest('.fv-dato') as HTMLElement
    expect(dato('Abiertos')).toHaveTextContent('5')
    expect(dato('Listos para cerrar')).toHaveTextContent('0')
    expect(dato('Equipos por entregar')).toHaveTextContent('3En 1 trabajo')
    expect(screen.getByRole('link', { name: 'Nuevo trabajo' })).toHaveAttribute('href', '/trabajos/nuevo')
    expect(screen.getByRole('link', { name: 'Nuevo trabajo de Mantenimiento' })).toBeInTheDocument()
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(['Tablero', 'Abiertos · 5', 'Cerrados', 'Taller'])
    expect(screen.getByLabelText('Buscar')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Listos para cerrar/ })).toBeInTheDocument()
    const f = fila('T-00085')
    for (const x of ['Cliente ficticio 9001', 'Centro ficticio 01', '3 terminados, por entregar', 'Todo terminado', '3 por entregar', 'Técnico ficticio', '1 día']) expect(f.getByText(x)).toBeInTheDocument()
    expect(f.getByRole('link', { name: '9001-05-01' })).toBeInTheDocument()
    expect(f.getByRole('progressbar')).toBeInTheDocument()
    expect(await fila('T-00084').findByRole('button', { name: /Asignar técnico/ })).toBeInTheDocument()
    // La tarjeta de la cabecera filtra como la casilla.
    await userEvent.click(within(dato('Trabajos sin técnico')).getByRole('link'))
    expect(await screen.findByText('1 de 5 trabajos abiertos')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Solo sin técnico' })).toBeChecked()
  })
})

describe('Anular y dar de baja, en rojo', () => {
  it('«Anular trabajo» abre con borde rojo; ni «Seguir» ni «Cancelar» van en rojo; el que confirma, relleno', async () => {
    montar()
    await screen.findByText('5 trabajos abiertos')
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Anular trabajo' })).toHaveLength(5))
    const f = fila('T-00085')
    expect(f.getByRole('button', { name: 'Anular trabajo' })).toHaveClass('secundario', 'peligro')
    await userEvent.click(f.getByRole('button', { name: 'Anular trabajo' }))
    expect(f.getByRole('button', { name: 'Cancelar' })).not.toHaveClass('peligro')
    await userEvent.type(f.getByRole('textbox'), 'Motivo ficticio')
    await userEvent.click(f.getByRole('button', { name: 'Seguir' }))
    expect(f.getByRole('button', { name: 'Sí, anular el trabajo' }).className).toBe('peligro')
  })
  it('su aspecto está en un solo fichero, con contraste AA', () => {
    const css = readFileSync('src/estilos/botones-peligro.css', 'utf8')
    expect(css).toMatch(/button\.secundario\.peligro[^{]*\{ background: #fff; border-color: var\(--color-marca-oscuro\); color: var\(--color-marca-oscuro\)/)
    expect(css).toMatch(/:not\(\.secundario\):not\(:disabled\) \{ background: var\(--color-marca-oscuro\);[^}]*color: #fff/)
    const hex = /--color-marca-oscuro: #([0-9a-f]{6})/.exec(readFileSync('src/tokens.css', 'utf8'))![1]
    const [r, g, b] = [0, 2, 4].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
    expect(1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)).toBeGreaterThan(4.5)
  })
})
