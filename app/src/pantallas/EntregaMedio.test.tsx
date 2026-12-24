// Medio de la entrega (22/12/2026): en mano, lo recoge el cliente en el taller o por mensajería (sin firma, con agencia y
// nº de seguimiento). Datos ficticios 9001: los trabajos de entregaFicticia.ts. Repositorio público: sin datos reales.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasEntrega } from '../pruebas/entregaFicticia'
import { errorEnvio, medioPorDefecto, textoEnvio } from '../lib/entrega'
import { JustificantesTrabajo } from '../componentes/JustificantesTrabajo'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
const FECHA = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)
type Rpc = (fn: string) => Promise<unknown>
/** Servidor con la migración del medio: fn_capacidad_entrega_medio = true; el resto, sin red (las anotaciones quedan pendientes). */
const conMedio: Rpc = async (fn) => fn === 'fn_capacidad_entrega_medio' ? { data: true, error: null, status: 200 } : sinRed
/** Servidor anterior: la función no existe. */
const sinMedio: Rpc = async (fn) => fn === 'fn_capacidad_entrega_medio'
  ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 } : sinRed

/** Trabajo 71 (dos terminados) con el Tipo de SAT del plan indicado. */
function tablas(modalidad: string | null = null) {
  const t = tablasEntrega()
  return { ...t, planes: t.planes.map((p) => p.id === '9001-01-01' ? { ...p, modalidad_sat: modalidad } : p) }
}

function montar(opciones: { rol?: string; rpc?: Rpc; modalidad?: string | null } = {}) {
  const almacen = new AlmacenMemoria()
  const f = clienteFalso({
    sesionInicial: true, tablas: tablas(opciones.modalidad ?? null),
    perfil: { nombre: 'Persona ficticia', rol: opciones.rol ?? 'oficina', activo: true },
    rpc: (opciones.rpc ?? conMedio) as never,
  })
  render(<MemoryRouter initialEntries={['/trabajos/71/entrega']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { almacen, f }
}
const todas = async (al: AlmacenMemoria) => (await al.todas()).map((a) => [a.operacion, a.args])
const entregas = async (al: AlmacenMemoria) => (await todas(al)).filter(([op]) => op === 'trabajo_entregar')

afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

describe('Entrega · medio', () => {
  it('plan de mensajería y oficina: propone «Por mensajería», pide la agencia y no pide firma', async () => {
    const { almacen } = montar({ modalidad: 'MENSAJERIA' })
    const medio = await screen.findByRole('group', { name: '¿Cómo se entrega?' })
    await waitFor(() => expect(within(medio).getByRole('radio', { name: 'Por mensajería / agencia nuestra' })).toBeChecked())
    expect(within(medio).getByText(/se propone «Por mensajería»/)).toBeInTheDocument()
    expect(screen.getByLabelText('Fecha de envío')).toBeInTheDocument()
    const boton = screen.getByRole('button', { name: 'Registrar envío por mensajería (2 de 2)' })
    expect(boton).toBeDisabled()   // sin agencia, no
    await userEvent.type(screen.getByLabelText('Agencia o mensajería (obligatoria)'), 'Agencia ficticia')
    expect(screen.getByText(/Sin nº de seguimiento se puede registrar/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Nº de seguimiento o expedición (recomendado)'), ' SEG-FICT-1 ')
    expect(screen.getByText(/«Enviado por mensajería · Agencia ficticia · nº SEG-FICT-1»/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Entregar/ })).toBeNull()
    await userEvent.click(boton)
    await waitFor(async () => expect(await todas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1, 2], medio: 'MENSAJERIA', agencia: 'Agencia ficticia', seguimiento: 'SEG-FICT-1' }]]))
    // Sin justificante de firma
    expect((await todas(almacen)).some(([op]) => op === 'justificante_registrar')).toBe(false)
    expect(await screen.findByText(/Envío por mensajería anotado, sin firma/)).toBeInTheDocument()
  })

  it('por mensajería sin nº de seguimiento: se registra con seguimiento vacío', async () => {
    const { almacen } = montar()
    await userEvent.click(await screen.findByRole('radio', { name: 'Por mensajería / agencia nuestra' }))
    await userEvent.type(screen.getByLabelText('Agencia o mensajería (obligatoria)'), 'Agencia ficticia')
    await userEvent.click(screen.getByRole('button', { name: 'Registrar envío por mensajería (2 de 2)' }))
    await waitFor(async () => expect(await entregas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1, 2], medio: 'MENSAJERIA', agencia: 'Agencia ficticia', seguimiento: null }]]))
  })

  it('oficina, plan sin mensajería: propone «En mano» y la entrega lleva el medio y su justificante', async () => {
    const { almacen } = montar({ modalidad: 'RUTA_TALLER' })
    const medio = await screen.findByRole('group', { name: '¿Cómo se entrega?' })
    expect(within(medio).getByRole('radio', { name: 'En mano' })).toBeChecked()
    expect(screen.getByLabelText('Fecha de entrega')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }))
    await waitFor(async () => expect(await entregas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1, 2], medio: 'EN_MANO' }]]))
    await waitFor(async () => expect((await todas(almacen)).some(([op]) => op === 'justificante_registrar')).toBe(true))
  })

  it('«Lo recoge el cliente en el taller»: con justificante y el medio RECOGE_CLIENTE', async () => {
    const { almacen } = montar()
    await userEvent.click(await screen.findByRole('radio', { name: 'Lo recoge el cliente en el taller' }))
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    expect(await screen.findByText(/lo recoge el cliente en el taller/i, { selector: 'h2, h3, strong, legend, p' })).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'No quiere firmar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }))
    await waitFor(async () => expect(await entregas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1, 2], medio: 'RECOGE_CLIENTE' }]]))
    await waitFor(async () => expect((await todas(almacen)).some(([op]) => op === 'justificante_registrar')).toBe(true))
  })

  it('técnico: sin la opción de mensajería; con plan de mensajería se le avisa de que lo registra la oficina', async () => {
    const { almacen } = montar({ rol: 'tecnico', modalidad: 'MENSAJERIA' })
    const medio = await screen.findByRole('group', { name: '¿Cómo se entrega?' })
    expect(within(medio).queryByRole('radio', { name: /mensajería/ })).toBeNull()
    expect(within(medio).getByRole('radio', { name: 'En mano' })).toBeChecked()
    expect(within(medio).getByText(/el envío por mensajería lo registra la oficina/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }))
    await waitFor(async () => expect(await entregas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1, 2], medio: 'EN_MANO' }]]))
  })

  it('servidor sin la migración: no hay selector y la entrega se anota como siempre (sin medio)', async () => {
    const { almacen } = montar({ rpc: sinMedio, modalidad: 'MENSAJERIA' })
    await screen.findByText(/2 terminados · 0 entregados/)
    expect(screen.queryByRole('group', { name: '¿Cómo se entrega?' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Entregar 2 de 2' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }))
    await waitFor(async () => expect(await entregas(almacen)).toEqual([
      ['trabajo_entregar', { trabajo_id: 71, fecha: FECHA, filas: [1, 2] }]]))
  })
})

describe('Justificantes · envíos por mensajería y medio', () => {
  const justificante = { id: 1, tipo: 'ENTREGA', fecha: '2026-12-20', firmado: false, ruta_storage: null, motivo_sin_firma: 'El cliente no está',
    cantidad_firmada: 1, equipos: [], equipos_vistos: [], equipos_movidos: null, acredita: [], detalle_equipos: 'OPERACION',
    operacion_clave: 'c1', trabajo_id: 71, medio_entrega: 'RECOGE_CLIENTE' }
  const envio = { id: 5, trabajo_id: 71, sentido: 'SALIDA', medio: 'AGENCIA_NUESTRA', contenido: 'EQUIPOS', estado: 'EN_CAMINO',
    agencia: 'Agencia ficticia', seguimiento: 'SEG-FICT-1', fecha_salida: '2026-12-21', fecha_llegada: null, filas: [1, 2] }

  it('enseña el envío («Enviado por mensajería · agencia · nº») y el medio del justificante', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { justificantes: [justificante], transportes: [envio, { ...envio, id: 6, estado: 'ANULADO' }] } })
    render(<JustificantesTrabajo cliente={f.cliente} trabajoId={71} conEnvios />)
    const envios = await screen.findByRole('list', { name: 'Envíos por mensajería' })
    expect(within(envios).getAllByRole('listitem')).toHaveLength(1)   // el anulado no
    expect(envios).toHaveTextContent('Entrega del 21/12/2026 · Enviado por mensajería · Agencia ficticia · nº SEG-FICT-1')
    expect(envios).toHaveTextContent('Envío en camino')
    expect(await screen.findByText(/lo recogió el cliente en el taller/)).toBeInTheDocument()
  })

  it('sin conEnvios (recogida) no lee los transportes; sin la columna del medio, lee los justificantes igual', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { justificantes: [{ ...justificante, medio_entrega: undefined }], transportes: [envio] },
      sinColumna: { tabla: 'justificantes', columna: 'medio_entrega' } })
    render(<JustificantesTrabajo cliente={f.cliente} trabajoId={71} />)
    expect(await screen.findByText(/sin firma: El cliente no está/)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Envíos por mensajería' })).toBeNull()
    expect(f.from).not.toHaveBeenCalledWith('transportes')
  })
})

