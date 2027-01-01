// Datos → Coberturas, la ficha del modelo con la regla, la causa de una pieza cambiada (también sin conexión) y los viajes de más. Datos ficticios (9001).
import { afterEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { ProveedorCola } from '../lib/cola/ProveedorCola'
import { CargosPorRevisar } from '../componentes/CargosPorRevisar'
import { CoberturaPlan } from '../componentes/CoberturaPlan'
import { PiezasCambiadas } from '../componentes/PiezasCambiadas'
import { PiezasModelo } from '../componentes/PiezasModelo'
import { textoCausas, textoViajeDeMas, textoViajes, type Cobertura } from '../lib/coberturas'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasDatos } from '../pruebas/datosFicticios'

const YO = '00000000-0000-4000-8000-000000000001'
const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const fam = (id: number, nombre: string) => ({ id, codigo: null, nombre, activo: true, familia_padre_id: null, articulos: 0 })
const FAMILIAS = [fam(1, 'Filtros'), fam(2, 'Lámparas'), fam(3, 'Carcasas'), fam(4, 'Murales ambiente')]
const TOTAL: Cobertura = { codigo: 'TOTAL', nombre: 'Cobertura TOTAL', explicacion: null, activa: true, orden: 1, viajes_ida: null, viajes_vuelta: null, alcance: 'TODAS', cubre_mal_uso: false,
  familias: [], exclusiones: [{ familia_id: 3, causa: 'CAIDA' }, { familia_id: 3, causa: 'TRANSPORTE' }], planes: 2 }
const BASICA: Cobertura = { ...TOTAL, codigo: 'SELECT', nombre: 'Cobertura BÁSICA', orden: 2, viajes_ida: 1, viajes_vuelta: 1, alcance: 'FAMILIAS', planes: 0,
  familias: [{ familia_id: 1, modelo_familia_id: null }, { familia_id: 2, modelo_familia_id: 4 }], exclusiones: [] }
