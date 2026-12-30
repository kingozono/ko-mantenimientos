// Fin de salida (06/12/2026; texto y confirmación #279): la salida se cierra y los equipos recogidos llegan al taller
// (lo hace la base de datos). Si quedan recogidas o entregas sin registrar, se pide confirmación.
import { describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { T1, tablasSalida } from '../pruebas/salidaFicticia'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const parada = { id: 70, salida_id: 7, orden: 1, plan_id: '9001-03-01', trabajo_id: 11, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, planes: null }

const RECOGIDO = [{ trabajo_id: 11, situacion: 'RECOGIDO', anulado: false }]
// Solo con recogidas lleva el texto largo; con alguna entrega, «Fin de salida» (30/12).
const BOTON = /^Fin de salida/

function montar(estado: string, rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>,
  trabajo_equipos: Record<string, unknown>[] = RECOGIDO, paradas: Record<string, unknown>[] = [parada], servicios: Record<string, unknown>[] = []) {
  const tablas = { ...tablasSalida({ salidas: [{ id: 7, fecha: '2026-12-04', tecnico_id: T1, estado, notas: null }], paradas }), trabajo_equipos, servicios }
  const f = clienteFalso({ sesionInicial: true, tablas, rpc, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
  render(<MemoryRouter initialEntries={['/salidas/7']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return { tablas, f }
}

describe('Fin de salida · los equipos recogidos entran al taller', () => {
  it('solo una salida confirmada tiene el botón', async () => {
    montar('PREPARADA')
    await screen.findByRole('button', { name: 'Salida decidida' })
    expect(screen.queryByRole('button', { name: BOTON })).toBeNull()
  })

  it('cierra por la función de la base de datos y dice cuántos equipos llegan al taller', async () => {
    const t: { tablas?: ReturnType<typeof tablasSalida> } = {}
    const { tablas, f } = montar('CONFIRMADA', async (fn, args) => {
      if (fn === 'fn_salida_cerrar') { t.tablas!.salidas[0].estado = 'CERRADA'; return { data: 2, error: null, status: 200 } }
      return { data: null, error: { message: `inesperada ${fn} ${JSON.stringify(args)}` }, status: 500 }
    })
    t.tablas = tablas
    await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
    expect(await screen.findByRole('status')).toHaveTextContent('Fin de salida. Han llegado 2 equipos al taller.')
    expect(f.rpc).toHaveBeenCalledWith('fn_salida_cerrar', expect.objectContaining({ p_salida_id: 7, p_clave: expect.any(String) }))
    expect(screen.queryByRole('button', { name: BOTON })).toBeNull()
  })

  it('si la base de datos lo rechaza, lo dice y no cambia nada', async () => {
    montar('CONFIRMADA', async () => ({ data: null, error: { message: 'Perfil sin permiso para cerrar una salida' }, status: 400 }))
    await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se ha podido terminar la salida')
    expect(screen.getByRole('button', { name: BOTON })).toBeInTheDocument()
  })

  it('con una recogida sin registrar pide confirmación; «Volver» no cierra', async () => {
    const { f } = montar('CONFIRMADA', undefined, [{ trabajo_id: 11, situacion: 'EN_CLIENTE', anulado: false }])
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: BOTON }))
    const dialogo = await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
    expect(dialogo).toHaveTextContent('Queda 1 parada sin registrar')
    expect(dialogo).toHaveTextContent('9001-03-01')
    expect(dialogo).toHaveTextContent('recogida sin registrar')
    await u.click(screen.getByRole('button', { name: 'Volver' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(f.rpc).not.toHaveBeenCalledWith('fn_salida_cerrar', expect.anything())
  })

  it('«Terminar igualmente» cierra con paradas sin registrar', async () => {
    const { f } = montar('CONFIRMADA', async () => ({ data: 0, error: null, status: 200 }), [])
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: BOTON }))
    await u.click(await screen.findByRole('button', { name: 'Terminar igualmente' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Fin de salida. No había equipos recogidos')
    expect(f.rpc).toHaveBeenCalledWith('fn_salida_cerrar', expect.objectContaining({ p_salida_id: 7 }))
  })

  it('30/12: una recogida que no se pudo hacer se pospone desde el aviso; después se termina la salida', async () => {
    const entrega = { ...parada, id: 71, orden: 2, plan_id: '9001-02-01', trabajo_id: 12, accion: 'ENTREGA' }
    const t: { tablas?: ReturnType<typeof tablasSalida> } = {}
    const { tablas, f } = montar('CONFIRMADA', async (fn, args) => {
      if (fn === 'fn_parada_posponer') {
        Object.assign(t.tablas!.paradas.find((x) => x.id === args.p_parada_id)!, { confirmacion: 'APLAZADA' }); return { data: args.p_parada_id, error: null, status: 200 }
      }
      return { data: 0, error: null, status: 200 }
    }, [{ trabajo_id: 11, situacion: 'EN_CLIENTE', anulado: false }, { trabajo_id: 12, situacion: 'ENTREGADO', anulado: false }], [{ ...parada }, entrega])
    t.tablas = tablas
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Fin de salida' }))
    const dialogo = await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
    expect(dialogo).toHaveTextContent('Terminar la salida no entrega ni recoge nada')
    expect(screen.getByRole('button', { name: 'Terminar igualmente' })).toHaveClass('secundario')
    await u.click(screen.getByRole('button', { name: 'Posponer 9001-03-01' }))
    await u.click(screen.getByLabelText('Centro cerrado'))
    await u.click(screen.getByRole('button', { name: 'Posponer' }))
    await screen.findByText('No queda ninguna parada sin registrar ni sin posponer.')
    expect(f.rpc).toHaveBeenCalledWith('fn_parada_posponer', expect.objectContaining({ p_parada_id: 70, p_motivo: 'CENTRO_CERRADO' }))
    expect(f.rpc).not.toHaveBeenCalledWith('fn_salida_cerrar', expect.anything())
    await u.click(screen.getByRole('button', { name: 'Terminar la salida' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Fin de salida. No había equipos recogidos')
  })

  it('30/12: una recogida a medias no se puede posponer (lo recogido no entraría en el taller)', async () => {
    montar('CONFIRMADA', undefined, [{ trabajo_id: 11, situacion: 'EN_CLIENTE', anulado: false }, { trabajo_id: 11, situacion: 'RECOGIDO', anulado: false }])
    await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
    expect(await screen.findByText(/Ya hay equipos recogidos: esos entran en el taller al terminar/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Posponer/ })).toBeNull()
  })

  it('30/12: una salida de un día que no ha llegado avisa aunque no quede nada pendiente', async () => {
    const { tablas, f } = montar('CONFIRMADA')
    tablas.salidas[0].fecha = '2099-01-15'
    await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
    expect(await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })).toHaveTextContent('Esta salida es del 15/01/2099 y aún no ha llegado ese día')
    expect(f.rpc).not.toHaveBeenCalledWith('fn_salida_cerrar', expect.anything())
  })

  it('un mantenimiento en el centro sin resultado también se avisa; con resultado no', async () => {
    const centro = { ...parada, id: 71, orden: 2, plan_id: '9001-02-01', trabajo_id: 12, accion: 'MANTENIMIENTO_CENTRO' }
    montar('CONFIRMADA', undefined, RECOGIDO, [parada, centro])
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: BOTON }))
    const dialogo = await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
    expect(dialogo).toHaveTextContent('9001-02-01')
    expect(dialogo).toHaveTextContent('resultado sin registrar')
    expect(dialogo).not.toHaveTextContent('9001-03-01')
    cleanup()
    const { f } = montar('CONFIRMADA', async () => ({ data: 1, error: null, status: 200 }), RECOGIDO, [parada, centro],
      [{ trabajo_id: 12, anulado: false }])
    await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
    expect(await screen.findByRole('status')).toHaveTextContent('Fin de salida. Ha llegado 1 equipo al taller.')
    expect(f.rpc).toHaveBeenCalledWith('fn_salida_cerrar', expect.objectContaining({ p_salida_id: 7 }))
  })

  it('mientras se confirma no se puede editar; con cambios sin guardar no se puede terminar', async () => {
    const { f } = montar('CONFIRMADA', undefined, [])
    const u = userEvent.setup()
    // Con un cambio sin guardar, el botón está desactivado y no se llama al cierre.
    await u.click(await screen.findByRole('button', { name: 'Hoy' }))
    expect(screen.getByRole('button', { name: BOTON })).toBeDisabled()
    await u.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(screen.getByRole('button', { name: BOTON })).toBeEnabled())
    // Con el aviso abierto, la salida no se puede cambiar.
    await u.click(screen.getByRole('button', { name: BOTON }))
    await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
    expect(screen.getByLabelText('Fecha')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Hoy' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
    expect(f.rpc).not.toHaveBeenCalledWith('fn_salida_cerrar', expect.anything())
  })

  describe('#395 · paradas sin trabajo enlazado', () => {
    const sinEnlace = { ...parada, trabajo_id: null }
    const ev = (tipo: string, trabajo: number, fecha: string, extra: Record<string, unknown> = {}) => tipo === 'trabajo_recoger'
      ? { tipo, tabla: 'trabajos', registro_id: String(trabajo), datos: { fecha, ...extra }, ocurrido_en: `${fecha}T10:00:00Z` }
      : { tipo, tabla: 'trabajo_equipos', registro_id: '1', datos: { trabajo_id: trabajo, fecha, ...extra }, ocurrido_en: `${fecha}T10:00:00Z` }
    // Unidades de cada trabajo: (trabajo, situación, cantidad).
    const uds = (...xs: [number, string, number][]) => xs.map(([trabajo_id, situacion, cantidad]) => ({ trabajo_id, situacion, cantidad, anulado: false }))
    function montarSin(paradas: Record<string, unknown>[], eventos: Record<string, unknown>[], extra: Record<string, unknown> = {}) {
      const tablas = { ...tablasSalida({ salidas: [{ id: 7, fecha: '2026-12-04', tecnico_id: T1, estado: 'CONFIRMADA', notas: null }], paradas }),
        trabajo_equipos: uds([11, 'RECOGIDO', 3]), servicios: [], eventos, ...extra }
      const f = clienteFalso({ sesionInicial: true, tablas,
        rpc: async (fn) => fn === 'fn_salida_cerrar' ? { data: 3, error: null, status: 200 } : { data: null, error: { message: fn }, status: 500 },
        perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
      render(<MemoryRouter initialEntries={['/salidas/7']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
      return { tablas, f }
    }

    it('positivo completo: recogida anotada ese día con todas sus unidades recogidas: no hay aviso y la salida se termina', async () => {
      const { f } = montarSin([sinEnlace], [ev('trabajo_recoger', 11, '2026-12-04')])
      await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
      expect(await screen.findByRole('status')).toHaveTextContent('Han llegado 3 equipos al taller')
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(f.rpc).toHaveBeenCalledWith('fn_salida_cerrar', expect.objectContaining({ p_salida_id: 7 }))
    })

    it('entrega cerrada atribuible (trabajo ya cerrado) y una recogida pendiente auténtica: solo se avisa la pendiente', async () => {
      const entrega = { ...parada, id: 71, orden: 2, plan_id: '9001-01-01', trabajo_id: null, accion: 'ENTREGA' }
      const pendiente = { ...parada, id: 72, orden: 3, plan_id: '9001-02-01', trabajo_id: null, accion: 'RECOGIDA' }
      montarSin([entrega, pendiente], [ev('trabajo_entregar', 12, '2026-12-04')], {
        trabajos: [{ id: 11, plan_id: '9001-03-01', estado: 'ABIERTO' }, { id: 12, plan_id: '9001-01-01', estado: 'CERRADO' }],
        trabajo_equipos: uds([12, 'ENTREGADO', 2]) })
      await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
      const dialogo = await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
      expect(dialogo).toHaveTextContent('Queda 1 parada sin registrar')
      expect(dialogo).toHaveTextContent('9001-02-01')
      expect(dialogo).toHaveTextContent('sin trabajo enlazado: no consta nada registrado de esta visita')
      expect(dialogo).not.toHaveTextContent('9001-01-01')
    })

    it('registro de otro día (posterior) no cuenta; «Volver» no llama a nada ni cambia nada', async () => {
      const { tablas, f } = montarSin([sinEnlace], [ev('trabajo_recoger', 11, '2026-12-05')])
      const u = userEvent.setup()
      await u.click(await screen.findByRole('button', { name: BOTON }))
      const dialogo = await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
      expect(dialogo).toHaveTextContent('9001-03-01')
      await u.click(screen.getByRole('button', { name: 'Volver' }))
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(f.rpc).not.toHaveBeenCalled()
      expect(tablas.salidas[0].estado).toBe('CONFIRMADA')
      for (const r of f.from.mock.results) {
        const q = r.value as Record<string, { mock?: { calls: unknown[] } }>
        for (const m of ['insert', 'update', 'upsert', 'delete']) expect(q[m]?.mock?.calls.length ?? 0).toBe(0)
      }
    })

    it('otra salida el mismo día con el mismo plan: no se atribuye y se avisa', async () => {
      const otra = { ...parada, id: 80, salida_id: 8, trabajo_id: null }
      montarSin([sinEnlace, otra], [ev('trabajo_recoger', 11, '2026-12-04')], {
        salidas: [{ id: 7, fecha: '2026-12-04', tecnico_id: T1, estado: 'CONFIRMADA', notas: null },
                  { id: 8, fecha: '2026-12-04', tecnico_id: T1, estado: 'PREPARADA', notas: null }] })
      await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
      expect(await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })).toHaveTextContent('9001-03-01')
    })

    it('si los registros no se pueden leer, no se marca nada como registrado (confirmación sin lista)', async () => {
      const tablas = { ...tablasSalida({ salidas: [{ id: 7, fecha: '2026-12-04', tecnico_id: T1, estado: 'CONFIRMADA', notas: null }], paradas: [sinEnlace] }),
        trabajo_equipos: [], servicios: [] }
      const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
      const from = f.cliente.from.bind(f.cliente)
      ;(f.cliente as unknown as { from: (t: string) => unknown }).from = (t: string) => t === 'eventos'
        ? { select: () => { const q = { eq: () => q, in: () => Promise.resolve({ data: null, error: { message: 'sin permiso' } }) }; return q } }
        : from(t)
      render(<MemoryRouter initialEntries={['/salidas/7']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
      await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
      const dialogo = await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
      expect(dialogo).not.toHaveTextContent('Queda 0')
      expect(f.rpc).not.toHaveBeenCalled()
    })

    it('P1 de R13: recogida parcial (1 de 3 recogida, 2 en el cliente): la visita se atribuye pero se sigue avisando', async () => {
      montarSin([sinEnlace], [ev('trabajo_recoger', 11, '2026-12-04')], { trabajo_equipos: uds([11, 'RECOGIDO', 1], [11, 'EN_CLIENTE', 2]) })
      await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
      const dialogo = await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
      expect(dialogo).toHaveTextContent('9001-03-01')
      expect(dialogo).toHaveTextContent('recogida sin registrar')
    })

    it('P1 de R13: entrega parcial (1 entregada, 1 terminada sin entregar): se sigue avisando', async () => {
      const entrega = { ...parada, id: 71, plan_id: '9001-01-01', trabajo_id: null, accion: 'ENTREGA' }
      montarSin([entrega], [ev('trabajo_entregar', 12, '2026-12-04')], { trabajo_equipos: uds([12, 'ENTREGADO', 1], [12, 'TERMINADO', 1]) })
      await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
      const dialogo = await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
      expect(dialogo).toHaveTextContent('9001-01-01')
      expect(dialogo).toHaveTextContent('entrega sin registrar')
    })

    it('positivo completo: entrega con todas sus unidades entregadas: no hay aviso', async () => {
      const entrega = { ...parada, id: 71, plan_id: '9001-01-01', trabajo_id: null, accion: 'ENTREGA' }
      const { f } = montarSin([entrega], [ev('trabajo_entregar', 12, '2026-12-04')], { trabajo_equipos: uds([12, 'ENTREGADO', 2]) })
      await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
      expect(await screen.findByRole('status')).toHaveTextContent('Han llegado 3 equipos al taller')
      expect(f.rpc).toHaveBeenCalledWith('fn_salida_cerrar', expect.objectContaining({ p_salida_id: 7 }))
    })

    it('QA-01: registro con la visita de OTRA salida del mismo día: no acredita esta y se avisa', async () => {
      const otra = { ...parada, id: 80, salida_id: 8, trabajo_id: null }
      montarSin([sinEnlace, otra], [ev('trabajo_recoger', 11, '2026-12-04', { parada_id: 80 })], {
        salidas: [{ id: 7, fecha: '2026-12-04', tecnico_id: T1, estado: 'CONFIRMADA', notas: null },
                  { id: 8, fecha: '2026-12-04', tecnico_id: T1, estado: 'CONFIRMADA', notas: null }] })
      await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
      const dialogo = await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
      expect(dialogo).toHaveTextContent('9001-03-01')
      expect(dialogo).toHaveTextContent('sin trabajo enlazado')
    })

    it('QA-01: registro de ESTA visita pero de otro día (discrepan visita y fecha): ambiguo, se avisa', async () => {
      montarSin([sinEnlace], [ev('trabajo_recoger', 11, '2026-12-05', { parada_id: 70 })])
      await userEvent.setup().click(await screen.findByRole('button', { name: BOTON }))
      expect(await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })).toHaveTextContent('9001-03-01')
    })

    it('QA-01: lectura incompleta (no se leen las unidades del trabajo atribuido): no se oculta nada y no se llama a nada', async () => {
      const tablas = { ...tablasSalida({ salidas: [{ id: 7, fecha: '2026-12-04', tecnico_id: T1, estado: 'CONFIRMADA', notas: null }], paradas: [sinEnlace] }),
        servicios: [], eventos: [ev('trabajo_recoger', 11, '2026-12-04')] }
      const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
      const from = f.cliente.from.bind(f.cliente)
      ;(f.cliente as unknown as { from: (t: string) => unknown }).from = (t: string) => t === 'trabajo_equipos'
        ? { select: () => ({ in: () => Promise.resolve({ data: null, error: { message: 'sin permiso' } }) }) }
        : from(t)
      render(<MemoryRouter initialEntries={['/salidas/7']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
      const u = userEvent.setup()
      await u.click(await screen.findByRole('button', { name: BOTON }))
      const dialogo = await screen.findByRole('alertdialog', { name: 'Confirmar fin de salida' })
      expect(dialogo).not.toHaveTextContent('Han llegado')
      await u.click(screen.getByRole('button', { name: 'Volver' }))
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(f.rpc).not.toHaveBeenCalled()
    })
  })
})
