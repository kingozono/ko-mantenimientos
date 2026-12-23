// Baja de equipos con motivo (petición de administración del 21/12/2026): botón en la ficha del equipo para oficina y
// administración, confirmación con los planes de los que sale, bloqueo por trabajo pendiente, estado de baja, vuelta al
// alta solo por administración, degradación sin la migración, y marcas y búsqueda en la lista de Equipos.
// Solo datos ficticios 9001.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { tablasEquipoFicha } from '../pruebas/equipoFichaFicticia'
import { buscarEquiposDeBaja, leerMarcasBaja } from '../lib/bajaEquipos'
import type { SupabaseClient } from '@supabase/supabase-js'
import { abrirHistorial, pasos } from '../pruebas/fichaEquipoPruebas'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const YO = '00000000-0000-4000-8000-000000000001'
const MOTIVOS = [
  { codigo: 'RECICLAJE', nombre: 'Reciclaje / achatarrado', exige_nota: false, orden: 1, activo: true },
  { codigo: 'VENDIDO_DEVUELTO', nombre: 'Vendido o devuelto al cliente', exige_nota: false, orden: 2, activo: true },
  { codigo: 'PERDIDO_ROBADO', nombre: 'Perdido o robado', exige_nota: false, orden: 3, activo: true },
  { codigo: 'OTRO', nombre: 'Otro (catálogo)', exige_nota: true, orden: 4, activo: true },
]
const COMPROBACION_OK = { activo: true, baja_motivo: null, planes: [{ plan_id: '9001-01-01', alta_en: '2026-01-01' }, { plan_id: '9001-01-02', alta_en: '2026-01-01' }], bloqueos: [] }

type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>

function tablasConBaja(baja: Record<string, unknown> = {}, { migracion = true } = {}) {
  const t = tablasEquipoFicha()
  if (migracion) t.motivos_baja_equipo = MOTIVOS.map((m) => ({ ...m }))
  const e = t.equipos.find((x) => x.id === 907) as Record<string, unknown>
  Object.assign(e, migracion ? { baja_en: null, baja_motivo: null, baja_nota: null, baja_por: null } : {}, baja)
  return t
}

