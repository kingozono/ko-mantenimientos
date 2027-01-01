// Pasar equipos de un trabajo a otro (propuesta aprobada el 01/01/2027). Datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { destinosDe, equiposPasables, leerDestinos, leerPases } from '../lib/pasarEquipos'
import type { FilaParaTerminar } from '../lib/terminarTrabajo'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const planes = (centro: number) => ({ centro_id: centro, centros: { id: centro, nombre: `Centro ficticio ${centro}`, clientes: { nombre: 'Cliente ficticio 9001' } } })
const trabajo = (id: number, tipo: string, plan: string | null, centro: number, estado = 'ABIERTO') => ({ id, plan_id: plan, centro_id: centro, tipo, estado,
  donde_se_hace: 'TALLER', tecnico_id: null, abierto_en: '2026-12-20T09:00:00Z', cerrado_en: null, notas: null, planes: plan ? planes(centro) : null })
const eq = (id: number) => ({ id, modelo: 'Generador ficticio', numero_serie: `FIC-${id}`, activo: true, baja_motivo: null })
const fila = (id: number, t: number, equipo: number | null, situacion: string, mas = {}) => ({ id, trabajo_id: t, equipo_id: equipo, cantidad: 1, situacion,
  anulado: false, recibido_en: '2026-12-21T09:00:00Z', trasladado_a: null, traslado_de: null, equipos: equipo ? eq(equipo) : null, ...mas })

const tablas = () => ({
  trabajos: [trabajo(11, 'REPARACION', '9001-01-01', 7), trabajo(12, 'MANTENIMIENTO', '9001-01-02', 7), trabajo(13, 'MANTENIMIENTO', '9001-02-01', 8),
    trabajo(14, 'MTP', null, 7), trabajo(15, 'REPARACION', null, 7), trabajo(16, 'MTP', null, 7)],
  planes: [{ id: '9001-01-01', centro_id: 7, activo: true }, { id: '9001-01-02', centro_id: 7, activo: true }, { id: '9001-01-03', centro_id: 7, activo: false },
    { id: '9001-02-01', centro_id: 8, activo: true }],
  servicios: [{ trabajo_id: 16, resultado: 'REALIZADO', anulado: false }],
  usuarios: [], eventos: [],
  trabajo_equipos: [fila(1, 11, 101, 'EN_TALLER'), fila(2, 11, 102, 'TERMINADO'), fila(3, 11, 103, 'EN_CLIENTE', { recibido_en: null }), fila(4, 11, null, 'EN_TALLER', { cantidad: 2 }),
    fila(5, 12, 104, 'EN_TALLER'), fila(6, 14, 105, 'ENTREGADO')],
})
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>
function montar(ruta: string, { rol = 'oficina', rpc, t = tablas() as Record<string, unknown[]> }: { rol?: string; rpc?: Rpc; t?: Record<string, unknown[]> } = {}) {
  const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol, activo: true },
    rpc: async (fn, args) => (rpc && /trasladar|trabajo_abrir/.test(fn) ? rpc(fn, args) : { data: null, error: null, status: 200 }) })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const llamadas = (f: ReturnType<typeof clienteFalso>) => f.rpc.mock.calls.filter(([fn]) => /trasladar|trabajo_abrir/.test(fn))
const abrirForm = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Pasar equipos a otro trabajo' }))
  return screen.getByRole('form', { name: /Pasar equipos de T-00011/ })
}

describe('reglas', () => {
  it('solo los pares que admite la base', () => {
    expect(destinosDe('REPARACION')).toEqual(['MANTENIMIENTO', 'MTP'])
    for (const x of ['MANTENIMIENTO', 'MTP', 'INC']) expect(destinosDe(x)).toEqual(['REPARACION'])
    for (const x of ['INS', 'DES', 'DIA', 'INT']) expect(destinosDe(x)).toEqual([])
  })
  it('solo lo que está en el taller o de camino, identificado y de alta', () => {
    const f = (equipo_id: number | null, situacion: string, mas: Partial<FilaParaTerminar> = {}): FilaParaTerminar =>
      ({ equipo_id, situacion, cantidad: 1, recibido_en: null, anulado: false, equipo: equipo_id ? eq(equipo_id) : null, ...mas })
    const filas = [f(1, 'RECOGIDO'), f(2, 'EN_TALLER'), f(3, 'TERMINADO'), f(4, 'ENTREGADO'), f(5, 'EN_CLIENTE'), f(6, 'TRASLADADO'), f(7, 'EN_TALLER', { anulado: true }),
      f(8, 'EN_TALLER', { equipo: { ...eq(8), activo: false } }), f(null, 'EN_TALLER', { cantidad: 3 }), f(null, 'EN_CLIENTE', { cantidad: 9 })]
    expect(equiposPasables(filas, 'TALLER').equipos.map((e) => e.id)).toEqual([1, 2, 3])
    expect(equiposPasables(filas, 'TALLER').sinIdentificar).toBe(3)
    // En el centro del cliente, «terminado» es hecho allí: no está en el taller.
    expect(equiposPasables(filas, 'CENTRO').equipos.map((e) => e.id)).toEqual([1, 2])
  })
  it('destinos: los abiertos del mismo centro sin servicio hecho, y abrir uno solo en planes activos sin mantenimiento abierto', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: tablas() })
    expect((await leerDestinos(f.cliente, 11)).map((d) => d.clave)).toEqual(['t12', 't14', 'nMANTENIMIENTO-9001-01-01', 'nMTP'])
    expect((await leerDestinos(f.cliente, 12)).map((d) => d.clave)).toEqual(['t11', 't15', 'nREPARACION'])
  })
  it('si falla una lectura, se dice: no se ofrece una lista a medias', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: tablas(), errorTabla: 'servicios' })
    await expect(leerDestinos(f.cliente, 11)).rejects.toThrow()
  })
  it('de dónde vienen y a dónde han ido', async () => {
    const t = tablas()
    t.trabajo_equipos = [fila(1, 11, 101, 'TRASLADADO', { trasladado_a: 9 }), fila(9, 12, 101, 'EN_TALLER', { traslado_de: 1 })]
    const f = clienteFalso({ sesionInicial: true, tablas: t })
    expect(await leerPases(f.cliente, 11)).toEqual({ a: [{ trabajoId: 12, equipos: 1 }], de: [] })
    expect(await leerPases(f.cliente, 12)).toEqual({ a: [], de: [{ trabajoId: 11, equipos: 1 }] })
  })
})

