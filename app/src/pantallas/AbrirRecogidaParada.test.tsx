// Mejora 1 (21/12): «Abrir trabajo de recogida» en una parada de Preparar salida / Editar salida sin trabajo abierto.
// Datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { T1, tablasSalida } from '../pruebas/salidaFicticia'
import { accionRecogida, claveRecogidaParada, datosRecogida, puedeAbrirRecogida } from '../lib/recogidaParada'
import { AYUDA } from './EditarSalida'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const YO = '00000000-0000-4000-8000-000000000001'
type Tablas = Record<string, Record<string, unknown>[]>
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>

const paradaG = (id: number, salida_id: number, orden: number, plan_id: string, extra: Record<string, unknown> = {}) =>
  ({ id, salida_id, orden, plan_id, trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null, cancelada_en: null, planes: null, ...extra })

function tablas(paradas: Record<string, unknown>[], estado = 'PREPARADA'): Tablas {
  const t = tablasSalida({ salidas: [{ id: 7, fecha: '2026-12-22', tecnico_id: T1, estado, notas: null }], paradas }) as unknown as Tablas
  // 9001-02-01: sin trabajo abierto; dos equipos en el plan y uno más en el centro; prevé 3.
  t.planes = [
    { id: '9001-01-01', donde_se_hace: 'TALLER', centro_id: 1, cantidad_prevista: 1 },
    { id: '9001-02-01', donde_se_hace: 'TALLER', centro_id: 2, cantidad_prevista: 3 },
    { id: '9001-03-01', donde_se_hace: 'TALLER', centro_id: 3, cantidad_prevista: 2 },
  ]
  t.plan_equipos = [{ plan_id: '9001-02-01', equipo_id: 902, baja_en: null }, { plan_id: '9001-02-01', equipo_id: 901, baja_en: null }]
  t.equipos = [
    { id: 901, centro_id: 2, modelo: 'Modelo ficticio A', numero_serie: 'F-901', activo: true },
    { id: 902, centro_id: 2, modelo: 'Modelo ficticio B', numero_serie: 'F-902', activo: true },
    { id: 903, centro_id: 2, modelo: 'Modelo ficticio C', numero_serie: 'F-903', activo: true },
  ]
  t.eventos = []
  return t
}

