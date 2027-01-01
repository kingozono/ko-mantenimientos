// El aviso del cliente en las pantallas del técnico y lo que queda por decidir en la oficina (01/01/2027). Datos ficticios.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasEntrega } from '../pruebas/entregaFicticia'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const YO = '00000000-0000-4000-8000-000000000001'
const AVISO = { id: 7, trabajo_id: 71, tipo: 'INCIDENCIA', estado: 'ABIERTO', descripcion: 'El equipo hace ruido', quien_llama: null, recibido_en: '2026-12-10T10:00:00Z', respuesta: null, respuesta_nota: null }
function montar(ruta: string, rol: string, tablas: Record<string, unknown[]>, mas: Partial<NonNullable<Parameters<typeof clienteFalso>[0]>> = {}, almacen = new AlmacenMemoria()) {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol, activo: true },
    rpc: (async () => ({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 })) as never, ...mas })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { almacen, f }
}
const respuestas = async (a: AlmacenMemoria) => (await a.todas()).filter((x) => x.operacion === 'aviso_responder').map((x) => x.args)
beforeEach(() => { localStorage.clear(); vi.stubEnv('VITE_SUPABASE_URL', 'https://ejemplo.supabase.co') })

describe('Aviso del cliente (técnico)', () => {
  it('en la entrega se ve y se contesta; «Sigue igual» pide qué pasa', async () => {
    const { almacen } = montar('/trabajos/71/entrega', 'tecnico', { ...tablasEntrega(), avisos: [AVISO] })
    const caja = await screen.findByRole('region', { name: 'Aviso del cliente' })
    expect(caja).toHaveTextContent('El equipo hace ruido')
    expect(screen.getByRole('note')).toHaveTextContent('Falta decir arriba')
    await userEvent.click(within(caja).getByRole('radio', { name: 'Sigue igual' }))
    await userEvent.click(within(caja).getByRole('button', { name: 'Guardar la respuesta' }))
    expect(within(caja).getByRole('alert')).toHaveTextContent('Escribe qué pasa')
    expect(await respuestas(almacen)).toEqual([])
    await userEvent.click(within(caja).getByRole('radio', { name: 'No se ha notado el fallo' }))
    await userEvent.type(within(caja).getByLabelText('Nota (opcional)'), 'Probado, sin ruido')
    await userEvent.click(within(caja).getByRole('button', { name: 'Guardar la respuesta' }))
    await waitFor(async () => expect(await respuestas(almacen)).toEqual([{ aviso_id: 7, trabajo_id: 71, respuesta: 'NO_SE_NOTA', nota: 'Probado, sin ruido' }]))
    expect(await within(caja).findByText('No se ha notado el fallo')).toBeInTheDocument()
    expect(screen.queryByText(/Falta decir arriba/)).toBeNull()
  })

  it('si el aviso pasó a otro trabajo, la respuesta del anterior no vale: se vuelve a preguntar', async () => {
    const almacen = new AlmacenMemoria()
    await almacen.guardar({ clave: '00000000-0000-4000-8000-0000000000f1', operacion: 'aviso_responder', args: { aviso_id: 7, trabajo_id: 60, respuesta: 'SIGUE', nota: 'x' },
      hecho_en: new Date().toISOString(), usuario_id: YO, descripcion: 'Respuesta', orden: 1, estado: 'REGISTRADA', intentos: 1, enviada_en: new Date().toISOString() })
    montar('/trabajos/71/entrega', 'tecnico', { ...tablasEntrega(), avisos: [AVISO] }, {}, almacen)
    expect(within(await screen.findByRole('region', { name: 'Aviso del cliente' })).getAllByRole('radio')).toHaveLength(3)
  })

  it('si los equipos pasaron a otro trabajo, el aviso se ve y se contesta desde el que los tiene', async () => {
    const t = tablasEntrega() as Record<string, Record<string, unknown>[]>
    const { almacen } = montar('/trabajos/71/entrega', 'tecnico', { ...t, trabajos: [{ ...(t.trabajos ?? []).find((x) => x.id === 71), id: 71, trabajo_origen_id: 60 }], avisos: [{ ...AVISO, trabajo_id: 60 }] })
    const caja = await screen.findByRole('region', { name: 'Aviso del cliente' })
    await userEvent.click(within(caja).getByRole('radio', { name: 'Resuelto' }))
    await userEvent.click(within(caja).getByRole('button', { name: 'Guardar la respuesta' }))
    await waitFor(async () => expect(await respuestas(almacen)).toEqual([{ aviso_id: 7, trabajo_id: 60, respuesta: 'RESUELTO', nota: null }]))
  })

  it('en la recogida se ve, sin preguntar; y en un pedido de mantenimiento no se pregunta nunca', async () => {
    montar('/trabajos/71/recogida', 'tecnico', { ...tablasEntrega(), avisos: [AVISO] })
    const caja = await screen.findByRole('region', { name: 'Aviso del cliente' })
    expect(within(caja).queryByRole('radio')).toBeNull()
    cleanup()
    montar('/trabajos/71/entrega', 'tecnico', { ...tablasEntrega(), avisos: [{ ...AVISO, tipo: 'PEDIDO_MANTENIMIENTO' }] })
    const pedido = await screen.findByRole('region', { name: 'Aviso del cliente' })
    expect(pedido).toHaveTextContent('El cliente pidió el mantenimiento')
    expect(within(pedido).queryByRole('radio')).toBeNull()
  })

  it('sin cobertura se sigue viendo lo último leído', async () => {
    montar('/trabajos/71/entrega', 'tecnico', { ...tablasEntrega(), avisos: [AVISO] })
    await screen.findByRole('region', { name: 'Aviso del cliente' })
    cleanup()
    localStorage.setItem('ko-mto-perfil', JSON.stringify({ id: YO, nombre: 'Persona ficticia', rol: 'tecnico' }))
    montar('/trabajos/71/entrega', 'tecnico', tablasEntrega(), { sinRed: true })
    expect(await screen.findByRole('region', { name: 'Aviso del cliente' })).toHaveTextContent('El equipo hace ruido')
  })

  it('sin la migración en la base no sale nada', async () => {
    montar('/trabajos/71/entrega', 'tecnico', { ...tablasEntrega(), avisos: [AVISO] }, { sinColumna: { tabla: 'avisos', columna: 'respuesta' } })
    await screen.findByRole('button', { name: 'Entregar 2 de 2' })
    expect(screen.queryByRole('region', { name: 'Aviso del cliente' })).toBeNull()
  })
})

