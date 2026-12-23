// Terminar los tipos nuevos desde la ficha (plan de noche del 15/12, punto 4), con datos ficticios 9001. [C-PC]
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { argsTerminar, equiposDeBajaEnDes, equiposQueBloquean, quedanPorEntregar, validarTerminar, type DatosTerminar, type FilaParaTerminar } from '../lib/terminarTrabajo'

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
    expect(validarTerminar('DES', VACIO)).toBe('Marca los equipos retirados.')
    expect(validarTerminar('DES', VACIO, { desTodosDeBaja: true })).toBeNull()   // 21/12: todos ya dados de baja con motivo
    expect(validarTerminar('INS', VACIO, { desTodosDeBaja: true })).toBe('Añade los equipos instalados.')
    expect(validarTerminar('PRE', { ...VACIO, fechaEnvio: '' })).toBe('Indica la fecha de envío.')
    expect(validarTerminar('EST', VACIO)).toBe('Indica el resultado: aceptado, rechazado o pendiente.')
    expect(validarTerminar('FAB', VACIO)).toBe('Escribe la nota de cierre.')
    expect(validarTerminar('INT', { ...VACIO, nota: 'x' })).toBeNull()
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
    // El grupo sale antes que sus casillas: los equipos del centro y los de la desinstalación se leen aparte. Se espera a los dos.
    expect(await within(caja).findAllByRole('checkbox')).toHaveLength(2)   // el del otro centro no sale
    await waitFor(() => expect(within(caja).queryByText('Cargando los equipos de la desinstalación…')).toBeNull())
    await userEvent.click(within(caja).getByLabelText(/FIC-22/))
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(1))
    expect(llamadas(f)[0]).toMatchObject({ p_equipos: [22], p_fecha: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
  })

  it('DES con TODOS sus equipos ya dados de baja con motivo: se ven como retirados y se termina sin marcar ninguno (P1 del dictamen sobre 45a13ee)', async () => {
    const t = tablas('DES')
    ;(t.trabajos[0] as Record<string, unknown>).planes = { centros: { id: 3, nombre: 'Centro ficticio 03', clientes: { nombre: 'Cliente ficticio 9001' } } }
    ;(t as Record<string, unknown>).trabajo_equipos = [
      { id: 501, trabajo_id: 95, equipo_id: 24, anulado: false, situacion: 'EN_CLIENTE',
        equipos: { id: 24, modelo: 'Modelo ficticio', numero_serie: 'FIC-24', activo: false, baja_motivo: 'RECICLAJE' } }]
    ;(t as Record<string, unknown>).motivos_baja_equipo = [{ codigo: 'RECICLAJE', nombre: 'Reciclaje o achatarrado' }]
    const f = clienteFalso({ sesionInicial: true, tablas: t, rpc: (async (fn: string) => (fn === 'fn_trabajo_terminar' ? ok(95) : ok(null))) as never,
      perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/trabajos/95']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    const form = await screen.findByRole('form', { name: 'Terminar la desinstalación' })
    const ya = await within(form).findByTestId('des-ya-de-baja')
    expect(ya).toHaveTextContent('FIC-24')
    expect(ya).toHaveTextContent('Reciclaje o achatarrado')
    expect(within(form).getByText(/puedes terminarla sin marcar ninguno/)).toBeInTheDocument()
    expect(within(form).queryAllByRole('checkbox')).toHaveLength(0)
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(1))
    expect(llamadas(f)[0]).toMatchObject({ p_equipos: [], p_fecha: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
  })

  it('DES con un equipo de baja y otro activo: el activo hay que marcarlo', async () => {
    const t = tablas('DES')
    ;(t.trabajos[0] as Record<string, unknown>).planes = { centros: { id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } }
    ;(t as Record<string, unknown>).trabajo_equipos = [
      { id: 501, trabajo_id: 95, equipo_id: 24, anulado: false, situacion: 'EN_CLIENTE',
        equipos: { id: 24, modelo: 'Modelo ficticio', numero_serie: 'FIC-24', activo: false, baja_motivo: 'RECICLAJE' } },
      { id: 502, trabajo_id: 95, equipo_id: 21, anulado: false, situacion: 'EN_CLIENTE',
        equipos: { id: 21, modelo: 'Modelo ficticio', numero_serie: 'FIC-21', activo: true, baja_motivo: null } }]
    const f = clienteFalso({ sesionInicial: true, tablas: t, rpc: (async (fn: string) => (fn === 'fn_trabajo_terminar' ? ok(95) : ok(null))) as never,
      perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/trabajos/95']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    const form = await screen.findByRole('form', { name: 'Terminar la desinstalación' })
    await within(form).findByTestId('des-ya-de-baja')
    expect(within(form).queryByText(/puedes terminarla sin marcar ninguno/)).toBeNull()
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Marca los equipos retirados.')
    expect(llamadas(f)).toHaveLength(0)
  })

  it('DES parcial (decisión 21/12): con dos equipos activos y solo uno marcado, avisa de cuál se queda y deja terminar', async () => {
    const t = tablas('DES')
    ;(t.trabajos[0] as Record<string, unknown>).planes = { centros: { id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } }
    ;(t as Record<string, unknown>).trabajo_equipos = [
      { id: 503, trabajo_id: 95, equipo_id: 21, anulado: false, situacion: 'EN_CLIENTE',
        equipos: { id: 21, modelo: 'Modelo ficticio', numero_serie: 'FIC-21', activo: true, baja_motivo: null } },
      { id: 504, trabajo_id: 95, equipo_id: 22, anulado: false, situacion: 'EN_CLIENTE',
        equipos: { id: 22, modelo: 'Modelo ficticio', numero_serie: 'FIC-22', activo: true, baja_motivo: null } }]
    const f = clienteFalso({ sesionInicial: true, tablas: t, rpc: (async (fn: string) => (fn === 'fn_trabajo_terminar' ? ok(95) : ok(null))) as never,
      perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/trabajos/95']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    const form = await screen.findByRole('form', { name: 'Terminar la desinstalación' })
    const caja = await within(form).findByRole('group', { name: 'Equipos retirados' })
    await userEvent.click(await within(caja).findByLabelText(/FIC-21/))
    const aviso = await within(form).findByTestId('des-se-quedan')
    expect(aviso).toHaveTextContent('FIC-22')
    expect(aviso).not.toHaveTextContent('FIC-21')
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(1))
    expect(llamadas(f)[0]).toMatchObject({ p_equipos: [21] })
  })

  // P1 del dictamen sobre bd0625d: no se termina una DES sin saber qué equipos del trabajo se quedan.
  function desConLectura(modo: 'lenta' | 'falla') {
    const t = tablas('DES')
    ;(t.trabajos[0] as Record<string, unknown>).planes = { centros: { id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } }
    const f = clienteFalso({ sesionInicial: true, tablas: t, rpc: (async (fn: string) => (fn === 'fn_trabajo_terminar' ? ok(95) : ok(null))) as never,
      perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    const original = f.cliente.from.bind(f.cliente) as (tabla: string) => { select: (c?: string) => unknown }
    ;(f.cliente as unknown as { from: unknown }).from = (tabla: string) => {
      const q = original(tabla)
      if (tabla !== 'trabajo_equipos') return q
      const select = q.select.bind(q)
      q.select = (c?: string) => {
        if (!c?.includes('trabajo_equipos_equipo_id_fkey')) return select(c)
        const encadenable: Record<string, unknown> = {}
        for (const m of ['eq', 'in', 'is', 'order', 'limit', 'neq', 'not', 'range']) encadenable[m] = () => encadenable
        encadenable.then = (ok: (v: unknown) => unknown) => (modo === 'lenta' ? new Promise(() => undefined)
          : Promise.resolve({ data: null, error: { code: 'XX000', message: 'fallo ficticio' }, status: 500 }).then(ok))
        return encadenable
      }
      return q
    }
    render(<MemoryRouter initialEntries={['/trabajos/95']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    return f
  }

  it('DES en una base sin la migración de la baja (sin baja_motivo): lee los equipos igual, sin «de baja con motivo»', async () => {
    const f = clienteFalso({ sinColumna: { tabla: 'trabajo_equipos', columna: 'baja_motivo' }, tablas: { trabajo_equipos: [
      { id: 1, trabajo_id: 95, equipo_id: 21, anulado: false, equipos: { id: 21, modelo: 'Modelo ficticio', numero_serie: 'FIC-21', activo: true } }] } })
    expect(await equiposDeBajaEnDes(f.cliente, 95)).toEqual({ deBaja: [], sinMotivo: [], activos: 1, activosDelTrabajo: [{ id: 21, texto: 'Modelo ficticio · nº FIC-21' }] })
  })

  it('P2 del dictamen sobre 9292904: con equipos de baja con motivo y otro de baja SIN motivo, no dice que todo está resuelto', async () => {
    const t = tablas('DES')
    ;(t.trabajos[0] as Record<string, unknown>).planes = { centros: { id: 3, nombre: 'Centro ficticio 03', clientes: { nombre: 'Cliente ficticio 9001' } } }
    ;(t as Record<string, unknown>).trabajo_equipos = [
      { id: 505, trabajo_id: 95, equipo_id: 24, anulado: false, situacion: 'EN_CLIENTE',
        equipos: { id: 24, modelo: 'Modelo ficticio', numero_serie: 'FIC-24', activo: false, baja_motivo: 'RECICLAJE' } },
      { id: 506, trabajo_id: 95, equipo_id: 25, anulado: false, situacion: 'EN_CLIENTE',
        equipos: { id: 25, modelo: 'Modelo ficticio', numero_serie: 'FIC-25', activo: false, baja_motivo: null } }]
    const f = clienteFalso({ sesionInicial: true, tablas: t, rpc: (async (fn: string) => (fn === 'fn_trabajo_terminar' ? ok(95) : ok(null))) as never,
      perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/trabajos/95']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    const form = await screen.findByRole('form', { name: 'Terminar la desinstalación' })
    expect(await within(form).findByTestId('des-sin-motivo')).toHaveTextContent('FIC-25')
    expect(within(form).queryByText(/puedes terminarla sin marcar ninguno/)).toBeNull()
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Marca los equipos retirados.')
    expect(llamadas(f)).toHaveLength(0)
  })

  it('DES con la lista del trabajo cargando: no se envía el cierre', async () => {
    const f = desConLectura('lenta')
    const form = await screen.findByRole('form', { name: 'Terminar la desinstalación' })
    const caja = await within(form).findByRole('group', { name: 'Equipos retirados' })
    expect(within(caja).getByText(/Cargando los equipos de la desinstalación/)).toBeInTheDocument()
    await userEvent.click(await within(caja).findByLabelText(/FIC-21/))
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    expect(await within(form).findByText(/Espera a que se carguen los equipos/)).toBeInTheDocument()
    expect(llamadas(f)).toHaveLength(0)
  })

  it('DES con la lista del trabajo sin poder leerse: «Reintentar» y no se envía el cierre', async () => {
    const f = desConLectura('falla')
    const form = await screen.findByRole('form', { name: 'Terminar la desinstalación' })
    expect(await within(form).findByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: 'Terminar' })).toBeDisabled()
    expect(llamadas(f)).toHaveLength(0)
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

// 23/12 (T-00014): «Quedan 1 equipos por entregar» sin decir cuál. La pantalla replica la regla de fn_trabajo_terminar y lo dice antes.
describe('Terminar: qué equipo falta y cómo resolverlo', () => {
  const fila = (p: Partial<FilaParaTerminar> & { situacion: string }): FilaParaTerminar => ({ equipo_id: 21, cantidad: 1, recibido_en: null, anulado: false,
    equipo: { id: 21, modelo: 'Modelo ficticio', numero_serie: 'FIC-21', activo: true, baja_motivo: null }, ...p })
  const baja = { id: 21, modelo: 'Modelo ficticio', numero_serie: 'FIC-21', activo: false, baja_motivo: 'RECICLAJE' }

  it('regla (la misma que la base)', () => {
    expect(equiposQueBloquean([fila({ situacion: 'EN_TALLER' })], 'DES', 'CENTRO')).toHaveLength(1)
    expect(equiposQueBloquean([fila({ situacion: 'RECOGIDO' })], 'INC', 'CENTRO')).toHaveLength(1)
    expect(equiposQueBloquean([fila({ situacion: 'EN_CLIENTE' })], 'DES', 'TALLER')).toHaveLength(0)
    expect(equiposQueBloquean([fila({ situacion: 'ENTREGADO' })], 'DES', 'TALLER')).toHaveLength(0)
    expect(equiposQueBloquean([fila({ situacion: 'TERMINADO' })], 'INC', 'CENTRO')).toHaveLength(0)          // nunca entró en el taller
    expect(equiposQueBloquean([fila({ situacion: 'TERMINADO', recibido_en: '2026-12-20T10:00:00Z' })], 'INC', 'CENTRO')).toHaveLength(1)
    expect(equiposQueBloquean([fila({ situacion: 'PARCIAL' })], 'INC', 'TALLER')).toHaveLength(1)
    expect(equiposQueBloquean([fila({ situacion: 'EN_TALLER', anulado: true })], 'DES', 'CENTRO')).toHaveLength(0)
    // Dado de baja con motivo: resuelto solo en una DES.
    expect(equiposQueBloquean([fila({ situacion: 'EN_TALLER', equipo: baja })], 'DES', 'CENTRO')).toHaveLength(0)
    expect(equiposQueBloquean([fila({ situacion: 'EN_TALLER', equipo: baja })], 'INC', 'CENTRO')).toHaveLength(1)
    expect(equiposQueBloquean([fila({ situacion: 'EN_TALLER', equipo: { ...baja, baja_motivo: null } })], 'DES', 'CENTRO')[0].bajaSinMotivo).toBe(true)
    expect(equiposQueBloquean([fila({ situacion: 'EN_TALLER', equipo_id: null, equipo: null, cantidad: 3 })], 'DES', 'CENTRO'))
      .toEqual([{ equipoId: null, cantidad: 3, situacion: 'EN_TALLER', texto: '3 equipos sin identificar', bajaSinMotivo: false }])
    expect(quedanPorEntregar('Quedan 1 equipos por entregar')).toBe(1)
    expect(quedanPorEntregar('Falta la nota de cierre')).toBeNull()
  })

  function conFilas(tipo: string, filas: Record<string, unknown>[], rpc: (fn: string) => Promise<unknown> = async (fn) => (fn === 'fn_trabajo_terminar' ? ok(95) : ok(null))) {
    const t = tablas(tipo)
    ;(t.trabajos[0] as Record<string, unknown>).planes = { centros: { id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } }
    ;(t as Record<string, unknown>).trabajo_equipos = filas
    ;(t as Record<string, unknown>).motivos_baja_equipo = [{ codigo: 'RECICLAJE', nombre: 'Reciclaje o achatarrado' }]
    const f = clienteFalso({ sesionInicial: true, tablas: t, rpc: rpc as never, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true } })
    render(<MemoryRouter initialEntries={['/trabajos/95']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    return f
  }
  const enTaller = (extra: Record<string, unknown> = {}) => ({ id: 601, trabajo_id: 95, equipo_id: 21, cantidad: 1, anulado: false, situacion: 'EN_TALLER', recibido_en: null,
    equipos: { id: 21, modelo: 'Modelo ficticio', numero_serie: 'FIC-21', activo: true, baja_motivo: null }, ...extra })

  it('DES con un equipo EN_TALLER sin dar de baja: aviso con su nombre, enlace a su ficha y a la entrega, y nota junto a la casilla', async () => {
    conFilas('DES', [enTaller()])
    const form = await screen.findByRole('form', { name: 'Terminar la desinstalación' })
    const aviso = await within(form).findByTestId('terminar-equipos-pendientes')
    expect(aviso).toHaveTextContent('El equipo Modelo ficticio · nº FIC-21 sigue en el taller: dalo de baja o entrégalo antes de terminar')
    expect(within(aviso).getByRole('link', { name: /Ficha del equipo/ })).toHaveAttribute('href', '/equipos/21')
    expect(within(aviso).getByRole('link', { name: 'Entregar' })).toHaveAttribute('href', '/trabajos/95/entrega')
    expect(within(form).getByTestId('des-retirado-explica')).toHaveTextContent('marcarlo no basta')
    expect(await within(form).findByLabelText(/FIC-21/)).toBeInTheDocument()
    expect(within(form).getByText(/FIC-21/, { selector: 'label' })).toHaveTextContent('hay que darlo de baja, marcarlo no basta')
    expect(within(form).getByRole('button', { name: 'Terminar' })).toBeEnabled()   // la base es quien manda
  })

  it('DES con ese equipo ya dado de baja con motivo: sin aviso', async () => {
    conFilas('DES', [enTaller({ equipos: { id: 21, modelo: 'Modelo ficticio', numero_serie: 'FIC-21', activo: false, baja_motivo: 'RECICLAJE' } })])
    const form = await screen.findByRole('form', { name: 'Terminar la desinstalación' })
    await within(form).findByTestId('des-ya-de-baja')
    expect(within(form).queryByTestId('terminar-equipos-pendientes')).toBeNull()
  })

  it('DES con el equipo EN_CLIENTE: sin aviso', async () => {
    const f = conFilas('DES', [enTaller({ situacion: 'EN_CLIENTE' })])
    const form = await screen.findByRole('form', { name: 'Terminar la desinstalación' })
    await waitFor(() => expect(f.from.mock.calls.filter(([t]) => t === 'trabajo_equipos').length).toBeGreaterThanOrEqual(2))
    await within(form).findByLabelText(/FIC-21/)
    expect(within(form).queryByTestId('terminar-equipos-pendientes')).toBeNull()
  })

  it('INC con un equipo en el taller: solo «entrégalo» (la baja no lo resuelve fuera de una desinstalación)', async () => {
    conFilas('INC', [enTaller()])
    const form = await screen.findByRole('form', { name: 'Terminar la incidencia' })
    const aviso = await within(form).findByTestId('terminar-equipos-pendientes')
    expect(aviso).toHaveTextContent('El equipo Modelo ficticio · nº FIC-21 sigue en el taller: entrégalo antes de terminar')
    expect(aviso).not.toHaveTextContent('dalo de baja')
  })

  it('error de la base «Quedan N equipos por entregar»: se traduce al aviso con la lista', async () => {
    const quedan = { data: null, error: { code: 'P0001', message: 'Quedan 1 equipos por entregar' }, status: 400 }
    // Al abrir no se ve nada pendiente (otra persona lo recoge después); la base lo rechaza y la pantalla vuelve a leer y lo dice.
    const filas: Record<string, unknown>[] = []
    const f = conFilas('INT', filas, async (fn) => (fn === 'fn_trabajo_terminar' ? quedan : ok(null)))
    const form = await screen.findByRole('form', { name: 'Terminar el trabajo interno' })
    await waitFor(() => expect(f.from.mock.calls.filter(([t]) => t === 'trabajo_equipos').length).toBeGreaterThanOrEqual(1))
    expect(within(form).queryByTestId('terminar-equipos-pendientes')).toBeNull()
    filas.push(enTaller())
    await userEvent.type(within(form).getByLabelText('Nota de cierre'), 'Hecho')
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    const aviso = await within(form).findByTestId('terminar-equipos-pendientes')
    expect(aviso).toHaveAttribute('role', 'alert')
    expect(aviso).toHaveTextContent('No se ha podido terminar: queda 1 equipo del trabajo sin entregar.')
    expect(await within(aviso).findByText(/El equipo Modelo ficticio · nº FIC-21 sigue en el taller: entrégalo antes de terminar/)).toBeInTheDocument()
    expect(within(form).queryByText('Quedan 1 equipos por entregar')).toBeNull()
  })

  it('error de la base sin poder ver qué equipo es: lo dice igual, en llano', async () => {
    const quedan = { data: null, error: { code: 'P0001', message: 'Quedan 2 equipos por entregar' }, status: 400 }
    conFilas('DES', [], async (fn) => (fn === 'fn_trabajo_terminar' ? quedan : ok(null)))
    const form = await screen.findByRole('form', { name: 'Terminar la desinstalación' })
    await userEvent.click(await within(form).findByLabelText(/FIC-21/))
    await userEvent.click(within(form).getByRole('button', { name: 'Terminar' }))
    const aviso = await within(form).findByTestId('terminar-equipos-pendientes')
    expect(aviso).toHaveTextContent('No se ha podido terminar: quedan 2 equipos del trabajo sin entregar.')
    expect(aviso).toHaveTextContent('dalos de baja desde su ficha')
  })
})