function montar(ruta: string, { rol = 'oficina', tablas = tablasConBaja(), rpc, pc = true, sinColumna }:
  { rol?: string; tablas?: Record<string, Record<string, unknown>[]>; rpc?: Rpc; pc?: boolean; sinColumna?: { tabla: string; columna: string } } = {}) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: pc && q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
  const llamadas: { fn: string; args: Record<string, unknown> }[] = []
  const f = clienteFalso({ sesionInicial: true, tablas, sinColumna, perfil: { nombre: 'Oficina ficticia', rol, activo: true },
    rpc: async (fn, args) => {
      llamadas.push({ fn, args })
      if (rpc) return rpc(fn, args)
      if (fn === 'fn_equipo_baja_comprobar') return { data: COMPROBACION_OK, error: null, status: 200 }
      if (fn === 'fn_capacidad_trabajo_recibir') return { data: true, error: null, status: 200 }
      return { data: 907, error: null, status: 200 }
    } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return { f, llamadas }
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Ficha del equipo · Dar de baja', () => {
  it('la oficina da de baja: motivos del catálogo, planes de los que sale, «Otro» exige nota y la llamada lleva su clave', async () => {
    const { llamadas } = montar('/equipos/907')
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Dar de baja' }))
    const form = await screen.findByRole('region', { name: 'Dar de baja el equipo' })
    // Confirmación: de qué planes sale (lo dice la base).
    expect(await within(form).findByText('Sale de estos 2 planes:')).toBeInTheDocument()
    expect(within(form).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/planes/9001-01-01')
    expect(within(form).getByRole('link', { name: '9001-01-02' })).toBeInTheDocument()
    // R6: los motivos salen de la tabla, no de la pantalla.
    expect(within(form).getAllByRole('radio').map((r) => r.closest('label')?.textContent))
      .toEqual(['Reciclaje / achatarrado', 'Vendido o devuelto al cliente', 'Perdido o robado', 'Otro (catálogo) · con nota'])
    const confirmar = within(form).getByRole('button', { name: 'Confirmar la baja' })
    expect(confirmar).toBeDisabled()
    await u.click(within(form).getByRole('radio', { name: /Otro \(catálogo\)/ }))
    expect(confirmar).toBeDisabled()                           // «Otro» sin nota: no se puede
    await u.type(within(form).getByRole('textbox', { name: /Nota \(obligatoria\)/ }), 'Nota ficticia')
    expect(confirmar).toBeEnabled()
    await u.click(within(form).getByRole('radio', { name: 'Reciclaje / achatarrado' }))
    await u.clear(within(form).getByRole('textbox', { name: /Nota/ }))
    await u.click(confirmar)
    expect(await screen.findByRole('status')).toHaveTextContent('Equipo dado de baja.')
    const baja = llamadas.find((l) => l.fn === 'fn_equipo_baja')!
    expect(baja.args).toMatchObject({ p_equipo_id: 907, p_motivo: 'RECICLAJE', p_nota: null })
    expect(String(baja.args.p_clave)).toMatch(/^[0-9a-f-]{36}$/)
    expect(screen.queryByRole('region', { name: 'Dar de baja el equipo' })).toBeNull()
  })

  it('con trabajo pendiente se dice cuál y no se deja confirmar', async () => {
    montar('/equipos/907', { rpc: async (fn) => fn === 'fn_equipo_baja_comprobar'
      ? { data: { ...COMPROBACION_OK, bloqueos: [{ trabajo_id: 13, tipo: 'MANTENIMIENTO', codigo_tipo: 'MTO', situacion: 'RECOGIDO' }] }, error: null, status: 200 }
      : { data: null, error: null, status: 200 } })
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Dar de baja' }))
    const form = await screen.findByRole('region', { name: 'Dar de baja el equipo' })
    const aviso = await within(form).findByRole('alert')
    expect(aviso).toHaveTextContent('No se puede dar de baja todavía.')
    expect(aviso).toHaveTextContent('Tiene trabajo pendiente en T-00013 (recogido): ciérralo o entrégalo antes.')
    expect(within(aviso).getByRole('link', { name: 'T-00013' })).toHaveAttribute('href', '/trabajos/13')
    expect(within(form).queryByRole('button', { name: 'Confirmar la baja' })).toBeNull()
    await u.click(within(form).getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByRole('region', { name: 'Dar de baja el equipo' })).toBeNull()
  })

  it('una desinstalación que aún lo tiene en el cliente: se explica que se termina antes', async () => {
    montar('/equipos/907', { rpc: async (fn) => fn === 'fn_equipo_baja_comprobar'
      ? { data: { ...COMPROBACION_OK, bloqueos: [{ trabajo_id: 16, tipo: 'DES', codigo_tipo: 'DES', situacion: 'EN_CLIENTE' }] }, error: null, status: 200 }
      : { data: null, error: null, status: 200 } })
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Dar de baja' }))
    expect(await screen.findByText(/Sigue instalado según la desinstalación/)).toHaveTextContent(
      'Sigue instalado según la desinstalación T-00016: termínala (lo da de baja) y después indica aquí el motivo.')
  })

  it('si la base rechaza la baja, se dice su motivo', async () => {
    montar('/equipos/907', { rpc: async (fn) => fn === 'fn_equipo_baja_comprobar' ? { data: COMPROBACION_OK, error: null, status: 200 }
      : { data: null, error: { message: 'El equipo tiene trabajo pendiente en T-00013 (Mantenimiento): ciérralo o entrégalo antes de darlo de baja' }, status: 400 } })
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Dar de baja' }))
    const form = await screen.findByRole('region', { name: 'Dar de baja el equipo' })
    await u.click(await within(form).findByRole('radio', { name: 'Perdido o robado' }))
    await u.click(within(form).getByRole('button', { name: 'Confirmar la baja' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('ciérralo o entrégalo antes de darlo de baja')
  })

  it('sin la migración en la base, el botón no sale y no hay ningún error (AUD-06)', async () => {
    montar('/equipos/907', { tablas: tablasConBaja({}, { migracion: false }), sinColumna: { tabla: 'equipos', columna: 'baja_motivo' } })
    expect(await screen.findByRole('heading', { level: 1, name: 'Generador ficticio F' })).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('button', { name: 'Dar de baja' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('en el móvil de la oficina también se puede (misma ficha)', async () => {
    montar('/equipos/907', { pc: false })
    expect(await screen.findByRole('button', { name: 'Dar de baja' })).toBeInTheDocument()
  })
})

describe('Ficha del equipo · lecturas que fallan (AUD-06)', () => {
  /** Hace que una tabla falle con ese error las `veces` primeras lecturas; después lee bien. */
  function fallar(f: ReturnType<typeof clienteFalso>, tabla: string, error: { message: string; code?: string }, veces = Infinity) {
    const from = f.cliente.from.bind(f.cliente)
    let n = 0
    ;(f.cliente as unknown as { from: (t: string) => unknown }).from = (t: string) => {
      if (t === tabla && n < veces) { n++; return consultaFalsa([], error as { message: string; code: string }, 500) }
      return from(t)
    }
  }
  function montarCon(ruta: string, tabla: string, error: { message: string; code?: string }, veces = Infinity) {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
    const f = clienteFalso({ sesionInicial: true, tablas: tablasConBaja(), perfil: { nombre: 'Oficina ficticia', rol: 'oficina', activo: true },
      rpc: async () => ({ data: COMPROBACION_OK, error: null, status: 200 }) })
    fallar(f, tabla, error, veces)
    render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  }

  it('un fallo de red al leer los motivos se dice, con «Reintentar», y al reintentar sale el botón', async () => {
    montarCon('/equipos/907', 'motivos_baja_equipo', { message: 'TypeError: Failed to fetch' }, 1)
    const aviso = await screen.findByText(/No se ha podido leer si el equipo está de baja/)
    expect(aviso).toHaveTextContent('Failed to fetch')
    expect(screen.queryByRole('button', { name: 'Dar de baja' })).toBeNull()
    await userEvent.setup().click(within(aviso).getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('button', { name: 'Dar de baja' })).toBeInTheDocument()
    expect(screen.queryByText(/No se ha podido leer si el equipo está de baja/)).toBeNull()
  })

  it('un permiso denegado tampoco se esconde como si faltara el módulo', async () => {
    montarCon('/equipos/907', 'motivos_baja_equipo', { message: 'permission denied for table motivos_baja_equipo', code: '42501' })
    expect(await screen.findByText(/No se ha podido leer si el equipo está de baja: permission denied/)).toBeInTheDocument()
  })

  it.each([
    ['PGRST205', { message: 'Could not find the table public.motivos_baja_equipo in the schema cache', code: 'PGRST205' }],
    ['42P01', { message: 'relation "public.motivos_baja_equipo" does not exist', code: '42P01' }],
  ])('sin la tabla de motivos (%s), no sale ni el botón ni ningún aviso', async (_n, error) => {
    montarCon('/equipos/907', 'motivos_baja_equipo', error)
    expect(await screen.findByRole('heading', { level: 1, name: 'Generador ficticio F' })).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('button', { name: 'Dar de baja' })).toBeNull()
    expect(screen.queryByText(/No se ha podido leer si el equipo está de baja/)).toBeNull()
  })

  it('la lista de Equipos dice si no ha podido comprobar cuáles están de baja', async () => {
    montarCon('/equipos', 'equipos', { message: 'TypeError: Failed to fetch' })
    const aviso = await screen.findByText(/No se ha podido comprobar qué equipos están de baja/)
    expect(within(aviso).getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })
})

describe('Ficha del equipo · De baja', () => {
  it('el historial dice «Dado de baja» (motivo y planes) y «Retirado y dado de baja» en el cierre de la desinstalación', async () => {
    const t = tablasConBaja({ activo: false, baja_en: '2026-12-21T09:30:00Z', baja_motivo: 'RECICLAJE', baja_por: YO })
    t.eventos.push(
      { id: 60, tipo: 'equipo_baja', tabla: 'equipos', registro_id: '907', autor: YO, ocurrido_en: '2026-12-21T09:30:00Z', registrado_en: '2026-12-21T09:30:00Z',
        datos: { motivo: 'RECICLAJE', motivo_nombre: 'Reciclaje / achatarrado', nota: null, planes: ['9001-01-01'] } },
      { id: 61, tipo: 'trabajo_terminar', tabla: 'trabajos', registro_id: '13', autor: YO, ocurrido_en: '2026-12-21T10:00:00Z', registrado_en: '2026-12-21T10:00:00Z',
        datos: { codigo_tipo: 'DES', retirados_dados_de_baja: [{ equipo_id: 907, motivo: 'RECICLAJE', motivo_nombre: 'Reciclaje / achatarrado', situacion: 'EN_TALLER' }] } })
    montar('/equipos/907', { tablas: t })
    // Diseño del 23/12: el cierre va en los pasos de su trabajo (T-00013) y la baja, en «Del equipo».
    const h = await abrirHistorial()
    const t13 = within(h).getByRole('listitem', { name: 'T-00013 · Mantenimiento' })
    expect(t13).toHaveTextContent('Retirado y dado de baja')                                  // situación del equipo en ese trabajo
    await waitFor(() => expect(pasos(h).some((x) => /Retirado y dado de baja.*Reciclaje \/ achatarrado/.test(x))).toBe(true))
    expect(pasos(h).some((x) => /Dado de baja.*Reciclaje \/ achatarrado.*sale de su plan 9001-01-01.*anotado por Oficina ficticia/.test(x))).toBe(true)
  })

  const deBaja = () => tablasConBaja({ activo: false, baja_en: '2026-12-21T09:30:00Z', baja_motivo: 'RECICLAJE', baja_nota: 'Viene de una desinstalación (ficticia)', baja_por: YO })

  it('dice motivo, fecha y quién; la oficina no puede deshacerla', async () => {
    montar('/equipos/907', { tablas: deBaja() })
    const b = await screen.findByRole('region', { name: 'Baja del equipo' })
    await waitFor(() => expect(b).toHaveTextContent('De baja Reciclaje / achatarrado · desde el 21/12/2026 · por Oficina ficticia'))
    expect(b).toHaveTextContent('Viene de una desinstalación (ficticia)')
    expect(within(b).queryByRole('button', { name: 'Volver a dar de alta' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Dar de baja' })).toBeNull()
  })

  it('administración la deshace con motivo obligatorio', async () => {
    const { llamadas } = montar('/equipos/907', { tablas: deBaja(), rol: 'administracion' })
    const u = userEvent.setup()
    const b = await screen.findByRole('region', { name: 'Baja del equipo' })
    await u.click(await within(b).findByRole('button', { name: 'Volver a dar de alta' }))
    const confirmar = within(b).getByRole('button', { name: 'Confirmar el alta' })
    expect(confirmar).toBeDisabled()
    expect(b).toHaveTextContent('no vuelve solo a sus planes')
    await u.type(within(b).getByRole('textbox', { name: /Por qué se vuelve a dar de alta/ }), 'Baja por error (ficticio)')
    await u.click(confirmar)
    expect(await screen.findByRole('status')).toHaveTextContent('Equipo dado de alta de nuevo.')
    expect(llamadas.find((l) => l.fn === 'fn_equipo_alta_de_nuevo')?.args).toMatchObject({ p_equipo_id: 907, p_motivo: 'Baja por error (ficticio)' })
  })

  it('una baja anterior sin motivo (desinstalación o Datos) admite indicar el motivo', async () => {
    const { llamadas } = montar('/equipos/907', { tablas: tablasConBaja({ activo: false, baja_en: '2026-12-01T09:30:00Z' }) })
    const u = userEvent.setup()
    const b = await screen.findByRole('region', { name: 'Baja del equipo' })
    await waitFor(() => expect(b).toHaveTextContent('Sin motivo registrado'))
    await u.click(within(b).getByRole('button', { name: 'Indicar el motivo' }))
    const form = await screen.findByRole('region', { name: 'Motivo de la baja' })
    await u.click(await within(form).findByRole('radio', { name: 'Reciclaje / achatarrado' }))
    await u.click(within(form).getByRole('button', { name: 'Guardar el motivo' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Motivo de la baja anotado.')
    expect(llamadas.some((l) => l.fn === 'fn_equipo_baja' && l.args.p_motivo === 'RECICLAJE')).toBe(true)
  })
})

describe('Lista de Equipos · los de baja', () => {
  it('marca «De baja» con su motivo y la búsqueda de la oficina enseña los de baja que coinciden', async () => {
    const t = tablasConBaja({ activo: false, baja_en: '2026-12-21T09:30:00Z', baja_motivo: 'RECICLAJE' })
    t.equipos.push({ id: 950, modelo: 'Generador ficticio R', numero_serie: 'FIC-RECICLA-1', activo: false, baja_en: '2026-12-20T09:00:00Z',
      baja_motivo: 'PERDIDO_ROBADO', centros: { numero: '05', nombre: 'Centro ficticio 05', clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio 9001' } } })
    montar('/equipos', { tablas: t })
    const f = await screen.findByRole('link', { name: 'Generador ficticio F' })
    await waitFor(() => expect(f.closest('td')).toHaveTextContent('De baja · Reciclaje / achatarrado'))
    for (const a of screen.getAllByRole('link', { name: 'Generador ficticio A' })) expect(a.closest('td')).not.toHaveTextContent('De baja')
    const u = userEvent.setup()
    await u.type(screen.getByRole('searchbox', { name: /Buscar/ }), 'recicla')
    const zona = await screen.findByRole('region', { name: 'Equipos de baja que coinciden' })
    expect(within(zona).getByRole('link', { name: 'Generador ficticio R' })).toHaveAttribute('href', '/equipos/950')
    expect(zona).toHaveTextContent('De baja · Perdido o robado')
    expect(zona).toHaveTextContent('de baja desde el 20/12/2026')
  })

  it('en el móvil también lleva la marca', async () => {
    montar('/equipos', { tablas: tablasConBaja({ activo: false, baja_motivo: 'RECICLAJE' }), pc: false })
    const fila = (await screen.findByText('Generador ficticio F · nº KO-00007')).closest('td') as HTMLElement
    await waitFor(() => expect(fila).toHaveTextContent('De baja · Reciclaje / achatarrado'))
  })
})

describe('lib/bajaEquipos', () => {
  const cliente = (tablas: Record<string, Record<string, unknown>[]>, sinColumna = false) => ({
    from: (t: string) => {
      const q = consultaFalsa(tablas[t] ?? [])
      if (!sinColumna) return q
      const select = q.select
      q.select = (c?: string) => (c?.includes('baja_motivo') ? consultaFalsa([], { code: '42703', message: 'column equipos.baja_motivo does not exist' }) : select(c))
      return q
    },
  }) as unknown as SupabaseClient

  it('busca por serie o modelo sin tratar % y _ como comodines, sin repetir y con mínimo 3 letras', async () => {
    const equipos = [
      { id: 1, modelo: 'Modelo ficticio', numero_serie: 'AB_100', activo: false, baja_en: null, baja_motivo: 'OTRO' },
      { id: 2, modelo: 'AB_100 ficticio', numero_serie: 'ABX100', activo: false, baja_en: null, baja_motivo: null },
      { id: 3, modelo: 'Otro', numero_serie: 'AB_100-B', activo: true, baja_en: null, baja_motivo: null },
    ]
    const r = await buscarEquiposDeBaja(cliente({ equipos }), 'ab_100')
    expect(r.map((x) => x.id)).toEqual([1, 2])
    expect(await buscarEquiposDeBaja(cliente({ equipos }), 'ab')).toEqual([])
  })

  it('las marcas funcionan con una base sin la migración (sin motivo) y no leen nada sin equipos', async () => {
    const equipos = [{ id: 7, activo: false, baja_en: '2026-12-01T00:00:00Z' }, { id: 8, activo: true, baja_en: null }]
    const m = await leerMarcasBaja(cliente({ equipos }, true), [7, 8])
    expect([...m]).toEqual([[7, { baja_motivo: null, baja_en: '2026-12-01T00:00:00Z' }]])
    expect((await leerMarcasBaja(cliente({}), [])).size).toBe(0)
  })
})

describe('Datos › Equipos ya no cambia «Activo» (21/12, R7)', () => {
  it('ficha única (23/12): «Editar datos» no ofrece «Activo»; la baja es el botón «Dar de baja» de la misma ficha', async () => {
    montar('/datos/equipos/907', { rol: 'administracion' })
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Editar datos' }))
    const form = await screen.findByRole('form', { name: 'Editar equipo' })
    expect(within(form).queryByRole('combobox', { name: /Activo/ })).toBeNull()
    expect(within(form).queryByLabelText(/Activo/)).toBeNull()
    expect(within(form).getByRole('spinbutton', { name: /Minutos estimados/ })).toBeInTheDocument()
    expect(form).toHaveTextContent('Para dar de baja o volver a dar de alta el equipo, usa «Dar de baja» arriba.')
    expect(screen.getByRole('button', { name: 'Dar de baja' })).toBeInTheDocument()
  })
})