function montar(t: Tablas, rpc: Rpc, rol = 'oficina') {
  const f = clienteFalso({ sesionInicial: true, tablas: t, rpc, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={['/salidas/7']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const listaParadas = () => screen.getAllByRole('listitem').filter((li) => li.getAttribute('aria-label')?.startsWith('Parada '))

/** fn_trabajo_abrir como la base: con la misma clave devuelve el mismo trabajo; si no, abre uno (id 801, 802…). */
function rpcBase(t: Tablas, llamadas: Record<string, unknown>[]): Rpc {
  const porClave = new Map<string, number>()
  return async (fn, args) => {
    if (fn !== 'fn_trabajo_abrir') return { data: null, error: null, status: 200 }
    llamadas.push(args)
    const k = String(args.p_clave)
    if (!porClave.has(k)) {
      const id = 801 + porClave.size
      porClave.set(k, id)
      t.trabajos.push({ id, plan_id: args.p_plan_id, estado: 'ABIERTO', tipo: 'MANTENIMIENTO' })
    }
    return { data: porClave.get(k), error: null, status: 200 }
  }
}

describe('lib · abrir trabajo de recogida', () => {
  it('la clave es estable por parada y distinta entre paradas, con forma de uuid', async () => {
    const a = await claveRecogidaParada(71)
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(await claveRecogidaParada(71)).toBe(a)
    expect(await claveRecogidaParada(72)).not.toBe(a)
    // Otra persona, otro trabajo previo o una apertura tras uno cerrado: otra clave (fn_evento_existente solo deja reutilizar al autor).
    const b = await claveRecogidaParada(71, YO)
    expect(await claveRecogidaParada(71, YO)).toBe(b)
    expect(new Set([a, b, await claveRecogidaParada(71, 'otra'), await claveRecogidaParada(71, YO, 801), await claveRecogidaParada(71, YO, null, [801])]).size).toBe(5)
  })

  it('como Trabajos › Nuevo: MTO del plan, equipos del plan marcados y nunca menos esperados que marcados', () => {
    expect(datosRecogida('9001-02-01', 3, [902, 901], 7)).toMatchObject({ codigo: 'MTO', plan_id: '9001-02-01', cantidad: 3, equipos: [901, 902] })
    expect(datosRecogida('9001-02-01', 1, [902, 901], 7).cantidad).toBe(2)
    expect(datosRecogida('9001-02-01', null, [], null)).toMatchObject({ cantidad: 1, equipos: [] })
  })

  it('solo se ofrece en recogidas guardadas, no aplazadas, cuyo plan no tiene ningún trabajo abierto', () => {
    const tr = [{ id: 11, plan_id: '9001-03-01', estado: 'ABIERTO' }, { id: 5, plan_id: '9001-02-01', estado: 'CERRADO' }]
    const p = { id: 71, plan_id: '9001-02-01', trabajo_id: null, accion: 'RECOGIDA' as const, confirmacion: 'PENDIENTE' }
    expect(puedeAbrirRecogida(p, tr)).toBe(true)
    expect(puedeAbrirRecogida({ ...p, trabajo_id: 5 }, tr)).toBe(true)                // enlazada a uno cerrado
    expect(puedeAbrirRecogida({ ...p, id: undefined }, tr)).toBe(false)               // sin guardar
    expect(puedeAbrirRecogida({ ...p, accion: 'ENTREGA' }, tr)).toBe(false)
    expect(puedeAbrirRecogida({ ...p, confirmacion: 'APLAZADA' }, tr)).toBe(false)
    expect(puedeAbrirRecogida({ ...p, cancelada_en: '2026-12-22T08:00:00Z' }, tr)).toBe(false)
    expect(puedeAbrirRecogida({ ...p, plan_id: '9001-03-01' }, tr)).toBe(false)     // el plan ya tiene uno abierto
    expect(puedeAbrirRecogida(p, null)).toBe(false)                                     // sin datos
  })
})

describe('Editar salida · «Abrir trabajo de recogida» (mejora 1, 21/12)', () => {
  it('abre el mantenimiento del plan con sus equipos, lo enlaza a la parada sin salir y quita el aviso', async () => {
    const t = tablas([paradaG(70, 7, 1, '9001-03-01', { trabajo_id: 11, accion: 'ENTREGA' }), paradaG(71, 7, 2, '9001-02-01')])
    const llamadas: Record<string, unknown>[] = []
    montar(t, rpcBase(t, llamadas))
    await waitFor(() => expect(listaParadas()).toHaveLength(2))
    expect(within(listaParadas()[0]).queryByRole('button', { name: 'Abrir trabajo de recogida' })).toBeNull()
    const boton = await within(listaParadas()[1]).findByRole('button', { name: 'Abrir trabajo de recogida' })
    expect(boton).toHaveAttribute('title', AYUDA.abrirRecogida)
    await userEvent.click(boton)
    await waitFor(() => expect(t.paradas.find((p) => p.id === 71)!.trabajo_id).toBe(801))
    expect(llamadas).toHaveLength(1)
    expect(llamadas[0]).toMatchObject({
      p_clave: await claveRecogidaParada(71, YO), p_plan_id: '9001-02-01', p_tipo: 'MANTENIMIENTO', p_nivel_detalle: 'MIXTO',
      p_cantidad: 3, p_equipos: [901, 902], p_autor: YO, p_origen: 'OFICINA', p_centro_id: null,
    })
    expect(await screen.findByText(/Trabajo 801 abierto y enlazado a la parada/)).toBeInTheDocument()
    await waitFor(() => expect(within(listaParadas()[1]).queryByText(/Sin trabajo abierto/)).toBeNull())
    expect(within(listaParadas()[1]).getByText('· trabajo 801')).toBeInTheDocument()
    expect(within(listaParadas()[1]).queryByRole('button', { name: 'Abrir trabajo de recogida' })).toBeNull()
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()  // sigue en la misma pantalla
    // El enlace ya está en la base: guardar no lo pisa.
    expect(t.salidas[0].estado).toBe('PREPARADA')
  })

  it('doble clic: un solo envío y un solo trabajo', async () => {
    const t = tablas([paradaG(71, 7, 1, '9001-02-01')])
    const llamadas: Record<string, unknown>[] = []
    montar(t, rpcBase(t, llamadas))
    const boton = await within((await waitFor(() => listaParadas()))[0]).findByRole('button', { name: 'Abrir trabajo de recogida' })
    await userEvent.dblClick(boton)
    await waitFor(() => expect(t.paradas[0].trabajo_id).toBe(801))
    expect(llamadas).toHaveLength(1)
    expect(t.trabajos.filter((x) => x.plan_id === '9001-02-01')).toHaveLength(1)
  })

  it('reintento tras respuesta perdida: la misma clave devuelve el mismo trabajo (no abre dos)', async () => {
    const t = tablas([paradaG(71, 7, 1, '9001-02-01')])
    const llamadas: Record<string, unknown>[] = []
    const base = rpcBase(t, llamadas)
    let primera = true
    montar(t, async (fn, args) => {
      const r = await base(fn, args)
      if (fn === 'fn_trabajo_abrir' && primera) { primera = false; return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } }
      return r
    })
    const boton = await within((await waitFor(() => listaParadas()))[0]).findByRole('button', { name: 'Abrir trabajo de recogida' })
    await userEvent.click(boton)
    expect(await screen.findByText(/No se ha podido abrir el trabajo/)).toBeInTheDocument()
    expect(t.paradas[0].trabajo_id).toBeNull()
    // La base sí lo abrió: ahora el plan tiene trabajo abierto y la ruta del móvil lo resuelve por el plan.
    await userEvent.click(within(listaParadas()[0]).getByRole('button', { name: 'Abrir trabajo de recogida' }))
    await waitFor(() => expect(t.paradas[0].trabajo_id).toBe(801))
    expect(new Set(llamadas.map((a) => a.p_clave)).size).toBe(1)
    expect(t.trabajos.filter((x) => x.plan_id === '9001-02-01')).toHaveLength(1)
  })

  it('si otra persona abrió entretanto el mantenimiento del plan, no se abre otro: se enlaza ese', async () => {
    const t = tablas([paradaG(71, 7, 1, '9001-02-01')])
    montar(t, async (fn) => {
      if (fn !== 'fn_trabajo_abrir') return { data: null, error: null, status: 200 }
      t.trabajos.push({ id: 650, plan_id: '9001-02-01', estado: 'ABIERTO', tipo: 'MANTENIMIENTO' })
      return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "trabajos_uno_abierto_idx"' }, status: 409 }
    })
    await userEvent.click(await within((await waitFor(() => listaParadas()))[0]).findByRole('button', { name: 'Abrir trabajo de recogida' }))
    await waitFor(() => expect(t.paradas[0].trabajo_id).toBe(650))
    expect(await screen.findByText(/El plan ya tenía abierto el trabajo 650 y enlazado a la parada/)).toBeInTheDocument()
  })

  it('en una salida en curso también se ofrece (el técnico ya está en la calle)', async () => {
    const t = tablas([paradaG(71, 7, 1, '9001-02-01')], 'EN_CURSO')
    montar(t, rpcBase(t, []))
    expect(await within((await waitFor(() => listaParadas()))[0]).findByRole('button', { name: 'Abrir trabajo de recogida' })).toBeInTheDocument()
  })
})

describe('P1 de Codex (#599): parada enlazada a un trabajo cerrado', () => {
  it('accionRecogida: con uno abierto en el plan ofrece enlazarlo; sin ninguno, abrir; con varios, nada', () => {
    const p = { id: 71, plan_id: '9001-02-01', trabajo_id: 5, accion: 'RECOGIDA' as const, confirmacion: 'PENDIENTE' }
    const cerrado = { id: 5, plan_id: '9001-02-01', estado: 'CERRADO' }
    expect(accionRecogida(p, [cerrado])).toBe('abrir')
    expect(accionRecogida(p, [cerrado, { id: 801, plan_id: '9001-02-01', estado: 'ABIERTO' }])).toEqual({ enlazar: 801 })
    expect(accionRecogida(p, [cerrado, { id: 801, plan_id: '9001-02-01', estado: 'ABIERTO' }, { id: 802, plan_id: '9001-02-01', estado: 'ABIERTO' }])).toBeNull()
    expect(accionRecogida({ ...p, trabajo_id: null }, [{ id: 801, plan_id: '9001-02-01', estado: 'ABIERTO' }])).toBeNull()  // el móvil lo resuelve por el plan
  })

  it('si el enlace falla con un trabajo cerrado puesto, no dice que el técnico puede registrar y deja «Enlazar trabajo N» para reintentar', async () => {
    const t = tablas([paradaG(71, 7, 1, '9001-02-01', { trabajo_id: 5 })])
    t.trabajos.push({ id: 5, plan_id: '9001-02-01', estado: 'CERRADO' })
    // La primera vez, otra persona cambia el enlace entretanto (el UPDATE condicionado no toca nada); luego se restaura.
    const base = rpcBase(t, [])
    montar(t, async (fn, args) => {
      const r = await base(fn, args)
      if (fn === 'fn_trabajo_abrir') t.paradas[0].trabajo_id = 6
      return r
    })
    await userEvent.click(await within((await waitFor(() => listaParadas()))[0]).findByRole('button', { name: 'Abrir trabajo de recogida' }))
    expect(await screen.findByText(/no se ha podido enlazar a la parada: el técnico aún no puede registrar/)).toBeInTheDocument()
    expect(screen.queryByText(/el móvil lo encuentra igualmente/)).toBeNull()
    t.paradas[0].trabajo_id = 5
    const enlazar = await within(listaParadas()[0]).findByRole('button', { name: 'Enlazar trabajo 801' })
    expect(enlazar).toHaveAttribute('title', AYUDA.enlazarRecogida)
    await userEvent.click(enlazar)
    await waitFor(() => expect(t.paradas[0].trabajo_id).toBe(801))
    expect(await screen.findByText('Trabajo 801 enlazado a la parada. El técnico ya puede registrar la recogida.')).toBeInTheDocument()
  })
})

describe('P1 de Codex sobre 527ad07 (#599)', () => {
  it('mientras se abre el trabajo no se puede guardar ni decidir; al guardar después, el enlace se conserva', async () => {
    const t = tablas([paradaG(71, 7, 1, '9001-02-01')])
    const base = rpcBase(t, [])
    let soltar!: () => void
    const espera = new Promise<void>((r) => { soltar = r })
    montar(t, async (fn, args) => { if (fn === 'fn_trabajo_abrir') await espera; return base(fn, args) })
    const u = userEvent.setup()
    await waitFor(() => expect(listaParadas()).toHaveLength(1))
    await u.type(within(listaParadas()[0]).getByLabelText('Notas de la parada'), 'Nota ficticia')
    expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeEnabled()
    await u.click(await within(listaParadas()[0]).findByRole('button', { name: 'Abrir trabajo de recogida' }))
    // Ocupada: la pantalla deja de ser editable (sin «Guardar borrador» ni «Salida decidida») hasta que termina.
    expect(screen.queryByRole('button', { name: 'Guardar borrador' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Salida decidida' })).toBeNull()
    expect(within(listaParadas()[0]).getByLabelText('Notas de la parada')).toBeDisabled()
    soltar()
    await waitFor(() => expect(t.paradas[0].trabajo_id).toBe(801))
    expect(await screen.findByRole('button', { name: 'Guardar borrador' })).toBeEnabled()
    await u.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(t.paradas[0].notas).toBe('Nota ficticia'))
    expect(t.paradas[0].trabajo_id).toBe(801)
  })

  it.each(['CERRADA', 'ANULADA'])('en una salida %s no se ofrece abrir ni enlazar', async (estado) => {
    const t = tablas([paradaG(71, 7, 1, '9001-02-01', { trabajo_id: 5 }), paradaG(72, 7, 2, '9001-01-01', { trabajo_id: 6 })], estado)
    t.trabajos.push({ id: 5, plan_id: '9001-02-01', estado: 'CERRADO' }, { id: 6, plan_id: '9001-01-01', estado: 'CERRADO' })
    montar(t, rpcBase(t, []))
    await waitFor(() => expect(listaParadas()).toHaveLength(2))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('button', { name: /Abrir trabajo de recogida|Enlazar trabajo/ })).toBeNull()
  })
})

describe('P1 de Codex sobre 9260e68 (#599): visita cancelada', () => {
  it('con la cancelación cargada, una recogida cancelada no ofrece abrir', async () => {
    const t = tablas([paradaG(71, 7, 1, '9001-02-01', { cancelada_en: '2026-12-22T08:00:00Z' }), paradaG(72, 7, 2, '9001-01-01', { trabajo_id: 6 })], 'CONFIRMADA')
    t.trabajos.push({ id: 6, plan_id: '9001-01-01', estado: 'CERRADO' })
    t.trabajos = t.trabajos.filter((x) => x.id !== 12)
    montar(t, rpcBase(t, []))
    await waitFor(() => expect(listaParadas()).toHaveLength(2))
    expect(await within(listaParadas()[1]).findByRole('button', { name: 'Abrir trabajo de recogida' })).toBeInTheDocument()
    expect(within(listaParadas()[0]).queryByRole('button', { name: /Abrir trabajo de recogida|Enlazar/ })).toBeNull()
  })

  it('si la visita se cancela después de cargar la pantalla, no se abre ningún trabajo', async () => {
    const t = tablas([paradaG(71, 7, 1, '9001-02-01')], 'EN_CURSO')
    const llamadas: Record<string, unknown>[] = []
    montar(t, rpcBase(t, llamadas))
    const boton = await within((await waitFor(() => listaParadas()))[0]).findByRole('button', { name: 'Abrir trabajo de recogida' })
    t.paradas[0].cancelada_en = '2026-12-22T09:00:00Z'
    await userEvent.click(boton)
    expect(await screen.findByText('La visita está cancelada: no se abre ningún trabajo.')).toBeInTheDocument()
    expect(llamadas).toHaveLength(0)
    expect(t.trabajos.filter((x) => x.plan_id === '9001-02-01')).toHaveLength(0)
  })
})

describe('base sin la columna cancelada_en (anterior a 070000)', () => {
  it('la salida se carga igual y se puede abrir el trabajo', async () => {
    const t = tablas([paradaG(71, 7, 1, '9001-02-01')])
    const f = clienteFalso({ sesionInicial: true, tablas: t, rpc: rpcBase(t, []), sinColumna: { tabla: 'paradas', columna: 'cancelada_en' },
      perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/salidas/7']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    await userEvent.click(await within((await waitFor(() => listaParadas()))[0]).findByRole('button', { name: 'Abrir trabajo de recogida' }))
    await waitFor(() => expect(t.paradas[0].trabajo_id).toBe(801))
  })
})

describe('P1 de Codex sobre e3049ad (#599): la clave ya devolvió un trabajo que se cerró', () => {
  it('si el trabajo recuperado por la clave ya no está abierto, abre otro con la clave siguiente y lo enlaza', async () => {
    const t = tablas([paradaG(71, 7, 1, '9001-02-01')], 'CONFIRMADA')
    const primera = await claveRecogidaParada(71, YO)
    const claves: string[] = []
    montar(t, async (fn, args) => {
      if (fn !== 'fn_trabajo_abrir') return { data: null, error: null, status: 200 }
      claves.push(String(args.p_clave))
      if (args.p_clave === primera) {
        // Esa clave ya abrió el 801, que se cerró después: la base devuelve su id sin mirar el estado.
        if (!t.trabajos.some((x) => x.id === 801)) t.trabajos.push({ id: 801, plan_id: '9001-02-01', estado: 'CERRADO' })
        return { data: 801, error: null, status: 200 }
      }
      if (!t.trabajos.some((x) => x.id === 802)) t.trabajos.push({ id: 802, plan_id: '9001-02-01', estado: 'ABIERTO' })
      return { data: 802, error: null, status: 200 }
    })
    await userEvent.click(await within((await waitFor(() => listaParadas()))[0]).findByRole('button', { name: 'Abrir trabajo de recogida' }))
    await waitFor(() => expect(t.paradas[0].trabajo_id).toBe(802))
    expect(claves).toEqual([primera, await claveRecogidaParada(71, YO, null, [801])])
    expect(await screen.findByText(/Trabajo 802 abierto y enlazado a la parada/)).toBeInTheDocument()
    expect(screen.queryByText(/Trabajo 801/)).toBeNull()
  })

  it('con un trabajo cerrado enlazado, abrir de nuevo usa otra clave (no recupera el cerrado)', async () => {
    const t = tablas([paradaG(71, 7, 1, '9001-02-01', { trabajo_id: 5 })])
    t.trabajos.push({ id: 5, plan_id: '9001-02-01', estado: 'CERRADO' })
    const llamadas: Record<string, unknown>[] = []
    montar(t, rpcBase(t, llamadas))
    await userEvent.click(await within((await waitFor(() => listaParadas()))[0]).findByRole('button', { name: 'Abrir trabajo de recogida' }))
    await waitFor(() => expect(t.paradas[0].trabajo_id).toBe(801))
    expect(llamadas[0].p_clave).toBe(await claveRecogidaParada(71, YO, 5))
    expect(t.trabajos.find((x) => x.id === t.paradas[0].trabajo_id)?.estado).toBe('ABIERTO')
  })
})
