// Terminar los tipos nuevos desde la ficha (plan de noche del 15/12, punto 4), con datos ficticios 9001. [C-PC]
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { argsTerminar, validarTerminar, type DatosTerminar } from '../lib/terminarTrabajo'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const YO = '00000000-0000-4000-8000-000000000001'
const ok = (data: unknown) => ({ data, error: null, status: 200 })
const sinFuncion = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fn_trabajo_terminar' }, status: 404 }
const VACIO: DatosTerminar = { nota: '', resuelto: '', conCargo: '', fecha: '2026-12-15', fechaEnvio: '2026-12-15', resultado: '', equipos: [], nuevos: [] }

function tablas(tipo: string) {
  return {
    trabajos: [{ id: 95, plan_id: null, tipo, estado: 'ABIERTO', donde_se_hace: 'TALLER', tecnico_id: null, abierto_en: '2026-12-15T09:00:00Z',
      cerrado_en: null, notas: null, planes: null }],
    trabajo_equipos: [], eventos: [], usuarios: [],
    equipos: [
      { id: 21, centro_id: 1, modelo: 'Modelo ficticio', numero_serie: 'FIC-21', activo: true },
      { id: 22, centro_id: 1, modelo: 'Modelo ficticio', numero_serie: 'FIC-22', activo: true },
      { id: 23, centro_id: 2, modelo: 'Modelo ficticio', numero_serie: 'FIC-23', activo: true },
    ],
  }
}
function montar(tipo: string, rpc: (fn: string, a: Record<string, unknown>) => Promise<unknown>, centro: number | null = 1, rol = 'oficina') {
  const t = tablas(tipo)
  if (centro != null) (t.trabajos[0] as Record<string, unknown>).planes = { centros: { id: centro, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } }
  const f = clienteFalso({ sesionInicial: true, tablas: t, rpc: rpc as never, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={['/trabajos/95']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const llamadas = (f: ReturnType<typeof clienteFalso>) => f.rpc.mock.calls.filter(([n]) => n === 'fn_trabajo_terminar').map(([, a]) => a as Record<string, unknown>)

afterEach(() => { try { localStorage.clear() } catch { /* nada */ } })

describe('Terminar los tipos nuevos · reglas', () => {
  it('validación por tipo', () => {
    expect(validarTerminar('INC', VACIO)).toBe('Escribe la nota de cierre.')
    expect(validarTerminar('DIA', { ...VACIO, nota: 'x' })).toBe('Indica si está resuelto o pasa a otro trabajo.')
    expect(validarTerminar('REM', { ...VACIO, nota: 'x', resuelto: 'RESUELTO' })).toBeNull()
    expect(validarTerminar('INS', { ...VACIO, fecha: '' })).toBe('Indica la fecha de la instalación.')
    expect(validarTerminar('INS', VACIO)).toBe('Añade los equipos instalados.')
    expect(validarTerminar('INS', { ...VACIO, nuevos: [{ modelo: 'M', numero_serie: '' }] })).toBe('Cada equipo nuevo necesita modelo y número de serie.')
    expect(validarTerminar('DES', VACIO)).toBe('Marca los equipos retirados o indica cuántos se retiran.')
    expect(validarTerminar('PRE', { ...VACIO, fechaEnvio: '' })).toBe('Indica la fecha de envío.')
    expect(validarTerminar('EST', VACIO)).toBe('Indica el resultado: aceptado, rechazado o pendiente.')
    expect(validarTerminar('FAB', VACIO)).toBe('Escribe la nota de cierre.')
    expect(validarTerminar('INT', { ...VACIO, nota: 'x' })).toBeNull()
  })

  it('cantidad: solo en DES sin lista; con lista o en otro tipo no se manda', () => {
    expect(argsTerminar('k', YO, 95, 'DES', { ...VACIO, cantidad: '3' })).toMatchObject({ p_cantidad: 3, p_equipos: [] })
    expect(argsTerminar('k', YO, 95, 'DES', { ...VACIO, cantidad: '3', equipos: [21] })).not.toHaveProperty('p_cantidad')
    expect(argsTerminar('k', YO, 95, 'INS', { ...VACIO, cantidad: '3' })).not.toHaveProperty('p_cantidad')
    expect(argsTerminar('k', YO, 95, 'DES', VACIO)).not.toHaveProperty('p_cantidad')
    expect(validarTerminar('DES', { ...VACIO, cantidad: '2.5' })).toMatch(/entero/)
    expect(validarTerminar('DES', { ...VACIO, cantidad: '2' })).toBeNull()
  })

  it('solo se mandan los datos de cada tipo', () => {
    const d: DatosTerminar = { nota: ' n ', resuelto: 'RESUELTO', conCargo: 'SI', fecha: '2026-12-15', fechaEnvio: '2026-12-14', resultado: 'ACEPTADO',
      equipos: [22, 21], nuevos: [{ modelo: ' M ', numero_serie: ' S ' }, { modelo: '', numero_serie: '' }] }
    expect(argsTerminar('k', YO, 95, 'REM', d)).toEqual({ p_clave: 'k', p_trabajo_id: 95, p_nota: 'n', p_resuelto: 'RESUELTO', p_con_cargo: true,
      p_fecha: null, p_fecha_envio: null, p_resultado: null, p_equipos: [], p_equipos_nuevos: null, p_autor: YO, p_origen: 'OFICINA' })
    expect(argsTerminar('k', YO, 95, 'INC', d).p_con_cargo).toBeNull()
    expect(argsTerminar('k', YO, 95, 'DES', d)).toMatchObject({ p_nota: null, p_fecha: '2026-12-15', p_equipos: [21, 22], p_equipos_nuevos: null })
    expect(argsTerminar('k', YO, 95, 'INS', d)).toMatchObject({ p_fecha: '2026-12-15', p_equipos: [], p_equipos_nuevos: [{ modelo: 'M', numero_serie: 'S' }] })
    expect(argsTerminar('k', YO, 95, 'PRE', d)).toMatchObject({ p_fecha_envio: '2026-12-14', p_resultado: 'ACEPTADO', p_nota: null })
    expect(argsTerminar('k', YO, 95, 'ALQ', d)).toMatchObject({ p_nota: 'n', p_equipos: [], p_equipos_nuevos: null })
  })
})

describe('Terminar los tipos nuevos · ficha', () => {
  it('INC: nota y ¿resuelto?; termina y vuelve a leer la ficha', async () => {
    const f = montar('INC', async (fn) => (fn === 'fn_trabajo_terminar' ? ok(95) : ok(null)))
    const form = await screen.findByRole('form', { name: 'Terminar la incidencia' })
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Escribe la nota de cierre.')
    await userEvent.type(within(form).getByLabelText('Nota de cierre'), 'Resuelta en remoto')
    await userEvent.click(within(form).getByLabelText('Resuelto'))
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(1))
    expect(llamadas(f)[0]).toMatchObject({ p_trabajo_id: 95, p_nota: 'Resuelta en remoto', p_resuelto: 'RESUELTO', p_autor: YO })
    await waitFor(() => expect(f.from.mock.calls.filter(([t]) => t === 'trabajos').length).toBeGreaterThanOrEqual(2))
  })

  it('sin la función en la base (BD-14 sin aplicar): lo dice, no simula éxito y no deja clave pendiente', async () => {
    const f = montar('FAB', async (fn) => (fn === 'fn_trabajo_terminar' ? sinFuncion : ok(null)))
    const form = await screen.findByRole('form', { name: 'Terminar la fabricación' })
    await userEvent.type(within(form).getByLabelText('Nota de cierre'), 'Fabricados')
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    await waitFor(() => expect(within(form).getByRole('status')).toHaveTextContent('aún no está disponible en la base de datos. No se ha guardado nada.'))
    expect(within(form).getByRole('button', { name: 'Terminar' })).toBeDisabled()
    expect(llamadas(f)).toHaveLength(1)
    expect(Object.keys(localStorage).filter((k) => k.startsWith('ko-mto-terminar'))).toHaveLength(0)
  })

  it('DES: equipos del centro para marcar y fecha', async () => {
    const f = montar('DES', async (fn) => (fn === 'fn_trabajo_terminar' ? ok(95) : ok(null)))
    const form = await screen.findByRole('form', { name: 'Terminar la desinstalación' })
    const caja = await within(form).findByRole('group', { name: 'Equipos retirados' })
    expect(within(caja).getAllByRole('checkbox')).toHaveLength(2)   // el del otro centro no sale
    await userEvent.click(within(caja).getByLabelText(/FIC-22/))
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(1))
    expect(llamadas(f)[0]).toMatchObject({ p_equipos: [22], p_fecha: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
  })

  it('DES por cantidad (BD-17): centro sin equipos registrados → «¿Cuántos?» y se manda p_cantidad sin lista', async () => {
    const f = montar('DES', async (fn) => (fn === 'fn_trabajo_terminar' ? ok(95) : ok(null)), 3)   // centro 3: ningún equipo
    const form = await screen.findByRole('form', { name: 'Terminar la desinstalación' })
    const caja = await within(form).findByRole('group', { name: 'Equipos retirados' })
    expect(within(caja).queryAllByRole('checkbox')).toHaveLength(0)
    expect(within(caja).getByText(/no tiene equipos registrados/)).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('indica cuántos se retiran')
    await userEvent.type(within(caja).getByLabelText('¿Cuántos equipos se retiran?'), '0')
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    await waitFor(() => expect(within(form).getByRole('alert')).toHaveTextContent('número entero mayor que cero'))
    expect(llamadas(f)).toHaveLength(0)
    await userEvent.clear(within(caja).getByLabelText('¿Cuántos equipos se retiran?'))
    await userEvent.type(within(caja).getByLabelText('¿Cuántos equipos se retiran?'), '4')
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(1))
    expect(llamadas(f)[0]).toMatchObject({ p_equipos: [], p_cantidad: 4 })
  })

  it('DES con equipos registrados: siguen las casillas y no se ofrece la cantidad', async () => {
    montar('DES', async () => ok(95))
    const caja = await screen.findByRole('group', { name: 'Equipos retirados' })
    await within(caja).findAllByRole('checkbox')
    expect(within(caja).queryByLabelText('¿Cuántos equipos se retiran?')).toBeNull()
  })

  it('DES por cantidad sin BD-17 en la base: lo dice (no simula éxito) y no deja clave pendiente', async () => {
    const f = montar('DES', async (fn) => (fn === 'fn_trabajo_terminar' ? sinFuncion : ok(null)), 3)
    const form = await screen.findByRole('form', { name: 'Terminar la desinstalación' })
    await userEvent.type(await within(form).findByLabelText('¿Cuántos equipos se retiran?'), '2')
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    expect(await within(form).findByText(/aún no admite terminar una desinstalación por cantidad/)).toBeInTheDocument()
    expect(llamadas(f)).toHaveLength(1)
    expect(Object.keys(localStorage).filter((k) => k.startsWith('ko-mto-terminar'))).toHaveLength(0)
  })

  it('PRE: fecha de envío y resultado; «pendiente» guarda sin terminar', async () => {
    const f = montar('PRE', async (fn) => (fn === 'fn_trabajo_terminar' ? ok(95) : ok(null)))
    const form = await screen.findByRole('form', { name: 'Presupuesto enviado' })
    await userEvent.click(within(form).getByLabelText(/Pendiente/))
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(1))
    expect(llamadas(f)[0]).toMatchObject({ p_resultado: 'PENDIENTE', p_fecha_envio: expect.any(String) })
  })

  it('respuesta perdida: el reintento lleva la MISMA clave (también tras recargar)', async () => {
    const f = montar('INT', async (fn) => (fn === 'fn_trabajo_terminar' ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } : ok(null)))
    const form = await screen.findByRole('form', { name: 'Terminar el trabajo interno' })
    await userEvent.type(within(form).getByLabelText('Nota de cierre'), 'Hecho')
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    await waitFor(() => expect(within(form).getByRole('button', { name: 'Comprobar y terminar' })).toBeEnabled())
    cleanup()
    const g = montar('INT', async (fn) => (fn === 'fn_trabajo_terminar' ? ok(95) : ok(null)))
    const form2 = await screen.findByRole('form', { name: 'Terminar el trabajo interno' })
    expect(within(form2).getByLabelText('Nota de cierre')).toHaveValue('Hecho')
    await userEvent.click(within(form2).getByRole('button', { name: 'Comprobar y terminar' }))
    await waitFor(() => expect(llamadas(g)).toHaveLength(1))
    expect(llamadas(g)[0].p_clave).toBe(llamadas(f)[0].p_clave)
  })

  it('REM: el cargo solo lo ve la oficina; al técnico no se le ofrece (la base se lo rechaza)', async () => {
    montar('REM', async () => ok(1))
    expect(await screen.findByLabelText('Cargo')).toBeInTheDocument()
    cleanup()
    montar('REM', async () => ok(1), 1, 'tecnico')
    expect(await screen.findByText('Esta pantalla es de la oficina.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Cargo')).toBeNull()
  })

  it('MTO y REP no se terminan aquí (siguen con su resultado y cierre)', async () => {
    montar('MANTENIMIENTO', async () => ok(null))
    await screen.findByRole('heading', { name: 'Cronología' })
    expect(screen.queryByRole('form', { name: /Terminar/ })).toBeNull()
  })
})
