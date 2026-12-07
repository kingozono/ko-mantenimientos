// Actualización automática (#253) con versión publicada simulada.
import { describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { AvisoActualizacion } from './AvisoActualizacion'
import { VERSION_APP } from '../lib/version'

const publicada = (version: string) => async () => new Response(JSON.stringify({ version }), { headers: { 'content-type': 'application/json' } })

describe('AvisoActualizacion (#253)', () => {
  it('con versión nueva y nadie escribiendo, se actualiza sola', async () => {
    const recargar = vi.fn()
    render(<AvisoActualizacion pedir={publicada('otra@07/12 14:00')} recargar={recargar} />)
    await waitFor(() => expect(recargar).toHaveBeenCalledTimes(1))
  })

  it('formulario modificado y sin guardar: aunque quite el foco o cambie de pestaña, NO se recarga sola', async () => {
    const recargar = vi.fn()
    const input = document.createElement('input')
    document.body.appendChild(input)
    let soltar: () => void = () => {}
    const espera = new Promise<void>((r) => { soltar = r })
    const pedir = async () => { await espera; return publicada('otra@07/12 14:00')() }
    const { unmount } = render(<AvisoActualizacion pedir={pedir} recargar={recargar} />)
    // Se edita (sin guardar) y se quita el foco ANTES de que llegue la comprobación de versión.
    await act(async () => { input.focus(); input.dispatchEvent(new Event('input', { bubbles: true })); input.blur() })
    await act(async () => { soltar() })
    expect(await screen.findByText(/Guarda lo que estés haciendo y pulsa «Actualizar ahora»/)).toBeInTheDocument()
    await act(async () => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      await new Promise((r) => setTimeout(r, 50))
    })
    expect(recargar).not.toHaveBeenCalled()
    // Solo cuando la persona lo pide.
    await act(async () => { screen.getByRole('button', { name: 'Actualizar ahora' }).click() })
    await waitFor(() => expect(recargar).toHaveBeenCalledTimes(1))
    unmount(); input.remove()
  })

  it('un clic (p. ej. añadir una parada) también cuenta como cambio sin guardar', async () => {
    const recargar = vi.fn()
    const boton = document.createElement('button')
    document.body.appendChild(boton)
    render(<AvisoActualizacion pedir={publicada('otra@07/12 14:00')} recargar={recargar} />)
    await act(async () => { boton.dispatchEvent(new Event('pointerdown', { bubbles: true })) })
    expect(await screen.findByRole('button', { name: 'Actualizar ahora' })).toBeInTheDocument()
    expect(recargar).not.toHaveBeenCalled()
    boton.remove()
  })

  it('misma versión: no hace nada y muestra la versión', async () => {
    const recargar = vi.fn()
    const pedir = vi.fn(publicada(VERSION_APP))
    render(<AvisoActualizacion pedir={pedir} recargar={recargar} />)
    await waitFor(() => expect(pedir).toHaveBeenCalled())
    expect(screen.getByText(/^Versión /)).toBeInTheDocument()
    expect(screen.queryByRole('status')).toBeNull()
    expect(recargar).not.toHaveBeenCalled()
  })

  it('con la sesión de Cloudflare caducada (redirección): lo dice y ofrece volver a entrar', async () => {
    const pedir = async () => new Response(null, { status: 200, headers: { 'content-type': 'text/html' } })
    render(<AvisoActualizacion pedir={pedir} recargar={vi.fn()} />)
    expect(await screen.findByText(/No se ha podido comprobar si hay versión nueva/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Volver a entrar' })).toBeInTheDocument()
  })
})
