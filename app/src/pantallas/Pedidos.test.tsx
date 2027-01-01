// Preparar pedidos (#118) con datos ficticios 9001: elegir en Vencimientos, propuesta del último pedido,
// p_pedidos exactos, descarga del TXT tal cual, errores de la base de datos tal cual, reintento sin
// duplicar y lista de ficheros.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { CONTENIDO_HEX, PROPUESTA_0101, PROPUESTA_0201, conVistaImportables, tablasPedidos } from '../pruebas/pedidosFicticios'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'
import { aCentesimas, aCentimos, bytesDeBytea, situacionTrabajo, textoCantidad, textoEuros } from '../lib/pedidos'
import { hoyEnEspana } from '../lib/fechas'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const YO = '00000000-0000-4000-8000-000000000001'
const TOKEN = `Bearer x.${btoa(JSON.stringify({ sub: YO }))}.y`
const ok = (data: unknown) => ({ data, error: null, status: 200 })
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>
const FICHERO = { fichero_id: 3, nombre_fichero: 'PEDIDOS_KO-MTO_20261202_00003.txt', contenido: CONTENIDO_HEX }

/** Como la base de datos: la propuesta por plan y preparar (devuelve el fichero). */
const rpcBase = (extra?: Rpc): Rpc => async (fn, a) => {
  if (fn === 'fn_pedido_lineas_propuesta') return ok(a.p_plan_id === '9001-01-01' ? PROPUESTA_0101 : PROPUESTA_0201)
  // Ayuda de #306 (técnico al abrir): en estas pruebas, como si la base no la tuviera. Se prueba en Tecnicos.test.tsx.
  if (fn === 'fn_tecnico_para_plan') return { data: null, error: { code: 'PGRST202', message: 'sin #306' }, status: 404 }
  // Tarifa SAT (24/12/2026): aquí, como si la base no la tuviera. Se prueba en TarifaSat.test.tsx.
  if (fn === 'fn_pedido_propuesta' || fn === 'fn_plan_precios') return { data: null, error: { code: 'PGRST202', message: 'sin tarifa' }, status: 404 }
  if (extra) return extra(fn, a)
  if (fn === 'fn_pedidos_preparar') return ok([FICHERO])
  return ok(1)
}