describe('medio · ayudas', () => {
  it('un tipo de servicio propio que va por agencia también propone «Por mensajería»', async () => {
    const t = { ...tablas('PAQUETERIA_FICTICIA'), tipos_servicio: [{ codigo: 'PAQUETERIA_FICTICIA', nombre: 'Paquetería ficticia', explicacion: null,
      donde_se_hace: 'TALLER', movimiento: 'AGENCIA', orden: 60, activo: true }] }
    const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true }, rpc: conMedio as never })
    render(<MemoryRouter initialEntries={['/trabajos/71/entrega']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    const medio = await screen.findByRole('group', { name: '¿Cómo se entrega?' })
    await waitFor(() => expect(within(medio).getByRole('radio', { name: 'Por mensajería / agencia nuestra' })).toBeChecked())
  })

  it('medioPorDefecto: mensajería solo con plan de mensajería y permiso', () => {
    expect(medioPorDefecto(true, true)).toBe('MENSAJERIA')
    expect(medioPorDefecto(true, false)).toBe('EN_MANO')
    expect(medioPorDefecto(false, true)).toBe('EN_MANO')
    expect(medioPorDefecto(undefined, true)).toBe('EN_MANO')
  })
  it('textoEnvio y errorEnvio', () => {
    expect(textoEnvio(' Agencia ficticia ', ' SEG-1 ')).toBe('Enviado por mensajería · Agencia ficticia · nº SEG-1')
    expect(textoEnvio('Agencia ficticia', '')).toBe('Enviado por mensajería · Agencia ficticia · sin nº de seguimiento')
    expect(errorEnvio('  ', '')).toBe('Escribe la agencia o mensajería.')
    expect(errorEnvio('a'.repeat(101), '')).toMatch(/demasiado largo/)
    expect(errorEnvio('Agencia ficticia', 'x'.repeat(101))).toMatch(/nº de seguimiento es demasiado largo/)
    expect(errorEnvio('Agencia ficticia', '')).toBeNull()
  })
})