describe('Avisos por decidir (oficina)', () => {
  const fila = { ...AVISO, plan_id: '9001-01-01', centro_id: 1, cliente_codigo: '9001', cliente: 'Cliente ficticio', centro_numero: '01', centro: 'Centro ficticio', poblacion: null,
    telefono: null, presupuesto_enviado_en: null, resolucion: null, cerrado_en: null, dias_abierto: 3, enganchado: true, respuesta: 'SIGUE', respuesta_nota: 'Falta el ventilador',
    por_decidir_desde: '2026-12-31T10:00:00Z' }
  it('la lista dice qué contestó el técnico y qué se puede hacer', async () => {
    montar('/avisos', 'oficina', { v_avisos: [fila] })
    const a = await screen.findByRole('listitem', { name: 'Aviso 7' })
    expect(a).toHaveTextContent('Por decidir')
    expect(a).toHaveTextContent('El técnico dice: Sigue igual. Falta el ventilador')
    expect(a).toHaveTextContent('Abre otro trabajo (el aviso pasa a él) o cierra el aviso')
  })
  it('y sale en «Me toca decidir» del Panel', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
    try {
      montar('/', 'oficina', { v_avisos: [fila] })
      expect(await screen.findByRole('link', { name: /Avisos del cliente por decidir/ })).toHaveAttribute('href', '/avisos')
    } finally { vi.unstubAllGlobals() }
  })
})
