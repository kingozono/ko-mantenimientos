// Marcas por parada (#204): «pedido hecho / sin pedido» y «visita confirmada / sin confirmar». Datos ficticios.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { tablasLlamadas } from '../pruebas/llamadasFicticias'
import { leerPedidosPrevios, pedidosQueFaltan, SIN_PEDIDOS, textoPedido, textoPedidoPrevio, textoVisita, tienePedido } from '../lib/pedidoParada'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const parada = (plan: string) => screen.getByRole('listitem', { name: `Parada ${plan}` })

function montar(ruta: string, tablas: Record<string, unknown[]>) {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}

describe('Marcas de pedido en Confirmar visitas', () => {
  it('con trabajo abierto del plan y líneas sin anular: «Pedido hecho»; sin ellas, o anuladas: «Sin pedido»; no bloquea confirmar', async () => {
    const tablas = tablasLlamadas() as Record<string, unknown[]>
    tablas.trabajos = [
      { id: 501, plan_id: '9001-01-01', estado: 'ABIERTO' },
      { id: 502, plan_id: '9001-02-01', estado: 'ABIERTO' },
    ]
    tablas.pedido_lineas = [
      { id: 1, trabajo_id: 501, anulada: false },
      { id: 2, trabajo_id: 502, anulada: true },
    ]
    tablas.v_pedidos_ficheros_importables = [{ fichero_id: 1, estado: 'GENERADO', trabajo_ids: [501, 502] }]
    montar('/llamadas?fecha=2026-12-03', tablas)
    await screen.findByRole('listitem', { name: 'Parada 9001-01-01' })
    expect(await within(parada('9001-01-01')).findByText('Pedido hecho')).toBeInTheDocument()
    expect(within(parada('9001-02-01')).getByText('Sin pedido')).toBeInTheDocument()
    expect(within(parada('9001-01-01')).getByRole('button', { name: 'Confirmada' })).toBeEnabled()
    expect(within(parada('9001-02-01')).getByRole('button', { name: 'Confirmada' })).toBeEnabled()
  })

  it('con el fichero retirado (ANULADO), el pedido ya no cuenta como hecho; importado o generado sí', async () => {
    const tablas = tablasLlamadas() as Record<string, unknown[]>
    // 9001-01-01 y 9001-03-01 sin trabajo en la parada (se usa el trabajo abierto del plan); 9001-02-01 lleva el trabajo 7.
    tablas.trabajos = [
      { id: 501, plan_id: '9001-01-01', estado: 'ABIERTO' },
      { id: 503, plan_id: '9001-03-01', estado: 'ABIERTO' },
    ]
    tablas.pedido_lineas = [501, 7, 503].map((t, i) => ({ id: i + 1, trabajo_id: t, anulada: false }))
    tablas.v_pedidos_ficheros_importables = [
      { fichero_id: 1, estado: 'ANULADO', trabajo_ids: [501] },
      { fichero_id: 2, estado: 'IMPORTADO_LIDER', trabajo_ids: [7] },
      { fichero_id: 3, estado: 'GENERADO', trabajo_ids: [503] },
    ]
    montar('/llamadas?fecha=2026-12-03', tablas)
    await screen.findByRole('listitem', { name: 'Parada 9001-01-01' })
    expect(await within(parada('9001-02-01')).findByText('Pedido hecho')).toBeInTheDocument()
    expect(within(parada('9001-01-01')).getByText('Sin pedido')).toBeInTheDocument()
    expect(within(parada('9001-03-01')).getByText('Pedido hecho')).toBeInTheDocument()
  })

  it('si no se pueden leer los pedidos, no se muestra ninguna marca de pedido y la pantalla sigue', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: tablasLlamadas(), perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    const desde = f.from.getMockImplementation()!
    f.from.mockImplementation((t: string) => (t === 'pedido_lineas' || t === 'trabajos' ? consultaFalsa([], 'sin acceso') : desde(t)))
    render(<MemoryRouter initialEntries={['/llamadas?fecha=2026-12-03']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    await screen.findByRole('listitem', { name: 'Parada 9001-01-01' })
    await waitFor(() => expect(f.from).toHaveBeenCalledWith('trabajos'))
    expect(screen.queryByText('Pedido hecho')).not.toBeInTheDocument()
    expect(screen.queryByText('Sin pedido')).not.toBeInTheDocument()
  })
})

describe('Pedidos de una salida (30/12/2026)', () => {
  it('salida de entregas: lo ya pedido no se ofrece; lo que falta se pide desde su trabajo, nunca desde el plan', () => {
    const h = { trabajos: new Set([26, 33]), planes: new Set<string>(), abiertos: new Map([
      ['9001-05-01', [{ id: 41, tipo: 'MANTENIMIENTO', pedido: false }, { id: 42, tipo: 'REPARACION', pedido: false }]],
      ['9001-09-01', [{ id: 51, tipo: 'MANTENIMIENTO', pedido: false }, { id: 52, tipo: 'REPARACION', pedido: true }]]]) }
    const p = (trabajo_id: number | null, accion: string, plan_id = '9001-01-01', extra = {}) => ({ trabajo_id, accion, plan_id, ...extra })
    expect(pedidosQueFaltan(h, [p(26, 'ENTREGA'), p(33, 'RECOGIDA')])).toEqual({ trabajos: [], planes: [] })
    expect(pedidosQueFaltan(h, [p(26, 'ENTREGA'), p(35, 'ENTREGA')])).toEqual({ trabajos: [35], planes: [] })
    // Plan con mantenimiento y reparación abiertos: el de la acción de la parada, y con su propio pedido.
    expect(pedidosQueFaltan(h, [p(null, 'REPARACION', '9001-05-01')]).trabajos).toEqual([42])
    expect(pedidosQueFaltan(h, [p(null, 'RECOGIDA', '9001-09-01')]).trabajos).toEqual([51])
    expect(pedidosQueFaltan(h, [p(null, 'REPARACION', '9001-09-01')])).toEqual({ trabajos: [], planes: [] })
    expect(pedidosQueFaltan(h, [p(null, 'RECOGIDA', '9001-05-01'), p(null, 'RECOGIDA', '9001-06-01'), p(null, 'ENTREGA', '9001-07-01'),
      p(null, 'RECOGIDA', '9001-08-01', { cancelada_en: '2026-12-30' })])).toEqual({ trabajos: [41], planes: ['9001-06-01'] })
  })

  it('un mantenimiento cerrado hace poco con pedido también se avisa; uno antiguo, no', async () => {
    const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString()
    const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true }, tablas: {
      trabajos: [{ id: 26, plan_id: '9001-01-01', estado: 'CERRADO', tipo: 'MANTENIMIENTO', cerrado_en: hace(1) },
        { id: 5, plan_id: '9001-02-01', estado: 'CERRADO', tipo: 'MANTENIMIENTO', cerrado_en: hace(300) }],
      pedido_lineas: [{ id: 1, trabajo_id: 26, anulada: false }, { id: 2, trabajo_id: 5, anulada: false }],
      v_pedidos_ficheros_importables: [{ fichero_id: 1, nombre_fichero: 'F1.txt', generado_en: hace(2), estado: 'IMPORTADO_LIDER', trabajo_ids: [26, 5] }] } })
    const m = await leerPedidosPrevios(f.cliente, ['9001-01-01', '9001-02-01'])
    expect([...m.keys()]).toEqual(['9001-01-01'])
    expect(m.get('9001-01-01')).toMatchObject({ trabajo_id: 26, cerrado: true })
    expect(textoPedidoPrevio(m.get('9001-01-01')!)).toMatch(/se abre otro mantenimiento y se pide otra vez/)
  })
})