describe('en la ficha del trabajo', () => {
  it('a un trabajo que ya existe: se marca, se confirma viendo lo que cambia y se llama a la base una vez', async () => {
    const f = montar('/trabajos/11', { rpc: async () => ({ data: 12, error: null, status: 200 }) })
    const form = await abrirForm()
    expect(within(form).getByRole('button', { name: 'Seguir' })).toBeDisabled()
    expect(within(form).getByText(/2 equipos sin identificar/)).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('checkbox', { name: /FIC-102 · terminado/ }))
    await userEvent.click(await within(form).findByRole('radio', { name: 'T-00012 · Mantenimiento, plan 9001-01-02' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Seguir' }))
    expect(llamadas(f)).toHaveLength(0)
    expect(form).toHaveTextContent('1 equipo pasa de T-00011 a T-00012')
    expect(form).toHaveTextContent('aunque aquí conste como terminado')
    await userEvent.click(within(form).getByRole('button', { name: 'Sí, pasar' }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(1))
    expect(llamadas(f)[0]).toEqual(['fn_trabajo_trasladar', expect.objectContaining({ p_trabajo_origen_id: 11, p_trabajo_destino_id: 12, p_equipos: [102], p_origen: 'OFICINA' })])
  })
  it('a uno nuevo: se abre en la misma operación, enlazado al de origen', async () => {
    const f = montar('/trabajos/11', { rpc: async () => ({ data: 30, error: null, status: 200 }) })
    const form = await abrirForm()
    for (const c of within(form).getAllByRole('checkbox')) await userEvent.click(c)
    await userEvent.click(await within(form).findByRole('radio', { name: 'Abrir un mantenimiento nuevo, plan 9001-01-01 (el mismo)' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Seguir' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Sí, pasar' }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(1))
    expect(llamadas(f)[0]).toEqual(['fn_trabajo_abrir', expect.objectContaining({ p_plan_id: '9001-01-01', p_tipo: 'MANTENIMIENTO', p_nivel_detalle: 'IDENTIFICADOS',
      p_cantidad: 2, p_equipos: [101, 102], p_centro_id: null, p_trabajo_origen_id: 11 })])
  })
  it('sin respuesta: se repite con la misma clave, y no deja mandar otro distinto', async () => {
    let n = 0
    const f = montar('/trabajos/11', { rpc: async () => (n++ === 0 ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } : { data: 30, error: null, status: 200 }) })
    const form = await abrirForm()
    await userEvent.click(within(form).getByRole('checkbox', { name: /FIC-101/ }))
    await userEvent.click(await within(form).findByRole('radio', { name: 'Abrir un mantenimiento puntual nuevo' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Seguir' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Sí, pasar' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('no se duplicará')
    await userEvent.click(within(form).getByRole('button', { name: 'Volver' }))
    await userEvent.click(within(form).getByRole('checkbox', { name: /FIC-102/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Seguir' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Sí, pasar' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('sin confirmar')
    expect(llamadas(f)).toHaveLength(1)
    await userEvent.click(within(form).getByRole('button', { name: 'Volver' }))
    await userEvent.click(within(form).getByRole('checkbox', { name: /FIC-102/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Seguir' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Sí, pasar' }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(2))
    const claves = llamadas(f).map(([, a]) => (a as { p_clave: string }).p_clave)
    expect(claves[0]).toBe(claves[1])
  })
  it('si la base lo rechaza, se ve el motivo', async () => {
    montar('/trabajos/11', { rpc: async () => ({ data: null, error: { code: 'P0001', message: 'El equipo ya pasó a otro trabajo' }, status: 400 }) })
    const form = await abrirForm()
    await userEvent.click(within(form).getByRole('checkbox', { name: /FIC-101/ }))
    await userEvent.click(await within(form).findByRole('radio', { name: /T-00012/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Seguir' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Sí, pasar' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('El equipo ya pasó a otro trabajo')
  })
  it('no sale si no hay nada en el taller', async () => {
    montar('/trabajos/14')
    await screen.findByRole('heading', { level: 1, name: 'T-00014' })
    await screen.findByText('Entregado')
    expect(screen.queryByRole('button', { name: 'Pasar equipos a otro trabajo' })).toBeNull()
  })
})
