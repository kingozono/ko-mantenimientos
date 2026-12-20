// #545 · Coberturas en el escandallo, cobertura del plan y piezas cambiadas del técnico. Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { clienteFalso } from '../pruebas/clienteFalso'
import { PiezasCambiadas } from './PiezasCambiadas'
import { PiezasModelo } from './PiezasModelo'
import { CoberturaPlan } from './CoberturaPlan'
import { CargosPorRevisar } from './CargosPorRevisar'
import { MemoryRouter } from 'react-router-dom'

const YO = '00000000-0000-4000-8000-000000000001'
const OPC = [
  { articulo_id: 1, codigo: '09301001', descripcion: 'Lámpara ficticia', cantidad_habitual: 2, cobertura: 'SELECT', cubierta: true, anotada_id: null, anotada_cantidad: null, cargo: null },
  { articulo_id: 2, codigo: '09301002', descripcion: 'Carcasa ficticia', cantidad_habitual: 1, cobertura: 'SELECT', cubierta: false, anotada_id: 7, anotada_cantidad: 1, cargo: 'POR_REVISAR' },
]

describe('#545 · Piezas cambiadas (técnico)', () => {
  it('sin la función en la base no enseña nada', async () => {
    const f = clienteFalso({ sesionInicial: true, rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 }) } as never)
    const { container } = render(<PiezasCambiadas cliente={f.cliente} usuarioId={YO} trabajoEquipoId={5} nombreEquipo="Equipo ficticio" puede />)
    await waitFor(() => expect(f.rpc).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('enseña las piezas del modelo con su cobertura y marca una pieza con la función de la base', async () => {
    const f = clienteFalso({ sesionInicial: true, rpc: async (fn: string) => (fn === 'fn_trabajo_piezas_opciones'
      ? { data: OPC, error: null, status: 200 } : { data: 9, error: null, status: 200 }) } as never)
    render(<PiezasCambiadas cliente={f.cliente} usuarioId={YO} trabajoEquipoId={5} nombreEquipo="Equipo ficticio" puede />)
    await userEvent.click(await screen.findByRole('button', { name: 'Piezas cambiadas (1)' }))
    expect(screen.getByText(/Este trabajo tiene Cobertura SELECT/)).toBeInTheDocument()
    expect(screen.getByText('Cargo (lo revisa la oficina)')).toBeInTheDocument()
    expect(screen.getByText('Cubierta')).toBeInTheDocument()
    // El técnico cambia la cantidad (1 de las 2 lámparas) antes de marcar.
    const cuantas = screen.getByRole('spinbutton', { name: 'Cuántas Lámpara ficticia' })
    fireEvent.change(cuantas, { target: { value: '1' } })
    await userEvent.click(screen.getByRole('checkbox', { name: /Lámpara ficticia/ }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_trabajo_pieza_marcar', expect.objectContaining({ p_trabajo_equipo_id: 5, p_articulo_id: 1, p_cantidad: 1 })))
    await userEvent.click(screen.getByRole('checkbox', { name: /Carcasa ficticia/ }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_trabajo_pieza_quitar', expect.objectContaining({ p_trabajo_pieza_id: 7 })))
  })
})

describe('#545 · Coberturas en la ficha del modelo', () => {
  it('cada pieza y cada trabajo incluido lleva sus casillas TOTAL y SELECT, y se guardan con la lista', async () => {
    const f = clienteFalso({ sesionInicial: true,
      tablas: {
        coberturas: [{ codigo: 'TOTAL', nombre: 'Cobertura TOTAL', orden: 1 }, { codigo: 'SELECT', nombre: 'Cobertura SELECT', orden: 2 }],
        modelo_piezas: [{ modelo_id: 7, articulo_id: 1, cantidad: 2, orden: 1, cubre_total: true, cubre_select: false, baja_en: null },
          { modelo_id: 7, articulo_id: 3, cantidad: 1, orden: 2, cubre_total: true, cubre_select: true, baja_en: null }],
        articulos: [
          { id: 1, codigo: '09301001', descripcion: 'Lámpara ficticia', pvp_centimos: 1, iva_porcentaje: 21, es_servicio: false, vigente: true, familia_codigo: null, familia_nombre: null, unidad: null, origen: 'LIDER' },
          { id: 3, codigo: '09301005', descripcion: 'Limpieza ficticia', pvp_centimos: 1, iva_porcentaje: 21, es_servicio: true, vigente: true, familia_codigo: null, familia_nombre: null, unidad: null, origen: 'LIDER' }],
      },
      rpc: async () => ({ data: 7, error: null, status: 200 }) } as never)
    render(<PiezasModelo cliente={f.cliente} usuarioId={YO} modeloId={7} puedeCambiar />)
    expect(await screen.findByRole('heading', { name: 'Trabajos incluidos' })).toBeInTheDocument()
    const sel = screen.getByRole('checkbox', { name: 'Lámpara ficticia entra en la Cobertura SELECT' })
    expect(sel).not.toBeChecked()
    await userEvent.click(sel)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_modelo_piezas_guardar', expect.objectContaining({
      p_piezas: [{ articulo_id: 1, cantidad: 2, cubre_total: true, cubre_select: true }, { articulo_id: 3, cantidad: 1, cubre_total: true, cubre_select: true }],
    })))
  })
})

describe('#545 · Cobertura del plan', () => {
  it('Administración la cambia con la función de la base', async () => {
    const f = clienteFalso({ sesionInicial: true,
      tablas: { coberturas: [{ codigo: 'TOTAL', nombre: 'Cobertura TOTAL', orden: 1 }, { codigo: 'SELECT', nombre: 'Cobertura SELECT', orden: 2 }],
        planes: [{ id: '9001-93-01', cobertura: null }] },
      rpc: async () => ({ data: '9001-93-01', error: null, status: 200 }) } as never)
    render(<CoberturaPlan cliente={f.cliente} usuarioId={YO} planId="9001-93-01" admin />)
    await userEvent.selectOptions(await screen.findByLabelText('Cobertura'), 'SELECT')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cobertura' }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_plan_cobertura', expect.objectContaining({ p_plan_id: '9001-93-01', p_cobertura: 'SELECT' })))
  })
  it('la oficina la ve sin poder cambiarla', async () => {
    const f = clienteFalso({ sesionInicial: true,
      tablas: { coberturas: [{ codigo: 'TOTAL', nombre: 'Cobertura TOTAL', orden: 1 }], planes: [{ id: '9001-93-01', cobertura: 'TOTAL' }] } } as never)
    render(<CoberturaPlan cliente={f.cliente} usuarioId={YO} planId="9001-93-01" admin={false} />)
    expect(await screen.findByText('Cobertura TOTAL')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar cobertura' })).not.toBeInTheDocument()
  })
})

