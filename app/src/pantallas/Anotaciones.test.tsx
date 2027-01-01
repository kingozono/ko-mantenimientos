// Cola sin conexión (#32) en pantalla: «pendiente de enviar» → «registrada». Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ProveedorCola, useCola } from '../lib/cola/ProveedorCola'
import { AlmacenIndexedDB } from '../lib/cola/almacen'
import { IndicadorCola } from '../componentes/IndicadorCola'
import { Anotaciones } from './Anotaciones'
import { clienteFalso } from '../pruebas/clienteFalso'

// El mismo usuario que tiene la sesión del cliente falso.
const TECNICO = '00000000-0000-4000-8000-000000000001'
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }
const aplicada = { data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 }

function Anotar() {
  const { anotar } = useCola()
  return (
    <button onClick={() => void anotar('trabajo_recoger', { trabajo_id: 1, fecha: '2026-12-02' }, 'Recogida · 9001-01-01')}>
      Anotar recogida
    </button>
  )
}

function montar(red: { hay: boolean }, llamadas: string[], usuarioId: string | null = TECNICO) {
  const f = clienteFalso({
    sesionInicial: true,
    rpc: async (_fn, args) => {
      llamadas.push(String(args.p_clave))
      return red.hay ? aplicada : sinRed
    },
  })
  return render(
    <MemoryRouter>
      <ProveedorCola cliente={f.cliente} usuarioId={usuarioId} almacen={new AlmacenIndexedDB()} intervaloMs={60_000}>
        <IndicadorCola />
        <Anotar />
        <Anotaciones />
      </ProveedorCola>
    </MemoryRouter>,
  )
}

describe('Cola sin conexión', () => {
  it('sin cobertura se ve «Pendiente de enviar»; al volver la red, «Registrada»', async () => {
    const red = { hay: false }
    const llamadas: string[] = []
    montar(red, llamadas)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Anotar recogida' }))
    expect(await screen.findByText('Pendiente de enviar')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '1 sin enviar' })).toBeInTheDocument()

    red.hay = true
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(await screen.findByText('Registrada')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /sin enviar/ })).not.toBeInTheDocument()
    expect(new Set(llamadas).size).toBe(1)           // siempre la misma clave
  })

  it('con la app cerrada no se pierde: al volver a abrirla se envía lo pendiente', async () => {
    const red = { hay: false }
    const llamadas: string[] = []
    const primera = montar(red, llamadas)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Anotar recogida' }))
    await screen.findByText('Pendiente de enviar')
    primera.unmount()                                 // se cierra la app

    red.hay = true
    montar(red, llamadas)                             // se vuelve a abrir (misma IndexedDB)
    expect(await screen.findByText('Registrada')).toBeInTheDocument()
    expect(new Set(llamadas).size).toBe(1)
  })

  it('una sola operación por clave: aunque se intente enviar muchas veces, una vez registrada no se vuelve a mandar', async () => {
    const red = { hay: true }
    const llamadas: string[] = []
    montar(red, llamadas)
    const u = userEvent.setup()
    await u.click(screen.getByRole('button', { name: 'Anotar recogida' }))
    await screen.findByText('Registrada')
    act(() => {
      window.dispatchEvent(new Event('online'))
      window.dispatchEvent(new Event('online'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await waitFor(() => expect(screen.getByText('Todo enviado.')).toBeInTheDocument())
    expect(llamadas).toHaveLength(1)
  })

  it('sin sesión se guarda la cola pero no se envía nada', async () => {
    const red = { hay: true }
    const llamadas: string[] = []
    montar(red, llamadas, null)
    await waitFor(() => expect(screen.getByText('No hay anotaciones en este equipo.')).toBeInTheDocument())
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(llamadas).toHaveLength(0)
  })
})