describe('Marcas (lógica)', () => {
  it('la visita: confirmada, sin respuesta, aplazada o sin confirmar', () => {
    expect(textoVisita('CONFIRMADA').texto).toBe('Visita confirmada')
    expect(textoVisita('SIN_RESPUESTA').texto).toBe('Visita sin respuesta')
    expect(textoVisita('APLAZADA').texto).toBe('Visita aplazada')
    expect(textoVisita('PENDIENTE').texto).toBe('Visita sin confirmar')
    expect(textoVisita(undefined).texto).toBe('Visita sin confirmar')
  })
  it('el pedido: por trabajo de la parada o, sin trabajo, por el trabajo abierto del plan', () => {
    const h = { trabajos: new Set([7]), planes: new Set(['9001-03-01']) }
    expect(tienePedido(h, { plan_id: '9001-01-01', trabajo_id: 7 })).toBe(true)
    expect(tienePedido(h, { plan_id: '9001-03-01', trabajo_id: null })).toBe(true)
    expect(tienePedido(h, { plan_id: '9001-03-01', trabajo_id: 8 })).toBe(false)
    expect(tienePedido(SIN_PEDIDOS, { plan_id: '9001-03-01', trabajo_id: null })).toBe(false)
    expect(textoPedido(null, { plan_id: '9001-03-01', trabajo_id: null })).toBeNull()
  })
})
