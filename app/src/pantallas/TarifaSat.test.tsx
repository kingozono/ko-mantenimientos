// Datos → Tarifa SAT, el Excel con su vista previa, los precios del plan y de dónde sale el precio del pedido. Datos ficticios (9001), precios inventados.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { escribirExcel, leerExcel } from '../lib/excel'
import { cambiosDeCasillas, claveCasilla, excelPactados, excelTarifa, leerExcelPactados, leerExcelTarifa, type PrecioPlan, type PrecioTarifa, type Tarifa } from '../lib/tarifa'
import { cargarPreparacion, textoPrecioDe } from '../lib/pedidos'
import { TIPOS_DE_SIEMPRE } from '../lib/tiposServicio'
import { PreciosPlan } from '../componentes/PreciosPlan'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasDatos } from '../pruebas/datosFicticios'

const YO = '00000000-0000-4000-8000-000000000001'
const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const ok = (data: unknown) => ({ data, error: null, status: 200 })
const no = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 }
const precio = (x: Partial<PrecioTarifa>): PrecioTarifa => ({ modelo_id: null, grupo_id: null, concepto: null, tipo_servicio: 'RUTA_TALLER', cobertura: 'SELECT', precio_centimos: null, desde: '2026-12-24', proximo_centimos: null, proximo_desde: null, ...x })
const PRECIOS = [precio({ grupo_id: 1, precio_centimos: 9000, proximo_centimos: 9900, proximo_desde: '2027-01-01' }), precio({ modelo_id: 12, precio_centimos: 20000 }), precio({ concepto: 'VIAJE_EXTRA', tipo_servicio: null, cobertura: null, precio_centimos: 3000 })]
const GRUPOS = [{ id: 1, nombre: 'Murales ficticios', activo: true }], CONCEPTOS = [{ codigo: 'VIAJE_EXTRA', nombre: 'Viaje extra', activo: true }]
const MODELOS = [{ id: 10, nombre: 'Mural ficticio', tarifa_grupo_id: 1, activo: true }, { id: 11, nombre: 'Mural ficticio gris', tarifa_grupo_id: 1, activo: true }, { id: 12, nombre: 'Generador ficticio', tarifa_grupo_id: null, activo: true }]
const COBS = [{ codigo: 'TOTAL', nombre: 'Cobertura TOTAL', orden: 1, activa: true }, { codigo: 'SELECT', nombre: 'Cobertura BÁSICA', orden: 2, activa: true }]
const PLAN: PrecioPlan = { plan_id: '9001-01-01', cliente: 'Cliente ficticio', centro: 'Centro ficticio', modelo_id: 10, modelo: 'Mural ficticio', equipos: 2, tipo_servicio: 'RUTA_TALLER', cobertura: 'SELECT',
  pactado_centimos: 7000, pactado_en: '2026-12-24T10:00:00Z', pactado_por: 'Persona ficticia', pactado_nota: 'De siempre', tarifa_centimos: 9000, tarifa_desde: '2026-12-24', tarifa_grupo: 'Murales ficticios' }
const PLAN2: PrecioPlan = { ...PLAN, plan_id: '9001-02-01', modelo_id: 12, modelo: 'Generador ficticio', pactado_centimos: null, pactado_en: null, pactado_por: null, pactado_nota: null, tarifa_centimos: 20000 }
const T: Tarifa = { fecha: '2026-12-24', precios: PRECIOS, grupos: GRUPOS, conceptos: CONCEPTOS, modelos: MODELOS, tipos: TIPOS_DE_SIEMPRE.slice(0, 2), coberturas: COBS }
const ida = (t: ReturnType<typeof excelTarifa>) => leerExcel(escribirExcel('Hoja', t.columnas, t.filas)).filas

function montar(ruta = '/datos/tarifa-sat', rol = 'administracion', hay = true) {
  const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol, activo: true },
    rpc: async (fn: string) => (!hay ? no : fn === 'fn_tarifa_lista' ? ok(PRECIOS) : fn === 'fn_plan_precios' ? ok([PLAN, PLAN2]) : ok(1)),
    tablas: { ...tablasDatos(), tarifa_grupos: GRUPOS, tarifa_conceptos: CONCEPTOS, modelos_equipos: MODELOS, coberturas: COBS } } as never)
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const guardado = (f: ReturnType<typeof clienteFalso>, fn: string) => f.rpc.mock.calls.filter(([n]) => n === fn).map(([, a]) => a as Record<string, unknown>)