type Rpc = (fn: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>
const ok = (data: unknown) => ({ data, error: null, status: 200 })
function montar(rol = 'administracion', coberturas: Cobertura[] | null = [TOTAL, BASICA], rpc: Rpc = async () => ok('SELECT')) {
  const f = clienteFalso({ sesionInicial: true, rpc, perfil: { nombre: 'Persona ficticia', rol, activo: true },
    tablas: { ...tablasDatos(), ...(coberturas ? { v_coberturas: coberturas } : {}), v_familias_articulos: FAMILIAS, v_grupos_articulos: [] }, ...(coberturas ? {} : { errorTabla: 'v_coberturas' }) } as never)
  render(<MemoryRouter initialEntries={['/datos/coberturas']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const guardado = (f: ReturnType<typeof clienteFalso>, fn: string) => f.rpc.mock.calls.filter(([n]) => n === fn).map(([, a]) => a as Record<string, unknown>)
afterEach(() => localStorage.clear())

describe('textos', () => {
  it('causas y viajes en frases', () => {
    expect(textoCausas(['CAIDA', 'TRANSPORTE'])).toBe('caída o golpe y rotura en el transporte')
    expect(textoViajes(TOTAL)).toBe('Sin límite')
    expect(textoViajes(BASICA)).toBe('1 de ida y 1 de vuelta')
    expect(textoViajes({ viajes_ida: null, viajes_vuelta: 2 })).toBe('Sin límite de ida y 2 de vuelta')
  })
})

describe('Datos → Coberturas', () => {
  it('dice qué cubre, qué no y cuántos viajes incluye cada una', async () => {
    montar()
    const total = await screen.findByRole('row', { name: /Cobertura TOTAL/ })
    expect(total).toHaveTextContent('Todas las piezas')
    expect(total).toHaveTextContent('Carcasas por caída o golpe y rotura en el transporte')
    expect(total).toHaveTextContent('Mal uso evidente')
    expect(total).toHaveTextContent('Sin límite')
    const basica = screen.getByRole('row', { name: /Cobertura BÁSICA/ })
    expect(basica).toHaveTextContent('Filtros; en Murales ambiente, también Lámparas')
    expect(basica).toHaveTextContent('Lo demásMal uso evidente')
    expect(basica).toHaveTextContent('1 de ida y 1 de vuelta')
  })
  it('la oficina la ve sin poder cambiarla', async () => {
    montar('oficina')
    await screen.findByRole('row', { name: /Cobertura TOTAL/ })
    expect(screen.queryByRole('button', { name: /Editar|Nueva cobertura/ })).not.toBeInTheDocument()
  })
  it('sin la migración lo dice y no se rompe', async () => {
    montar('administracion', null)
    expect(await screen.findByText(/falta activarlas en la base de datos|No se han podido leer/)).toBeInTheDocument()
  })
  it('editar manda solo lo que cambia: una familia más y otro límite', async () => {
    const f = montar()
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Cobertura BÁSICA' }))
    const form = screen.getByRole('form', { name: 'Cambiar cobertura' })
    await userEvent.clear(within(form).getByLabelText(/Viajes de vuelta/))
    await userEvent.click(within(form).getByRole('button', { name: 'Añadir familia' }))
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Elige la familia')
    await userEvent.selectOptions(within(form).getByLabelText('Familia de artículos 3'), 'Carcasas')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(/hay que volver a revisarlos/)).toBeInTheDocument()
    expect(guardado(f, 'fn_cobertura_guardar')[0].p_cobertura).toEqual({ codigo: 'SELECT', viajes_vuelta: null,
      familias: [...BASICA.familias, { familia_id: 3, modelo_familia_id: null }] })
  })
  it('una cobertura nueva, con su exclusión por causa', async () => {
    const f = montar()
    await userEvent.click(await screen.findByRole('button', { name: 'Nueva cobertura' }))
    const form = screen.getByRole('form', { name: 'Nueva cobertura' })
    await userEvent.type(within(form).getByLabelText(/^Nombre/), 'Cobertura ficticia')
    await userEvent.selectOptions(within(form).getByLabelText('Piezas que cubre'), 'TODAS')
    await userEvent.click(within(form).getByRole('button', { name: 'Añadir lo que no cubre' }))
    await userEvent.selectOptions(within(form).getByLabelText('Familia que no cubre 1'), 'Lámparas')
    await userEvent.selectOptions(within(form).getByLabelText('Causa 1'), 'Caída o golpe')
    expect(within(form).getByRole('checkbox', { name: /mal uso/ })).not.toBeChecked()
    expect(form).toHaveTextContent('en la duda se anota Desgaste y se cubre')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(guardado(f, 'fn_cobertura_guardar')).toHaveLength(1))
    expect(guardado(f, 'fn_cobertura_guardar')[0].p_cobertura).toEqual({ nombre: 'Cobertura ficticia', explicacion: null, activa: true, alcance: 'TODAS', cubre_mal_uso: false,
      viajes_ida: 1, viajes_vuelta: 1, familias: [], exclusiones: [{ familia_id: 2, causa: 'CAIDA' }] })
  })
})

describe('Ficha del modelo con la regla en la base', () => {
  const q = (articulo_id: number, cobertura: string, regla: boolean, excepcion: boolean | null = null, causas_fuera: string[] = []) => ({ articulo_id, cobertura, regla, excepcion, cubre: excepcion ?? regla, causas_fuera })
  const art = (id: number, descripcion: string) => ({ id, codigo: `9001-${id}`, descripcion, pvp_centimos: 1, iva_porcentaje: 21, es_servicio: false, vigente: true, familia_codigo: null, familia_nombre: null, unidad: null, origen: 'LIDER' })
  const montarModelo = (admin: boolean) => {
    const f = clienteFalso({ sesionInicial: true,
      tablas: { coberturas: [TOTAL, BASICA], modelos_equipos: [{ id: 7, cobertura_definida_en: null, familia_id: 4 }], v_familias_articulos: FAMILIAS, v_grupos_articulos: [],
        modelo_piezas: [1, 2].map((id) => ({ modelo_id: 7, articulo_id: id, cantidad: 1, orden: id, cubre_total: true, cubre_select: false, baja_en: null })), articulos: [art(1, 'Carcasa ficticia'), art(2, 'Placa ficticia'), art(3, 'Filtro ficticio')] },
      rpc: async (fn: string, a: Record<string, unknown>) => (fn === 'fn_modelo_coberturas'
        ? ok((a.p_articulos ? [q(3, 'TOTAL', true), q(3, 'SELECT', true)] : [q(1, 'TOTAL', true, null, ['CAIDA', 'MAL_USO']), q(1, 'SELECT', false), q(2, 'TOTAL', true), q(2, 'SELECT', false, true)])) : ok(7)) } as never)
    render(<PiezasModelo cliente={f.cliente} usuarioId={YO} modeloId={7} puedeCambiar admin={admin} />)
    return f
  }
  it('distingue la regla de lo puesto a mano y guarda solo las excepciones', async () => {
    const f = montarModelo(true)
    const carcasa = await screen.findByLabelText('Cobertura BÁSICA: Carcasa ficticia')
    expect(carcasa).toHaveDisplayValue('No, por la regla')
    expect(screen.getByLabelText('Cobertura BÁSICA: Placa ficticia')).toHaveDisplayValue('Sí, a mano')
    expect(screen.getByText('La regla dice: no')).toBeInTheDocument()
    expect(screen.getByText('Salvo caída o golpe')).toBeInTheDocument()
    expect(screen.getByText(/El mal uso evidente no entra en: Cobertura TOTAL, Cobertura BÁSICA/)).toBeInTheDocument()
    await userEvent.selectOptions(carcasa, 'si')
    await userEvent.selectOptions(screen.getByLabelText('Cobertura BÁSICA: Placa ficticia'), '')
    await userEvent.type(screen.getByLabelText('Añadir pieza'), 'filtro')
    await userEvent.click(screen.getByRole('button', { name: /Filtro ficticio/ }))
    expect(await screen.findByLabelText('Cobertura BÁSICA: Filtro ficticio')).toHaveDisplayValue('Sí, por la regla')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(guardado(f, 'fn_modelo_piezas_guardar')).toHaveLength(1))
    expect(guardado(f, 'fn_modelo_piezas_guardar')[0].p_piezas).toEqual([{ articulo_id: 1, cantidad: 1, excepciones: { SELECT: true } }, { articulo_id: 2, cantidad: 1, excepciones: {} }, { articulo_id: 3, cantidad: 1, excepciones: {} }])
  })
  it('la oficina ve de dónde sale, sin poder cambiarlo, y al guardar no manda coberturas', async () => {
    const f = montarModelo(false)
    expect(await screen.findByText('A mano')).toBeInTheDocument()
    expect(screen.queryByLabelText('Cobertura BÁSICA: Carcasa ficticia')).not.toBeInTheDocument()
    expect(await screen.findByText('Murales ambiente')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Quitar Carcasa ficticia' }))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(guardado(f, 'fn_modelo_piezas_guardar')[0]?.p_piezas).toEqual([{ articulo_id: 2, cantidad: 1 }]))
  })
})

describe('Pieza cambiada, con su causa', () => {
  const OPC = [{ articulo_id: 1, codigo: '9001-1', descripcion: 'Carcasa ficticia', cantidad_habitual: 1, cobertura: 'TOTAL', cobertura_nombre: 'Cobertura TOTAL', cubierta: true, anotada_id: null as number | null, anotada_cantidad: null as number | null,
    cargo: null as string | null, causas: ['DESGASTE', 'CAIDA', 'TRANSPORTE', 'MAL_USO'], causas_fuera: ['CAIDA', 'MAL_USO', 'TRANSPORTE'], anotada_causa: null as string | null, anotada_transporte_por: null as string | null }]
  function montarPieza(red: () => boolean) {
    let opc = OPC
    const almacen = new AlmacenMemoria()
    const enviadas: Record<string, unknown>[] = []
    const f = clienteFalso({ sesionInicial: true, rpc: async (fn: string) => (fn !== 'fn_trabajo_piezas_opciones' ? ok(1) : red() ? ok(opc) : { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }) } as never)
    const enviar = async (a: { operacion: string; args: Record<string, unknown> }) => {
      if (!red()) return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
      enviadas.push({ operacion: a.operacion, ...a.args })
      opc = a.operacion === 'trabajo_pieza_marcar' ? [{ ...OPC[0], anotada_id: 9, anotada_cantidad: 1, cargo: 'POR_REVISAR', anotada_causa: String(a.args.causa), anotada_transporte_por: (a.args.transporte_por as string) ?? null }] : OPC
      return ok({ estado: 'APLICADA', resultado: 9, conflicto_id: null })
    }
    const ver = () => render(<ProveedorCola cliente={f.cliente} usuarioId={YO} almacen={almacen} enviar={enviar as never} intervaloMs={50}>
      <PiezasCambiadas cliente={f.cliente} usuarioId={YO} trabajoEquipoId={5} nombreEquipo="Equipo ficticio" puede /></ProveedorCola>)
    return { ver, enviadas }
  }
  it('al elegir la causa dice qué pasará; en el transporte pide quién lo llevaba', async () => {
    const { ver, enviadas } = montarPieza(() => true)
    ver()
    await userEvent.click(await screen.findByRole('button', { name: 'Piezas cambiadas' }))
    expect(screen.getByText('Cubierta')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Por qué se cambia Carcasa ficticia'), 'Caída o golpe')
    expect(screen.getByText('Sería cargo')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Por qué se cambia Carcasa ficticia'), 'Rotura en el transporte')
    await userEvent.click(screen.getByRole('checkbox', { name: /Carcasa ficticia/ }))
    expect(screen.getByRole('alert')).toHaveTextContent('Di quién llevaba el equipo')
    await userEvent.selectOptions(screen.getByLabelText(/Quién llevaba el equipo/), 'La agencia')
    await userEvent.click(screen.getByRole('checkbox', { name: /Carcasa ficticia/ }))
    expect(await screen.findByText('La revisa la oficina')).toBeInTheDocument()
    expect(screen.getByText('Rotura en el transporte · lo llevaba: La agencia')).toBeInTheDocument()
    expect(enviadas).toEqual([{ operacion: 'trabajo_pieza_marcar', trabajo_equipo_id: 5, articulo_id: 1, cantidad: 1, causa: 'TRANSPORTE', transporte_por: 'AGENCIA' }])
  })
  it('mal uso evidente: parte de desgaste, y al elegirlo pide que sea claro y dice que lo revisa la oficina', async () => {
    const { ver, enviadas } = montarPieza(() => true)
    ver()
    await userEvent.click(await screen.findByRole('button', { name: 'Piezas cambiadas' }))
    const causa = screen.getByLabelText('Por qué se cambia Carcasa ficticia')
    expect(causa).toHaveDisplayValue('Desgaste')
    expect(screen.queryByText(/Si dudas, deja Desgaste/)).not.toBeInTheDocument()
    await userEvent.selectOptions(causa, 'Mal uso evidente')
    expect(screen.getByText('Márcalo solo si es muy evidente y haz una foto. Si dudas, deja Desgaste.')).toBeInTheDocument()
    expect(screen.getByText('No cubierta: la revisa la oficina')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: /Carcasa ficticia/ }))
    await waitFor(() => expect(enviadas).toEqual([{ operacion: 'trabajo_pieza_marcar', trabajo_equipo_id: 5, articulo_id: 1, cantidad: 1, causa: 'MAL_USO' }]))
  })
  it('sin conexión se anota con lo que ya se había visto y se envía al volver', async () => {
    let red = true
    const { ver, enviadas } = montarPieza(() => red)
    const primera = ver()
    await screen.findByRole('button', { name: 'Piezas cambiadas' })
    primera.unmount(); red = false
    ver()
    await userEvent.click(await screen.findByRole('button', { name: 'Piezas cambiadas' }))
    await userEvent.click(screen.getByRole('checkbox', { name: /Carcasa ficticia/ }))
    expect(await screen.findByText('Anotada · pendiente de enviar')).toBeInTheDocument()
    expect(enviadas).toEqual([])
    red = true
    await waitFor(() => expect(enviadas).toHaveLength(1), { timeout: 10000 })
    await waitFor(() => expect(screen.queryByText('Anotada · pendiente de enviar')).not.toBeInTheDocument(), { timeout: 10000 })
    await userEvent.click(screen.getByRole('checkbox', { name: /Carcasa ficticia/ }))
    await waitFor(() => expect(enviadas[1]).toEqual({ operacion: 'trabajo_pieza_quitar', trabajo_equipo_id: 5, articulo_id: 1 }), { timeout: 10000 })
  })
})

describe('Cargos por revisar', () => {
  const viaje = { parada_id: 40, trabajo_id: 13, plan_id: '9001-01-01', accion: 'ENTREGA' as const, fecha: '2026-12-20', trabajo_estado: 'ABIERTO', cobertura_nombre: 'Cobertura BÁSICA', idas: 1, vueltas: 2, idas_incluidas: 1, vueltas_incluidas: 1,
    ida_de_mas: false, vuelta_de_mas: true, de_mas: true, revision: null }
  it('lo roto en el transporte no se presenta como un cargo al cliente, y salen los viajes de más', async () => {
    const f = clienteFalso({ sesionInicial: true, rpc: async () => ok(40), tablas: { v_viajes_trabajo: [viaje], trabajo_piezas: [
      { id: 1, trabajo_id: 13, cantidad: 1, cargo: 'POR_REVISAR', cobertura: 'TOTAL', cubierta: true, causa: 'TRANSPORTE', transporte_por: 'AGENCIA', catalogo: { nombre: 'Cobertura TOTAL' }, anotado_en: '2026-12-20T10:00:00Z', baja_en: null, revision: null, articulo: { codigo: '9001-1', descripcion: 'Lámpara ficticia', pvp_centimos: 100 } }] } } as never)
    render(<MemoryRouter><CargosPorRevisar cliente={f.cliente} usuarioId={YO} /></MemoryRouter>)
    const fila = await screen.findByRole('row', { name: 'Cargo Lámpara ficticia' })
    expect(fila).toHaveTextContent('Falta decidir quién lo paga')
    expect(fila).toHaveTextContent('Lo llevaba: La agencia. Cobertura TOTAL la cubre.')
    const v = await screen.findByRole('row', { name: 'Viaje de más T-00013' })
    expect(v).toHaveTextContent(textoViajeDeMas(viaje))
    await userEvent.click(within(v).getByRole('button', { name: 'No se cobra' }))
    await userEvent.type(within(v).getByRole('textbox'), 'Fallo nuestro (ficticio)')
    await userEvent.click(within(v).getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(guardado(f, 'fn_viaje_revisar')[0]).toMatchObject({ p_parada_id: 40, p_revision: 'NO_SE_COBRA', p_nota: 'Fallo nuestro (ficticio)' }))
  })
})

describe('Cobertura del plan', () => {
  it('ofrece las activas y la que ya tiene, y dice los viajes que incluye', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { coberturas: [{ ...TOTAL, activa: false }, BASICA, { ...BASICA, codigo: 'VIEJA', nombre: 'Cobertura vieja', activa: false }], planes: [{ id: '9001-01-01', cobertura: 'TOTAL' }] } } as never)
    render(<CoberturaPlan cliente={f.cliente} usuarioId={YO} planId="9001-01-01" admin />)
    const lista = await screen.findByLabelText('Cobertura')
    expect([...(lista as HTMLSelectElement).options].map((o) => o.text)).toEqual(['Sin cobertura', 'Cobertura TOTAL (desactivada)', 'Cobertura BÁSICA'])
    await userEvent.selectOptions(lista, 'SELECT')
    expect(screen.getByText(/1 de ida y 1 de vuelta/)).toBeInTheDocument()
  })
})
