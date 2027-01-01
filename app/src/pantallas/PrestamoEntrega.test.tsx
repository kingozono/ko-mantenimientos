// Dejar otro equipo en lugar del terminado, recoger el prestado y confirmar el trabajo que abre el técnico (01/01/2027). Datos ficticios.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { hoyEnEspana } from '../lib/fechas'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasEntrega } from '../pruebas/entregaFicticia'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
type Opciones = NonNullable<Parameters<typeof clienteFalso>[0]>
function montar(ruta: string, rol: string, tablas: Record<string, unknown[]>, mas: Partial<Opciones> = {}) {
  const almacen = new AlmacenMemoria()
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol, activo: true },
    rpc: (async () => ({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 })) as never, ...mas })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { almacen, f }
}
const ops = async (a: AlmacenMemoria) => (await a.todas()).map((x) => [x.operacion, x.args])
beforeEach(() => { localStorage.clear(); vi.stubEnv('VITE_SUPABASE_URL', 'https://ejemplo.supabase.co') })

describe('Entrega: dejar otro en su lugar', () => {
  it('pregunta si se queda o es un préstamo, lo anota y ese equipo deja de ofrecerse para entregar', async () => {
    const { almacen } = montar('/trabajos/71/entrega', 'tecnico', { ...tablasEntrega(), equipos_prestamos: [] })
    await userEvent.click((await screen.findAllByRole('button', { name: /^Dejar otro en su lugar/ }))[0])
    const form = screen.getByRole('form', { name: /^Dejar otro en lugar de/ })
    await userEvent.type(within(form).getByLabelText('Modelo del equipo que dejas'), 'Modelo ficticio')
    await userEvent.type(within(form).getByLabelText('Número de serie del que dejas'), 'FIC-900')
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar el equipo que dejas' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Indica si el equipo que dejas se queda')
    expect(await ops(almacen)).toEqual([])
    await userEvent.click(within(form).getByRole('radio', { name: /es un préstamo/ }))
    expect(form).toHaveTextContent('El original sigue por entregar')
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar el equipo que dejas' }))
    await waitFor(async () => expect(await ops(almacen)).toHaveLength(1))
    expect((await ops(almacen))[0]).toEqual(['trabajo_entregar_otro', expect.objectContaining({ trabajo_id: 71, numero_serie: 'FIC-900', cobertura: 'TEMPORAL', fecha: hoyEnEspana() })])
    expect(await screen.findByText('Has dejado otro en su lugar: anotado.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /de 1$/ })).toBeInTheDocument()
  })

  it('con un prestado en el centro: lo dice, se recoge y no se ofrece dejar otro más', async () => {
    const t = tablasEntrega() as Record<string, Record<string, unknown>[]>
    const fila = t.trabajo_equipos.find((x) => x.trabajo_id === 71 && x.situacion === 'TERMINADO' && x.equipo_id != null)!
    const { almacen } = montar('/trabajos/71/entrega', 'tecnico', { ...t, equipos: [...(t.equipos ?? []), { id: 990, modelo: 'Modelo ficticio', numero_serie: 'FIC-990' }],
      equipos_prestamos: [{ id: 5, trabajo_id: 71, trabajo_equipo_id: fila.id, equipo_prestado_id: 990, dejado_en: '2026-12-30', recogido_en: null }] })
    await userEvent.click(await screen.findByRole('button', { name: /^Recoger el prestado/ }))
    await waitFor(async () => expect(await ops(almacen)).toEqual([['prestamo_recoger', { trabajo_id: 71, prestamo_id: 5, fecha: hoyEnEspana() }]]))
    expect(await screen.findByText('Recogida del prestado anotada.')).toBeInTheDocument()
  })

  it('sin cobertura, el prestado visto antes se sigue viendo y se puede recoger', async () => {
    const t = tablasEntrega() as Record<string, Record<string, unknown>[]>
    const fila = t.trabajo_equipos.find((x) => x.trabajo_id === 71 && x.situacion === 'TERMINADO' && x.equipo_id != null)!
    montar('/trabajos/71/entrega', 'tecnico', { ...t, equipos_prestamos: [{ id: 5, trabajo_id: 71, trabajo_equipo_id: fila.id, equipo_prestado_id: 990, dejado_en: '2026-12-30', recogido_en: null }] })
    await screen.findByRole('button', { name: /^Recoger el prestado/ })
    cleanup()
    localStorage.setItem('ko-mto-perfil', JSON.stringify({ id: '00000000-0000-4000-8000-000000000001', nombre: 'Persona ficticia', rol: 'tecnico' }))
    const { almacen } = montar('/trabajos/71/entrega', 'tecnico', t, { sinRed: true })
    await userEvent.click(await screen.findByRole('button', { name: /^Recoger el prestado/ }))
    await waitFor(async () => expect(await ops(almacen)).toEqual([['prestamo_recoger', { trabajo_id: 71, prestamo_id: 5, fecha: hoyEnEspana() }]]))
  })

  it('si el original se rectifica (su fila es otra), el prestado se sigue pudiendo recoger', async () => {
    montar('/trabajos/71/entrega', 'tecnico', { ...tablasEntrega(), equipos_prestamos: [{ id: 5, trabajo_id: 71, trabajo_equipo_id: 99999, equipo_prestado_id: 990, equipo_original_id: 99998, dejado_en: '2026-12-30', recogido_en: null }] })
    expect(await screen.findByRole('button', { name: /^Recoger el prestado/ })).toBeEnabled()
  })

  it('sin la migración en la base no se ofrece', async () => {
    montar('/trabajos/71/entrega', 'tecnico', tablasEntrega(), { sinColumna: { tabla: 'equipos_prestamos', columna: 'id' } })
    await screen.findByRole('button', { name: 'Entregar 2 de 2' })
    expect(screen.queryByRole('button', { name: /Dejar otro/ })).toBeNull()
  })
})

describe('Confirmar el trabajo que abre el técnico', () => {
  const TEC = '00000000-0000-4000-8000-0000000000aa'
  const tablas = (pendiente: boolean) => ({
    trabajos: [{ id: 11, plan_id: null, tipo: 'REPARACION', estado: 'ABIERTO', donde_se_hace: 'TALLER', tecnico_id: TEC, abierto_en: '2026-12-30T09:00:00Z', cerrado_en: null, notas: null, planes: null }],
    usuarios: [{ id: TEC, nombre: 'Técnico ficticio' }],
    trabajo_alcance: [{ id: 1, trabajo_id: 11, tipo_registro: 'INICIAL', descripcion: 'No enciende' }],
    trabajos_por_confirmar: pendiente ? [{ trabajo_id: 11, abierto_por: TEC, abierto_en: '2026-12-30T09:00:00Z', confirmado_en: null }] : [],
  })
  it('la ficha dice quién lo abrió y qué escribió, y «Confirmar trabajo» llama a la base', async () => {
    const { f } = montar('/trabajos/11', 'oficina', tablas(true), { rpc: (async () => ({ data: 11, error: null, status: 200 })) as never })
    expect(await screen.findByText('«No enciende»')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar trabajo' }))
    await waitFor(() => expect(f.rpc.mock.calls.filter(([fn]) => fn === 'fn_trabajo_confirmar').map(([, a]) => a)).toEqual([
      expect.objectContaining({ p_trabajo_id: 11, p_origen: 'OFICINA' })]))
  })
  it('si no lo abrió un técnico, no sale', async () => {
    montar('/trabajos/11', 'oficina', tablas(false))
    await screen.findByRole('heading', { level: 1, name: 'T-00011' })
    expect(screen.queryByRole('button', { name: 'Confirmar trabajo' })).toBeNull()
  })
  it('el Panel lo pone en «Me toca decidir», con enlace a su ficha', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
    try {
      montar('/', 'oficina', tablas(true))
      expect(await screen.findByRole('link', { name: /Trabajos del técnico por confirmar/ })).toHaveAttribute('href', '/trabajos/11')
    } finally { vi.unstubAllGlobals() }
  })
})