describe('Excel de la tarifa', () => {
  it('lo exportado y vuelto a leer no cambia nada', () => {
    const r = leerExcelTarifa(T, ida(excelTarifa(T)))
    expect(r.errores).toEqual([])
    expect(cambiosDeCasillas(T, r.textos)).toEqual({ cambios: [], errores: [] })
  })
  it('dice qué cambia: un precio, uno que se queda vacío y uno nuevo; lo que no viene no se toca', () => {
    const filas = [['Modelo o grupo', 'SAT Ruta Taller · Cobertura BÁSICA', 'SAT Ruta Centro · Cobertura TOTAL', 'Precio sin modelo'], ['Murales ficticios', '95,50', '150', ''], ['Generador ficticio', '', '', ''], ['Viaje extra', '', '', '30']]
    const { cambios } = cambiosDeCasillas(T, leerExcelTarifa(T, filas).textos)
    expect(cambios.map((c) => [c.nombre, c.detalle, c.cambio.antes, c.cambio.precio_centimos])).toEqual([
      ['Murales ficticios', 'SAT Ruta Centro · Cobertura TOTAL', null, 15000], ['Murales ficticios', 'SAT Ruta Taller · Cobertura BÁSICA', 9000, 9550], ['Generador ficticio', 'SAT Ruta Taller · Cobertura BÁSICA', 20000, null]])
    expect(cambios[1].cambio).toEqual({ grupo_id: 1, tipo_servicio: 'RUTA_TALLER', cobertura: 'SELECT', precio_centimos: 9550, antes: 9000 })
  })
  it('lo que no se entiende se dice, no se adivina', () => {
    const cab = ['Modelo o grupo', 'SAT Ruta Taller · Cobertura BÁSICA', 'SAT Inventado · Cobertura BÁSICA']
    expect(leerExcelTarifa(T, [cab, ['Mural ficticio', '1', ''], ['No existe', '1', ''], ['Generador ficticio', '1', ''], ['generador  FICTICIO', '2', '']]).errores).toEqual([
      'La columna «SAT Inventado · Cobertura BÁSICA» no es de ningún tipo de servicio y cobertura activos', 'Fila 2: «Mural ficticio» toma el precio de su grupo', 'Fila 3: «No existe» no está en la tarifa', 'Fila 5: «generador  FICTICIO» ya venía en la fila 4'])
    expect(cambiosDeCasillas(T, new Map([[claveCasilla('m12', 'RUTA_TALLER', 'SELECT'), 'veinte']])).errores).toEqual(['Generador ficticio, SAT Ruta Taller · Cobertura BÁSICA: «veinte» no es un precio'])
  })
  it('precios pactados: ida y vuelta, un cambio, uno que se quita y un plan que no existe', () => {
    const lista = [PLAN, PLAN2]
    expect(leerExcelPactados(lista, ida(excelPactados(lista)))).toEqual({ cambios: [], errores: [] })
    const r = leerExcelPactados(lista, [['Plan', 'Modelo', 'Precio pactado'], ['9001-01-01', 'Mural ficticio', ''], ['9001-02-01', 'Generador ficticio', '180'], ['9001-99-01', 'X', '1']])
    expect(r.cambios.map((c) => c.cambio)).toEqual([{ plan_id: '9001-01-01', modelo_id: 10, precio_centimos: null, antes: 7000, nota: 'De siempre' }, { plan_id: '9001-02-01', modelo_id: 12, precio_centimos: 18000, antes: null, nota: null }])
    expect(r.errores).toEqual(['Fila 4: el plan 9001-99-01 no tiene el modelo «X»'])
  })
})

