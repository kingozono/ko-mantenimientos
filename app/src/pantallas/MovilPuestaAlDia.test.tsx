// Puesta al día del móvil (22/12/2026): urgencia en «Mis trabajos» y en las pantallas de un trabajo, estado de «Mi jornada»,
// motivo de la baja en la lista de Equipos del móvil y en la cabecera de la ficha del equipo. Solo datos ficticios 9001.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { tablasRecogida } from '../pruebas/recogidaFicticia'
import { tablasEquipoFicha } from '../pruebas/equipoFichaFicticia'
import { MiJornada } from './MiJornada'
import type { Perfil } from '../lib/sesion'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const YO = '00000000-0000-4000-8000-000000000001'
const URG = [
  { codigo: 'URGENTE', nombre: 'Urgente', orden: 1, admite_caducidad: true },
  { codigo: 'ALTA', nombre: 'Alta', orden: 2, admite_caducidad: true },
  { codigo: 'NORMAL', nombre: 'Normal', orden: 3, admite_caducidad: false },
]
const MOTIVOS = [{ codigo: 'RECICLAJE', nombre: 'Reciclaje / achatarrado', exige_nota: false, orden: 1, activo: true }]
type T = Record<string, Record<string, unknown>[]>

function montar(ruta: string, tablas: T, rol = 'tecnico', extra: Parameters<typeof clienteFalso>[0] = {}) {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol, activo: true }, ...extra })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
beforeEach(() => { localStorage.clear(); vi.stubEnv('VITE_SUPABASE_URL', 'https://ejemplo.supabase.co') })
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

const tr = (id: number, x: Record<string, unknown> = {}) =>
  ({ id, tipo: 'INC', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO, urgencia: 'NORMAL', urgencia_hasta: null, ...x })
const tablasMis = (trabajos: Record<string, unknown>[], urgencias: Record<string, unknown>[] | null = URG): T => ({
  trabajos, trabajo_equipos: [], servicios: [], centros: [{ id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } }],
  ...(urgencias ? { trabajo_urgencias: urgencias } : {}),
})
const orden = () => screen.getAllByRole('listitem').filter((l) => l.classList.contains('mt-tarjeta')).map((l) => l.getAttribute('aria-label'))

describe('Mis trabajos · urgencia (#540 en el móvil)', () => {
  it('marca Urgente y Alta (con su fecha), nada en Normal, y lo urgente va primero dentro de los suyos; los sin técnico siguen al final', async () => {
    montar('/mis-trabajos', tablasMis([
      tr(71), tr(72, { urgencia: 'ALTA', urgencia_hasta: '2099-12-31' }), tr(73, { urgencia: 'URGENTE' }),
      tr(74, { tecnico_id: null, urgencia: 'URGENTE' }), tr(75, { urgencia: 'ALTA', urgencia_hasta: '2000-01-01' }),   // caducada: Normal
    ]))
    await waitFor(() => expect(orden()).toEqual(['Trabajo T-00073', 'Trabajo T-00072', 'Trabajo T-00071', 'Trabajo T-00075', 'Trabajo T-00074']))
    const urgente = screen.getByRole('listitem', { name: 'Trabajo T-00073' })
    expect(urgente).toHaveTextContent('Urgente')
    // Móvil V1.2 (23/12): la tarjeta lleva barra lateral roja (Urgente) o ámbar (Alta), además de la palabra.
    const tarjeta = (li: HTMLElement) => li.querySelector('.mv-tarjeta')
    expect(tarjeta(urgente)).toHaveClass('mv-tarjeta-urgente')
    const alta = screen.getByRole('listitem', { name: 'Trabajo T-00072' })
    expect(alta).toHaveTextContent('Alta · hasta 31/12')
    expect(tarjeta(alta)).toHaveClass('mt-urgente-alta')
    expect(tarjeta(alta)).not.toHaveClass('mv-tarjeta-urgente')
    for (const n of ['T-00071', 'T-00075']) {
      const li = screen.getByRole('listitem', { name: `Trabajo ${n}` })
      expect(li).not.toHaveTextContent(/Urgente|Alta|Normal/)
      expect(tarjeta(li)).not.toHaveClass('mv-tarjeta-urgente')
      expect(tarjeta(li)).not.toHaveClass('mt-urgente-alta')
    }
    expect(screen.getByRole('region', { name: 'Sin técnico asignado' })).toContainElement(screen.getByRole('listitem', { name: 'Trabajo T-00074' }))
  })

  it('sin la parte de la base (migración sin aplicar): la lista sale como antes, sin marcas ni aviso', async () => {
    montar('/mis-trabajos', tablasMis([tr(71), tr(72)], null), 'tecnico', { sinColumna: { tabla: 'trabajos', columna: 'urgencia' } })
    await waitFor(() => expect(orden()).toEqual(['Trabajo T-00071', 'Trabajo T-00072']))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByText(/No se ha podido comprobar la urgencia/)).toBeNull()
  })

  it('si no se puede leer la urgencia, lo dice (no da a entender que nada es urgente)', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: tablasMis([tr(71)]), perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } })
    const base = f.cliente.from.bind(f.cliente)
    ;(f.cliente as unknown as { from: (t: string) => unknown }).from = (t: string) =>
      (t === 'trabajo_urgencias' ? consultaFalsa([], 'TypeError: Failed to fetch', 0) : base(t))
    render(<MemoryRouter initialEntries={['/mis-trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    expect(await screen.findByText(/No se ha podido comprobar la urgencia de los trabajos/)).toBeInTheDocument()
  })
})

