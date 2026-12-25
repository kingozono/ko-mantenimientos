// #545 · Coberturas en el escandallo, cobertura del plan y piezas cambiadas del técnico. Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { clienteFalso } from '../pruebas/clienteFalso'
import { PiezasCambiadas } from './PiezasCambiadas'
import { PiezasModelo } from './PiezasModelo'
import { CoberturaPlan } from './CoberturaPlan'
import { CargosPorRevisar } from './CargosPorRevisar'
import { MemoryRouter } from 'react-router-dom'
import { consultaFalsa } from '../pruebas/consultaFalsa'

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
    expect(screen.getByText(/Este trabajo tiene Cobertura BÁSICA/)).toBeInTheDocument()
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
    const sel = screen.getByRole('checkbox', { name: 'Lámpara ficticia entra en la Cobertura BÁSICA' })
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
    // 24/12: se llama BÁSICA aunque la base todavía diga SELECT.
    expect(screen.getByRole('option', { name: 'Cobertura BÁSICA' })).toBeInTheDocument()
    expect(screen.queryByText(/SELECT/)).not.toBeInTheDocument()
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
    render(<MemoryRouter><CargosPorRevisar cliente={f.cliente} usuarioId={YO} /></MemoryRouter>)
    expect(await screen.findByText('Carcasa ficticia')).toBeInTheDocument()
    expect(screen.queryByText('Lámpara ficticia')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'T-00013' })).toHaveAttribute('href', '/pedidos/borradores/13')
  })
})