describe('Datos → Tarifa SAT', () => {
  it('administración cambia una casilla y guarda solo eso, con el precio que veía', async () => {
    const f = montar()
    await userEvent.selectOptions(await screen.findByLabelText('Tipo de servicio'), 'SAT Ruta Taller')
    const c = screen.getByLabelText('Murales ficticios: Cobertura BÁSICA')
    expect(c).toHaveValue('90,00')
    expect(screen.getByText(/99,00.*desde el 1\/1\/2027/)).toBeInTheDocument()
    expect(screen.getByText('Mural ficticio, Mural ficticio gris')).toBeInTheDocument()
    await userEvent.clear(c); await userEvent.type(c, '91,5')
    await userEvent.click(screen.getByRole('button', { name: /^Guardar 1 precio desde/ }))
    expect(await screen.findByText(/1 precio guardado/)).toBeInTheDocument()
    expect(guardado(f, 'fn_tarifa_guardar')[0].p_cambios).toEqual([{ grupo_id: 1, tipo_servicio: 'RUTA_TALLER', cobertura: 'SELECT', precio_centimos: 9150, antes: 9000 }])
  })
  it('la oficina la ve sin casillas ni importar', async () => {
    montar('/datos/tarifa-sat', 'oficina')
    await userEvent.selectOptions(await screen.findByLabelText('Tipo de servicio'), 'SAT Ruta Taller')
    expect(screen.getByRole('row', { name: /Murales ficticios/ })).toHaveTextContent('90,00')
    expect(screen.queryByLabelText('Murales ficticios: Cobertura BÁSICA')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Importar de Excel' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Exportar a Excel' })).toBeInTheDocument()
  })
  it('el técnico no entra', async () => {
    const f = montar('/datos/tarifa-sat', 'tecnico')
    await waitFor(() => expect(f.cliente).toBeTruthy())
    await new Promise((r) => setTimeout(r, 50))
    expect(guardado(f, 'fn_tarifa_lista')).toEqual([])
    expect(screen.queryByText('Precios sin modelo')).not.toBeInTheDocument()
  })
  it('sin la migración lo dice', async () => {
    montar('/datos/tarifa-sat', 'administracion', false)
    expect(await screen.findByText(/todavía no está en la base de datos/)).toBeInTheDocument()
  })
  it('importar enseña antes y después, y hasta guardar no se manda nada', async () => {
    const f = montar()
    await screen.findByLabelText('Tipo de servicio')
    const b = escribirExcel('T', [{ titulo: 'Modelo o grupo', tipo: 'texto', ancho: 10 }, { titulo: 'SAT Ruta Taller · Cobertura BÁSICA', tipo: 'euros', ancho: 10 }], [['Generador ficticio', null]])
    await userEvent.upload(screen.getByLabelText('Fichero de Excel'), new File([b as BlobPart], 't.xlsx'))
    const previa = await screen.findByRole('region', { name: 'Lo que cambia con el Excel' })
    expect(within(previa).getByRole('row', { name: /Generador ficticio/ })).toHaveTextContent(/200,00.*sin precio/)
    expect(previa).toHaveTextContent('1 precio se queda vacío')
    expect(guardado(f, 'fn_tarifa_guardar')).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: /^Guardar 1 precio/ }))
    await waitFor(() => expect(guardado(f, 'fn_tarifa_guardar')[0].p_cambios).toEqual([{ modelo_id: 12, tipo_servicio: 'RUTA_TALLER', cobertura: 'SELECT', precio_centimos: null, antes: 20000 }]))
  })
  it('modelos que comparten precio', async () => {
    const f = montar('/datos/tarifa-sat?ver=grupos')
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Murales ficticios' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Generador ficticio' }))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(guardado(f, 'fn_tarifa_grupo_guardar')[0].p_grupo).toEqual({ id: 1, activo: true, nombre: 'Murales ficticios', modelos: [10, 11, 12] }))
  })
})