describe('Pantallas de un trabajo · urgencia en la cabecera', () => {
  it('la recogida de un trabajo urgente lo dice bajo el título', async () => {
    const t = tablasRecogida() as unknown as T
    t.trabajo_urgencias = URG
    t.trabajos = [{ id: 53, tipo: 'MANTENIMIENTO', donde_se_hace: 'TALLER', urgencia: 'URGENTE', urgencia_hasta: null }]
    montar('/trabajos/53/recogida', t)
    const cab = (await screen.findByRole('heading', { name: /T-00053/ })).closest('header')!
    await waitFor(() => expect(cab).toHaveTextContent('Urgente'))
  })

  it('un trabajo Normal no lleva marca', async () => {
    const t = tablasRecogida() as unknown as T
    t.trabajo_urgencias = URG
    t.trabajos = [{ id: 53, tipo: 'MANTENIMIENTO', donde_se_hace: 'TALLER', urgencia: 'NORMAL', urgencia_hasta: null }]
    montar('/trabajos/53/recogida', t)
    const cab = (await screen.findByRole('heading', { name: /T-00053/ })).closest('header')!
    await new Promise((r) => setTimeout(r, 50))
    expect(cab).not.toHaveTextContent(/Urgente|Alta|Normal/)
  })
})

describe('Mi jornada · estado y mensajes', () => {
  const TECNICO = { id: YO, nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } as unknown as Perfil
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
  const fichaje = (id: number, tipo: string, hora: string) => ({ id, usuario_id: YO, tipo, hora: new Date(`${hoy}T${hora}:00+01:00`).toISOString(), fecha: hoy, origen: 'APP', corregido: false })
  const jornada = (fichajes: Record<string, unknown>[], rpc?: NonNullable<Parameters<typeof clienteFalso>[0]>['rpc']) => clienteFalso({ sesionInicial: true, rpc,
    tablas: { fichaje_ajustes: [{ activo: true, guardar_ubicacion: false }], fichaje_personas: [{ usuario_id: YO, ficha: true, inicio_jornada: 'NAVE' }],
      v_fichajes_vigentes: fichajes, fichaje_correcciones: [] } } as never)

  it('fuera de jornada, trabajando o en pausa, con la hora desde la que vale', async () => {
    const r1 = render(<MiJornada cliente={jornada([]).cliente} perfil={TECNICO} />)
    expect(await screen.findByText('Fuera de jornada')).toBeInTheDocument()
    expect(screen.getByText('Todavía no has fichado la entrada')).toBeInTheDocument()
    r1.unmount()
    const r2 = render(<MiJornada cliente={jornada([fichaje(1, 'ENTRADA', '07:58')]).cliente} perfil={TECNICO} />)
    expect(await screen.findByText('Trabajando desde las 07:58')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fichar pausa' })).toBeInTheDocument()
    r2.unmount()
    render(<MiJornada cliente={jornada([fichaje(1, 'ENTRADA', '07:58'), fichaje(2, 'PAUSA', '10:30')]).cliente} perfil={TECNICO} />)
    expect(await screen.findByText('En pausa desde las 10:30')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Fichar fin de pausa' })).toBeInTheDocument()
  })

  it('al fichar, solo el botón pulsado dice «Fichando…»', async () => {
    let soltar: (v: { data: unknown; error: unknown; status: number }) => void = () => {}
    const f = jornada([fichaje(1, 'ENTRADA', '07:58')], () => new Promise((r) => { soltar = r }))
    render(<MiJornada cliente={f.cliente} perfil={TECNICO} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Fichar pausa' }))
    expect(await screen.findByRole('button', { name: 'Fichando…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Fichar salida' })).toBeDisabled()
    soltar({ data: 1, error: null, status: 200 })
    expect(await screen.findByText('Fichaje registrado')).toBeInTheDocument()
  })

  it('en marcha y la cuenta «no ficha»: lo dice así, sin «Próximamente»', async () => {
    render(<MiJornada cliente={clienteFalso({ sesionInicial: true, tablas: { fichaje_ajustes: [{ activo: true, guardar_ubicacion: false }],
      fichaje_personas: [{ usuario_id: YO, ficha: false, inicio_jornada: 'NAVE' }] } } as never).cliente} perfil={TECNICO} />)
    expect(await screen.findByText(/administración ha indicado que tu cuenta no ficha/)).toBeInTheDocument()
    expect(screen.getByText('No fichas')).toBeInTheDocument()
    expect(screen.queryByText('Próximamente')).toBeNull()
    expect(screen.queryByRole('button', { name: /Fichar/ })).toBeNull()
  })

  it('en marcha y la cuenta sin dar de alta: tampoco dice «Próximamente»', async () => {
    render(<MiJornada cliente={clienteFalso({ sesionInicial: true, tablas: { fichaje_ajustes: [{ activo: true, guardar_ubicacion: false }], fichaje_personas: [] } } as never).cliente} perfil={TECNICO} />)
    expect(await screen.findByText(/tu cuenta todavía no está dada de alta/)).toBeInTheDocument()
    expect(screen.getByText('Sin dar de alta')).toBeInTheDocument()
    expect(screen.queryByText('Próximamente')).toBeNull()
  })
})

describe('Equipos · motivo de la baja en el móvil', () => {
  function tablasBaja(): T {
    const t = tablasEquipoFicha(); t.motivos_baja_equipo = MOTIVOS
    Object.assign(t.equipos.find((x) => x.id === 907)!, { activo: false, baja_motivo: 'RECICLAJE', baja_nota: null, baja_en: '2026-12-21T10:00:00Z', baja_por: null })
    return t
  }
  it('en la tarjeta de la lista, la marca va junto al nombre, en el mismo bloque', async () => {
    // Móvil V1.2 · 1C: la lista nueva del técnico; buscando por la pegatina (sale aunque no esté pendiente). 23/12: la marca va en la misma línea que el nº de serie.
    montar('/equipos?buscar=KO-00007', tablasBaja())
    const nombre = await screen.findByText('Nº KO-00007')
    const bloque = nombre.closest('.mv-equipo-linea')!
    expect(bloque).not.toBeNull()
    await waitFor(() => expect(bloque).toHaveTextContent('De baja · Reciclaje / achatarrado'))
  })
  it('en la ficha (oficina en el móvil), el motivo sale también arriba, junto al nombre', async () => {
    montar('/equipos/907', tablasBaja(), 'oficina', { rpc: async () => ({ data: null, error: null, status: 200 }) })
    const h = await screen.findByRole('heading', { level: 1, name: 'Generador ficticio F' })
    await waitFor(() => expect(within(h.parentElement!).getByText('De baja · Reciclaje / achatarrado')).toBeInTheDocument())
  })
})