describe('#545 · P1 de la 2.ª vuelta del dictamen', () => {
  it('P1-3: con las coberturas del modelo sin revisar, el técnico no ve «Sería cargo» sino que está pendiente', async () => {
    const pend = [{ ...OPC[0], cubierta: null }, { ...OPC[1], cubierta: null, anotada_id: null, anotada_cantidad: null, cargo: null }]
    const f = clienteFalso({ sesionInicial: true, rpc: async () => ({ data: pend, error: null, status: 200 }) } as never)
    render(<PiezasCambiadas cliente={f.cliente} usuarioId={YO} trabajoEquipoId={5} nombreEquipo="Equipo ficticio" puede />)
    await userEvent.click(await screen.findByRole('button', { name: /Piezas cambiadas/ }))
    expect(screen.getAllByText('Cobertura sin revisar: se anota, sin cargo por ahora')).toHaveLength(2)
    expect(screen.queryByText('Sería cargo')).not.toBeInTheDocument()
  })

  it('P1-3 y P1-2: en Cargos por revisar, lo pendiente no se presenta como cargo; la oficina marca «ya está en el pedido» o «no se cobra» con motivo, y sale de la lista', async () => {
    const filas = [
      { id: 1, trabajo_id: 13, cantidad: 1, cargo: 'POR_REVISAR', cobertura: 'SELECT', anotado_en: '2026-12-20T10:00:00Z', baja_en: null, revision: null, articulo: { codigo: '09301002', descripcion: 'Carcasa ficticia', pvp_centimos: 5000 } },
      { id: 2, trabajo_id: 13, cantidad: 1, cargo: 'PENDIENTE_COBERTURA', cobertura: 'SELECT', anotado_en: '2026-12-20T09:00:00Z', baja_en: null, revision: null, articulo: { codigo: '09301004', descripcion: 'Interruptor ficticio', pvp_centimos: 400 } },
      { id: 3, trabajo_id: 14, cantidad: 1, cargo: 'POR_REVISAR', cobertura: null, anotado_en: '2026-12-20T08:00:00Z', baja_en: null, revision: 'EN_PEDIDO', articulo: { codigo: '09301003', descripcion: 'Filtro ficticio', pvp_centimos: null } }]
    const f = clienteFalso({ sesionInicial: true, tablas: { trabajo_piezas: filas },
      rpc: async (_fn: string, a: Record<string, unknown>) => { const x = filas.find((r) => r.id === a.p_trabajo_pieza_id)!; x.revision = a.p_revision as string; return { data: x.id, error: null, status: 200 } } } as never)
    render(<MemoryRouter><CargosPorRevisar cliente={f.cliente} usuarioId={YO} /></MemoryRouter>)
    const carcasa = await screen.findByRole('row', { name: 'Cargo Carcasa ficticia' })
    expect(screen.queryByText('Filtro ficticio')).not.toBeInTheDocument()                     // ya revisado: no sale
    expect(screen.getByRole('row', { name: 'Cargo Interruptor ficticio' })).toHaveTextContent('aún no se sabe si es cargo')
    await userEvent.click(within(carcasa).getByRole('button', { name: 'Ya está en el pedido' }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_trabajo_pieza_revisar', expect.objectContaining({ p_trabajo_pieza_id: 1, p_revision: 'EN_PEDIDO' })))
    await waitFor(() => expect(screen.queryByText('Carcasa ficticia')).not.toBeInTheDocument())
    const inter = screen.getByRole('row', { name: 'Cargo Interruptor ficticio' })
    await userEvent.click(within(inter).getByRole('button', { name: 'No se cobra' }))
    const confirmar = within(inter).getByRole('button', { name: 'Confirmar' })
    expect(confirmar).toBeDisabled()
    await userEvent.type(within(inter).getByRole('textbox', { name: 'Por qué no se cobra' }), 'Garantía ficticia')
    await userEvent.click(confirmar)
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_trabajo_pieza_revisar', expect.objectContaining({ p_trabajo_pieza_id: 2, p_revision: 'NO_SE_COBRA', p_nota: 'Garantía ficticia' })))
  })
})

describe('#545 · Coberturas revisadas en la ficha del modelo', () => {
  it('P1-1 (2.ª vuelta): si al guardar cambia lo que cubre cada cobertura, la ficha vuelve a «sin revisar» y lo avisa', async () => {
    const me = [{ id: 7, cobertura_definida_en: '2026-12-20T10:00:00Z' }]
    const f = clienteFalso({ sesionInicial: true,
      tablas: { coberturas: [{ codigo: 'TOTAL', nombre: 'Cobertura TOTAL', orden: 1 }, { codigo: 'SELECT', nombre: 'Cobertura SELECT', orden: 2 }], modelos_equipos: me,
        modelo_piezas: [{ modelo_id: 7, articulo_id: 1, cantidad: 1, orden: 1, cubre_total: true, cubre_select: false, baja_en: null }],
        articulos: [{ id: 1, codigo: '09301001', descripcion: 'Lámpara ficticia', pvp_centimos: 1, iva_porcentaje: 21, es_servicio: false, vigente: true, familia_codigo: null, familia_nombre: null, unidad: null, origen: 'LIDER' }] },
      // La base quita la marca de revisadas al cambiar una cobertura (lo comprueba la prueba pgTAP 093).
      rpc: async (fn: string) => { if (fn === 'fn_modelo_coberturas') return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 }
        me[0].cobertura_definida_en = null as never; return { data: 7, error: null, status: 200 } } } as never)
    render(<PiezasModelo cliente={f.cliente} usuarioId={YO} modeloId={7} puedeCambiar />)
    expect(await screen.findByText(/Coberturas revisadas el/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Lámpara ficticia entra en la Cobertura BÁSICA' }))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(/hay que volver a revisarlas/)).toBeInTheDocument()
    expect(screen.getByText(/Coberturas sin revisar/)).toBeInTheDocument()
  })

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
    expect(screen.getByRole('checkbox', { name: 'Lámpara ficticia entra en la Cobertura BÁSICA' })).not.toBeChecked()
  })
})

describe('#545 · 3.ª vuelta del dictamen (P1-1, P1-2, P1-3)', () => {
  it('P1-3: con cantidad habitual 1, el técnico puede anotar 2', async () => {
    const una = [{ ...OPC[1], cantidad_habitual: 1, anotada_id: null, anotada_cantidad: null, cargo: null }]
    const f = clienteFalso({ sesionInicial: true, rpc: async (fn: string) => (fn === 'fn_trabajo_piezas_opciones'
      ? { data: una, error: null, status: 200 } : { data: 9, error: null, status: 200 }) } as never)
    render(<PiezasCambiadas cliente={f.cliente} usuarioId={YO} trabajoEquipoId={5} nombreEquipo="Equipo ficticio" puede />)
    await userEvent.click(await screen.findByRole('button', { name: /Piezas cambiadas/ }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Cuántas Carcasa ficticia' }), { target: { value: '2' } })
    await userEvent.click(screen.getByRole('checkbox', { name: /Carcasa ficticia/ }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_trabajo_pieza_marcar', expect.objectContaining({ p_articulo_id: 2, p_cantidad: 2 })))
  })

  it('P1-2: si falla la lectura de las piezas, se ve el error y se puede reintentar; tras guardar, un fallo no vacía la lista', async () => {
    let falla = true
    const f = clienteFalso({ sesionInicial: true, rpc: async (fn: string) => {
      if (fn === 'fn_trabajo_piezas_opciones') return falla ? { data: null, error: { message: 'fallo ficticio' }, status: 500 } : { data: OPC, error: null, status: 200 }
      return { data: 9, error: null, status: 200 }
    } } as never)
    render(<PiezasCambiadas cliente={f.cliente} usuarioId={YO} trabajoEquipoId={5} nombreEquipo="Equipo ficticio" puede />)
    expect(await screen.findByRole('alert')).toHaveTextContent('No se han podido leer las piezas de Equipo ficticio: fallo ficticio')
    falla = false
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await userEvent.click(await screen.findByRole('button', { name: /Piezas cambiadas/ }))
    falla = true                                           // la lectura posterior al guardado falla
    await userEvent.click(screen.getByRole('checkbox', { name: /Lámpara ficticia/ }))
    expect(await screen.findByText(/No se ha podido actualizar la lista: fallo ficticio/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Carcasa ficticia/ })).toBeInTheDocument()   // la lista sigue ahí
  })

  it('P1-2: si falla la lectura de «Cargos por revisar», el bloque lo dice y deja reintentar; tras revisar, un fallo no lo borra', async () => {
    const filas = [{ id: 1, trabajo_id: 13, cantidad: 1, cargo: 'POR_REVISAR', cobertura: 'SELECT', anotado_en: '2026-12-20T10:00:00Z', baja_en: null, revision: null,
      articulo: { codigo: '09301002', descripcion: 'Carcasa ficticia', pvp_centimos: 5000 }, trabajo: { estado: 'ABIERTO' } },
      { id: 2, trabajo_id: 14, cantidad: 1, cargo: 'POR_REVISAR', cobertura: 'SELECT', anotado_en: '2026-12-20T09:00:00Z', baja_en: null, revision: null,
      articulo: { codigo: '09301004', descripcion: 'Interruptor ficticio', pvp_centimos: 400 }, trabajo: { estado: 'ABIERTO' } }]
    const f = clienteFalso({ sesionInicial: true, tablas: { trabajo_piezas: filas }, rpc: async () => ({ data: 1, error: null, status: 200 }) } as never)
    const original = f.from.getMockImplementation()!
    f.from.mockImplementation(() => consultaFalsa([], 'fallo ficticio') as never)
    render(<MemoryRouter><CargosPorRevisar cliente={f.cliente} usuarioId={YO} /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveTextContent('No se han podido leer los cargos por revisar: fallo ficticio')
    f.from.mockImplementation(original)
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    const fila1 = await screen.findByRole('row', { name: 'Cargo Carcasa ficticia' })
    f.from.mockImplementation(() => consultaFalsa([], 'fallo ficticio') as never)
    await userEvent.click(within(fila1).getByRole('button', { name: 'Ya está en el pedido' }))
    expect(await screen.findByText(/No se ha podido actualizar la lista: fallo ficticio/)).toBeInTheDocument()
    expect(screen.getByRole('row', { name: 'Cargo Interruptor ficticio' })).toBeInTheDocument()
  })

  it('P1-1: con el trabajo cerrado, el cargo lleva a la ficha y «ya está en el pedido» pide la referencia de Líder', async () => {
    const filas = [{ id: 7, trabajo_id: 21, cantidad: 1, cargo: 'POR_REVISAR', cobertura: null, anotado_en: '2026-12-20T10:00:00Z', baja_en: null, revision: null,
      articulo: { codigo: '09301002', descripcion: 'Carcasa ficticia', pvp_centimos: 5000 }, trabajo: { estado: 'CERRADO' } }]
    const f = clienteFalso({ sesionInicial: true, tablas: { trabajo_piezas: filas }, rpc: async () => ({ data: 7, error: null, status: 200 }) } as never)
    render(<MemoryRouter><CargosPorRevisar cliente={f.cliente} usuarioId={YO} /></MemoryRouter>)
    const fila = await screen.findByRole('row', { name: 'Cargo Carcasa ficticia' })
    expect(within(fila).getByRole('link', { name: 'T-00021' })).toHaveAttribute('href', '/trabajos/21')
    expect(fila).toHaveTextContent('Trabajo cerrado: el cargo se pasa a mano en Líder')
    await userEvent.click(within(fila).getByRole('button', { name: 'Ya está en el pedido' }))
    const confirmar = within(fila).getByRole('button', { name: 'Confirmar' })
    expect(confirmar).toBeDisabled()
    await userEvent.type(within(fila).getByRole('textbox', { name: 'Pedido de Líder' }), 'Pedido ficticio 9001-001')
    await userEvent.click(confirmar)
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_trabajo_pieza_revisar', expect.objectContaining({ p_trabajo_pieza_id: 7, p_revision: 'EN_PEDIDO', p_nota: 'Pedido ficticio 9001-001' })))
  })
})

describe('#545 · 4.ª vuelta del dictamen (P1 residual)', () => {
  it('un cargo revisado con éxito deja de salir como pendiente aunque falle la relectura; los demás se conservan', async () => {
    const filas = [{ id: 1, trabajo_id: 13, cantidad: 1, cargo: 'POR_REVISAR', cobertura: 'SELECT', anotado_en: '2026-12-20T10:00:00Z', baja_en: null, revision: null,
      articulo: { codigo: '09301002', descripcion: 'Carcasa ficticia', pvp_centimos: 5000 }, trabajo: { estado: 'ABIERTO' } },
      { id: 2, trabajo_id: 14, cantidad: 1, cargo: 'POR_REVISAR', cobertura: 'SELECT', anotado_en: '2026-12-20T09:00:00Z', baja_en: null, revision: null,
      articulo: { codigo: '09301004', descripcion: 'Interruptor ficticio', pvp_centimos: 400 }, trabajo: { estado: 'ABIERTO' } }]
    const f = clienteFalso({ sesionInicial: true, tablas: { trabajo_piezas: filas }, rpc: async () => ({ data: 1, error: null, status: 200 }) } as never)
    render(<MemoryRouter><CargosPorRevisar cliente={f.cliente} usuarioId={YO} /></MemoryRouter>)
    const fila1 = await screen.findByRole('row', { name: 'Cargo Carcasa ficticia' })
    f.from.mockImplementation(() => consultaFalsa([], 'fallo ficticio') as never)
    await userEvent.click(within(fila1).getByRole('button', { name: 'Ya está en el pedido' }))
    expect(await screen.findByText(/No se ha podido actualizar la lista: fallo ficticio/)).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: 'Cargo Carcasa ficticia' })).toBeNull()        // ya no se ofrece otra vez
    expect(screen.getByRole('row', { name: 'Cargo Interruptor ficticio' })).toBeInTheDocument()
  })

  it('una pieza guardada con éxito se ve anotada aunque falle la relectura por falta de red, con aviso; al volver la red se pone al día', async () => {
    let leida = OPC
    let red = true
    const f = clienteFalso({ sesionInicial: true, rpc: async (fn: string) => {
      if (fn === 'fn_trabajo_piezas_opciones') return red ? { data: leida, error: null, status: 200 } : { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
      return { data: 55, error: null, status: 200 }
    } } as never)
    render(<PiezasCambiadas cliente={f.cliente} usuarioId={YO} trabajoEquipoId={5} nombreEquipo="Equipo ficticio" puede />)
    await userEvent.click(await screen.findByRole('button', { name: /Piezas cambiadas/ }))
    red = false
    await userEvent.click(screen.getByRole('checkbox', { name: /Lámpara ficticia/ }))
    expect(await screen.findByText(/No se ha podido actualizar la lista: sin conexión\. Puede no estar al día/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Lámpara ficticia/ })).toBeChecked()       // la anotación confirmada se ve
    leida = [{ ...OPC[0], anotada_id: 55, anotada_cantidad: 2, cargo: 'SIN_CARGO' }, OPC[1]]
    red = true
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(screen.queryByText(/Puede no estar al día/)).toBeNull())
    expect(screen.getAllByText('Cubierta').length).toBeGreaterThan(0)
  })
  it('4.ª vuelta, respuestas antiguas: una lectura empezada antes de anotar no borra la pieza confirmada ni el aviso al llegar tarde', async () => {
    type R = { data: unknown; error: { message: string } | null; status: number }
    const lecturas: ((r: R) => void)[] = []
    let n = 0
    const f = clienteFalso({ sesionInicial: true, rpc: (fn: string) => {
      if (fn !== 'fn_trabajo_piezas_opciones') return Promise.resolve({ data: 55, error: null, status: 200 })
      n++
      if (n === 1) return Promise.resolve({ data: OPC, error: null, status: 200 })
      return new Promise<R>((res) => { lecturas.push(res) })
    } } as never)
    render(<PiezasCambiadas cliente={f.cliente} usuarioId={YO} trabajoEquipoId={5} nombreEquipo="Equipo ficticio" puede />)
    await userEvent.click(await screen.findByRole('button', { name: /Piezas cambiadas/ }))
    // 1. Vuelve la red: empieza una lectura (la «antigua») que tarda.
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(lecturas.length).toBe(1))
    // 2-4. El técnico marca la pieza, la base lo confirma y se ve marcada; empieza otra lectura.
    await userEvent.click(screen.getByRole('checkbox', { name: /Lámpara ficticia/ }))
    await waitFor(() => expect(lecturas.length).toBe(2))
    expect(screen.getByRole('checkbox', { name: /Lámpara ficticia/ })).toBeChecked()
    // 5. La lectura nueva falla por red.
    await act(async () => { lecturas[1]({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }) })
    expect(await screen.findByText(/Puede no estar al día/)).toBeInTheDocument()
    // 6. La antigua llega después, con la pieza sin marcar: se descarta.
    await act(async () => { lecturas[0]({ data: OPC, error: null, status: 200 }) })
    expect(screen.getByRole('checkbox', { name: /Lámpara ficticia/ })).toBeChecked()
    expect(screen.getByText(/Puede no estar al día/)).toBeInTheDocument()
  })
})