describe('Precio pactado en el plan', () => {
  const ver = (admin: boolean) => {
    const f = clienteFalso({ sesionInicial: true, rpc: async (fn: string) => ok(fn === 'fn_plan_precios' ? [PLAN] : 1) } as never)
    render(<PreciosPlan cliente={f.cliente} usuarioId={YO} planId="9001-01-01" admin={admin} />)
    return f
  }
  it('se ve con su fecha y su autor, junto a la tarifa, y administración lo cambia', async () => {
    const f = ver(true)
    const c = await screen.findByLabelText('Precio pactado de Mural ficticio')
    expect(c).toHaveValue('70,00')
    expect(screen.getByText(/Tarifa: 90,00.*Murales ficticios/)).toBeInTheDocument()
    expect(screen.getByText(/puesto por Persona ficticia/)).toBeInTheDocument()
    await userEvent.clear(c); await userEvent.type(c, '72')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar precios' }))
    await waitFor(() => expect(guardado(f, 'fn_plan_precios_guardar')[0].p_cambios).toEqual([{ plan_id: '9001-01-01', modelo_id: 10, precio_centimos: 7200, antes: 7000, nota: 'De siempre' }]))
  })
  it('se puede escribir una nota sin precio pactado, y no dice «Guardado» si la base no la guarda (28/12)', async () => {
    let filas = 1
    const f = clienteFalso({ sesionInicial: true, rpc: async (fn: string) => ok(fn === 'fn_plan_precios' ? [{ ...PLAN2, plan_id: '9001-01-01' }] : filas) } as never)
    render(<PreciosPlan cliente={f.cliente} usuarioId={YO} planId="9001-01-01" admin />)
    await userEvent.type(await screen.findByLabelText('Nota del precio de Generador ficticio'), 'Nota ficticia')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar precios' }))
    await waitFor(() => expect(guardado(f, 'fn_plan_precios_guardar')[0].p_cambios).toEqual([{ plan_id: '9001-01-01', modelo_id: 12, precio_centimos: null, antes: null, nota: 'Nota ficticia' }]))
    expect(await screen.findByText(/^Guardado/)).toBeInTheDocument()
    filas = 0
    await userEvent.type(await screen.findByLabelText('Nota del precio de Generador ficticio'), 'Otra')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar precios' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se ha guardado')
    expect(screen.queryByText(/^Guardado/)).toBeNull()
    expect(screen.getByLabelText('Nota del precio de Generador ficticio')).toHaveValue('Otra')   // lo escrito no se pierde
  })
  it('si solo se guarda una parte, lo dice y conserva la nota que falta', async () => {
    const f = clienteFalso({ sesionInicial: true, rpc: async (fn: string) => ok(fn === 'fn_plan_precios' ? [PLAN, { ...PLAN2, plan_id: '9001-01-01' }] : 1) } as never)
    render(<PreciosPlan cliente={f.cliente} usuarioId={YO} planId="9001-01-01" admin />)
    const c = await screen.findByLabelText('Precio pactado de Mural ficticio')
    await userEvent.clear(c); await userEvent.type(c, '72')
    await userEvent.type(screen.getByLabelText('Nota del precio de Generador ficticio'), 'Nota ficticia')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar precios' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('alguna nota no')
    expect(screen.getByLabelText('Nota del precio de Generador ficticio')).toHaveValue('Nota ficticia')
  })
  it('la oficina solo lo lee', async () => {
    ver(false)
    expect(await screen.findByText(/70,00/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })
})

describe('De dónde sale el precio del pedido', () => {
  const linea = { orden: 1, referencia: '9001-SAT', descripcion: 'Servicio ficticio', cantidad_centesimas: 200, pvp_centimos: 7000, origen: 'ULTIMO_PEDIDO_PLAN', precio_plan_id: null, precio_fecha: '2026-12-24', precio_origen: 'PACTADO' }
  const planes = { planes: [{ id: '9001-01-01', cantidad_prevista: 2, descripcion_equipos: null, centros: null }] }
  it('lo dice con palabras', () => {
    expect(textoPrecioDe({ origen: 'PACTADO', plan_id: null, fecha: '2026-12-24' }, (x) => x)).toBe('Precio pactado · 2026-12-24')
    expect(textoPrecioDe({ origen: 'TARIFA', plan_id: null, fecha: '2026-12-24' }, (x) => x)).toBe('Tarifa SAT desde el 2026-12-24')
  })
  it('usa la propuesta nueva y, sin ella en la base, la de siempre', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: planes, rpc: async (fn: string) => (fn === 'fn_pedido_propuesta' ? ok([linea]) : no) } as never)
    expect((await cargarPreparacion(f.cliente, ['9001-01-01']))[0].lineas[0]).toMatchObject({ precio: '70,00', precioDe: { origen: 'PACTADO' } })
    // P2-1 de R-111: si no se ha podido aplicar el precio, el aviso de la base llega a la línea.
    const a = clienteFalso({ sesionInicial: true, tablas: planes, rpc: async () => ok([{ ...linea, precio_origen: 'PEDIDO', aviso: 'Revisa el precio (ficticio)' }]) } as never)
    expect((await cargarPreparacion(a.cliente, ['9001-01-01']))[0].lineas[0].aviso).toBe('Revisa el precio (ficticio)')
    const v = clienteFalso({ sesionInicial: true, tablas: planes, rpc: async (fn: string) => (fn === 'fn_pedido_lineas_propuesta' ? ok([{ ...linea, precio_origen: 'ALBARAN' }]) : no) } as never)
    expect((await cargarPreparacion(v.cliente, ['9001-01-01']))[0].lineas[0].precioDe).toMatchObject({ origen: 'ALBARAN' })
  })
})