describe('#545 · Cargos por revisar (Pedidos)', () => {
  it('lista las piezas con cargo para la oficina, con enlace al borrador del trabajo', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { trabajo_piezas: [
      { id: 1, trabajo_id: 13, cantidad: 1, cargo: 'POR_REVISAR', cobertura: 'SELECT', anotado_en: '2026-12-20T10:00:00Z', baja_en: null, articulo: { codigo: '09301002', descripcion: 'Carcasa ficticia', pvp_centimos: 5000 } },
      { id: 2, trabajo_id: 13, cantidad: 1, cargo: 'SIN_CARGO', cobertura: 'SELECT', anotado_en: '2026-12-20T10:00:00Z', baja_en: null, articulo: { codigo: '09301001', descripcion: 'Lámpara ficticia', pvp_centimos: 1 } }] } } as never)
    render(<MemoryRouter><CargosPorRevisar cliente={f.cliente} /></MemoryRouter>)
    expect(await screen.findByText('Carcasa ficticia')).toBeInTheDocument()
    expect(screen.queryByText('Lámpara ficticia')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'T-00013' })).toHaveAttribute('href', '/pedidos/borradores/13')
  })
})

describe('#545 · Coberturas revisadas en la ficha del modelo', () => {
  it('sin revisar lo dice, y al añadir una pieza viene con TOTAL marcada y SELECT sin marcar', async () => {
    const f = clienteFalso({ sesionInicial: true,
      tablas: { coberturas: [{ codigo: 'TOTAL', nombre: 'Cobertura TOTAL', orden: 1 }], modelos_equipos: [{ id: 7, cobertura_definida_en: null }], modelo_piezas: [],
        articulos: [{ id: 1, codigo: '09301001', descripcion: 'Lámpara ficticia', pvp_centimos: 1, iva_porcentaje: 21, es_servicio: false, vigente: true, familia_codigo: null, familia_nombre: null, unidad: null, origen: 'LIDER' }] },
      rpc: async () => ({ data: 7, error: null, status: 200 }) } as never)
    render(<PiezasModelo cliente={f.cliente} usuarioId={YO} modeloId={7} puedeCambiar />)
    expect(await screen.findByText(/Coberturas sin revisar/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Añadir pieza'), 'lámp')
    await userEvent.click(screen.getByRole('button', { name: /Lámpara ficticia/ }))
    expect(screen.getByRole('checkbox', { name: 'Lámpara ficticia entra en la Cobertura TOTAL' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Lámpara ficticia entra en la Cobertura SELECT' })).not.toBeChecked()
  })
})
