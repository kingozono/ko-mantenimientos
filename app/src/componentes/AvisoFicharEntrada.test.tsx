// Aviso «No has fichado la entrada» (23/12/2026) en la Ruta y en Mis trabajos. Solo datos ficticios 9001.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { hoyMadrid, diasAtras } from '../lib/jornada'
import { AvisoFicharEntrada } from './AvisoFicharEntrada'
import type { Perfil } from '../lib/sesion'

const YO = '00000000-0000-4000-8000-000000000001'
const TECNICO = { id: YO, nombre: 'Técnico ficticio 9001', rol: 'tecnico' } as Perfil
const AJUSTES_ON = [{ activo: true, guardar_ubicacion: false }]
const FICHA = [{ usuario_id: YO, ficha: true, inicio_jornada: 'NAVE' }]
const fichaje = (id: number, tipo: string, fecha = hoyMadrid(), hora = `${fecha}T07:${String(id).padStart(2, '0')}:00Z`) =>
  ({ id: 9000 + id, usuario_id: YO, tipo, hora, fecha, origen: 'APP', corregido: false })
type T = Record<string, unknown[]>

function montar(tablas: T, perfil: Perfil = TECNICO, extra: Parameters<typeof clienteFalso>[0] = {}) {
  const f = clienteFalso({ sesionInicial: true, tablas, ...extra })
  render(
    <MemoryRouter initialEntries={['/ruta']}>
      <Routes>
        <Route path="/ruta" element={<><AvisoFicharEntrada cliente={f.cliente} perfil={perfil} /><p>Ruta ficticia</p></>} />
        <Route path="/jornada" element={<p>Pantalla Mi jornada</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return f
}
const leido = (f: ReturnType<typeof clienteFalso>, tabla: string) =>
  waitFor(() => expect((f.cliente.from as unknown as { mock: { calls: unknown[][] } }).mock.calls.some((c) => c[0] === tabla)).toBe(true))

beforeEach(() => { localStorage.clear(); vi.stubEnv('VITE_SUPABASE_URL', 'https://ejemplo.supabase.co') })
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('Aviso «No has fichado la entrada»', () => {
  it('registro en marcha, ficha y sin fichajes hoy: avisa y el botón lleva a Mi jornada (sin fichar)', async () => {
    const f = montar({ fichaje_ajustes: AJUSTES_ON, fichaje_personas: FICHA, v_fichajes_vigentes: [fichaje(1, 'ENTRADA', diasAtras(1)), fichaje(2, 'SALIDA', diasAtras(1))] })
    expect(await screen.findByText('No has fichado la entrada')).toBeInTheDocument()
    const boton = screen.getByRole('link', { name: 'Fichar entrada' })
    expect(boton).toHaveAttribute('href', '/jornada')
    await userEvent.click(boton)
    expect(await screen.findByText('Pantalla Mi jornada')).toBeInTheDocument()
    expect(f.rpc).not.toHaveBeenCalledWith('fn_fichar', expect.anything())
  })

  it('su último fichaje de hoy es la salida: avisa', async () => {
    montar({ fichaje_ajustes: AJUSTES_ON, fichaje_personas: FICHA, v_fichajes_vigentes: [fichaje(1, 'ENTRADA'), fichaje(2, 'SALIDA')] })
    expect(await screen.findByText('No has fichado la entrada')).toBeInTheDocument()
  })

  it.each([
    ['trabajando', [fichaje(1, 'ENTRADA')]],
    ['en pausa', [fichaje(1, 'ENTRADA'), fichaje(2, 'PAUSA')]],
    ['de vuelta de la pausa', [fichaje(1, 'ENTRADA'), fichaje(2, 'PAUSA'), fichaje(3, 'FIN_PAUSA')]],
  ])('ya está %s: no avisa', async (_n, filas) => {
    const f = montar({ fichaje_ajustes: AJUSTES_ON, fichaje_personas: FICHA, v_fichajes_vigentes: filas })
    await leido(f, 'v_fichajes_vigentes')
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('No has fichado la entrada')).not.toBeInTheDocument()
  })

  it.each([
    ['el registro está apagado', { fichaje_ajustes: [{ activo: false, guardar_ubicacion: false }], fichaje_personas: FICHA, v_fichajes_vigentes: [] }, 'fichaje_ajustes'],
    ['no está dada de alta', { fichaje_ajustes: AJUSTES_ON, fichaje_personas: [], v_fichajes_vigentes: [] }, 'fichaje_personas'],
    ['no ficha', { fichaje_ajustes: AJUSTES_ON, fichaje_personas: [{ usuario_id: YO, ficha: false, inicio_jornada: 'NAVE' }], v_fichajes_vigentes: [] }, 'fichaje_personas'],
  ])('%s: no avisa', async (_n, tablas, tabla) => {
    const f = montar(tablas as T)
    await leido(f, tabla)
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('No has fichado la entrada')).not.toBeInTheDocument()
  })

  it('la base aún sin registro de jornada: no avisa', async () => {
    const f = montar({}, TECNICO, { errorTabla: { code: 'PGRST205', message: 'Could not find the table' } } as never)
    await leido(f, 'fichaje_ajustes')
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('No has fichado la entrada')).not.toBeInTheDocument()
    expect(screen.getByText('Ruta ficticia')).toBeInTheDocument()
  })

  it('falla la lectura (sin red): no avisa y la pantalla sigue', async () => {
    const f = montar({ fichaje_ajustes: AJUSTES_ON, fichaje_personas: FICHA, v_fichajes_vigentes: [] }, TECNICO, { sinRed: true })
    await leido(f, 'fichaje_ajustes')
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('No has fichado la entrada')).not.toBeInTheDocument()
    expect(screen.getByText('Ruta ficticia')).toBeInTheDocument()
  })

  it('el dispositivo dice que no hay conexión: ni siquiera lee', async () => {
    vi.stubGlobal('navigator', { ...navigator, onLine: false })
    const f = montar({ fichaje_ajustes: AJUSTES_ON, fichaje_personas: FICHA, v_fichajes_vigentes: [] })
    await new Promise((r) => setTimeout(r, 20))
    expect(f.cliente.from).not.toHaveBeenCalledWith('fichaje_ajustes')
    expect(screen.queryByText('No has fichado la entrada')).not.toBeInTheDocument()
  })

  it.each([
    ['administración', { ...TECNICO, rol: 'administracion' }],
    ['oficina', { ...TECNICO, rol: 'oficina' }],
    ['administración con la vista prestada de técnico', { ...TECNICO, rol: 'tecnico', rolReal: 'administracion' }],
  ])('%s: no avisa ni lee', async (_n, perfil) => {
    const f = montar({ fichaje_ajustes: AJUSTES_ON, fichaje_personas: FICHA, v_fichajes_vigentes: [] }, perfil as Perfil)
    await new Promise((r) => setTimeout(r, 20))
    expect(f.cliente.from).not.toHaveBeenCalledWith('fichaje_ajustes')
    expect(screen.queryByText('No has fichado la entrada')).not.toBeInTheDocument()
  })
})

describe('Aviso «No has fichado la entrada» en las pantallas del técnico', () => {
  const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
  const enApp = (ruta: string, tablas: T) => {
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio 9001', rol: 'tecnico', activo: true } })
    render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    return f
  }

  it.each(['/ruta', '/mis-trabajos'])('%s: sale arriba y lleva a Mi jornada', async (ruta) => {
    enApp(ruta, { fichaje_ajustes: AJUSTES_ON, fichaje_personas: FICHA, v_fichajes_vigentes: [], fichaje_correcciones: [] })
    await userEvent.click(await screen.findByRole('link', { name: 'Fichar entrada' }))
    expect(await screen.findByText('Todavía no has fichado la entrada')).toBeInTheDocument()
    expect(screen.queryByText('No has fichado la entrada')).not.toBeInTheDocument()
  })

  it.each(['/ruta', '/mis-trabajos'])('%s: trabajando, no sale', async (ruta) => {
    const f = enApp(ruta, { fichaje_ajustes: AJUSTES_ON, fichaje_personas: FICHA, v_fichajes_vigentes: [fichaje(1, 'ENTRADA')] })
    await leido(f, 'v_fichajes_vigentes')
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByText('No has fichado la entrada')).not.toBeInTheDocument()
  })
})
