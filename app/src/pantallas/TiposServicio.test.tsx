// Datos → Tipos de servicio y lo que cambia en las demás pantallas. Datos ficticios (cliente 9001).
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { TIPOS_DE_SIEMPRE, type TipoServicio } from '../lib/tiposServicio'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasDatos } from '../pruebas/datosFicticios'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>
const conPlanes = (n: Record<string, number> = {}): TipoServicio[] => [
  ...TIPOS_DE_SIEMPRE.map((t) => ({ ...t, planes: n[t.codigo] ?? 0 })),
  { codigo: 'A_DOMICILIO', nombre: 'A domicilio', explicacion: 'Ejemplo ficticio.', donde_se_hace: 'CENTRO', movimiento: 'NO_SE_MUEVE', orden: 60, activo: true, planes: 0 },
  { codigo: 'ANTIGUO', nombre: 'Tipo antiguo', explicacion: null, donde_se_hace: 'TALLER', movimiento: 'AGENCIA', orden: 70, activo: false, planes: 1 },
]
function montar(ruta: string, { rol = 'administracion', tipos, plan, rpc, errorTabla }: { rol?: string; tipos?: TipoServicio[]; plan?: Record<string, unknown>; rpc?: Rpc; errorTabla?: string } = {}) {
  const tablas: Record<string, unknown[]> = { ...tablasDatos(), ...(tipos ? { tipos_servicio: tipos, v_tipos_servicio: tipos } : {}) }
  if (plan) tablas.planes = [{ ...(tablas.planes[0] as object), ...plan }]
  const f = clienteFalso({ sesionInicial: true, tablas, errorTabla, rpc: rpc ?? (async () => ({ data: null, error: null, status: 200 })), perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const guardados = (f: ReturnType<typeof clienteFalso>, fn = 'fn_tipo_servicio_guardar') => f.rpc.mock.calls.filter(([n]) => n === fn).map(([, a]) => a as Record<string, unknown>)

describe('Datos → Tipos de servicio', () => {
  it('lista: dónde se hace, cómo se mueve, planes que lo usan y si está activo', async () => {
    montar('/datos/tipos-servicio', { tipos: conPlanes({ RUTA_TALLER: 9, RUTA_CENTRO: 1 }) })
    const fila = await screen.findByRole('row', { name: /SAT Ruta Taller/ })
    expect(fila).toHaveTextContent('Activo')
    expect(fila).toHaveTextContent('En el taller')
    expect(fila).toHaveTextContent('Lo recoge y lo devuelve el técnico')
    expect(fila).toHaveTextContent('9 planes')
    expect(screen.getByRole('row', { name: /Tipo antiguo/ })).toHaveTextContent('Desactivado')
    expect(screen.getByRole('link', { name: 'Tipos de servicio' })).toHaveAttribute('aria-current', 'page')
  })
  it('alta: en el centro el equipo no se mueve; en el taller hay que decir quién lo lleva', async () => {
    const f = montar('/datos/tipos-servicio', { tipos: conPlanes() })
    await userEvent.click(await screen.findByRole('button', { name: 'Nuevo tipo de servicio' }))
    const form = screen.getByRole('form', { name: 'Nuevo tipo de servicio' })
    await userEvent.type(within(form).getByLabelText(/Nombre/), 'Tipo ficticio')
    await userEvent.selectOptions(within(form).getByLabelText(/Dónde se hace/), 'En el centro del cliente')
    const mov = within(form).getByLabelText(/Cómo se mueve/)
    expect(mov).toHaveValue('NO_SE_MUEVE')
    expect(mov).toBeDisabled()
    await userEvent.selectOptions(within(form).getByLabelText(/Dónde se hace/), 'En el taller')
    expect(mov).toHaveValue('')
    expect([...(mov as HTMLSelectElement).options].map((o) => o.value)).toEqual(['', 'TECNICO', 'CLIENTE', 'AGENCIA'])
    await userEvent.selectOptions(mov, 'CLIENTE')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(/Creado «Tipo ficticio»/)).toBeInTheDocument()
    expect(guardados(f)[0].p_tipo).toEqual({ nombre: 'Tipo ficticio', explicacion: null, donde_se_hace: 'TALLER', movimiento: 'CLIENTE' })
  })
  it('en uso: sus parámetros quedan fijos; se manda solo lo que cambia y desactivar avisa', async () => {
    const f = montar('/datos/tipos-servicio', { tipos: conPlanes({ RUTA_TALLER: 9 }) })
    await userEvent.click(await screen.findByRole('button', { name: 'Editar SAT Ruta Taller' }))
    const form = screen.getByRole('form', { name: 'Cambiar tipo de servicio' })
    expect(form).toHaveTextContent('Lo usan 9 planes')
    expect(within(form).getByLabelText(/Dónde se hace/)).toBeDisabled()
    expect(within(form).getByLabelText(/Cómo se mueve/)).toBeDisabled()
    await userEvent.click(within(form).getByRole('checkbox', { name: 'Activo' }))
    expect(form).toHaveTextContent('Los 9 planes que lo tienen lo conservan')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar y desactivar' }))
    await waitFor(() => expect(guardados(f)).toHaveLength(1))
    expect(guardados(f)[0].p_tipo).toEqual({ codigo: 'RUTA_TALLER', activo: false })
  })
  it('sin respuesta, el reintento lleva la misma clave; un rechazo se dice con el texto de la base', async () => {
    let n = 0
    const f = montar('/datos/tipos-servicio', { tipos: conPlanes(), rpc: async (fn) => {
      if (fn !== 'fn_tipo_servicio_guardar') return { data: null, error: null, status: 200 }
      n += 1
      return n === 1 ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } : { data: null, error: { message: 'Ya hay un tipo de servicio que se llama «Uno»' }, status: 400 }
    } })
    await userEvent.click(await screen.findByRole('button', { name: 'Editar SAT Taller' }))
    const nombre = screen.getByLabelText(/Nombre/)
    await userEvent.clear(nombre)
    await userEvent.type(nombre, 'Uno')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Ya hay un tipo de servicio que se llama «Uno»'))
    expect(guardados(f)[0].p_clave).toBe(guardados(f)[1].p_clave)
  })
  it('la oficina los ve y no los cambia; el técnico no entra', async () => {
    montar('/datos/tipos-servicio', { tipos: conPlanes(), rol: 'oficina' })
    expect(await screen.findByRole('row', { name: /SAT Taller/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Editar|Nuevo tipo/ })).toBeNull()
  })
  it('sin la tabla todavía: lo dice, enseña los de siempre y no deja cambiar', async () => {
    montar('/datos/tipos-servicio', { errorTabla: "Could not find the table 'public.v_tipos_servicio' in the schema cache" })
    expect(await screen.findByText(/falta activarlos en la base de datos/)).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /SAT Remoto/ })).toHaveTextContent('—')
    expect(screen.queryByRole('button', { name: /Editar|Nuevo tipo/ })).toBeNull()
  })
})