function montar(ruta: string, opciones: { rpc?: Rpc; rol?: string; tablas?: Record<string, unknown[]> } = {}) {
  const tablas = conVistaImportables(opciones.tablas ?? { ...tablasPedidos(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS })
  const f = clienteFalso({ sesionInicial: true, tablas, rpc: opciones.rpc ?? rpcBase(),
    perfil: { nombre: 'Persona ficticia', rol: opciones.rol ?? 'oficina', activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return { f, tablas }
}
const llamadas = (f: ReturnType<typeof clienteFalso>, fn: string) =>
  f.rpc.mock.calls.map(([n, a], i) => ({ n, a, cab: f.cabeceras[i] })).filter((x) => x.n === fn)
const pedido = (plan: string) => screen.findByRole('group', { name: new RegExp(`^Pedido ${plan}`) })

let descargas: { nombre: string; blob: Blob }[] = []
beforeEach(() => {
  descargas = []
  const blobs = new Map<string, Blob>()
  URL.createObjectURL = vi.fn((b: Blob) => { const u = `blob:ficticio/${blobs.size}`; blobs.set(u, b); return u })
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    descargas.push({ nombre: this.download, blob: blobs.get(this.href)! })
  })
})
afterEach(() => { vi.restoreAllMocks() })

describe('Números y fichero', () => {
  it('importes con punto de miles y situación del trabajo en pocas palabras', () => {
    expect([textoEuros(0), textoEuros(98550), textoEuros(123456789)]).toEqual(['0,00 €', '985,50 €', '1.234.567,89 €'])
    const pr = (o: Partial<{ alcance_vigente: number | null; terminados: number; entregados: number; pendientes_entrega: number; completo: boolean }>) =>
      ({ alcance_vigente: 4, terminados: 0, entregados: 0, pendientes_entrega: 0, completo: false, ...o })
    expect(situacionTrabajo({ estado: 'ANULADO', progreso: null })).toBe('Trabajo anulado')
    expect(situacionTrabajo({ estado: 'CERRADO', progreso: pr({}) })).toBe('Hecho: trabajo cerrado')
    expect(situacionTrabajo({ estado: 'ABIERTO', progreso: null })).toBe('Abierto: sin equipos terminados todavía')
    expect(situacionTrabajo({ estado: 'ABIERTO', progreso: pr({ terminados: 1 }) })).toBe('Abierto: 1 de 4 terminados')
    expect(situacionTrabajo({ estado: 'ABIERTO', progreso: pr({ terminados: 4, pendientes_entrega: 4, completo: true }) }))
      .toBe('Abierto: 4 de 4 terminados, 4 por entregar')
    expect(situacionTrabajo({ estado: 'ABIERTO', progreso: pr({ terminados: 4, entregados: 4, completo: true }) }))
      .toBe('Abierto: 4 de 4 entregados, falta cerrar')
  })

  it('cantidades × 100 y precios en céntimos; bytea tal cual', () => {
    expect([aCentesimas('2'), aCentesimas('1,5'), aCentesimas('1.25'), aCentesimas('0'), aCentesimas('x')]).toEqual([200, 150, 125, null, null])
    expect([aCentimos('45'), aCentimos('39,90'), aCentimos('0'), aCentimos('')]).toEqual([4500, 3990, 0, null])
    expect([textoCantidad(200), textoCantidad(150), textoCantidad(125)]).toEqual(['2', '1,5', '1,25'])
    expect([...bytesDeBytea(CONTENIDO_HEX)!].slice(-3)).toEqual([0xf1, 0x0d, 0x0a])        // «ñ» cp1252 y CRLF, sin recodificar
    expect(bytesDeBytea('texto')).toBeNull()
  })
})

describe('Preparar pedidos', () => {
  it('en Vencimientos se eligen planes y «Preparar pedidos (N)» lleva a prepararlos', async () => {
    montar('/vencimientos')
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Elegir 9001-01-01' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Elegir 9001-02-01' }))
    expect(screen.getByRole('region', { name: 'Planes elegidos' })).toHaveTextContent('2 planes elegidos')
    await userEvent.click(screen.getByRole('button', { name: 'Preparar pedidos (2)' }))
    expect(await pedido('9001-01-01')).toBeInTheDocument()
    expect(await pedido('9001-02-01')).toBeInTheDocument()
  })

  it('propone artículos y cantidades del último pedido del plan, con el último precio del cliente y de dónde sale', async () => {
    montar('/pedidos/preparar?planes=9001-01-01,9001-02-01')
    const p1 = await pedido('9001-01-01')
    expect(p1).toHaveTextContent('3 equipos previstos')
    expect(p1).toHaveTextContent('Artículos y cantidades del último pedido del plan')
    expect(within(p1).getByLabelText('Referencia, línea 1')).toHaveValue('FIC-MTO-A')
    expect(within(p1).getByLabelText('Cantidad, línea 2')).toHaveValue('1,5')
    expect(within(p1).getByLabelText('Precio neto unitario, línea 2')).toHaveValue('39,90')
    expect(p1).toHaveTextContent('Último pedido: 9001-02-01 · 28/11/2026')        // de otro centro del cliente
    expect(p1).toHaveTextContent('Último pedido: 9001-01-01 · 15/11/2026')
    // Sin pedido de KO-MTO con ese artículo: precio del último albarán del ERP.
    expect(within(p1).getByLabelText('Precio neto unitario, línea 3')).toHaveValue('12,50')
    expect(p1).toHaveTextContent('Último albarán · 15/10/2026')
  })

  it('plan que nunca tuvo pedido: artículos del cliente con su precio y la cantidad por rellenar', async () => {
    montar('/pedidos/preparar?planes=9001-02-01')
    const p2 = await pedido('9001-02-01')
    expect(p2).toHaveTextContent('El plan nunca tuvo pedido: artículos que ha pedido el cliente')
    expect(within(p2).getByLabelText('Referencia, línea 1')).toHaveValue('FIC-MTO-A')
    expect(within(p2).getByLabelText('Cantidad, línea 1')).toHaveValue('')
    expect(within(p2).getByLabelText('Precio neto unitario, línea 1')).toHaveValue('45,00')
    expect(p2).toHaveTextContent('Último pedido: 9001-02-01 · 28/11/2026')
    // Si se cambia el precio a mano, ya no se dice de dónde sale.
    await userEvent.type(within(p2).getByLabelText('Precio neto unitario, línea 1'), '1')
    expect(p2).not.toHaveTextContent('Último pedido')
  })

  it('sin pedidos anteriores del cliente: una línea por rellenar', async () => {
    montar('/pedidos/preparar?planes=9001-01-01', { rpc: async (fn) => ok(fn === 'fn_pedido_lineas_propuesta' ? [] : null) })
    const p1 = await pedido('9001-01-01')
    expect(p1).toHaveTextContent('Sin pedidos anteriores del cliente')
    expect(within(p1).getByLabelText('Referencia, línea 1')).toHaveValue('')
    expect(within(p1).getByLabelText('Cantidad, línea 1')).toHaveValue('3')
    expect(within(p1).getByLabelText('Precio neto unitario, línea 1')).toHaveValue('')
  })

  it('genera: p_pedidos exactos (precio editado), abre trabajos y descarga el TXT tal cual', async () => {
    const { f } = montar('/pedidos/preparar?planes=9001-01-01,9001-02-01')
    const p1 = await pedido('9001-01-01')
    await userEvent.clear(within(p1).getByLabelText('Precio neto unitario, línea 1'))
    await userEvent.type(within(p1).getByLabelText('Precio neto unitario, línea 1'), '47,5')
    // #316 (opción A): «Su referencia» muestra el ID del plan y no se puede cambiar.
    const suRef = within(p1).getByLabelText('Su referencia') as HTMLInputElement
    expect(suRef.value).toMatch(/^9001-/)
    expect(suRef).toHaveAttribute('readonly')
    await userEvent.type(within(p1).getByLabelText('Su pedido (opcional)'), 'PC-FICTICIO-1')
    const p2 = await pedido('9001-02-01')
    await userEvent.type(within(p2).getByLabelText('Cantidad, línea 1'), '2')
    await userEvent.click(screen.getByRole('button', { name: 'Abrir trabajos y generar TXT (2)' }))
    expect(await screen.findByText(/Se han abierto 2 trabajos y se ha generado PEDIDOS_KO-MTO_20261202_00003.txt/)).toBeInTheDocument()
    const [l] = llamadas(f, 'fn_pedidos_preparar')
    expect(l.a).toEqual({ p_clave: expect.any(String), p_fecha: hoyEnEspana(), p_pedidos: [
      { plan_id: '9001-01-01', su_pedido: 'PC-FICTICIO-1', lineas: [
        { referencia: 'FIC-MTO-A', descripcion: 'Mantenimiento ficticio A', cantidad_centesimas: 200, pvp_centimos: 4750 },
        { referencia: 'FIC-MTO-B', descripcion: 'Mantenimiento ficticio B', cantidad_centesimas: 150, pvp_centimos: 3990 },
        { referencia: 'FIC-MTO-C', descripcion: 'Mantenimiento ficticio C', cantidad_centesimas: 100, pvp_centimos: 1250 }] },
      { plan_id: '9001-02-01', su_pedido: null, lineas: [
        { referencia: 'FIC-MTO-A', descripcion: 'Mantenimiento ficticio A', cantidad_centesimas: 200, pvp_centimos: 4500 }] },
    ] })
    expect(l.cab.Authorization).toBe(TOKEN)
    expect(descargas).toHaveLength(1)
    expect(descargas[0].nombre).toBe('PEDIDOS_KO-MTO_20261202_00003.txt')
    expect(descargas[0].blob.type).toBe('text/plain;charset=windows-1252')
    expect(new Uint8Array(await descargas[0].blob.arrayBuffer())).toEqual(bytesDeBytea(CONTENIDO_HEX))
  })

  it('sin cantidad, sin referencia o sin precio no se envía; añadir y quitar líneas y planes', async () => {
    const { f } = montar('/pedidos/preparar?planes=9001-01-01,9001-02-01')
    const p2 = await pedido('9001-02-01')
    await userEvent.click(screen.getByRole('button', { name: /Abrir trabajos/ }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('9001-02-01, línea 1: la cantidad tiene que ser mayor que 0'))
    await userEvent.type(within(p2).getByLabelText('Cantidad, línea 1'), '1')
    await userEvent.click(within(p2).getByRole('button', { name: 'Añadir línea' }))
    await userEvent.click(screen.getByRole('button', { name: /Abrir trabajos/ }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('9001-02-01, línea 2: falta la referencia del artículo.'))
    await userEvent.type(within(p2).getByLabelText('Referencia, línea 2'), 'FIC-MTO-C')
    await userEvent.click(screen.getByRole('button', { name: /Abrir trabajos/ }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('9001-02-01, línea 2: falta el precio unitario'))
    within(p2).getAllByRole('button', { name: /^Quitar la línea/ }).at(-1)!.click()
    await waitFor(() => expect(within(p2).queryByLabelText('Referencia, línea 2')).toBeNull())
    await userEvent.click(within(p2).getByRole('button', { name: 'Quitar este plan' }))
    expect(screen.getByRole('button', { name: 'Abrir trabajos y generar TXT (1)' })).toBeInTheDocument()
    expect(llamadas(f, 'fn_pedidos_preparar')).toHaveLength(0)
  })

  it('importe total del pedido bajo el precio unitario: se recalcula al cambiar cantidades y precios', async () => {
    montar('/pedidos/preparar?planes=9001-01-01,9001-02-01')
    const p1 = await pedido('9001-01-01')
    const p2 = await pedido('9001-02-01')
    // 2 × 45,00 + 1,5 × 39,90 + 1 × 12,50 = 162,35
    expect(within(p1).getByText('Importe total').parentElement).toHaveTextContent('Importe total 162,35 €')
    // Línea sin cantidad: no suma y lo dice.
    expect(within(p2).getByText('Importe total').parentElement).toHaveTextContent('0,00 €Falta 1 línea por completar')
    await userEvent.type(within(p2).getByLabelText('Cantidad, línea 1'), '30')
    expect(within(p2).getByText('Importe total').parentElement).toHaveTextContent('Importe total 1.350,00 €')
    await userEvent.clear(within(p1).getByLabelText('Precio neto unitario, línea 1'))
    await userEvent.type(within(p1).getByLabelText('Precio neto unitario, línea 1'), '50')
    expect(within(p1).getByText('Importe total').parentElement).toHaveTextContent('Importe total 172,35 €')
  })

  it('los rechazos de la base de datos se muestran tal cual (y el siguiente intento lleva otra clave)', async () => {
    const mensajes = [
      'El plan 9001-01-01 ya tiene un trabajo de mantenimiento abierto: prepara su pedido desde ese trabajo',
      'El pedido del plan 9001-01-01 necesita al menos una línea',
      'La clave 00000000-0000-4000-8000-0000000000ab ya se usó con otros datos',
    ]
    let llamadasHechas = 0
    const { f } = montar('/pedidos/preparar?planes=9001-01-01', { rpc: rpcBase(async () =>
      ({ data: null, error: { message: mensajes[llamadasHechas++], code: 'P0001' }, status: 400 })) })
    await pedido('9001-01-01')
    for (const m of mensajes) {
      await userEvent.click(screen.getByRole('button', { name: /Abrir trabajos/ }))
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(m))
    }
    const k = llamadas(f, 'fn_pedidos_preparar').map((x) => x.a.p_clave)
    expect(new Set(k).size).toBe(3)                         // rechazo normal (400): clave nueva cada vez
    expect(descargas).toHaveLength(0)
  })

  it('un error de la base de datos se muestra tal cual', async () => {
    const msg = 'El plan 9001-01-01 ya tiene un trabajo de mantenimiento abierto: prepara su pedido desde ese trabajo'
    montar('/pedidos/preparar?planes=9001-01-01', { rpc: rpcBase(async () => ({ data: null, error: { message: msg, code: 'P0001' }, status: 400 })) })
    await pedido('9001-01-01')
    await userEvent.click(screen.getByRole('button', { name: /Abrir trabajos/ }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(msg))
    expect(descargas).toHaveLength(0)
  })

  it('respuesta perdida: al volver se recupera la preparación y el reintento lleva la misma clave', async () => {
    const vistas = new Set<string>()
    const rpcBD = (perder: boolean) => rpcBase(async (fn, a) => {
      if (fn !== 'fn_pedidos_preparar') return ok(1)
      vistas.add(String(a.p_clave))
      return perder ? { data: null, error: { message: 'Gateway timeout' }, status: 504 } : ok([FICHERO])
    })
    montar('/pedidos/preparar?planes=9001-01-01', { rpc: rpcBD(true) })
    const p1 = await pedido('9001-01-01')
    await userEvent.clear(within(p1).getByLabelText('Precio neto unitario, línea 1'))
    await userEvent.type(within(p1).getByLabelText('Precio neto unitario, línea 1'), '50')
    await userEvent.click(screen.getByRole('button', { name: /Abrir trabajos/ }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('puede que no se haya guardado'))
    cleanup()

    const { f } = montar('/pedidos/preparar?planes=9001-01-01', { rpc: rpcBD(false) })
    expect(await screen.findByText(/Hay una preparación sin confirmar/)).toBeInTheDocument()
    const precio = within(await pedido('9001-01-01')).getByLabelText('Precio neto unitario, línea 1')
    expect(precio).toHaveValue('50')
    expect(precio).toBeDisabled()                                   // fijo hasta saber si se hizo
    await userEvent.click(screen.getByRole('button', { name: 'Comprobar y generar' }))
    expect(await screen.findByText(/se ha generado PEDIDOS_KO-MTO_20261202_00003.txt/)).toBeInTheDocument()
    expect(vistas.size).toBe(1)
    expect(llamadas(f, 'fn_pedidos_preparar')).toHaveLength(1)
  })
})

describe('Preparar: vigencia del fichero devuelto', () => {
  it('reintento tras perder la respuesta: si otra sesión ya lo importó, no se descarga para importar', async () => {
    let perder = true
    const { tablas } = montar('/pedidos/preparar?planes=9001-01-01', { rpc: rpcBase(async (fn) => {
      if (fn !== 'fn_pedidos_preparar') return ok(1)
      if (perder) { perder = false; return { data: null, error: { message: 'Gateway timeout' }, status: 504 } }
      return ok([FICHERO])                       // la base de datos devuelve los bytes guardados
    }) })
    await pedido('9001-01-01')
    await userEvent.click(screen.getByRole('button', { name: /Abrir trabajos/ }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('puede que no se haya guardado'))
    ;(tablas.pedidos_ficheros as Record<string, unknown>[]).find((x) => x.id === 3)!.estado = 'IMPORTADO_LIDER'   // otra sesión
    await userEvent.click(screen.getByRole('button', { name: 'Comprobar y generar' }))
    expect(await screen.findByText(/se ha generado PEDIDOS_KO-MTO_20261202_00003.txt/)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('No se ha descargado para importar: El fichero ya está importado en el ERP')
    expect(descargas).toHaveLength(0)
  })
})

describe('Ficheros sustituidos', () => {
  it('la pantalla no calcula la regla: hace lo que dice v_pedidos_ficheros_importables', async () => {
    const tablas: Record<string, Record<string, unknown>[]> = { ...tablasPedidos(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS }
    // La vista manda aunque, por las tablas, el 2 «parecería» importable y el 1 no.
    tablas.v_pedidos_ficheros_importables = [
      { fichero_id: 2, importable: false, motivo: 'SUSTITUIDO', sustituido_por_id: 9, sustituido_por: 'PEDIDOS_KO-MTO_20261201_00009.txt' },
      { fichero_id: 3, importable: true, motivo: null, sustituido_por_id: null, sustituido_por: null },
      { fichero_id: 1, importable: false, motivo: 'YA_IMPORTADO', sustituido_por_id: null, sustituido_por: null },
    ]
    const { f } = montar('/pedidos', { tablas })
    const f2 = await screen.findByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261130_00002.txt' })
    expect(f.from).toHaveBeenCalledWith('v_pedidos_ficheros_importables')
    expect(f2).toHaveTextContent('Sustituido por PEDIDOS_KO-MTO_20261201_00009.txt: no lo importes')
    expect(within(f2).queryByRole('button', { name: 'Descargar para importar' })).toBeNull()
    const f3 = screen.getByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261202_00003.txt' })
    // Al pedir la descarga se vuelve a leer la vista: si ya no es importable, no se descarga.
    tablas.v_pedidos_ficheros_importables[1] = { fichero_id: 3, importable: false, motivo: 'CON_AVISOS', sustituido_por_id: null, sustituido_por: null }
    await userEvent.click(within(f3).getByRole('button', { name: 'Descargar para importar' }))
    await waitFor(() => expect(within(f3).getByRole('alert')).toHaveTextContent('Tiene avisos de cambios posteriores: no vale para importar.'))
    expect(descargas).toHaveLength(0)
  })

  it('un fichero que no sale en la vista no se ofrece para importar', async () => {
    const tablas: Record<string, Record<string, unknown>[]> = { ...tablasPedidos(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS }
    tablas.v_pedidos_ficheros_importables = []
    montar('/pedidos', { tablas })
    const f2 = await screen.findByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261130_00002.txt' })
    expect(within(f2).queryByRole('button', { name: 'Descargar para importar' })).toBeNull()
    expect(within(f2).getByRole('button', { name: 'Descargar copia (no importar)' })).toBeInTheDocument()
  })

  it('en la lista: el antiguo sale como «sustituido, no importar» y solo da la copia; el nuevo se importa', async () => {
    const tablas: Record<string, Record<string, unknown>[]> = { ...tablasPedidos(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS }
    tablas.pedidos_ficheros.push({ id: 6, nombre_fichero: 'PEDIDOS_KO-MTO_20261201_00006.txt', trabajo_ids: [72], estado: 'GENERADO',
      generado_en: '2026-12-01T11:00:00Z', importado_en: null, contenido: CONTENIDO_HEX })
    montar('/pedidos', { tablas })
    const viejo = await screen.findByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261130_00002.txt' })
    expect(viejo).toHaveTextContent('Sustituido, no importar')
    expect(viejo).toHaveTextContent('Sustituido por PEDIDOS_KO-MTO_20261201_00006.txt: no lo importes')
    expect(within(viejo).queryByRole('button', { name: 'Descargar para importar' })).toBeNull()
    expect(within(viejo).getByRole('button', { name: 'Descargar copia (no importar)' })).toBeInTheDocument()
    const nuevo = screen.getByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261201_00006.txt' })
    expect(within(nuevo).getByRole('button', { name: 'Descargar para importar' })).toBeInTheDocument()
  })

  it('al pedir la descarga se comprueba de nuevo: si otra sesión lo sustituyó después de cargar la lista, no se descarga', async () => {
    const { tablas } = montar('/pedidos')
    const viejo = await screen.findByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261130_00002.txt' })
    ;(tablas.pedidos_ficheros as Record<string, unknown>[]).push({ id: 7, nombre_fichero: 'PEDIDOS_KO-MTO_20261201_00007.txt',
      trabajo_ids: [71], estado: 'IMPORTADO_LIDER', generado_en: '2026-12-01T12:00:00Z', importado_en: '2026-12-01T13:00:00Z', contenido: CONTENIDO_HEX })
    await userEvent.click(within(viejo).getByRole('button', { name: 'Descargar para importar' }))
    await waitFor(() => expect(within(viejo).getByRole('alert')).toHaveTextContent('Sustituido por PEDIDOS_KO-MTO_20261201_00007.txt: no lo importes.'))
    expect(descargas).toHaveLength(0)
    await waitFor(() => expect(screen.getByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261130_00002.txt' }))
      .toHaveTextContent('Sustituido, no importar'))
  })
})

describe('Ficheros de pedidos', () => {
  it('los pendientes y los afectados salen siempre, aunque haya más de cien más recientes; «ver más» para el resto', async () => {
    const tablas: Record<string, Record<string, unknown>[]> = { ...tablasPedidos(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS }
    for (let i = 0; i < 120; i++) {
      const d = String(i).padStart(3, '0')
      tablas.pedidos_ficheros.push({ id: 1000 + i, nombre_fichero: `PEDIDOS_KO-MTO_20261201_01${d}.txt`, trabajo_ids: [900 + i],
        estado: 'IMPORTADO_LIDER', generado_en: `2026-12-01T10:${d.slice(1)}:00Z`, importado_en: '2026-12-01T12:00:00Z', contenido: CONTENIDO_HEX })
    }
    montar('/pedidos', { tablas })
    expect(await screen.findByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261130_00002.txt' })).toBeInTheDocument()   // pendiente
    expect(screen.getByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261120_00001.txt' })).toBeInTheDocument()        // afectado
    expect(screen.getByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261120_00001.txt' })).toHaveTextContent('REVISAR EN EL ERP')
    expect(screen.queryByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261201_01000.txt' })).toBeNull()               // de los más antiguos
    await userEvent.click(screen.getByRole('button', { name: 'Ver ficheros más antiguos' }))
    expect(await screen.findByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261201_01000.txt' })).toBeInTheDocument()
  })


  it('el importe suma todas las líneas aunque pasen de una página de 1.000, y no da un total a medias', async () => {
    const tablas: Record<string, Record<string, unknown>[]> = { ...tablasPedidos(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS }
    const t = tablas.trabajos[0]
    tablas.trabajos.push({ ...t, id: 801, estado: 'ABIERTO' }, { ...t, id: 802, estado: 'ABIERTO' })
    for (let i = 0; i < 1500; i++) tablas.pedido_lineas.push({ id: 5000 + i, trabajo_id: 801, orden: i, referencia: 'FIC', descripcion: '', cantidad_centesimas: 100, pvp_centimos: 100, anulada: false })
    const base = { estado: 'GENERADO', generado_en: '2026-12-05T10:00:00Z', importado_en: null, contenido: CONTENIDO_HEX }
    tablas.pedidos_ficheros.push({ ...base, id: 80, nombre_fichero: 'F80.txt', trabajo_ids: [801] }, { ...base, id: 81, nombre_fichero: 'F81.txt', trabajo_ids: [801, 802] })
    montar('/pedidos', { tablas })
    expect((await screen.findByRole('listitem', { name: 'Fichero F80.txt' })).querySelector('.fichero-importe')).toHaveTextContent('Importe 1.500,00 €')
    expect(screen.getByRole('listitem', { name: 'Fichero F81.txt' }).querySelector('.fichero-importe')).toBeNull()
  })

  it('recién generado, enseña los pedidos valorados; con un fichero sin líneas, el resumen no inventa el total (28/12)', async () => {
    montar('/pedidos/preparar?planes=9001-01-01', { rpc: rpcBase(async (fn) => ok(fn === 'fn_pedidos_preparar'
      ? [{ fichero_id: 2, nombre_fichero: 'PEDIDOS_KO-MTO_20261130_00002.txt', contenido: CONTENIDO_HEX }] : 1)) })
    const p = await pedido('9001-01-01')
    expect([...p.querySelectorAll('.importe-linea')].map((x) => x.textContent)).not.toHaveLength(0)
    await userEvent.click(screen.getByRole('button', { name: 'Abrir trabajos y generar TXT (1)' }))
    expect(await screen.findByText('Fichero generado')).toBeInTheDocument()
    expect(await screen.findByText('1.499,85 €')).toBeInTheDocument()
    cleanup()
    montar('/pedidos')
    expect(await screen.findByLabelText('Resumen de pedidos')).toHaveTextContent('Importe por importar—')
  })

  it('desglose de un fichero: cada pedido con su plan, líneas, importe y la situación de su trabajo', async () => {
    const tablas: Record<string, Record<string, unknown>[]> = { ...tablasPedidos(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS }
    tablas.pedidos_ficheros = tablas.pedidos_ficheros.filter((x) => x.id !== 3)   // el 3 no tiene líneas: con él no se da un total
    montar('/pedidos', { tablas })
    const f2 = await screen.findByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261130_00002.txt' })
    // Pendiente de importar: sale ya desplegado, con el importe de cada pedido y el del fichero (28/12).
    expect(within(f2).getByRole('button', { name: 'Ocultar el desglose' })).toHaveAttribute('aria-expanded', 'true')
    expect(f2.querySelector('.fichero-importe')).toHaveTextContent('Importe 1.499,85 €')
    expect(screen.getByLabelText('Resumen de pedidos')).toHaveTextContent('Importe por importar1.499,85 €')
    const p1 = await within(f2).findByRole('listitem', { name: 'Pedido 9001-01-01' })
    expect(within(p1).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/planes/9001-01-01')
    expect(p1).toHaveTextContent('Cliente ficticio 9001 · Centro ficticio 01')
    expect(p1).toHaveTextContent('Abierto: 3 de 3 terminados, 2 por entregar')
    expect(p1).toHaveTextContent('Su pedido: PC-FICTICIO-1')
    const filas = within(p1).getAllByRole('row').map((r) => r.textContent)
    expect(filas.slice(1)).toEqual([
      'FIC-MTO-AMantenimiento ficticio A245,00 €90,00 €',
      'FIC-MTO-BMantenimiento ficticio B1,539,90 €59,85 €'])
    expect(p1).toHaveTextContent('Importe total 149,85 €')
    expect(p1).not.toHaveTextContent('Línea anulada')
    const p2 = within(f2).getByRole('listitem', { name: 'Pedido 9001-02-01' })
    expect(p2).toHaveTextContent('Abierto: sin equipos terminados todavía')
    expect(p2).toHaveTextContent('Su pedido: SAT')
    expect(p2).toHaveTextContent('Importe total 1.350,00 €')
    expect(f2).toHaveTextContent('Total del fichero: 1.499,85 €')
    await userEvent.click(within(f2).getByRole('button', { name: 'Ocultar el desglose' }))
    expect(within(f2).queryByRole('listitem', { name: 'Pedido 9001-01-01' })).toBeNull()
  })

  it('lista con su estado y el aviso de pedidos afectados; descarga tal cual', async () => {
    montar('/pedidos')
    const f2 = await screen.findByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261130_00002.txt' })
    expect(f2).toHaveTextContent('Pendiente de importar')
    expect(f2).toHaveTextContent('2 pedidos')
    const f1 = screen.getByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261120_00001.txt' })
    expect(f1).toHaveTextContent('Importado en el ERP')
    expect(f1).toHaveTextContent('REVISAR EN EL ERP')
    expect(screen.getByRole('region', { name: 'Pedidos afectados' })).toHaveTextContent('Trabajo 61')
    await userEvent.click(within(f2).getByRole('button', { name: 'Descargar para importar' }))
    await waitFor(() => expect(descargas).toHaveLength(1))
    expect(descargas[0].nombre).toBe('PEDIDOS_KO-MTO_20261130_00002.txt')
    expect(new Uint8Array(await descargas[0].blob.arrayBuffer())).toEqual(bytesDeBytea(CONTENIDO_HEX))
    // El importado y afectado: solo una copia, con otro nombre.
    expect(within(f1).queryByRole('button', { name: 'Descargar para importar' })).toBeNull()
    await userEvent.click(within(f1).getByRole('button', { name: 'Descargar copia (no importar)' }))
    await waitFor(() => expect(descargas).toHaveLength(2))
    expect(descargas[1].nombre).toBe('NO-IMPORTAR_PEDIDOS_KO-MTO_20261120_00001.txt')
  })

  it('un fichero pendiente pero afectado (trabajo anulado) o retirado no se descarga para importar', async () => {
    const tablas: Record<string, Record<string, unknown>[]> = { ...tablasPedidos(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS }
    tablas.v_pedidos_afectados.push({ fichero_id: 2, nombre_fichero: 'PEDIDOS_KO-MTO_20261130_00002.txt', estado_fichero: 'GENERADO',
      trabajo_id: 72, plan_id: '9001-02-01', cambio: 'TRABAJO ANULADO', cambiado_en: '2026-12-01T09:00:00Z', motivo: null,
      accion: 'RETIRAR Y REGENERAR SIN ESE TRABAJO' })
    tablas.pedidos_ficheros.push({ id: 4, nombre_fichero: 'PEDIDOS_KO-MTO_20261125_00004.txt', trabajo_ids: [65], estado: 'ANULADO',
      generado_en: '2026-11-25T10:00:00Z', importado_en: null, contenido: CONTENIDO_HEX })
    montar('/pedidos', { tablas })
    const f2 = await screen.findByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261130_00002.txt' })
    expect(f2).toHaveTextContent('No importes este fichero: retirar y regenerar sin ese trabajo.')
    expect(within(f2).queryByRole('button', { name: 'Descargar para importar' })).toBeNull()
    const f3 = screen.getByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261125_00004.txt' })
    expect(f3).toHaveTextContent('Retirado')
    expect(within(f3).queryByRole('button', { name: 'Descargar para importar' })).toBeNull()
    await userEvent.click(within(f3).getByRole('button', { name: 'Descargar copia (no importar)' }))
    await waitFor(() => expect(descargas).toHaveLength(1))
    expect(descargas[0].nombre).toBe('NO-IMPORTAR_PEDIDOS_KO-MTO_20261125_00004.txt')
  })

  it('si otra sesión lo retiró después de cargar la lista, no se descarga para importar y se recarga', async () => {
    const { tablas } = montar('/pedidos')
    const f2 = await screen.findByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261130_00002.txt' })
    ;(tablas.pedidos_ficheros as Record<string, unknown>[]).find((x) => x.id === 2)!.estado = 'ANULADO'   // otra sesión
    await userEvent.click(within(f2).getByRole('button', { name: 'Descargar para importar' }))
    // El fichero pasa a «Importados y retirados»: el porqué se dice arriba y no se pierde.
    expect(await screen.findByText(/^No se ha descargado PEDIDOS_KO-MTO_20261130_00002\.txt: El fichero ya está retirado: no vale para importar\./)).toHaveAttribute('role', 'alert')
    expect(descargas).toHaveLength(0)
    await waitFor(() => expect(within(screen.getByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261130_00002.txt' })).getByText('Retirado')).toBeInTheDocument())
  })

  it('marcar importado en el ERP y retirar (con motivo)', async () => {
    const { f, tablas } = montar('/pedidos', { rol: 'administracion', rpc: rpcBase(async (fn, a) => {
      const fichero = (tablas.pedidos_ficheros as Record<string, unknown>[]).find((x) => x.id === a.p_fichero_id)!
      if (fn === 'fn_pedidos_marcar_importado') fichero.estado = 'IMPORTADO_LIDER'
      if (fn === 'fn_pedidos_retirar') fichero.estado = 'ANULADO'
      return ok(a.p_fichero_id)
    }) })
    const f2 = await screen.findByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261130_00002.txt' })
    await userEvent.click(within(f2).getByRole('button', { name: 'Retirar' }))
    expect(within(f2).getByRole('button', { name: 'Retirar' })).toBeDisabled()
    await userEvent.click(within(f2).getByRole('button', { name: 'Cancelar' }))
    await userEvent.click(within(f2).getByRole('button', { name: 'Marcar importado en el ERP' }))
    await waitFor(() => expect(within(screen.getByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261130_00002.txt' })).getByText('Importado en el ERP')).toBeInTheDocument())
    const [l] = llamadas(f, 'fn_pedidos_marcar_importado')
    expect(l.a).toEqual({ p_clave: expect.any(String), p_fichero_id: 2 })
    expect(l.cab.Authorization).toBe(TOKEN)
  })

  it('confirmar la revisión en el ERP de un fichero importado y afectado (con nota)', async () => {
    const { f } = montar('/pedidos', { rol: 'administracion' })
    const f1 = await screen.findByRole('listitem', { name: 'Fichero PEDIDOS_KO-MTO_20261120_00001.txt' })
    await userEvent.click(within(f1).getByRole('button', { name: 'Confirmar revisión en el ERP' }))
    await userEvent.type(within(f1).getByLabelText(/Qué se hizo en el ERP/), 'Pedido ficticio anulado en el ERP')
    await userEvent.click(within(f1).getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(llamadas(f, 'fn_pedidos_confirmar_revision')).toHaveLength(1))
    expect(llamadas(f, 'fn_pedidos_confirmar_revision')[0].a).toEqual({ p_clave: expect.any(String), p_fichero_id: 1, p_nota: 'Pedido ficticio anulado en el ERP' })
  })

  it('oficina puede descargar pero no gestionar el estado del fichero', async () => {
    montar('/pedidos', { rol: 'oficina' })
    expect((await screen.findAllByRole('button', { name: 'Descargar para importar' })).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Marcar importado en el ERP' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retirar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirmar revisión en el ERP' })).not.toBeInTheDocument()
  })

  it('el técnico no entra', async () => {
    montar('/pedidos', { rol: 'tecnico' })
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
  })

  describe('borradores de pedidos (#162, #165)', () => {
    const BORRADOR = {
      plan_id: '9001-01-01', revision: 1, bloqueado: false,
      lineas: [{ referencia: 'ART-1', descripcion: 'Servicio ficticio', cantidad_centesimas: 100, pvp_centimos: 1250 }],
    }
    const trabajos = [{ id: 7, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', tecnico_id: null,
      planes: { centros: { nombre: 'Centro ficticio 01', poblacion: 'Municipio A', clientes: { nombre: 'Cliente ficticio' } } } }]

    it('lista: plan con cliente y centro, enlace al borrador', async () => {
      montar('/pedidos/borradores', { rol: 'tecnico', tablas: { trabajos } })
      const enlace = await screen.findByRole('link', { name: /9001-01-01/ })
      expect(enlace).toHaveTextContent('9001-01-01 · Cliente ficticio · Centro ficticio 01, Municipio A')
      expect(enlace).toHaveAttribute('href', '/pedidos/borradores/7')
    })

    describe('estado del borrador y textos del técnico (#251)', () => {
      const tres = [7, 8, 9].map((id, i) => ({ ...trabajos[0], id, plan_id: `9001-01-0${i + 1}` }))
      const ESTADOS = [{ trabajo_id: 7, revision: 0, bloqueado: false }, { trabajo_id: 8, revision: 2, bloqueado: false },
        { trabajo_id: 9, revision: 1, bloqueado: true }]
      const conEstados: Rpc = async (fn) => (fn === 'fn_pedido_borradores_estado' ? ok(ESTADOS) : ok(1))
      const fila = async (plan: string) => (await screen.findByRole('link', { name: new RegExp(plan) })).closest('li')!

      it('el técnico ve «Materiales y cargos», que no es pedido ni factura, y el estado real de cada trabajo', async () => {
        const { f } = montar('/pedidos/borradores', { rol: 'tecnico', tablas: { trabajos: tres }, rpc: conEstados })
        expect(await screen.findByRole('heading', { name: 'Materiales y cargos' })).toBeInTheDocument()
        expect(screen.getByText(/no estás generando un pedido ni una factura/)).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'Ficheros de pedidos' })).not.toBeInTheDocument()
        expect(await fila('9001-01-01')).toHaveTextContent('Sin borrador guardado')
        expect(await fila('9001-01-02')).toHaveTextContent('Borrador guardado')
        expect(await fila('9001-01-03')).toHaveTextContent('Pedido generado')
        // Una sola lectura del estado para toda la lista (sin una llamada por trabajo).
        expect(llamadas(f, 'fn_pedido_borradores_estado')).toHaveLength(1)
        expect(llamadas(f, 'fn_pedido_borrador_abrir')).toHaveLength(0)
      })

      it('la oficina filtra los que tienen borrador guardado pendiente', async () => {
        montar('/pedidos/borradores', { tablas: { trabajos: tres }, rpc: conEstados })
        expect(await screen.findByRole('heading', { name: 'Borradores de pedidos' })).toBeInTheDocument()
        await userEvent.click(await screen.findByRole('link', { name: 'Con borrador guardado (1)' }))
        expect(await screen.findByRole('link', { name: /9001-01-02/ })).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: /9001-01-01/ })).not.toBeInTheDocument()
        expect(screen.queryByRole('link', { name: /9001-01-03/ })).not.toBeInTheDocument()
        await userEvent.click(screen.getByRole('link', { name: 'Todos (3)' }))
        expect(await screen.findByRole('link', { name: /9001-01-01/ })).toBeInTheDocument()
      })

      it('si la base de datos no da el estado, no se inventa: lista sin estado y sin filtros', async () => {
        montar('/pedidos/borradores', { rol: 'tecnico', tablas: { trabajos: tres }, rpc: async (fn) =>
          fn === 'fn_pedido_borradores_estado' ? { data: null, error: { message: 'no existe la función' }, status: 404 } : ok(1) })
        expect(await fila('9001-01-02')).not.toHaveTextContent(/borrador guardado|Pedido generado/i)
        expect(screen.queryByRole('navigation', { name: 'Estado del borrador' })).not.toBeInTheDocument()
      })

      it('en el borrador del técnico se ve su estado y la vuelta a «Materiales y cargos»', async () => {
        montar('/pedidos/borradores/1', { rol: 'tecnico', rpc: async (fn) =>
          fn === 'fn_pedido_borrador_abrir' ? ok({ ...BORRADOR, revision: 0 }) : ok(1) })
        expect(await screen.findByText('Sin borrador guardado')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: '← Materiales y cargos' })).toHaveAttribute('href', '/pedidos/borradores')
      })
    })

    it('el técnico guarda cantidades sin enviar precio y no ve precio ni generar', async () => {
      const { f } = montar('/pedidos/borradores/1', { rol: 'tecnico', rpc: async (fn) => {
        if (fn === 'fn_pedido_borrador_abrir') return ok(BORRADOR)
        return ok(2)
      } })
      const cantidad = await screen.findByLabelText('Cantidad, línea 1')
      await userEvent.clear(cantidad)
      await userEvent.type(cantidad, '2')
      expect(screen.queryByLabelText('Precio neto unitario, línea 1')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Generar pedido y fichero para Líder' })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }))
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Borrador guardado'))
      const g = llamadas(f, 'fn_pedido_borrador_guardar')
      expect(g[0].a.p_lineas).toEqual([
        { referencia: 'ART-1', descripcion: 'Servicio ficticio', cantidad_centesimas: 200, pvp_centimos: null },
      ])
      expect(g[0].a.p_revision).toBe(1)
      expect(g[0].cab).toEqual({ Authorization: TOKEN })   // escritura con la sesión de quien la hace
    })

    it('oficina: generar pide guardar antes y precio en todas las líneas; el reintento lleva la misma clave', async () => {
      let fallos = 1
      let rev = 1
      const { f } = montar('/pedidos/borradores/1', { rpc: async (fn) => {
        if (fn === 'fn_pedido_borrador_abrir') return ok(BORRADOR)
        if (fn === 'fn_pedido_borrador_guardar') return ok(++rev)
        if (fn === 'fn_pedido_borrador_generar') {
          if (fallos-- > 0) return { data: null, error: { message: 'Failed to fetch' }, status: 0 }
          return ok([FICHERO])
        }
        return ok(1)
      } })
      const generar = await screen.findByRole('button', { name: 'Generar pedido y fichero para Líder' })
      expect(generar).toBeEnabled()
      await userEvent.click(screen.getByRole('button', { name: 'Añadir línea' }))
      expect(screen.getByRole('button', { name: 'Generar pedido y fichero para Líder' })).toBeDisabled()
      expect(screen.getByText('Guarda el borrador antes de generar.')).toBeInTheDocument()
      await userEvent.type(screen.getByLabelText('Referencia, línea 2'), 'ART-2')
      await userEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }))
      expect(await screen.findByText(/Falta el precio de 1 línea/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Generar pedido y fichero para Líder' })).toBeDisabled()
      await userEvent.type(screen.getByLabelText('Precio neto unitario, línea 2'), '3,5')
      await userEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }))
      await waitFor(() => expect(llamadas(f, 'fn_pedido_borrador_guardar')).toHaveLength(2))
      expect(llamadas(f, 'fn_pedido_borrador_guardar')[1].a.p_lineas).toEqual([
        { referencia: 'ART-1', descripcion: 'Servicio ficticio', cantidad_centesimas: 100, pvp_centimos: 1250 },
        { referencia: 'ART-2', descripcion: 'Mantenimiento equipos de ozono', cantidad_centesimas: 100, pvp_centimos: 350 },
      ])
      await waitFor(() => expect(screen.getByRole('button', { name: 'Generar pedido y fichero para Líder' })).toBeEnabled())
      await userEvent.click(screen.getByRole('button', { name: 'Generar pedido y fichero para Líder' }))
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sin conexión'))
      await userEvent.click(screen.getByRole('button', { name: 'Generar pedido y fichero para Líder' }))
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Pedido y TXT generados'))
      const gen = llamadas(f, 'fn_pedido_borrador_generar')
      expect(gen).toHaveLength(2)
      expect(gen[1].a.p_clave).toBe(gen[0].a.p_clave)
      expect(gen[1].a.p_revision).toBe(3)
      expect(screen.getByText('En un fichero de pedidos')).toBeInTheDocument()
    })

    it('si otro cambió el borrador, ofrece volver a cargarlo', async () => {
      let rev = 1
      const { f } = montar('/pedidos/borradores/1', { rol: 'tecnico', rpc: async (fn) => {
        if (fn === 'fn_pedido_borrador_abrir') return ok({ ...BORRADOR, revision: rev })
        rev = 2
        return { data: null, error: { message: 'El borrador ha cambiado. Vuelve a abrirlo antes de guardar' }, status: 400 }
      } })
      await userEvent.type(await screen.findByLabelText('Cantidad, línea 1'), '0')
      await userEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }))
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('El borrador ha cambiado'))
      await userEvent.click(screen.getByRole('button', { name: /Volver a cargar/ }))
      await waitFor(() => expect(llamadas(f, 'fn_pedido_borrador_abrir')).toHaveLength(2))
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
      expect(screen.getByLabelText('Cantidad, línea 1')).toHaveValue('1')
    })

    it('un trabajo ya en un fichero se ve pero no se edita', async () => {
      montar('/pedidos/borradores/1', { rpc: async () => ok({ ...BORRADOR, bloqueado: true }) })
      expect(await screen.findByText('En un fichero de pedidos')).toBeInTheDocument()
      expect(screen.getByLabelText('Cantidad, línea 1')).toBeDisabled()
      expect(screen.queryByRole('button', { name: 'Generar pedido y fichero para Líder' })).not.toBeInTheDocument()
    })
  })

  it('#306: con un técnico elegido, cada pedido lo lleva; en «Automático» no se envía', async () => {
    const tablas = { ...tablasPedidos(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS,
      usuarios: [{ id: '00000000-0000-4000-8000-0000000000a1', nombre: 'Técnico ficticio A', rol: 'tecnico', activo: true },
                 { id: '00000000-0000-4000-8000-0000000000b2', nombre: 'Técnico ficticio B', rol: 'tecnico', activo: true }] }
    const { f } = montar('/pedidos/preparar?planes=9001-01-01', { tablas, rpc: async (fn, a) => fn === 'fn_tecnico_para_plan'
      ? ok([{ tecnico_id: '00000000-0000-4000-8000-0000000000a1', origen: 'UNICO_ACTIVO' }]) : rpcBase()(fn, a) })
    const u = userEvent.setup()
    const sel = await screen.findByLabelText('Técnico del trabajo')
    expect(within(sel).getAllByRole('option')[0]).toHaveTextContent('Automático: Técnico ficticio A')
    await u.selectOptions(sel, '00000000-0000-4000-8000-0000000000b2')
    await u.click(screen.getByRole('button', { name: /Abrir trabajos y generar TXT/ }))
    await waitFor(() => expect(llamadas(f, 'fn_pedidos_preparar')).toHaveLength(1))
    expect((llamadas(f, 'fn_pedidos_preparar')[0].a.p_pedidos as { tecnico_id?: string }[]).map((p) => p.tecnico_id))
      .toEqual(['00000000-0000-4000-8000-0000000000b2'])
  })
})


describe('PC-S · aviso de pedido posiblemente duplicado', () => {
  const base = () => ({ ...tablasPedidos(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS }) as Record<string, Record<string, unknown>[]>
  const AVISO_0101 = 'Ya tiene pedido (fichero PEDIDOS_KO-MTO_20261130_00002.txt del 30/11, trabajo 71): si lo generas otra vez se duplica en el ERP.'

  it('marca en ámbar los planes cuyo trabajo abierto ya tiene pedido, lo explica y no los quita solo', async () => {
    montar('/pedidos/preparar?planes=9001-01-01,9001-02-01')
    const p1 = await pedido('9001-01-01')
    expect(await within(p1).findByText(AVISO_0101)).toBeInTheDocument()
    expect(p1).toHaveClass('ya-pedido')
    expect(await pedido('9001-02-01')).toHaveTextContent('trabajo 72): si lo generas otra vez se duplica en el ERP.')
    expect(screen.getByRole('status')).toHaveTextContent('2 planes ya tienen pedido (marcados en ámbar)')
    expect(screen.getByRole('button', { name: 'Abrir trabajos y generar TXT (2)' })).toBeEnabled()
  })

  it('solo cuenta un pedido vigente con líneas sin anular: «Quitar los que ya tienen pedido» quita esos y deja el resto', async () => {
    const t = base()
    for (const l of t.pedido_lineas) if (l.trabajo_id === 72) l.anulada = true   // 9001-02-01: sus líneas, anuladas
    const { f } = montar('/pedidos/preparar?planes=9001-01-01,9001-02-01', { tablas: t })
    const p1 = await pedido('9001-01-01')
    await within(p1).findByText(AVISO_0101)
    const p2 = await pedido('9001-02-01')
    expect(p2).not.toHaveClass('ya-pedido')
    expect(p2).not.toHaveTextContent('Ya tiene pedido')
    expect(screen.getByRole('status')).toHaveTextContent('1 plan ya tiene pedido')
    await userEvent.click(screen.getByRole('button', { name: 'Quitar los que ya tienen pedido' }))
    expect(screen.queryByRole('group', { name: /^Pedido 9001-01-01/ })).toBeNull()
    expect(screen.getByRole('group', { name: /^Pedido 9001-02-01/ })).toBeInTheDocument()
    expect(screen.queryByText(/ya tiene pedido/)).toBeNull()
    await userEvent.type(within(p2).getByLabelText('Cantidad, línea 1'), '1')
    await userEvent.click(screen.getByRole('button', { name: 'Abrir trabajos y generar TXT (1)' }))
    await screen.findByText(/se ha generado/)
    const [{ a }] = llamadas(f, 'fn_pedidos_preparar')
    expect((a.p_pedidos as { plan_id: string }[]).map((p) => p.plan_id)).toEqual(['9001-02-01'])
  })

  it('un fichero retirado (ANULADO) no cuenta; «Quitar este plan» actualiza el recuento', async () => {
    const t = base()
    t.pedidos_ficheros.push({ id: 9, nombre_fichero: 'PEDIDOS_KO-MTO_20261201_00009.txt', trabajo_ids: [72], estado: 'ANULADO', generado_en: '2026-12-01T10:00:00Z', importado_en: null })
    t.pedidos_ficheros[0].trabajo_ids = [71]   // el vigente solo lleva el trabajo 71
    montar('/pedidos/preparar?planes=9001-01-01,9001-02-01', { tablas: t })
    const p1 = await pedido('9001-01-01')
    await within(p1).findByText(AVISO_0101)
    expect(await pedido('9001-02-01')).not.toHaveTextContent('Ya tiene pedido')
    await userEvent.click(within(p1).getByRole('button', { name: 'Quitar este plan' }))
    expect(screen.queryByText(/ya tiene pedido/)).toBeNull()
  })

  it('si no se puede comprobar, lo dice (sin inventar «sin pedido»), no deja generar y se puede repetir la comprobación', async () => {
    const g = clienteFalso({ sesionInicial: true, tablas: conVistaImportables(base()), rpc: rpcBase(), perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    const implG = g.from.getMockImplementation()!
    let falla = true
    g.from.mockImplementation(((t: string) => (t === 'pedido_lineas' && falla ? clienteFalso({ tablas: {}, errorTabla: 'permission denied' }).cliente.from('x') : implG(t))) as never)
    render(<MemoryRouter initialEntries={['/pedidos/preparar?planes=9001-01-01']}><App config={configOk} cliente={g.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    expect(await screen.findByText(/No se ha podido comprobar si algún plan ya tiene pedido/)).toBeInTheDocument()
    expect(screen.queryByText(/Ya tiene pedido \(fichero/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Abrir trabajos y generar TXT (1)' })).toBeDisabled()
    falla = false
    await userEvent.click(screen.getByRole('button', { name: 'Volver a comprobar' }))
    expect(await screen.findByText(/Ya tiene pedido \(fichero/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Abrir trabajos y generar TXT (1)' })).toBeEnabled()
  })

  it('mientras se comprueba si ya tienen pedido, el botón espera (auditoría G03)', async () => {
    const g = clienteFalso({ sesionInicial: true, tablas: conVistaImportables(base()), rpc: rpcBase(), perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    const implG = g.from.getMockImplementation()!
    let soltar!: () => void
    const espera = new Promise<void>((r) => { soltar = r })
    g.from.mockImplementation(((t: string) => {
      const q = implG(t) as unknown as Record<string, unknown>
      if (t !== 'pedidos_ficheros' && t !== 'v_pedidos_ficheros_importables') return q
      const luego = (q.then as (a: unknown, b: unknown) => unknown).bind(q)
      q.then = (a: unknown, b: unknown) => espera.then(() => luego(a, b))
      return q
    }) as never)
    render(<MemoryRouter initialEntries={['/pedidos/preparar?planes=9001-01-01']}><App config={configOk} cliente={g.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    expect(await screen.findByRole('button', { name: 'Comprobando si ya tienen pedido…' })).toBeDisabled()
    soltar()
    expect(await screen.findByRole('button', { name: 'Abrir trabajos y generar TXT (1)' })).toBeEnabled()
  })
})
