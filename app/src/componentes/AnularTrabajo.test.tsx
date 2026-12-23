// «Anular trabajo» (encargo de administración del 23/12/2026): solo administración, solo con la función en la base, motivo
// obligatorio y confirmación con lo que se hará. Datos ficticios 9001.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { CATALOGO_TIPOS } from '../lib/nuevoTrabajo'
import { clasificarSondaAnular, QUE_SE_HACE } from '../lib/anularTrabajo'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const planes = { centros: { id: 7, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } }

function tablasFicha() {
  return {
    trabajos: [
      { id: 11, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', donde_se_hace: 'CENTRO', tecnico_id: null,
        abierto_en: '2026-11-20T09:00:00Z', cerrado_en: null, notas: null, planes: { ...planes, id: '9001-01-01' } },
      { id: 12, plan_id: '9001-01-02', tipo: 'MANTENIMIENTO', estado: 'ANULADO', donde_se_hace: 'CENTRO', tecnico_id: null,
        abierto_en: '2026-11-21T09:00:00Z', cerrado_en: null, notas: null, planes: { ...planes, id: '9001-01-02' } },
    ],
    usuarios: [], trabajo_equipos: [],
    eventos: [{ id: 201, tipo: 'trabajo_anular', tabla: 'trabajos', registro_id: '12', datos: { motivo: 'Abierto de prueba', estado_anterior: 'ABIERTO' },
      origen: 'OFICINA', ocurrido_en: '2026-12-23T09:00:00Z', registrado_en: '2026-12-23T09:00:00Z' }],
  }
}

type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>
/** La base con la función: a la sonda contesta «Falta la clave»; a la anulación, el id del trabajo. */
const conFuncion = (respuesta?: Rpc): Rpc => async (fn, args) => {
  if (fn === 'fn_trabajo_anular' && args.p_clave === null) return { data: null, error: { code: 'P0001', message: 'Falta la clave de la operación' }, status: 400 }
  if (fn === 'fn_trabajo_anular') return respuesta ? respuesta(fn, args) : { data: args.p_trabajo_id, error: null, status: 200 }
  return { data: null, error: null, status: 200 }
}
const sinFuncion: Rpc = async (fn) => fn === 'fn_trabajo_anular'
  ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fn_trabajo_anular' }, status: 404 }
  : { data: null, error: null, status: 200 }