describe('Ficha del plan en Datos', () => {
  it.each([['sin la tabla', undefined], ['con la tabla', conPlanes()]])('%s: al elegir el tipo, «Dónde se hace» sale de él y van los dos juntos', async (_, tipos) => {
    const f = montar('/datos/planes/9001-01-01', { tipos })
    const form = await screen.findByRole('form', { name: 'Editar plan' })
    expect(within(form).getByLabelText(/Dónde se hace/).tagName).toBe('SELECT')
    await userEvent.selectOptions(within(form).getByLabelText(/Tipo de SAT/), 'SAT Ruta Centro')
    const donde = within(form).getByLabelText(/Dónde se hace/)
    expect(donde).toHaveValue('CENTRO')
    expect(donde).toHaveAttribute('readonly')
    expect(form).toHaveTextContent('Lo pone el tipo de SAT. El equipo no se mueve.')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(guardados(f, 'fn_dato_editar')).toHaveLength(1))
    expect(guardados(f, 'fn_dato_editar')[0]).toMatchObject({ p_cambios: { modalidad_sat: 'RUTA_CENTRO', donde_se_hace: 'CENTRO' }, p_antes: { modalidad_sat: null, donde_se_hace: 'TALLER' } })
  })
  it('ofrece los tipos de la base, sin los desactivados; a distancia sigue editable', async () => {
    montar('/datos/planes/9001-01-01', { tipos: conPlanes() })
    const form = await screen.findByRole('form', { name: 'Editar plan' })
    await within(form).findByRole('option', { name: 'A domicilio' })
    expect(within(form).queryByRole('option', { name: /Tipo antiguo/ })).toBeNull()
    await userEvent.selectOptions(within(form).getByLabelText(/Tipo de SAT/), 'SAT Remoto')
    expect(within(form).getByLabelText(/Dónde se hace/).tagName).toBe('SELECT')
  })
  it('un plan con un tipo desactivado lo conserva y se puede guardar', async () => {
    const f = montar('/datos/planes/9001-01-01', { tipos: conPlanes(), plan: { modalidad_sat: 'ANTIGUO' } })
    const form = await screen.findByRole('form', { name: 'Editar plan' })
    await waitFor(() => expect(within(form).getByLabelText(/Tipo de SAT/)).toHaveDisplayValue('Tipo antiguo (desactivado)'))
    await userEvent.type(within(form).getByLabelText('Notas'), 'Nota ficticia')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(guardados(f, 'fn_dato_editar')[0]).toMatchObject({ p_cambios: { notas: 'Nota ficticia' } }))
  })
  it('alta de un plan: el tipo pone «Dónde se hace» y se mandan los dos', async () => {
    const f = montar('/datos/planes/nuevo?centro_id=1', { tipos: conPlanes(), rpc: async () => ({ data: '9001-01-07', error: null, status: 200 }) })
    const form = await screen.findByRole('form', { name: 'Nuevo plan' })
    await userEvent.type(within(form).getByLabelText(/ID del plan/), '07')
    await userEvent.selectOptions(within(form).getByLabelText(/Tipo de SAT/), await within(form).findByRole('option', { name: 'A domicilio' }))
    await userEvent.click(within(form).getByRole('button', { name: /Dar de alta/ }))
    await waitFor(() => expect(guardados(f, 'fn_dato_crear')).toHaveLength(1))
    expect(guardados(f, 'fn_dato_crear')[0].p_datos).toMatchObject({ modalidad_sat: 'A_DOMICILIO', donde_se_hace: 'CENTRO' })
  })
})
