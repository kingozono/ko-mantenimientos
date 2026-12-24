// Móvil V1.2 · 1D (validado por administración el 23/12/2026): Más, Mi jornada y Enviado en el móvil del técnico, y el PC como
// siempre. Solo personas y anotaciones ficticias (plan 9001).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenIndexedDB, AlmacenMemoria } from '../lib/cola/almacen'
import { ProveedorCola, useCola } from '../lib/cola/ProveedorCola'
import { clienteFalso } from '../pruebas/clienteFalso'
import { MiJornada } from './MiJornada'
import { Anotaciones } from './Anotaciones'
import type { Perfil } from '../lib/sesion'

const YO = '00000000-0000-4000-8000-000000000001'
const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
const fichaje = (id: number, tipo: string, hora: string) => ({ id, usuario_id: YO, tipo, hora: new Date(`${hoy}T${hora}:00+01:00`).toISOString(), fecha: hoy, origen: 'APP', corregido: false })
const tablasJornada = (fichajes: Record<string, unknown>[], ficha = true) => ({
  fichaje_ajustes: [{ activo: true, guardar_ubicacion: true }], fichaje_personas: [{ usuario_id: YO, ficha, inicio_jornada: 'NAVE' }],
  v_fichajes_vigentes: fichajes, fichaje_correcciones: [],
})
const pantallaPc = (pc: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: pc && q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
afterEach(() => { vi.unstubAllGlobals() })

describe('1D · Más', () => {
  function montar(tablas?: Record<string, unknown[]>) {
    const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Técnico ficticio 9001', rol: 'tecnico', activo: true }, tablas } as never)
    render(<MemoryRouter initialEntries={['/mas']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  }

  it('tarjeta de perfil con el nombre de la cuenta, grupos con filas rápidas y «Enviado» al día', async () => {
    montar()
    const perfil = await screen.findByRole('region', { name: 'Tu cuenta' })
    expect(perfil).toHaveTextContent('Técnico ficticio 9001')
    const enviado = within(screen.getByRole('region', { name: 'Mi día' })).getByRole('link', { name: /Enviado/ })
    expect(enviado).toHaveClass('mv-fila')
    expect(within(enviado).getByText('Al día')).toHaveClass('mv-pildora', 'mv-pildora-ok')
    // Sin registro de jornada en marcha, «Mi jornada» no lleva píldora de estado.
    const jornada = within(screen.getByRole('region', { name: 'Mi día' })).getByRole('link', { name: /Mi jornada/ })
    expect(jornada.querySelector('.mv-pildora')).toBeNull()
    // «Cerrar sesión» sigue al final, después del último grupo.
    const secciones = [...document.querySelectorAll('.mas-v12 > *')]
    expect(secciones.at(-1)).toHaveClass('mas-salir')
  })

  it('con el registro en marcha, «Mi jornada» dice Fuera / Trabajando / En pausa', async () => {
    montar(tablasJornada([fichaje(1, 'ENTRADA', '07:58')]))
    const jornada = await screen.findByRole('link', { name: /Mi jornada/ })
    await waitFor(() => expect(within(jornada).getByText('Trabajando')).toHaveClass('mv-pildora-ok'))
  })

  it('en pausa', async () => {
    montar(tablasJornada([fichaje(1, 'ENTRADA', '07:58'), fichaje(2, 'PAUSA', '10:30')]))
    const jornada = await screen.findByRole('link', { name: /Mi jornada/ })
    await waitFor(() => expect(within(jornada).getByText('En pausa')).toHaveClass('mv-pildora-aviso'))
  })

  it('fuera de jornada', async () => {
    montar(tablasJornada([]))
    const jornada = await screen.findByRole('link', { name: /Mi jornada/ })
    await waitFor(() => expect(within(jornada).getByText('Fuera')).toBeInTheDocument())
  })

  it('la cuenta que no ficha no lleva píldora', async () => {
    montar(tablasJornada([], false))
    const jornada = await screen.findByRole('link', { name: /Mi jornada/ })
    await new Promise((r) => setTimeout(r, 50))
    expect(jornada.querySelector('.mv-pildora')).toBeNull()
  })
})

describe('1D · Mi jornada', () => {
  const TECNICO = { id: YO, nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } as unknown as Perfil
  const OFICINA = { id: YO, nombre: 'Oficina ficticia', rol: 'oficina', activo: true } as unknown as Perfil
  const cliente = (fichajes: Record<string, unknown>[]) => clienteFalso({ sesionInicial: true, tablas: tablasJornada(fichajes),
    rpc: async () => ({ data: 1, error: null, status: 200 }) } as never)

  it('móvil del técnico: insignia grande, Entrar (52 px), «Otro fichaje» como fila y la lista de hoy', async () => {
    const f = cliente([])
    render(<MiJornada cliente={f.cliente} perfil={TECNICO} />)
    expect(await screen.findByText('Fuera de jornada')).toHaveClass('mv-pildora', 'mv-pildora-grande')
    const entrar = screen.getByRole('button', { name: 'Entrar' })
    expect(entrar).toHaveClass('mv-boton')
    expect(screen.getByText('Todavía no has fichado hoy.')).toBeInTheDocument()
    // Nota de la ubicación: un único punto, solo al fichar.
    expect(screen.getByText(/un único punto de ubicación, solo en el momento de fichar/)).toBeInTheDocument()
    const otro = screen.getByRole('button', { name: /Otro fichaje/ })
    expect(otro).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(otro)
    expect(otro).toHaveAttribute('aria-expanded', 'true')
    expect(within(screen.getByRole('group', { name: 'Otros fichajes' })).getAllByRole('button').map((b) => b.textContent))
      .toEqual(['Pausa', 'Fin de pausa', 'Salida'])
    // Fichar sigue siendo la misma función de la base.
    await userEvent.click(entrar)
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_fichar', expect.objectContaining({ p_tipo: 'ENTRADA' })))
    expect(await screen.findByText('Fichaje registrado')).toBeInTheDocument()
  })

  it('trabajando: Pausa (secundario) y Salir (principal); en pausa: Reanudar (principal) y Salir (secundario)', async () => {
    const r = render(<MiJornada cliente={cliente([fichaje(1, 'ENTRADA', '07:58')]).cliente} perfil={TECNICO} />)
    expect(await screen.findByText('Trabajando desde las 07:58')).toHaveClass('mv-pildora-ok')
    expect(screen.getByRole('button', { name: 'Pausa' })).toHaveClass('mv-boton', 'secundario')
    expect(screen.getByRole('button', { name: 'Salir' })).not.toHaveClass('secundario')
    expect(within(screen.getByRole('region', { name: 'Hoy' })).getByText('Entrada')).toBeInTheDocument()
    r.unmount()
    render(<MiJornada cliente={cliente([fichaje(1, 'ENTRADA', '07:58'), fichaje(2, 'PAUSA', '10:30')]).cliente} perfil={TECNICO} />)
    expect(await screen.findByText('En pausa desde las 10:30')).toHaveClass('mv-pildora-aviso')
    expect(screen.getByRole('button', { name: 'Reanudar' })).not.toHaveClass('secundario')
    expect(screen.getByRole('button', { name: 'Salir' })).toHaveClass('secundario')
  })

  it('en el PC y para la oficina, como siempre: «Fichar entrada»', async () => {
    pantallaPc(true)
    const r = render(<MiJornada cliente={cliente([]).cliente} perfil={TECNICO} />)
    expect(await screen.findByRole('button', { name: 'Fichar entrada' })).toHaveClass('boton')
    expect(screen.queryByRole('button', { name: 'Entrar' })).toBeNull()
    r.unmount()
    pantallaPc(false)
    render(<MiJornada cliente={cliente([]).cliente} perfil={OFICINA} />)
    expect(await screen.findByRole('button', { name: 'Fichar entrada' })).toBeInTheDocument()
  })
})

describe('1D · Enviado', () => {
  const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }
  const aplicada = { data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 }
  function Anotar() {
    const { anotar } = useCola()
    return <button onClick={() => void anotar('trabajo_recoger', { trabajo_id: 1, fecha: '2026-12-02' }, 'Recogida · 9001-01-01')}>Anotar recogida</button>
  }
  function montar(red: { hay: boolean }, tecnico: boolean) {
    const f = clienteFalso({ sesionInicial: true, rpc: async () => (red.hay ? aplicada : sinRed) })
    return render(
      <MemoryRouter>
        <ProveedorCola cliente={f.cliente} usuarioId={YO} almacen={new AlmacenIndexedDB()} intervaloMs={60_000}>
          <Anotar />
          <Anotaciones tecnico={tecnico} />
        </ProveedorCola>
      </MemoryRouter>,
    )
  }

  it('móvil del técnico: título «Enviado», cifras Pendientes y Confirmadas que filtran, y píldora de estado en cada una', async () => {
    const red = { hay: false }
    montar(red, true)
    expect(await screen.findByRole('heading', { name: 'Enviado' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Anotar recogida' }))
    expect(await screen.findByText('Pendiente de enviar')).toHaveClass('mv-pildora', 'mv-pildora-aviso')
    const cifras = screen.getByRole('group', { name: 'Resumen de las anotaciones' })
    const pend = within(cifras).getByRole('button', { name: /Pendientes/ })
    expect(pend).toHaveTextContent('1')
    expect(within(cifras).queryByRole('button', { name: /No aplicadas/ })).toBeNull()
    // «Enviar ahora» (o «Enviando…» mientras la cola lo intenta), con el botón del móvil.
    expect(screen.getByRole('button', { name: /Enviar ahora|Enviando…/ })).toHaveClass('mv-boton', 'secundario')
    // Filtrar por confirmadas: la pendiente no sale; «Ver todas» vuelve.
    await userEvent.click(within(cifras).getByRole('button', { name: /Confirmadas/ }))
    expect(screen.getByText('Ninguna en este grupo.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ver todas' }))
    expect(screen.getByText('Recogida · 9001-01-01')).toBeInTheDocument()
    // Con red, la cola la envía sola (sin cambios en sus reintentos) y pasa a confirmada.
    red.hay = true
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(await screen.findByText('Registrada')).toHaveClass('mv-pildora-ok')
    expect(within(cifras).getByRole('button', { name: /Confirmadas/ })).toHaveTextContent('1')
    expect(screen.getByText('Todo enviado.')).toBeInTheDocument()
  })

  it('en el PC (/enviados) y sin técnico, la pantalla de siempre', async () => {
    montar({ hay: true }, false)
    expect(await screen.findByRole('heading', { name: 'Anotaciones' })).toBeInTheDocument()
    expect(document.querySelector('.mv-cifras')).toBeNull()
  })
})