function montar(ruta: string, rol: 'administracion' | 'oficina', rpc: Rpc, tablas: Record<string, unknown[]> = tablasFicha()) {
  const f = clienteFalso({ sesionInicial: true, tablas, rpc, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const llamadasAnular = (f: ReturnType<typeof clienteFalso>) =>
  f.rpc.mock.calls.filter(([fn, args]) => fn === 'fn_trabajo_anular' && (args as { p_clave: unknown }).p_clave !== null)

describe('clasificarSondaAnular', () => {
  it('«Falta la clave» prueba que la función existe; PGRST202, 42883 o 404, que no; lo demás no se sabe', () => {
    expect(clasificarSondaAnular({ code: 'P0001', message: 'Falta la clave de la operación' }, 400)).toBe(true)
    expect(clasificarSondaAnular({ code: 'PGRST202', message: 'x' }, 404)).toBe(false)
    expect(clasificarSondaAnular({ code: '42883', message: 'function does not exist' }, 400)).toBe(false)
    expect(clasificarSondaAnular({ message: 'Could not find the function public.fn_trabajo_anular' })).toBe(false)
    expect(clasificarSondaAnular({ message: 'TypeError: Failed to fetch' }, 0)).toBeNull()
    expect(clasificarSondaAnular({ code: 'PGRST301', message: 'JWT expired' }, 401)).toBeNull()
    expect(clasificarSondaAnular(null, 200)).toBeNull()
  })
})

describe('Anular trabajo en la ficha', () => {
  it('administración con la función: motivo obligatorio, confirmación con lo que se hará y llamada a la base', async () => {
    const f = montar('/trabajos/11', 'administracion', conFuncion())
    await screen.findByRole('heading', { level: 1, name: 'T-00011' })
    await userEvent.click(await screen.findByRole('button', { name: 'Anular trabajo' }))
    const form = screen.getByRole('form', { name: 'Anular el trabajo T-00011' })
    const seguir = within(form).getByRole('button', { name: 'Seguir' })
    expect(seguir).toBeDisabled()
    await userEvent.type(within(form).getByLabelText(/Motivo de la anulación/), 'abc ')
    expect(seguir).toBeDisabled()                                          // menos de 5 caracteres sin contar espacios
    await userEvent.type(within(form).getByLabelText(/Motivo de la anulación/), ' Abierto por error  ')
    await userEvent.click(seguir)
    const conf = screen.getByRole('form', { name: 'Confirmar la anulación del trabajo T-00011' })
    expect(within(conf).getByText('¿Anular el trabajo T-00011?')).toBeInTheDocument()
    for (const l of QUE_SE_HACE) expect(within(conf).getByText(l)).toBeInTheDocument()
    expect(within(conf).getByRole('button', { name: 'Sí, anular el trabajo' })).toHaveClass('peligro')
    expect(within(conf).getByRole('button', { name: 'Sí, anular el trabajo' })).not.toHaveClass('secundario')
    expect(within(conf).getByRole('button', { name: 'Volver' })).not.toHaveClass('peligro')
    expect(within(conf).getByText(/sus visitas en salidas sin cerrar/i)).toBeInTheDocument()
    expect(llamadasAnular(f)).toHaveLength(0)                              // nada hasta confirmar
    await userEvent.click(within(conf).getByRole('button', { name: 'Sí, anular el trabajo' }))
    await waitFor(() => expect(llamadasAnular(f)).toHaveLength(1))
    const [, args] = llamadasAnular(f)[0]
    expect(args).toMatchObject({ p_trabajo_id: 11, p_motivo: 'abc  Abierto por error' })
    expect(String((args as { p_clave: string }).p_clave)).toMatch(/^[0-9a-f-]{36}$/)
    await waitFor(() => expect(screen.queryByRole('form', { name: /Confirmar la anulación/ })).toBeNull())
  })

  it('si la base lo rechaza, se dice por qué y se puede volver; reintentar con los mismos datos lleva la misma clave', async () => {
    let n = 0
    const f = montar('/trabajos/11', 'administracion', conFuncion(async () => {
      n += 1
      return n === 1 ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
        : { data: null, error: { code: 'P0001', message: 'No se puede anular: el trabajo tiene 2 equipo(s) fuera del cliente' }, status: 400 }
    }))
    await userEvent.click(await screen.findByRole('button', { name: 'Anular trabajo' }))
    await userEvent.type(screen.getByLabelText(/Motivo de la anulación/), 'Motivo ficticio')
    await userEvent.click(screen.getByRole('button', { name: 'Seguir' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sí, anular el trabajo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/puede que no se haya guardado/)
    await userEvent.click(screen.getByRole('button', { name: 'Sí, anular el trabajo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('2 equipo(s) fuera del cliente')
    const [a, b] = llamadasAnular(f).map(([, x]) => (x as { p_clave: string }).p_clave)
    expect(a).toBe(b)
    expect(screen.getByRole('button', { name: 'Volver' })).toBeEnabled()
  })

  it('la oficina no ve el botón ni se pregunta a la base', async () => {
    const f = montar('/trabajos/11', 'oficina', conFuncion())
    await screen.findByRole('heading', { level: 1, name: 'T-00011' })
    expect(screen.queryByRole('button', { name: 'Anular trabajo' })).toBeNull()
    expect(f.rpc.mock.calls.filter(([fn]) => fn === 'fn_trabajo_anular')).toHaveLength(0)
  })

  it('servidor sin la función (PGRST202): no se ofrece', async () => {
    const f = montar('/trabajos/11', 'administracion', sinFuncion)
    await screen.findByRole('heading', { level: 1, name: 'T-00011' })
    await waitFor(() => expect(f.rpc.mock.calls.some(([fn]) => fn === 'fn_trabajo_anular')).toBe(true))
    expect(screen.queryByRole('button', { name: 'Anular trabajo' })).toBeNull()
  })

  it('un trabajo ya anulado: su motivo, solo consulta y sin botón', async () => {
    montar('/trabajos/12', 'administracion', conFuncion())
    await screen.findByRole('heading', { level: 1, name: 'T-00012' })
    expect(screen.getByText('Anulado: Abierto de prueba')).toBeInTheDocument()
    expect(screen.getByText('Trabajo anulado', { selector: 'li *' })).toBeInTheDocument()   // cronología
    expect(screen.getByText('Trabajo anulado: solo consulta.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Anular trabajo' })).toBeNull()
  })
})

describe('Anular trabajo en la lista de trabajos', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals() })
  const tablasLista = () => {
    const t = tablasPaneles()
    t.v_trabajos_progreso = t.v_trabajos_progreso.map((v) => ({ ...v, se_puede_cerrar: false, motivo_no_cerrable: 'Falta terminar' }))
    return { ...t, trabajo_tipos: CATALOGO_TIPOS.map((x) => ({ ...x })), ajustes_empresa: [{ tecnico_predeterminado_id: null }] }
  }

  it('administración con la función: un «Anular trabajo» por trabajo abierto, en la columna de acciones y con borde rojo (no relleno)', async () => {
    montar('/trabajos', 'administracion', conFuncion(), tablasLista())
    await screen.findByText(/3 trabajos abiertos/)
    const botones = await screen.findAllByRole('button', { name: 'Anular trabajo' })
    expect(botones).toHaveLength(3)
    for (const b of botones) { expect(b.closest('td')).toHaveClass('acciones-trabajo'); expect(b).toHaveClass('secundario', 'peligro') }
  })

  it('la oficina: sin botón', async () => {
    montar('/trabajos', 'oficina', conFuncion(), tablasLista())
    await screen.findByText(/3 trabajos abiertos/)
    expect(screen.queryAllByRole('button', { name: 'Anular trabajo' })).toHaveLength(0)
  })

  it('servidor sin la función: sin botón para administración', async () => {
    const f = montar('/trabajos', 'administracion', sinFuncion, tablasLista())
    await screen.findByText(/3 trabajos abiertos/)
    await waitFor(() => expect(f.rpc.mock.calls.some(([fn]) => fn === 'fn_trabajo_anular')).toBe(true))
    expect(screen.queryAllByRole('button', { name: 'Anular trabajo' })).toHaveLength(0)
  })
})
