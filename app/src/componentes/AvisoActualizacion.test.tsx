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

  it('si alguien está escribiendo, avisa y espera a que salga del campo', async () => {
    const recargar = vi.fn()
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    render(<AvisoActualizacion pedir={publicada('otra@07/12 14:00')} recargar={recargar} />)
    expect(await screen.findByText(/se instala sola al terminar lo que estás escribiendo/)).toBeInTheDocument()
    expect(recargar).not.toHaveBeenCalled()
    await act(async () => { input.blur() })
    await waitFor(() => expect(recargar).toHaveBeenCalledTimes(1))
    input.remove()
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
