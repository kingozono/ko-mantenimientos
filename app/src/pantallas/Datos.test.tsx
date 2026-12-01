// Datos maestros (#109) con datos ficticios 9001: lista, edición con valores «antes», concurrencia,
// reintento con la misma clave, alta, historial y correcciones de dirección.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { YO, tablasDatos } from '../pruebas/datosFicticios'
import { COLUMNAS, TABLAS_DATOS, diferencias, camposDe, aTexto } from '../lib/datosMaestros'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TOKEN = `Bearer x.${btoa(JSON.stringify({ sub: YO }))}.y`
const ok = (data: unknown) => ({ data, error: null, status: 200 })
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>

function montar(ruta: string, opciones: { rol?: string; rpc?: Rpc; tablas?: ReturnType<typeof tablasDatos> } = {}) {
  const tablas = opciones.tablas ?? tablasDatos()
  const f = clienteFalso({ sesionInicial: true, tablas, rpc: opciones.rpc ?? (async () => ok(null)),
    perfil: { nombre: 'Persona ficticia', rol: opciones.rol ?? 'administracion', activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return { f, tablas }
}
const llamadas = (f: ReturnType<typeof clienteFalso>, fn: string) =>
  f.rpc.mock.calls.map(([n, a], i) => ({ n, a, cab: f.cabeceras[i] })).filter((x) => x.n === fn)

describe('Columnas editables', () => {
  it('son las de fn_dato_columnas (migración de #108)', () => {
    // Se busca la migración subiendo desde donde se lanzan las pruebas (app/ o la raíz del repositorio).
    const rel = 'supabase/migrations/20261202190000_edicion_datos_maestros.sql'
    let dir = process.cwd()
    while (!existsSync(join(dir, rel)) && dirname(dir) !== dir) dir = dirname(dir)
    const sql = readFileSync(join(dir, rel), 'utf8')
    const lista = (s: string) => [...s.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])
    for (const t of TABLAS_DATOS) {
      const m = sql.match(new RegExp(`when '${t}' then\\s+case when p_alta then array\\[([^\\]]*)\\] else '\\{\\}' end\\s+\\|\\| array\\[([^\\]]*)\\]`))
      expect(m, t).not.toBeNull()
      expect({ alta: lista(m![1]), edicion: lista(m![2]) }, t).toEqual(COLUMNAS[t])
    }
  })

  it('«antes» lleva solo los campos cambiados, con el valor que se mostró', () => {
    const fila = tablasDatos().centros[0]
    const campos = camposDe('centros', false)
    const textos = Object.fromEntries(campos.map((c) => [c.nombre, aTexto(c, fila[c.nombre])]))
    expect(diferencias(campos, fila, textos)).toEqual({ cambios: {}, antes: {} })
    expect(diferencias(campos, fila, { ...textos, telefono: '000000009', email: 'ficticio@example.com', activo: 'no' })).toEqual({
      cambios: { telefono: '000000009', email: 'ficticio@example.com', activo: false },
      antes: { telefono: '000000001', email: null, activo: true },
    })
    expect(diferencias(campos, fila, { ...textos, zona_codigo: '99-01' })).toEqual({ error: '«Zona»: formato NN, NN.NN o NN.NN.NN.' })
  })
})

describe('Datos maestros', () => {
  it('lista por tabla con búsqueda; administración ve «Nuevo cliente», oficina no', async () => {
    montar('/datos?tabla=clientes')
    expect(await screen.findByRole('link', { name: '9001 · Cliente ficticio 9001' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Nuevo cliente' })).toHaveAttribute('href', '/datos/clientes/nuevo')
    await userEvent.type(screen.getByLabelText('Buscar'), '9002')
    expect(screen.queryByRole('link', { name: '9001 · Cliente ficticio 9001' })).toBeNull()
    expect(screen.getByRole('link', { name: '9002 · Cliente ficticio 9002' })).toBeInTheDocument()
  })

  it('oficina: solo lectura (sin formulario ni altas) y puede proponer una corrección', async () => {
    const { f } = montar('/datos/centros/1', { rol: 'oficina', rpc: async () => ok(9) })
    expect(await screen.findByRole('heading', { name: '9001-01 · Centro ficticio 01' })).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Editar centro' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Nuevo plan' })).toBeNull()
    expect(screen.getByText('Hay 1 propuesta pendiente en este centro.', { exact: false })).toBeInTheDocument()
    const form = screen.getByRole('form', { name: 'Proponer corrección' })
    await userEvent.selectOptions(within(form).getByLabelText('Campo'), 'telefono')
    expect(within(form).getByText('Ahora: 000000001')).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Valor correcto'), '000000009')
    await userEvent.click(within(form).getByRole('button', { name: 'Proponer' }))
    expect(await screen.findByText(/Propuesta enviada: Teléfono/)).toBeInTheDocument()
    const [l] = llamadas(f, 'fn_correccion_proponer')
    expect(l.a).toEqual({ p_clave: expect.any(String), p_centro_id: 1, p_campo: 'telefono', p_valor: '000000009' })
    expect(l.cab.Authorization).toBe(TOKEN)
  })

  it('administración edita: manda solo lo cambiado y, en «antes», lo que vio al abrir', async () => {
    const { f, tablas } = montar('/datos/centros/1', { rpc: async (fn, a) => {
      if (fn === 'fn_dato_editar') Object.assign(tablas.centros[0], a.p_cambios)
      return ok('1')
    } })
    const form = await screen.findByRole('form', { name: 'Editar centro' })
    await userEvent.clear(within(form).getByLabelText('Teléfono'))
    await userEvent.type(within(form).getByLabelText('Teléfono'), '000000009')
    await userEvent.click(within(form).getByLabelText('Activo'))
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Guardado.')).toBeInTheDocument()
    const [l] = llamadas(f, 'fn_dato_editar')
    expect(l.a).toEqual({ p_clave: expect.any(String), p_tabla: 'centros', p_registro: '1',
      p_cambios: { telefono: '000000009', activo: false }, p_antes: { telefono: '000000001', activo: true } })
    expect(l.cab.Authorization).toBe(TOKEN)
    expect(within(await screen.findByRole('form', { name: 'Editar centro' })).getByLabelText('Teléfono')).toHaveValue('000000009')
  })

  it('reintento sin red: la misma clave; el siguiente guardado, otra', async () => {
    let red = false
    const { f, tablas } = montar('/datos/clientes/1', { rpc: async (fn, a) => {
      if (fn !== 'fn_dato_editar') return ok(null)
      if (!red) return sinRed
      Object.assign(tablas.clientes[0], a.p_cambios)
      return ok('1')
    } })
    const form = await screen.findByRole('form', { name: 'Editar cliente' })
    await userEvent.type(within(form).getByLabelText('NIF'), 'X0000000X')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión: no se ha guardado')
    red = true
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Guardado.')).toBeInTheDocument()
    const nuevo = await screen.findByRole('form', { name: 'Editar cliente' })
    await userEvent.type(within(nuevo).getByLabelText('Notas'), 'Nota ficticia')
    await userEvent.click(within(nuevo).getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(llamadas(f, 'fn_dato_editar')).toHaveLength(3))
    const [a, b, c] = llamadas(f, 'fn_dato_editar').map((x) => x.a)
    expect(b.p_clave).toBe(a.p_clave)
    expect(c.p_clave).not.toBe(a.p_clave)
    expect(c).toMatchObject({ p_cambios: { notas: 'Nota ficticia' }, p_antes: { notas: null } })
  })

  it('si otra persona lo cambió (409), avisa y vuelve a cargar el registro', async () => {
    const { tablas } = montar('/datos/planes/9001-01-01', { rpc: async (fn) => {
      if (fn !== 'fn_dato_editar') return ok(null)
      tablas.planes[0].periodicidad_meses = 6                    // la otra persona ya lo cambió
      return { data: null, error: { message: 'Otra persona ha cambiado este dato desde que lo abriste: vuelve a cargarlo', code: '40001' }, status: 409 }
    } })
    const form = await screen.findByRole('form', { name: 'Editar plan' })
    await userEvent.clear(within(form).getByLabelText('Periodicidad (meses)'))
    await userEvent.type(within(form).getByLabelText('Periodicidad (meses)'), '24')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Otra persona ha cambiado este dato')
    expect(within(screen.getByRole('form', { name: 'Editar plan' })).getByLabelText('Periodicidad (meses)')).toHaveValue(6)
  })

  it('alta de un centro desde la ficha del cliente: fn_dato_crear con su cliente y va a la ficha nueva', async () => {
    const { f, tablas } = montar('/datos/clientes/1', { rpc: async (fn, a) => {
      if (fn !== 'fn_dato_crear') return ok(null)
      const d = a.p_datos as Record<string, unknown>
      tablas.centros.push({ id: 4, ...d, clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio 9001' } })
      return ok('4')
    } })
    const centros = (await screen.findByRole('heading', { name: 'Centros' })).closest('.bloque') as HTMLElement
    expect(within(centros).getByRole('link', { name: '9001-01 · Centro ficticio 01' })).toBeInTheDocument()
    await userEvent.click(within(centros).getByRole('link', { name: 'Nuevo centro' }))
    const form = await screen.findByRole('form', { name: 'Nuevo centro' })
    await userEvent.type(within(form).getByLabelText(/Número del centro/), '3')
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('«Número del centro»: formato 2 cifras.')
    expect(llamadas(f, 'fn_dato_crear')).toHaveLength(0)
    await userEvent.clear(within(form).getByLabelText(/Número del centro/))
    await userEvent.type(within(form).getByLabelText(/Número del centro/), '03')
    await userEvent.type(within(form).getByLabelText('Nombre'), 'Centro ficticio 03')
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    expect(await screen.findByRole('heading', { name: '9001-03 · Centro ficticio 03' })).toBeInTheDocument()
    const [l] = llamadas(f, 'fn_dato_crear')
    expect(l.a).toEqual({ p_clave: expect.any(String), p_tabla: 'centros',
      p_datos: { numero: '03', nombre: 'Centro ficticio 03', estado_direccion: 'POR CONFIRMAR', activo: true, cliente_id: 1 } })
    expect(l.cab.Authorization).toBe(TOKEN)
  })

  it('alta de un plan: el ID empieza por cliente y centro', async () => {
    montar('/datos/planes/nuevo?centro_id=1')
    const form = await screen.findByRole('form', { name: 'Nuevo plan' })
    expect(within(form).getByLabelText(/ID del plan/)).toHaveValue('9001-01-')
    expect(within(form).getByLabelText(/Situación/)).toHaveValue('ACTIVO')
  })

  it('alta sin su cliente o centro no se ofrece; oficina no da altas', async () => {
    montar('/datos/equipos/nuevo')
    expect(await screen.findByText('Da de alta el equipo desde la ficha de su centro.')).toBeInTheDocument()
  })

  it('oficina no puede dar altas', async () => {
    montar('/datos/clientes/nuevo', { rol: 'oficina' })
    expect(await screen.findByRole('heading', { name: 'Solo para administración' })).toBeInTheDocument()
  })

  it('historial: altas y cambios de la app, con el valor anterior y el nuevo', async () => {
    montar('/datos/centros/1')
    const h = (await screen.findByRole('heading', { name: 'Historial' })).closest('.bloque') as HTMLElement
    await waitFor(() => expect(h).toHaveTextContent('Administración ficticia · Cambio'))
    expect(h).toHaveTextContent('Teléfono: 000000000 → 000000001')
    expect(h).not.toHaveTextContent('correccion')
  })

  it('correcciones: administración acepta; la lista se recarga', async () => {
    const { f, tablas } = montar('/datos/correcciones', { rpc: async (fn, a) => {
      if (fn === 'fn_correccion_decidir') tablas.correcciones_centro.find((c) => c.id === a.p_correccion_id)!.estado = a.p_aceptar ? 'ACEPTADA' : 'RECHAZADA'
      return ok(7)
    } })
    const p = await screen.findByRole('listitem', { name: 'Propuesta 7' })
    expect(p).toHaveTextContent('Dirección: Calle Ficticia 1 → Calle Corregida 1')
    expect(p).toHaveTextContent('Propuesta por Administración ficticia')
    await userEvent.click(within(p).getByRole('button', { name: 'Aceptar' }))
    expect(await screen.findByText('No hay propuestas pendientes.')).toBeInTheDocument()
    const [l] = llamadas(f, 'fn_correccion_decidir')
    expect(l.a).toEqual({ p_clave: expect.any(String), p_correccion_id: 7, p_aceptar: true })
    expect(l.cab.Authorization).toBe(TOKEN)
  })

  it('correcciones: si ya la decidió otra persona, lo dice y recarga', async () => {
    const { tablas } = montar('/datos/correcciones', { rpc: async () => {
      tablas.correcciones_centro[0].estado = 'RECHAZADA'
      return { data: null, error: { message: 'La corrección no existe o ya está decidida' }, status: 400 }
    } })
    await userEvent.click(within(await screen.findByRole('listitem', { name: 'Propuesta 7' })).getByRole('button', { name: 'Rechazar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('ya está decidida')
    expect(await screen.findByText('No hay propuestas pendientes.')).toBeInTheDocument()
  })

  it('oficina ve las propuestas pero no decide', async () => {
    montar('/datos/correcciones', { rol: 'oficina' })
    const p = await screen.findByRole('listitem', { name: 'Propuesta 7' })
    expect(within(p).queryByRole('button')).toBeNull()
  })

  it('el técnico no entra', async () => {
    montar('/datos', { rol: 'tecnico' })
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
  })
})
