// Datos maestros (#109) con datos ficticios (solo cliente 9001): lista, edición con valores «antes», concurrencia,
// reintento con la misma clave, alta, historial y correcciones de dirección.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { volverSeguro } from './DatoFicha'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { YO, tablasDatos } from '../pruebas/datosFicticios'
import { COLUMNAS, COLUMNAS_POSTERIORES, COLUMNAS_RETIRADAS, TABLAS_DATOS, diferencias, camposDe, aTexto } from '../lib/datosMaestros'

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
    // Lo añadido después (#178…): fuera de la comparación con #108 y comprobado en su migración.
    const posteriores = (t: string) => COLUMNAS_POSTERIORES.filter((p) => p.tabla === t).flatMap((p) => p.columnas)
    for (const t of TABLAS_DATOS) {
      const extra = posteriores(t)
      const m = sql.match(new RegExp(`when '${t}' then\\s+case when p_alta then array\\[([^\\]]*)\\] else '\\{\\}' end\\s+\\|\\| array\\[([^\\]]*)\\]`))
      if (!m) { expect(extra.length, t).toBeGreaterThan(0); continue }
      const retiradas = COLUMNAS_RETIRADAS.filter((p) => p.tabla === t).flatMap((p) => p.columnas)
      expect({ alta: lista(m[1]), edicion: lista(m[2]).filter((c) => !retiradas.includes(c)) }, t)
        .toEqual({ alta: COLUMNAS[t].alta, edicion: COLUMNAS[t].edicion.filter((c) => !extra.includes(c)) })
    }
    for (const p of COLUMNAS_POSTERIORES) {
      const mig = readFileSync(join(dir, 'supabase/migrations', p.migracion), 'utf8')
      for (const c of p.columnas) expect(mig, `${p.tabla}.${c}`).toContain(`''${c}''`)
    }
    // Lo retirado: la migración que lo quita redefine la lista de esa tabla sin la columna.
    for (const p of COLUMNAS_RETIRADAS) {
      const mig = readFileSync(join(dir, 'supabase/migrations', p.migracion), 'utf8')
      const m = mig.match(new RegExp(`when '${p.tabla}' then\\s+case when p_alta then array\\[([^\\]]*)\\] else '\\{\\}' end\\s+\\|\\| array\\[([^\\]]*)\\]`))
      expect(m, p.migracion).not.toBeNull()
      for (const c of p.columnas) expect([...lista(m![1]), ...lista(m![2])], `${p.tabla}.${c}`).not.toContain(c)
      expect(lista(m![2]), p.tabla).toEqual(COLUMNAS[p.tabla].edicion)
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
  it('lista por tabla con búsqueda; administración ve «Nuevo cliente»', async () => {
    montar('/datos?tabla=clientes')
    expect(await screen.findByRole('link', { name: '9001 · Cliente ficticio 9001' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Nuevo cliente' })).toHaveAttribute('href', '/datos/clientes/nuevo')
    await userEvent.click(screen.getByRole('link', { name: 'Centros' }))
    expect(await screen.findByRole('link', { name: '9001-03 · Centro ficticio 03' })).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Buscar'), 'ficticio 02')
    expect(screen.queryByRole('link', { name: '9001-03 · Centro ficticio 03' })).toBeNull()
    expect(screen.getByRole('link', { name: '9001-02 · Centro ficticio 02' })).toBeInTheDocument()
  })

  it('oficina no ve «Nuevo cliente»', async () => {
    montar('/datos?tabla=clientes', { rol: 'oficina' })
    expect(await screen.findByRole('link', { name: '9001 · Cliente ficticio 9001' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Nuevo cliente' })).toBeNull()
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

  it('propuesta sin confirmar: los datos quedan fijos y el reintento lleva la misma clave', async () => {
    let perder = true
    const { f } = montar('/datos/centros/1', { rol: 'oficina', rpc: async (fn) => {
      if (fn !== 'fn_correccion_proponer') return ok(null)
      if (perder) { perder = false; return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } }
      return ok(9)
    } })
    const form = await screen.findByRole('form', { name: 'Proponer corrección' })
    await userEvent.type(within(form).getByLabelText('Valor correcto'), 'Calle Corregida 1')
    await userEvent.click(within(form).getByRole('button', { name: 'Proponer' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('puede que no se haya guardado'))
    expect(within(form).getByLabelText('Valor correcto')).toBeDisabled()
    await userEvent.click(within(form).getByRole('button', { name: 'Comprobar y proponer' }))
    expect(await screen.findByText(/Propuesta enviada/)).toBeInTheDocument()
    const [a, b] = llamadas(f, 'fn_correccion_proponer').map((x) => x.a)
    expect(b).toEqual(a)
  })

  it('propuesta: los campos se bloquean mientras se envía y el reintento repite el envío original', async () => {
    let soltar!: (r: { data: unknown; error: unknown; status: number }) => void
    let primera = true
    const { f } = montar('/datos/centros/1', { rol: 'oficina', rpc: async (fn) => {
      if (fn !== 'fn_correccion_proponer') return ok(null)
      if (primera) { primera = false; return new Promise((r) => { soltar = r }) }
      return ok(9)
    } })
    const form = await screen.findByRole('form', { name: 'Proponer corrección' })
    await userEvent.type(within(form).getByLabelText('Valor correcto'), 'Calle Corregida 1')
    await userEvent.click(within(form).getByRole('button', { name: 'Proponer' }))
    await waitFor(() => expect(within(form).getByLabelText('Valor correcto')).toBeDisabled())     // en curso: fijo
    expect(within(form).getByLabelText('Campo')).toBeDisabled()
    soltar({ data: null, error: { message: 'Gateway timeout' }, status: 504 })
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('puede que no se haya guardado'))
    await userEvent.click(within(form).getByRole('button', { name: 'Comprobar y proponer' }))
    expect(await screen.findByText(/Propuesta enviada: Dirección/)).toBeInTheDocument()
    const [a, b] = llamadas(f, 'fn_correccion_proponer').map((x) => x.a)
    expect(b).toEqual(a)
    expect(a).toMatchObject({ p_campo: 'direccion', p_valor: 'Calle Corregida 1' })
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
    // Ficha de cliente: «Razón social» (antes «Nombre»), obligatoria con asterisco.
    expect(within(form).getByLabelText(/^Razón social/)).toBeInTheDocument()
    expect(within(form).getByText('*', { selector: '.campo-etiqueta .obligatorio' })).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('NIF'), 'X0000000X')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sin conexión o sin respuesta segura'))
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
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Otra persona ha cambiado este dato'))
    expect(within(screen.getByRole('form', { name: 'Editar plan' })).getByLabelText('Periodicidad (meses)')).toHaveValue(6)
  })

  it('alta de un centro desde la ficha del cliente, sin salir de ella: fn_dato_crear con su cliente y aparece en la lista', async () => {
    const { f, tablas } = montar('/datos/clientes/1', { rpc: async (fn, a) => {
      if (fn !== 'fn_dato_crear') return ok(null)
      const d = a.p_datos as Record<string, unknown>
      tablas.centros.push({ id: 4, ...d, clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio 9001' } })
      return ok('4')
    } })
    const centros = (await screen.findByRole('heading', { name: 'Centros de este cliente' })).closest('.bloque') as HTMLElement
    expect(within(centros).getByRole('link', { name: '9001-01 · Centro ficticio 01' })).toBeInTheDocument()
    await userEvent.click(within(centros).getByRole('button', { name: 'Añadir centro' }))
    const form = await within(centros).findByRole('form', { name: 'Nuevo centro' })
    expect(screen.getByRole('form', { name: 'Editar cliente' })).toBeInTheDocument()        // sigue en la ficha del cliente
    // #278: propone el siguiente número del cliente (tiene 01, 02 y 03).
    await waitFor(() => expect(within(form).getByLabelText(/Número del centro/)).toHaveValue('04'))
    await userEvent.clear(within(form).getByLabelText(/Número del centro/))
    await userEvent.type(within(form).getByLabelText(/Número del centro/), '02')
    expect(within(form).getByRole('status')).toHaveTextContent('Este cliente ya tiene un centro con el número 02')
    await userEvent.clear(within(form).getByLabelText(/Número del centro/))
    await userEvent.type(within(form).getByLabelText(/Número del centro/), '4')
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    await waitFor(() => expect(within(centros).getByRole('alert')).toHaveTextContent('«Número del centro»: formato 2 cifras.'))
    expect(llamadas(f, 'fn_dato_crear')).toHaveLength(0)
    await userEvent.clear(within(form).getByLabelText(/Número del centro/))
    await userEvent.type(within(form).getByLabelText(/Número del centro/), '04')
    await userEvent.type(within(form).getByLabelText('Nombre'), 'Centro ficticio 04')
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    const tabla = await within(centros).findByRole('table', { name: 'Centros del cliente' })
    await waitFor(() => expect(within(tabla).getByRole('link', { name: '9001-04 · Centro ficticio 04' })).toHaveAttribute('href', '/datos/centros/4'))
    expect(within(centros).getByRole('status')).toHaveTextContent('Centro dado de alta: 9001-04 · Centro ficticio 04')
    expect(within(centros).queryByRole('form', { name: 'Nuevo centro' })).toBeNull()
    expect(screen.getByRole('heading', { name: '9001 · Cliente ficticio 9001' })).toBeInTheDocument()
    const [l] = llamadas(f, 'fn_dato_crear')
    expect(l.a).toEqual({ p_clave: expect.any(String), p_tabla: 'centros',
      p_datos: { numero: '04', nombre: 'Centro ficticio 04', cliente_id: 1 } })      // lo no tocado, no se envía
    expect(l.cab.Authorization).toBe(TOKEN)
    // Otro centro: el formulario vuelve a abrirse limpio y propone el 05.
    await userEvent.click(within(centros).getByRole('button', { name: 'Añadir centro' }))
    const otro = await within(centros).findByRole('form', { name: 'Nuevo centro' })
    await waitFor(() => expect(within(otro).getByLabelText(/Número del centro/)).toHaveValue('05'))
    expect(within(otro).getByLabelText('Nombre')).toHaveValue('')
    await userEvent.click(within(centros).getByRole('button', { name: 'Cancelar' }))
    expect(within(centros).queryByRole('form', { name: 'Nuevo centro' })).toBeNull()
  })

  it('alta de un centro en la ficha del cliente: el rechazo de la base se ve y no cierra el formulario', async () => {
    const { f } = montar('/datos/clientes/1', { rpc: async (fn) => (fn === 'fn_dato_crear'
      ? { data: null, error: { message: 'Ya existe un centro ficticio con ese número' }, status: 400 } : ok(null)) })
    const centros = (await screen.findByRole('heading', { name: 'Centros de este cliente' })).closest('.bloque') as HTMLElement
    await userEvent.click(within(centros).getByRole('button', { name: 'Añadir centro' }))
    const form = await within(centros).findByRole('form', { name: 'Nuevo centro' })
    await waitFor(() => expect(within(form).getByLabelText(/Número del centro/)).toHaveValue('04'))
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    await waitFor(() => expect(within(centros).getByRole('alert')).toHaveTextContent('Ya existe un centro ficticio con ese número'))
    expect(llamadas(f, 'fn_dato_crear')).toHaveLength(1)
    expect(within(centros).getByRole('form', { name: 'Nuevo centro' })).toBeInTheDocument()
    expect(within(centros).getAllByRole('row')).toHaveLength(4)          // cabecera + los 3 de siempre
  })

  it('alta de un centro en la ficha del cliente sin respuesta: queda fijo, se reabre solo y el reintento usa la misma clave', async () => {
    let vez = 0
    const tablas = tablasDatos()
    const rpc: Rpc = async (fn, a) => {
      if (fn !== 'fn_dato_crear') return ok(null)
      if (vez++ === 0) return sinRed
      tablas.centros.push({ id: 4, ...(a.p_datos as Record<string, unknown>), clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio 9001' } })
      return ok('4')
    }
    const { f } = montar('/datos/clientes/1', { rpc, tablas })
    let centros = (await screen.findByRole('heading', { name: 'Centros de este cliente' })).closest('.bloque') as HTMLElement
    await userEvent.click(within(centros).getByRole('button', { name: 'Añadir centro' }))
    const form = await within(centros).findByRole('form', { name: 'Nuevo centro' })
    await waitFor(() => expect(within(form).getByLabelText(/Número del centro/)).toHaveValue('04'))
    await userEvent.type(within(form).getByLabelText('Nombre'), 'Centro ficticio 04')
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    await waitFor(() => expect(within(centros).getByRole('alert')).toHaveTextContent('Sin conexión'))
    expect(within(form).getByLabelText('Nombre')).toBeDisabled()
    // Se recarga la ficha: el formulario se abre solo con el alta pendiente.
    cleanup()
    const g = montar('/datos/clientes/1', { rpc, tablas }).f
    centros = (await screen.findByRole('heading', { name: 'Centros de este cliente' })).closest('.bloque') as HTMLElement
    const reabierto = await within(centros).findByRole('form', { name: 'Nuevo centro' })
    expect(within(reabierto).getByLabelText('Nombre')).toHaveValue('Centro ficticio 04')
    await userEvent.click(within(reabierto).getByRole('button', { name: 'Comprobar y dar de alta' }))
    const tabla = await within(centros).findByRole('table', { name: 'Centros del cliente' })
    await waitFor(() => expect(within(tabla).getByRole('link', { name: '9001-04 · Centro ficticio 04' })).toBeInTheDocument())
    // Misma clave en el reintento: la base de datos devuelve el alta ya hecha en vez de repetirla.
    expect(llamadas(g, 'fn_dato_crear')[0].a.p_clave).toBe(llamadas(f, 'fn_dato_crear')[0].a.p_clave)
    expect(localStorage.getItem('ko-mto-alta:' + YO + ':centros:1')).toBeNull()
  })

  it('alta de un plan: el ID empieza por cliente y centro; reclama y validado empiezan sin marcar', async () => {
    const { f } = montar('/datos/planes/nuevo?centro_id=1', { rpc: async () => ok('9001-01-02') })
    const form = await screen.findByRole('form', { name: 'Nuevo plan' })
    expect(within(form).getByLabelText(/ID del plan/)).toHaveValue('9001-01-')
    expect(within(form).getByLabelText(/Situación/)).toHaveValue('ACTIVO')
    expect(within(form).getByLabelText('Reclama')).not.toBeChecked()
    expect(within(form).getByLabelText('Validado')).not.toBeChecked()
    expect(within(form).getByLabelText('Activo')).toBeChecked()
    await userEvent.type(within(form).getByLabelText(/ID del plan/), '02')
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    await waitFor(() => expect(llamadas(f, 'fn_dato_crear')).toHaveLength(1))
    // Sin tocar nada más, solo el ID y el centro: la base de datos pone sus valores por defecto.
    expect(llamadas(f, 'fn_dato_crear')[0].a.p_datos).toEqual({ id: '9001-01-02', centro_id: 1 })
  })

  it('alta: lo que se toca sí se envía (también una casilla)', async () => {
    const { f } = montar('/datos/planes/nuevo?centro_id=1', { rpc: async () => ok('9001-01-03') })
    const form = await screen.findByRole('form', { name: 'Nuevo plan' })
    await userEvent.type(within(form).getByLabelText(/ID del plan/), '03')
    await userEvent.click(within(form).getByLabelText('Reclama'))
    await userEvent.selectOptions(within(form).getByLabelText(/^Dónde se hace/), 'CENTRO')
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    await waitFor(() => expect(llamadas(f, 'fn_dato_crear')).toHaveLength(1))
    expect(llamadas(f, 'fn_dato_crear')[0].a.p_datos).toEqual({ id: '9001-01-03', centro_id: 1, reclama: true, donde_se_hace: 'CENTRO' })
  })

  it('alta con respuesta dudosa (502, 504, sin respuesta): misma clave y datos fijos; tras un 400/403, se puede cambiar y va otra', async () => {
    const respuestas = [
      { data: null, error: { message: 'Bad gateway' }, status: 502 },
      { data: null, error: { message: 'Gateway timeout' }, status: 504 },
      { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 },
      { data: null, error: { message: 'Solo administración da de alta datos maestros', code: '42501' }, status: 403 },
      { data: null, error: { message: 'El equipo ficticio no vale', code: 'P0001' }, status: 400 },
      ok('777'),
    ]
    const { f, tablas } = montar('/datos/equipos/nuevo?centro_id=1', { rpc: async (fn, a) => {
      if (fn !== 'fn_dato_crear') return ok(null)
      const r = respuestas.shift()!
      if (!r.error) tablas.equipos.push({ id: 777, ...(a.p_datos as object), centros: { nombre: 'Centro ficticio 01', numero: '01', clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio 9001' } } })
      return r
    } })
    const form = await screen.findByRole('form', { name: 'Nuevo equipo' })
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio Z')
    for (let i = 0; i < 3; i++) {
      await userEvent.click(within(form).getByRole('button', { name: /Dar de alta|Comprobar y dar de alta/ }))
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('puede que no se haya guardado'))
      expect(within(form).getByLabelText('Modelo')).toBeDisabled()                       // fijo: no se puede corregir aún
    }
    await userEvent.click(within(form).getByRole('button', { name: 'Comprobar y dar de alta' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Solo administración da de alta datos maestros'))   // tal cual
    expect(within(form).getByLabelText('Modelo')).toBeEnabled()                           // rechazo claro: se puede cambiar
    await userEvent.type(within(form).getByLabelText('Modelo'), '2')
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('El equipo ficticio no vale'))
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    expect(await screen.findByRole('heading', { name: 'Generador ficticio Z2' })).toBeInTheDocument()
    const k = llamadas(f, 'fn_dato_crear').map((x) => x.a.p_clave)
    expect(k).toHaveLength(6)
    expect(new Set(k.slice(0, 4)).size).toBe(1)          // 502, 504, sin respuesta y el reintento: la misma
    expect(k[4]).not.toBe(k[3])                          // tras el 403 (y con otros datos): otra
    expect(k[5]).not.toBe(k[4])                          // tras el 400: otra
  })

  it('alta aplicada con la respuesta perdida: al recargar la pantalla se recupera el borrador y no se duplica', async () => {
    const vistas = new Map<string, string>()            // como fn_dato_reintento: clave ya usada → mismo resultado
    const crearComoBD = (tablas: ReturnType<typeof tablasDatos>, perder: boolean) => async (fn: string, a: Record<string, unknown>) => {
      if (fn !== 'fn_dato_crear') return ok(null)
      const clave = String(a.p_clave)
      if (!vistas.has(clave)) {
        const id = String(800 + vistas.size)
        vistas.set(clave, id)
        tablas.equipos.push({ id: Number(id), ...(a.p_datos as object), centros: { nombre: 'Centro ficticio 01', numero: '01', clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio 9001' } } })
      }
      return perder ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } : ok(vistas.get(clave))
    }
    const tablas = tablasDatos()
    montar('/datos/equipos/nuevo?centro_id=1', { tablas, rpc: crearComoBD(tablas, true) })
    let form = await screen.findByRole('form', { name: 'Nuevo equipo' })
    await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio Z')
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('puede que no se haya guardado'))
    cleanup()                                           // se recarga la pantalla (el móvil conserva lo guardado)

    const { f } = montar('/datos/equipos/nuevo?centro_id=1', { tablas, rpc: crearComoBD(tablas, false) })
    form = await screen.findByRole('form', { name: 'Nuevo equipo' })
    expect(within(form).getByLabelText('Modelo')).toHaveValue('Generador ficticio Z')
    expect(screen.getByRole('status')).toHaveTextContent('Hay un alta sin confirmar')
    expect(within(form).getByLabelText('Modelo')).toBeDisabled()
    await userEvent.click(within(form).getByRole('button', { name: 'Comprobar y dar de alta' }))
    expect(await screen.findByRole('heading', { name: 'Generador ficticio Z' })).toBeInTheDocument()
    expect(tablas.equipos.filter((e) => e.modelo === 'Generador ficticio Z')).toHaveLength(1)
    expect(vistas.size).toBe(1)
    expect(llamadas(f, 'fn_dato_crear')).toHaveLength(1)
    cleanup()
    // Confirmada: la siguiente alta empieza limpia.
    montar('/datos/equipos/nuevo?centro_id=1', { tablas })
    expect(within(await screen.findByRole('form', { name: 'Nuevo equipo' })).getByLabelText('Modelo')).toHaveValue('')
    expect(screen.queryByText(/Hay un alta sin confirmar/)).toBeNull()
  })

  it('el alta sin confirmar es de la cuenta: otra cuenta no la ve', async () => {
    localStorage.setItem('ko-mto-alta:00000000-0000-4000-8000-000000000009:equipos:1',
      JSON.stringify({ clave: '00000000-0000-4000-8000-0000000000aa', huella: '[]', borrador: { textos: { modelo: 'Ajeno' }, tocados: ['modelo'] } }))
    montar('/datos/equipos/nuevo?centro_id=1')
    expect(within(await screen.findByRole('form', { name: 'Nuevo equipo' })).getByLabelText('Modelo')).toHaveValue('')
  })

  describe('Alta de equipos desde la ficha del plan (#323)', () => {
    const crear = (tablas: ReturnType<typeof tablasDatos>) => async (fn: string, a: Record<string, unknown>) => {
      if (fn !== 'fn_dato_crear') return ok(null)
      tablas.equipos.push({ id: 901, ...(a.p_datos as object), activo: true, centros: { nombre: 'Centro ficticio 01', numero: '01', clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio 9001' } } })
      return ok('901')
    }

    it('administración ve los equipos del centro y «Nuevo equipo» con el centro del plan y la vuelta a la ficha', async () => {
      montar('/datos/planes/9001-01-01')
      const bloque = (await screen.findByRole('heading', { name: 'Equipos del centro' })).parentElement!
      expect(within(bloque).getByRole('link', { name: /Generador ficticio A/ })).toBeInTheDocument()
      expect(within(bloque).getByText(/no lo vincula al plan/)).toBeInTheDocument()
      expect(within(bloque).getByRole('link', { name: 'Nuevo equipo' }))
        .toHaveAttribute('href', '/datos/equipos/nuevo?centro_id=1&volver=%2Fdatos%2Fplanes%2F9001-01-01')
    })

    it('oficina ve los equipos, pero no «Nuevo equipo»', async () => {
      montar('/datos/planes/9001-01-01', { rol: 'oficina' })
      const bloque = (await screen.findByRole('heading', { name: 'Equipos del centro' })).parentElement!
      expect(within(bloque).queryByRole('link', { name: 'Nuevo equipo' })).toBeNull()
    })

    it('alta: centro preseleccionado (sin buscarlo), avisa de serie repetida y vuelve a la ficha del plan con el equipo nuevo', async () => {
      const tablas = tablasDatos()
      const { f } = montar('/datos/planes/9001-01-01', { tablas, rpc: crear(tablas) })
      await userEvent.click(await screen.findByRole('link', { name: 'Nuevo equipo' }))
      const form = await screen.findByRole('form', { name: 'Nuevo equipo' })
      expect(screen.queryByLabelText('Buscar el centro')).toBeNull()
      expect(screen.getByRole('link', { name: '← Plan 9001-01-01' })).toHaveAttribute('href', '/datos/planes/9001-01-01')
      await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio Z')
      await userEvent.type(within(form).getByLabelText(/Número de serie/), 'fic 0001')
      expect(screen.getByText(/ya hay un equipo activo con ese número de serie/)).toBeInTheDocument()
      await userEvent.clear(within(form).getByLabelText(/Número de serie/))
      await userEvent.type(within(form).getByLabelText(/Número de serie/), 'FIC-0002')
      await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
      const bloque = (await screen.findByRole('heading', { name: 'Equipos del centro' })).parentElement!
      expect(await within(bloque).findByRole('link', { name: /Generador ficticio Z/ })).toBeInTheDocument()
      expect(llamadas(f, 'fn_dato_crear')).toHaveLength(1)
      expect(llamadas(f, 'fn_dato_crear')[0].a).toMatchObject({ p_tabla: 'equipos', p_datos: { centro_id: 1, modelo: 'Generador ficticio Z' } })
      expect(llamadas(f, 'fn_dato_editar')).toHaveLength(0)            // el plan no se toca
    })

    it('cancelar vuelve a la ficha del plan sin dar de alta', async () => {
      const { f } = montar('/datos/equipos/nuevo?centro_id=1&volver=%2Fdatos%2Fplanes%2F9001-01-01')
      await screen.findByRole('form', { name: 'Nuevo equipo' })
      await userEvent.click(screen.getByRole('link', { name: 'Cancelar' }))
      expect(await screen.findByRole('heading', { name: 'Equipos del centro' })).toBeInTheDocument()
      expect(llamadas(f, 'fn_dato_crear')).toHaveLength(0)
    })

    it('no se puede salir por los controles del alta mientras se guarda; tras un rechazo definitivo se puede cancelar', async () => {
      let responder!: (r: Awaited<ReturnType<Rpc>>) => void
      const { f } = montar('/datos/equipos/nuevo?centro_id=1&volver=%2Fdatos%2Fplanes%2F9001-01-01', {
        rpc: async (fn) => fn === 'fn_dato_crear' ? new Promise((r) => { responder = r }) : ok(null),
      })
      const form = await screen.findByRole('form', { name: 'Nuevo equipo' })
      await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio Z')
      await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
      await waitFor(() => expect(llamadas(f, 'fn_dato_crear')).toHaveLength(1))
      expect(screen.queryByRole('link', { name: '← Plan 9001-01-01' })).toBeNull()
      expect(screen.queryByRole('link', { name: 'Cancelar' })).toBeNull()
      expect(within(form).getByRole('button', { name: 'Volver al plan' })).toBeDisabled()
      responder({ data: null, error: { message: 'El equipo ficticio no vale', code: 'P0001' }, status: 400 })
      await userEvent.click(await screen.findByRole('link', { name: 'Cancelar' }))
      expect(await screen.findByRole('heading', { name: 'Equipos del centro' })).toBeInTheDocument()
      expect(llamadas(f, 'fn_dato_crear')).toHaveLength(1)
    })

    it('si la respuesta no llega, volver no cancela el alta y se puede comprobar con la misma clave', async () => {
      const tablas = tablasDatos()
      const { f } = montar('/datos/planes/9001-01-01', { tablas, rpc: async (fn, a) => {
        if (fn !== 'fn_dato_crear') return ok(null)
        if (!tablas.equipos.some((e) => e.id === 901)) {
          await crear(tablas)(fn, a)
          return sinRed
        }
        return ok('901')
      } })
      await userEvent.click(await screen.findByRole('link', { name: 'Nuevo equipo' }))
      const form = await screen.findByRole('form', { name: 'Nuevo equipo' })
      await userEvent.type(within(form).getByLabelText('Modelo'), 'Generador ficticio Z')
      await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
      expect(await screen.findByText(/Volver al plan no cancela el envío/)).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Cancelar' })).toBeNull()
      await userEvent.click(screen.getByRole('link', { name: 'Volver al plan' }))
      await userEvent.click(await screen.findByRole('link', { name: 'Nuevo equipo' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Comprobar y dar de alta' }))
      expect(await screen.findByRole('link', { name: /Generador ficticio Z/ })).toBeInTheDocument()
      const [primera, segunda] = llamadas(f, 'fn_dato_crear')
      expect(segunda.a.p_clave).toBe(primera.a.p_clave)
      expect(tablas.equipos.filter((e) => e.id === 901)).toHaveLength(1)
    })

    it('«volver» solo acepta fichas de plan', () => {
      expect(volverSeguro('/datos/planes/9001-01-01')).toBe('/datos/planes/9001-01-01')
      expect(volverSeguro('https://ejemplo.invalid/x')).toBeNull()
      expect(volverSeguro('//ejemplo.invalid')).toBeNull()
      expect(volverSeguro('/datos/clientes/1')).toBeNull()
      expect(volverSeguro('/datos/planes/%E0%A4%A')).toBeNull()
      expect(volverSeguro(null)).toBeNull()
    })
  })

  it('alta de un centro sin su cliente no se ofrece', async () => {
    montar('/datos/centros/nuevo')
    expect(await screen.findByText('Da de alta el centro desde la ficha de su cliente.')).toBeInTheDocument()
  })

  describe('alta de equipos y planes desde su pestaña (#171)', () => {
    it('administración ve «Nuevo equipo» y «Nuevo plan»; oficina no', async () => {
      montar('/datos?tabla=equipos')
      expect(await screen.findByRole('link', { name: 'Nuevo equipo' })).toHaveAttribute('href', '/datos/equipos/nuevo')
      cleanup()
      montar('/datos?tabla=planes')
      expect(await screen.findByRole('link', { name: 'Nuevo plan' })).toHaveAttribute('href', '/datos/planes/nuevo')
      cleanup()
      montar('/datos?tabla=equipos', { rol: 'oficina' })
      await screen.findByRole('heading', { name: 'Equipos' })
      expect(screen.queryByRole('link', { name: 'Nuevo equipo' })).toBeNull()
    })

    it('primero se busca y elige el centro; después, el alta con el centro fijado', async () => {
      const { f } = montar('/datos/equipos/nuevo', { rpc: async () => ok(502) })
      const buscar = await screen.findByLabelText('Buscar el centro')
      const centros = await screen.findByRole('list', { name: 'Centros' })
      expect(within(centros).getAllByRole('link').length).toBeGreaterThan(0)
      await userEvent.type(buscar, 'centro ficticio 01')
      const enlace = within(screen.getByRole('list', { name: 'Centros' })).getByRole('link', { name: /9001-01/ })
      expect(enlace).toHaveAttribute('href', '/datos/equipos/nuevo?centro_id=1')
      await userEvent.type(buscar, ' sin coincidencias')
      expect(screen.getByText('Ningún centro activo coincide.')).toBeInTheDocument()
      await userEvent.clear(buscar)
      await userEvent.type(buscar, 'ficticio 01')
      await userEvent.click(within(screen.getByRole('list', { name: 'Centros' })).getByRole('link', { name: /9001-01/ }))
      const form = await screen.findByRole('form', { name: 'Nuevo equipo' })
      await userEvent.type(within(form).getByLabelText(/Modelo/), 'Generador ficticio B')
      await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
      await waitFor(() => expect(llamadas(f, 'fn_dato_crear')).toHaveLength(1))
      expect(llamadas(f, 'fn_dato_crear')[0].a).toMatchObject({ p_tabla: 'equipos', p_datos: { centro_id: 1, modelo: 'Generador ficticio B' } })
    })

    it('avisa (sin bloquear) si el centro ya tiene un equipo activo con ese número de serie', async () => {
      const { f } = montar('/datos/equipos/nuevo?centro_id=1', { rpc: async () => ok(503) })
      const form = await screen.findByRole('form', { name: 'Nuevo equipo' })
      await userEvent.type(within(form).getByLabelText(/Número de serie/), 'fic 0001')
      expect(await screen.findByText(/ya hay un equipo activo con ese número de serie/)).toBeInTheDocument()
      expect(screen.getByRole('link', { name: /Generador ficticio A/ })).toHaveAttribute('href', '/equipos/501')
      await userEvent.clear(within(form).getByLabelText(/Número de serie/))
      await userEvent.type(within(form).getByLabelText(/Número de serie/), 'FIC-0002')
      expect(screen.queryByText(/ya hay un equipo activo con ese número de serie/)).toBeNull()
      await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
      await waitFor(() => expect(llamadas(f, 'fn_dato_crear')).toHaveLength(1))
    })
  })

  it('centro: campo «Tel. móvil» (#170), que se edita y se puede proponer como corrección', async () => {
    const { f } = montar('/datos/centros/1')
    const form = await screen.findByRole('form', { name: 'Editar centro' })
    await userEvent.type(within(form).getByLabelText(/Tel\. móvil/), '000 000 101')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(llamadas(f, 'fn_dato_editar')).toHaveLength(1))
    expect(llamadas(f, 'fn_dato_editar')[0].a).toMatchObject({ p_tabla: 'centros', p_cambios: { telefono_movil: '000 000 101' } })
  })

  describe('catálogo de modelos (#152)', () => {
    it('pestaña Modelos con alta para administración; el modelo del equipo sugiere los del catálogo', async () => {
      const tablas = { ...tablasDatos(), modelos_equipos: [
        { id: 1, nombre: 'Generador ficticio A', activo: true }, { id: 2, nombre: 'Generador antiguo', activo: false }] }
      montar('/datos?tabla=modelos_equipos', { tablas })
      expect(await screen.findByRole('link', { name: 'Nuevo modelo' })).toHaveAttribute('href', '/datos/modelos_equipos/nuevo')
      expect(await screen.findByText('Generador antiguo')).toBeInTheDocument()
      cleanup()
      montar('/datos/equipos/501', { tablas })
      await userEvent.click(await screen.findByRole('button', { name: 'Editar datos' }))      // ficha única (23/12)
      const form = await screen.findByRole('form', { name: 'Editar equipo' })
      const modelo = within(form).getByLabelText(/Modelo/)
      await waitFor(() => expect(modelo).toHaveAttribute('list'))
      const lista = document.getElementById(modelo.getAttribute('list')!)!
      expect([...lista.querySelectorAll('option')].map((o) => o.getAttribute('value'))).toEqual(['Generador ficticio A'])
    })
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
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('ya está decidida'))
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

  it('alta de cliente: «Código cliente (ERP)» y «Razón social», con asterisco; la ayuda, debajo de su caja', async () => {
    montar('/datos/clientes/nuevo')
    const form = await screen.findByRole('form', { name: 'Nuevo cliente' })
    const codigo = within(form).getByLabelText(/^Código cliente \(ERP\)/)
    expect(within(form).getByLabelText(/^Razón social/)).toBeInTheDocument()
    expect(within(form).queryByText(/Código del ERP/)).toBeNull()
    const etiqueta = within(form).getByText('Código cliente (ERP)', { selector: '.campo-etiqueta' })
    expect(etiqueta).toHaveTextContent('Código cliente (ERP) * (obligatorio)')         // «*» visible; el lector lee «obligatorio»
    expect(within(etiqueta).getByText('*')).toHaveAttribute('aria-hidden', 'true')
    // Orden dentro del campo: etiqueta, caja y, debajo, la ayuda.
    const ayuda = within(form).getByText('Formato 4 cifras.')
    expect(ayuda).toHaveClass('campo-ayuda')
    expect(codigo.compareDocumentPosition(ayuda) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(form).getByText('Obligatorio', { exact: false, selector: '.nota-obligatorio' })).toBeInTheDocument()
  })

  describe('baja heredada del centro o del cliente (#173)', () => {
    it('el plan de un centro de baja se rotula «De baja por su centro» en la lista y en su ficha', async () => {
      const tablas = tablasDatos()
      const plan = tablas.planes[0] as Record<string, unknown>
      plan.centros = { ...(plan.centros as Record<string, unknown>), activo: false }
      montar('/datos?tabla=planes', { tablas })
      expect(await screen.findByText(/De baja por su centro/)).toBeInTheDocument()
      cleanup()
      montar(`/datos/planes/${String(plan.id)}`, { tablas })
      expect(await screen.findByText('De baja por su centro')).toBeInTheDocument()
      cleanup()
      plan.activo = false   // 28/12: el plan se da de baja con su centro
      montar(`/datos/planes/${String(plan.id)}`, { tablas })
      expect(await screen.findByText('De baja, como su centro')).toBeInTheDocument()
    })

    it('el plan de un cliente de baja: «De baja por su cliente»; la baja propia manda', async () => {
      const tablas = tablasDatos()
      const plan = tablas.planes[0] as Record<string, unknown>
      const centro = plan.centros as Record<string, unknown>
      plan.centros = { ...centro, activo: true, clientes: { ...(centro.clientes as Record<string, unknown>), activo: false } }
      montar(`/datos/planes/${String(plan.id)}`, { tablas })
      expect(await screen.findByText('De baja por su cliente')).toBeInTheDocument()
      cleanup()
      plan.activo = false
      montar(`/datos/planes/${String(plan.id)}`, { tablas })
      expect(await screen.findByText('De baja')).toBeInTheDocument()
      expect(screen.queryByText('De baja por su cliente')).toBeNull()
    })

    it('al quitar «Activo» de un centro avisa de cuántos planes dejan de salir en Vencimientos', async () => {
      montar('/datos/centros/1')
      const form = await screen.findByRole('form', { name: 'Editar centro' })
      expect(screen.queryByText(/dejan? de salir en Vencimientos/)).toBeNull()
      await userEvent.click(within(form).getByLabelText('Activo'))
      expect(await within(form).findByText(/su plan deja de salir en Vencimientos/)).toBeInTheDocument()
      // 23/12: guardar una baja, en rojo.
      expect(within(form).getByRole('button', { name: 'Guardar cambios' })).toHaveClass('peligro')
      expect(within(form).getByRole('button', { name: 'Deshacer' })).not.toHaveClass('peligro')
      await userEvent.click(within(form).getByLabelText('Activo'))
      expect(within(form).queryByText(/de salir en Vencimientos/)).toBeNull()
    })
  })

})

describe('Tipo de cliente y notas del centro (#188)', () => {
  it('el alta de un cliente exige Particular o Empresa y lo envía', async () => {
    const { f } = montar('/datos/clientes/nuevo', { rpc: async (fn) => ok(fn === 'fn_dato_crear' ? '2' : null) })
    const form = await screen.findByRole('form', { name: 'Nuevo cliente' })
    await userEvent.type(within(form).getByLabelText(/Código cliente/), '9001')
    await userEvent.type(within(form).getByLabelText(/Razón social/), 'Cliente ficticio nuevo')
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('«Particular o Empresa» es obligatorio.'))
    expect(llamadas(f, 'fn_dato_crear')).toHaveLength(0)
    await userEvent.selectOptions(within(form).getByLabelText(/Particular o Empresa/), 'EMPRESA')
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    await waitFor(() => expect(llamadas(f, 'fn_dato_crear')).toHaveLength(1))
    expect(llamadas(f, 'fn_dato_crear')[0].a).toMatchObject({ p_tabla: 'clientes',
      p_datos: { codigo_erp: '9001', nombre: 'Cliente ficticio nuevo', tipo: 'EMPRESA' } })
  })

  it('22/12 · alta de un cliente y, sin salir de su ficha, la de su primer centro', async () => {
    const tablas = tablasDatos()
    const { f } = montar('/datos/clientes/nuevo', { tablas, rpc: async (fn, a) => {
      if (fn !== 'fn_dato_crear') return ok(null)
      const d = a.p_datos as Record<string, unknown>
      if (a.p_tabla === 'clientes') { tablas.clientes.push({ id: 2, activo: true, baja_en: null, notas: null, nif: null, nombre_comercial: null, ...d }); return ok('2') }
      tablas.centros.push({ id: 9, activo: true, ...d, clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio nuevo' } })
      return ok('9')
    } })
    const alta = await screen.findByRole('form', { name: 'Nuevo cliente' })
    await userEvent.type(within(alta).getByLabelText(/Código cliente/), '9001')
    await userEvent.type(within(alta).getByLabelText(/Razón social/), 'Cliente ficticio nuevo')
    await userEvent.selectOptions(within(alta).getByLabelText(/Particular o Empresa/), 'EMPRESA')
    await userEvent.click(within(alta).getByRole('button', { name: 'Dar de alta' }))
    expect(await screen.findByRole('heading', { name: '9001 · Cliente ficticio nuevo' })).toBeInTheDocument()
    expect(screen.getAllByRole('status')[0]).toHaveTextContent('Cliente dado de alta. Añade sus centros abajo')
    const centros = screen.getByRole('heading', { name: 'Centros de este cliente' }).closest('.bloque') as HTMLElement
    expect(within(centros).getByText('Ninguno.')).toBeInTheDocument()
    await userEvent.click(within(centros).getByRole('button', { name: 'Añadir centro' }))
    const form = await within(centros).findByRole('form', { name: 'Nuevo centro' })
    await waitFor(() => expect(within(form).getByLabelText(/Número del centro/)).toHaveValue('01'))
    await userEvent.type(within(form).getByLabelText('Nombre'), 'Centro ficticio nuevo 01')
    await userEvent.type(within(form).getByLabelText('Dirección'), 'Calle Ficticia 1')
    await userEvent.type(within(form).getByLabelText('Código postal'), '00001')
    await userEvent.type(within(form).getByLabelText('Población'), 'Municipio ficticio')
    await userEvent.type(within(form).getByLabelText('Teléfono'), '000000009')
    await userEvent.click(within(form).getByRole('button', { name: 'Dar de alta' }))
    const tabla = await within(centros).findByRole('table', { name: 'Centros del cliente' })
    await waitFor(() => expect(within(tabla).getByRole('link', { name: '9001-01 · Centro ficticio nuevo 01' })).toHaveAttribute('href', '/datos/centros/9'))
    const centro = llamadas(f, 'fn_dato_crear').find((l) => l.a.p_tabla === 'centros')!
    expect(centro.a.p_datos).toMatchObject({ cliente_id: 2, numero: '01', nombre: 'Centro ficticio nuevo 01', direccion: 'Calle Ficticia 1',
      codigo_postal: '00001', poblacion: 'Municipio ficticio', telefono: '000000009' })
  })

  it('#340 · ficha del plan: grupos en orden lógico, casillas juntas, Notas al final con 4 líneas; guardar y deshacer siguen igual', async () => {
    const { f } = montar('/datos/planes/9001-01-01')
    const form = await screen.findByRole('form', { name: 'Editar plan' })
    const grupos = within(form).getAllByRole('group').map((g) => g.querySelector('legend')?.textContent)
    expect(grupos).toEqual(['Planificación', 'Estado', 'Servicio', 'Equipos previstos', 'Notas'])
    const nombres = (g: string) => [...within(form).getByRole('group', { name: g }).querySelectorAll('input, select, textarea')]
    expect(within(form).getByRole('group', { name: 'Estado' })).toHaveTextContent(/Activo.*Reclama.*Validado.*Dar de baja: quita «Activo». Nada se borra./)
    expect(nombres('Estado')).toHaveLength(3)
    expect(within(form).getByRole('group', { name: 'Servicio' })).toHaveTextContent(/Tipo de SAT.*Dónde se hace/)
    expect(within(form).getByRole('group', { name: 'Equipos previstos' })).toHaveTextContent(/Detalle de los equipos.*Unidades previstas.*Obligatoria si el detalle.*Descripción de los equipos/)
    const notas = within(within(form).getByRole('group', { name: 'Notas' })).getByRole('textbox')
    expect(notas).toHaveAttribute('rows', '4')
    // Orden de tabulación = orden visible: el último control antes de los botones es Notas
    const controles = [...form.querySelectorAll('input, select, textarea')]
    expect(controles[controles.length - 1]).toBe(notas)
    expect(controles.indexOf(within(form).getByLabelText(/Situación/))).toBe(0)
    // Sin cambios en el guardado: tocar Reclama y deshacer
    const reclama = within(form).getByRole('checkbox', { name: 'Reclama' })
    const antes = (reclama as HTMLInputElement).checked
    await userEvent.click(reclama)
    await userEvent.click(within(form).getByRole('button', { name: 'Deshacer' }))
    expect((reclama as HTMLInputElement).checked).toBe(antes)
    await userEvent.type(notas, 'Nota ficticia')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(llamadas(f, 'fn_dato_editar')).toHaveLength(1))
    expect(llamadas(f, 'fn_dato_editar')[0].a).toMatchObject({ p_tabla: 'planes', p_cambios: { notas: 'Nota ficticia' } })
  })

  it('23/12 · la ficha del centro agrupa sus campos por sentido y no falta ninguno de los que se editan', async () => {
    montar('/datos/centros/1')
    const form = await screen.findByRole('form', { name: 'Editar centro' })
    expect(within(form).getAllByRole('group').map((g) => g.querySelector('legend')?.textContent))
      .toEqual(['Identificación', 'Dirección y zona', 'Contacto', 'Para el técnico', 'Estado'])
    const enGrupo = (g: string, etiqueta: RegExp) => expect(within(within(form).getByRole('group', { name: g })).getByLabelText(etiqueta)).toBeInTheDocument()
    for (const e of [/^Dirección/, /^Código postal/, /^Población/, /^Provincia/, /^Zona/, /^Estado de la zona/, /^Estado de la dirección/]) enGrupo('Dirección y zona', e)
    for (const e of [/^Contacto/, /^Teléfono/, /^Tel\. móvil/, /^Email/]) enGrupo('Contacto', e)
    enGrupo('Para el técnico', /^Dónde están los equipos/)
    expect(form.querySelectorAll('.campo')).toHaveLength(camposDe('centros', false).length)
    expect(within(form).getByText('Dar de baja: quita «Activo». Nada se borra.')).toBeInTheDocument()
  })

  it('23/12 · la baja sigue siendo quitar «Activo» y guardar: se marca en rojo, pero no se guarda nada hasta pulsar', async () => {
    const { f } = montar('/datos/centros/1')
    const form = await screen.findByRole('form', { name: 'Editar centro' })
    const estado = within(form).getByRole('group', { name: 'Estado' })
    expect(estado).not.toHaveClass('baja-pendiente')
    await userEvent.click(within(estado).getByRole('checkbox', { name: 'Activo' }))
    expect(estado).toHaveClass('baja-pendiente')
    expect(within(form).getByRole('button', { name: 'Guardar cambios' })).toHaveClass('peligro')
    expect(f.rpc.mock.calls.filter(([n]) => n === 'fn_dato_editar')).toHaveLength(0)
    await userEvent.click(within(form).getByRole('button', { name: 'Deshacer' }))
    expect(estado).not.toHaveClass('baja-pendiente')
  })

  it('Tipo de SAT del plan (#325): «Sin definir» de partida, las cinco modalidades y se guarda con fn_dato_editar', async () => {
    const { f } = montar('/datos/planes/9001-01-01')
    const form = await screen.findByRole('form', { name: 'Editar plan' })
    const sel = within(form).getByLabelText(/Tipo de SAT/) as HTMLSelectElement
    expect(sel).toHaveValue('')
    expect([...sel.options].map((o) => o.textContent)).toEqual(
      ['Sin definir', 'SAT Ruta Centro', 'SAT Ruta Taller', 'SAT Mensajería', 'SAT Taller', 'SAT Remoto'])
    await userEvent.selectOptions(sel, 'SAT Mensajería')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(llamadas(f, 'fn_dato_editar')).toHaveLength(1))
    expect(llamadas(f, 'fn_dato_editar')[0].a).toMatchObject({ p_tabla: 'planes', p_registro: '9001-01-01',
      p_cambios: { modalidad_sat: 'MENSAJERIA' }, p_antes: { modalidad_sat: null } })
  })

  it('un cliente que ya existía se edita sin tener que indicar el tipo; se ve «Sin indicar»', async () => {
    const { f } = montar('/datos/clientes/1', { rpc: async () => ok(null) })
    const form = await screen.findByRole('form', { name: 'Editar cliente' })
    expect(within(form).getByLabelText(/Particular o Empresa/)).toHaveValue('')
    expect(within(form).getByRole('option', { name: 'Sin indicar' })).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Nombre comercial'), 'Comercial ficticio')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(llamadas(f, 'fn_dato_editar')).toHaveLength(1))
    expect(llamadas(f, 'fn_dato_editar')[0].a).toMatchObject({ p_cambios: { nombre_comercial: 'Comercial ficticio' } })
  })

  it('el filtro «Sin indicar» deja solo los clientes sin tipo', async () => {
    const tablas = tablasDatos()
    tablas.clientes.push({ id: 2, codigo_erp: '9001', nombre: 'Cliente ficticio con tipo', nombre_comercial: null, nif: null, notas: null,
      tipo: 'EMPRESA', activo: true, baja_en: null })
    montar('/datos?tabla=clientes', { tablas })
    expect(await screen.findByRole('link', { name: '9001 · Cliente ficticio con tipo' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '9001 · Cliente ficticio 9001' })).toHaveTextContent('Cliente ficticio 9001')
    await userEvent.selectOptions(screen.getByLabelText('Tipo'), 'SIN')
    expect(screen.queryByRole('link', { name: '9001 · Cliente ficticio con tipo' })).toBeNull()
    expect(screen.getByRole('link', { name: '9001 · Cliente ficticio 9001' })).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Tipo'), 'EMPRESA')
    expect(screen.getByRole('link', { name: '9001 · Cliente ficticio con tipo' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '9001 · Cliente ficticio 9001' })).toBeNull()
  })

  for (const rol of ['oficina', 'administracion']) {
    it(`${rol} guarda horario y comentarios del centro con fn_centro_notas_guardar (solo lo cambiado)`, async () => {
      const tablas = { ...tablasDatos(), centros_notas_oficina: [{ centro_id: 1, comentario_administracion: 'Aviso interno ficticio' }] }
      tablas.centros[0] = { ...tablas.centros[0], horario: 'L-V 8:00-14:00', comentario_tecnico: null }
      const { f } = montar('/datos/centros/1', { rol, tablas: tablas as ReturnType<typeof tablasDatos>, rpc: async () => ok(null) })
      const form = await screen.findByRole('form', { name: 'Horario y comentarios del centro' })
      await waitFor(() => expect(within(form).getByLabelText(/^Comentario para administración/)).toHaveValue('Aviso interno ficticio'))
      expect(within(form).getByLabelText(/^Horario/)).toHaveValue('L-V 8:00-14:00')
      await userEvent.type(within(form).getByLabelText(/^Comentario para el técnico/), 'Llamar al llegar')
      await userEvent.click(within(form).getByRole('button', { name: 'Guardar horario y comentarios' }))
      await waitFor(() => expect(llamadas(f, 'fn_centro_notas_guardar')).toHaveLength(1))
      const [l] = llamadas(f, 'fn_centro_notas_guardar')
      expect(l.a).toEqual({ p_clave: expect.any(String), p_centro_id: 1, p_horario: null,
        p_comentario_tecnico: 'Llamar al llegar', p_comentario_administracion: null })
      expect(l.cab.Authorization).toBe(TOKEN)
      expect(await screen.findByText('Guardado.')).toBeInTheDocument()
    })
  }

  it('borrar un texto envía vacío; pasarse de largo se avisa sin enviar', async () => {
    const tablas = { ...tablasDatos(), centros_notas_oficina: [] as Record<string, unknown>[] }
    tablas.centros[0] = { ...tablas.centros[0], horario: 'L-V 8:00-14:00' }
    const { f } = montar('/datos/centros/1', { rol: 'oficina', tablas: tablas as ReturnType<typeof tablasDatos>, rpc: async () => ok(null) })
    const form = await screen.findByRole('form', { name: 'Horario y comentarios del centro' })
    await userEvent.clear(within(form).getByLabelText(/^Horario/))
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar horario y comentarios' }))
    await waitFor(() => expect(llamadas(f, 'fn_centro_notas_guardar')).toHaveLength(1))
    expect(llamadas(f, 'fn_centro_notas_guardar')[0].a).toMatchObject({ p_horario: '', p_comentario_tecnico: null })
    const largo = within(form).getByLabelText(/^Comentario para administración/)
    await userEvent.click(largo)
    await userEvent.paste('x'.repeat(2001))
    expect((largo as HTMLTextAreaElement).value.length).toBeLessThanOrEqual(2000)   // el campo no admite más
  })
})

describe('#315 · Editar plan: trabajos del plan (solo lectura)', () => {
  const trabajos = [
    { id: 41, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', donde_se_hace: 'TALLER', abierto_en: '2026-12-02T09:00:00Z', cerrado_en: null },
    { id: 31, plan_id: '9001-01-01', tipo: 'REPARACION', estado: 'CERRADO', donde_se_hace: 'TALLER', abierto_en: '2026-10-01T09:00:00Z', cerrado_en: '2026-10-20T09:00:00Z' },
    { id: 51, plan_id: '9001-02-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', donde_se_hace: 'TALLER', abierto_en: '2026-12-02T09:00:00Z', cerrado_en: null },
  ]
  const conTrabajos = (t = trabajos) => ({ ...tablasDatos(), trabajos: t,
    v_trabajos_progreso: [{ trabajo_id: 41, plan_id: '9001-01-01', alcance_vigente: 3, pendientes: 2, pendientes_entrega: 1 }] }) as unknown as ReturnType<typeof tablasDatos>

  it('abiertos primero (con cómo va); los cerrados, aparte; enlace a la ficha operativa en otra pestaña', async () => {
    montar('/datos/planes/9001-01-01', { tablas: conTrabajos() })
    const bloque = await screen.findByRole('region', { name: 'Trabajos del plan' })
    const abiertos = await within(bloque).findByRole('list', { name: 'Trabajos abiertos' })
    expect(within(abiertos).getAllByRole('listitem')).toHaveLength(1)
    expect(abiertos).toHaveTextContent('Mantenimiento 41 · Abierto')
    expect(abiertos).toHaveTextContent('2 de 3 por terminar · 1 por entregar')
    expect(bloque).not.toHaveTextContent('Mantenimiento 51')                         // otro plan
    expect(within(bloque).getByText('Ver cerrados o anulados (1)')).toBeVisible()
    expect(within(bloque).getByRole('list', { name: 'Trabajos cerrados o anulados', hidden: true })).toHaveTextContent('Reparación 31 · Cerrado')
    const enlace = within(bloque).getByRole('link', { name: /Abrir la ficha operativa del plan/ })
    expect(enlace).toHaveAttribute('href', '/planes/9001-01-01')
    expect(enlace).toHaveAttribute('target', '_blank')
    // Va antes del historial.
    const historial = screen.getByRole('heading', { name: 'Historial' })
    expect(bloque.compareDocumentPosition(historial) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('sin trabajos, o sin abiertos, lo dice; un fallo de lectura se distingue y se puede reintentar', async () => {
    montar('/datos/planes/9001-01-01', { tablas: conTrabajos([]) })
    expect(await screen.findByText('Este plan no tiene trabajos.')).toBeVisible()
    cleanup()
    montar('/datos/planes/9001-01-01', { tablas: conTrabajos([trabajos[1]]) })
    expect(await screen.findByText('No hay trabajos abiertos.')).toBeVisible()
    cleanup()
    const tablas = conTrabajos() as unknown as Record<string, unknown[]>
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } } as never)
    const desde = f.cliente.from.bind(f.cliente)
    ;(f.cliente as unknown as { from: (t: string) => unknown }).from = (t: string) =>
      t === 'trabajos' ? consultaFalsa([], 'Fallo ficticio de lectura') : desde(t)
    render(<MemoryRouter initialEntries={['/datos/planes/9001-01-01']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    const bloque = await screen.findByRole('region', { name: 'Trabajos del plan' })
    await waitFor(() => expect(within(bloque).getByRole('alert')).toHaveTextContent('No se han podido leer los trabajos'))
    expect(within(bloque).queryByText('Este plan no tiene trabajos.')).toBeNull()
    expect(within(bloque).getByRole('button', { name: 'Reintentar' })).toBeVisible()
  })

  it('consultar los trabajos no pierde una edición en curso', async () => {
    montar('/datos/planes/9001-01-01', { tablas: conTrabajos() })
    const form = await screen.findByRole('form', { name: 'Editar plan' })
    const campo = within(form).getByLabelText('Periodicidad (meses)')
    await userEvent.clear(campo); await userEvent.type(campo, '24')
    const bloque = screen.getByRole('region', { name: 'Trabajos del plan' })
    await userEvent.click(await within(bloque).findByText('Ver cerrados o anulados (1)'))
    expect(within(screen.getByRole('form', { name: 'Editar plan' })).getByLabelText('Periodicidad (meses)')).toHaveValue(24)
    expect(within(bloque).getByRole('list', { name: 'Trabajos cerrados o anulados' })).toBeVisible()
  })
})


describe('#339 · Fotos del equipo desde Datos → Equipos (ficha única desde el 23/12; solo lectura)', () => {
  const U = '00000000-0000-4000-8000-0000000000'
  const foto = (id: number, tabla: string, registro: number, creado: string) => ({
    id, tabla, registro_id: registro, creado_en: creado, estado_envio: 'ENVIADA', ruta_storage: `${tabla}/${registro}/${U}${String(id).padStart(2, '0')}.jpg`,
  })
  const conFotos = () => {
    const t = tablasDatos() as Record<string, Record<string, unknown>[]>
    t.equipos.push({ ...t.equipos[0], id: 502, modelo: 'Generador ficticio B', numero_serie: 'FIC-0002' })
    t.trabajo_equipos = [{ id: 4, trabajo_id: 53, equipo_id: 501 }, { id: 6, trabajo_id: 55, equipo_id: 502 }]
    t.fotos = [
      foto(1, 'trabajo_equipos', 4, '2026-12-01T09:00:00Z'),
      foto(2, 'equipos', 501, '2026-12-05T09:00:00Z'),
      foto(3, 'trabajo_equipos', 6, '2026-12-09T09:00:00Z'),   // de otro equipo (502)
    ]
    return t
  }

  it.each(['administracion', 'oficina'])('%s ve en la ficha solo las fotos de ese equipo, sin botones de foto oficial', async (rol) => {
    montar('/datos/equipos/501', { tablas: conFotos() as never, rol })
    const lista = await screen.findByRole('list', { name: 'Fotos del equipo' })
    const filas = within(lista).getAllByRole('listitem')
    expect(filas).toHaveLength(2)
    expect(filas[0]).toHaveTextContent('desde la ficha')
    expect(filas[0]).toHaveTextContent('Última foto')
    expect(filas[1]).toHaveTextContent('trabajo 53')
    expect(screen.queryByText(/trabajo 55/)).toBeNull()
    expect(screen.queryByRole('button', { name: /oficial|Sustituir|Retirar|Borrar/i })).toBeNull()
    expect(screen.queryByLabelText('Foto del equipo')).toBeNull()        // aquí no se captura
  })

  it('el equipo sin fotos lo dice claro', async () => {
    const t = conFotos(); t.fotos = t.fotos.filter((f) => f.registro_id !== 501 && f.registro_id !== 4)
    montar('/datos/equipos/501', { tablas: t as never })
    expect(await screen.findByText('Sin fotos enviadas de este equipo.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Fotos del equipo' })).toBeInTheDocument()
  })
})

describe('PC-Q · fichas de cliente y centro', () => {
  it('ficha del cliente: cada centro con población, zona y teléfonos; se ordena por nombre, población o zona', async () => {
    const tablas = tablasDatos()
    Object.assign(tablas.centros[0], { nombre: 'Centro ficticio C', poblacion: 'Municipio B', zona_codigo: '99.10', telefono: '000000001', telefono_movil: '000000004' })
    Object.assign(tablas.centros[1], { nombre: 'Centro ficticio A', poblacion: 'Municipio C', zona_codigo: '99.02', telefono: null })
    Object.assign(tablas.centros[2], { nombre: 'Centro ficticio B', poblacion: null, zona_codigo: '99.01', telefono: '000000003', activo: false })
    montar('/datos/clientes/1', { rol: 'oficina', tablas })
    const tabla = await screen.findByRole('table', { name: 'Centros del cliente' })
    const filas = () => within(tabla).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))
    expect(within(tabla).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Centro', 'Población', 'Zona', 'Teléfonos'])
    expect(filas()).toEqual([
      ['9001-02 · Centro ficticio A', 'Municipio C', '99.02', '—'],
      ['9001-03 · Centro ficticio B De baja', '—', '99.01', '000000003'],
      ['9001-01 · Centro ficticio C', 'Municipio B', '99.10', '000000001 · 000000004'],
    ])
    expect(within(tabla).getByRole('link', { name: '9001-02 · Centro ficticio A' })).toHaveAttribute('href', '/datos/centros/2')
    const orden = screen.getByLabelText('Ordenar por')
    await userEvent.selectOptions(orden, 'poblacion')
    expect(filas().map((f) => f[1])).toEqual(['Municipio B', 'Municipio C', '—'])   // sin población, al final
    await userEvent.selectOptions(orden, 'zona')
    expect(filas().map((f) => f[2])).toEqual(['99.01', '99.02', '99.10'])          // 99.10 después de 99.02
    expect(screen.queryByRole('button', { name: 'Añadir centro' })).toBeNull()      // oficina: sin alta
    // P2 de R-049: cada teléfono es un enlace tel: (solo cifras y «+» en el enlace; el texto, tal cual).
    const fila01 = within(tabla).getAllByRole('row').find((r) => r.textContent!.includes('9001-01'))!
    expect(within(fila01).getByRole('link', { name: '000000001' })).toHaveAttribute('href', 'tel:000000001')
    expect(within(fila01).getByRole('link', { name: '000000004' })).toHaveAttribute('href', 'tel:000000004')
  })

  it('P2 de R-049: el enlace tel: deja solo cifras y un «+» inicial', async () => {
    const { hrefTelefono } = await import('./DatoFicha')
    expect(hrefTelefono('+00 000 00 00 01')).toBe('tel:+00000000001')
    expect(hrefTelefono('000-000.001 (ext)')).toBe('tel:000000001')
    expect(hrefTelefono('000+000')).toBe('tel:000000')
  })

  it('P2 de R-049: a igualdad de nombre, población o zona, desempata el número de centro', async () => {
    const { ordenarCentros } = await import('./DatoFicha')
    const c = (id: number, numero: string, nombre: string | null, poblacion: string | null, zona: string | null) =>
      ({ id, numero, nombre, poblacion, zona_codigo: zona })
    const filas = [c(1, '10', 'Igual', 'Igual', '99.01'), c(2, '02', 'Igual', 'Igual', '99.01'), c(3, '09', 'Igual', 'Igual', '99.01')]
    for (const orden of ['nombre', 'poblacion', 'zona'] as const) {
      expect(ordenarCentros(filas, orden).map((f) => f.numero)).toEqual(['02', '09', '10'])
    }
    // Sin dato (vacíos al final), también por número entre ellos.
    const vacios = [c(4, '05', null, null, null), c(5, '01', 'A', 'A', '99.01'), c(6, '03', null, null, null)]
    expect(ordenarCentros(vacios, 'poblacion').map((f) => f.numero)).toEqual(['01', '03', '05'])
  })

  it('ficha del centro: enlace «← Cliente» a la ficha de su cliente', async () => {
    montar('/datos/centros/2', { rol: 'oficina' })
    const enlace = await screen.findByRole('link', { name: '← Cliente' })
    expect(enlace).toHaveAttribute('href', '/datos/clientes/1')
    // 23/12: el cliente, con su código, va en la cabecera y también lleva a su ficha.
    expect(screen.getByRole('link', { name: '9001 Cliente ficticio 9001' })).toHaveAttribute('href', '/datos/clientes/1')
    await userEvent.click(enlace)
    expect(await screen.findByRole('table', { name: 'Centros del cliente' })).toBeInTheDocument()
  })
})
