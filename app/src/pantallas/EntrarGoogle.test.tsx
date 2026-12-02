// Entrar con Google (#23): botón, vuelta de Google (código PKCE o error) y comprobación del perfil.
// Cliente de Supabase simulado; sin datos reales.
import { afterEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { MENSAJES, mensajeDeVueltaOAuth } from '../lib/errores'
import { clienteFalso } from '../pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const OFICINA = { nombre: 'Oficina ficticia', rol: 'oficina', activo: true }

function montar(f: ReturnType<typeof clienteFalso>) {
  render(<MemoryRouter><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
}
/** Simula la vuelta de Google a la app con esta URL (misma página, otra query o fragmento). */
const volverDeGoogle = (ruta: string) => window.history.replaceState(null, '', ruta)
afterEach(() => window.history.replaceState(null, '', '/'))

describe('Entrar con Google', () => {
  it('el botón va a Google con el dominio de King Ozono y elección de cuenta; email y contraseña quedan de reserva', async () => {
    const f = clienteFalso({ perfil: OFICINA })
    montar(f)
    const boton = await screen.findByRole('button', { name: 'Entrar con Google' })
    expect(screen.getByLabelText('Email')).toBeInTheDocument()                  // la reserva sigue ahí
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
    await userEvent.click(boton)
    expect(f.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: window.location.origin, queryParams: { hd: 'kingozono.com', prompt: 'select_account' } },
    })
    expect(screen.getByRole('button', { name: 'Abriendo Google…' })).toBeDisabled()
  })

  it('si no se puede ir a Google, lo dice y se puede reintentar', async () => {
    montar(clienteFalso({ perfil: OFICINA, errorOAuth: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' } }))
    await userEvent.click(await screen.findByRole('button', { name: 'Entrar con Google' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.sinConexion)
    expect(screen.getByRole('button', { name: 'Entrar con Google' })).toBeEnabled()
  })

  it('vuelta con código: se canjea, se comprueba el perfil y se entra; la URL queda limpia', async () => {
    volverDeGoogle('/?code=codigo-ficticio&state=x')
    const f = clienteFalso({ perfil: OFICINA })
    montar(f)
    expect(await screen.findByText('Oficina ficticia · Oficina')).toBeInTheDocument()
    expect(f.auth.exchangeCodeForSession).toHaveBeenCalledWith('codigo-ficticio')
    expect(f.from).toHaveBeenCalledWith('usuarios')
    expect(window.location.search).toBe('')
  })

  it('cuenta de Google sin perfil en KO-MTO: mensaje claro y se cierra la sesión', async () => {
    volverDeGoogle('/?code=codigo-ficticio')
    const f = clienteFalso({ perfil: null })
    montar(f)
    expect(await screen.findByRole('alert')).toHaveTextContent('Tu cuenta no tiene acceso a KO-MTO. Pídeselo a administración.')
    await waitFor(() => expect(f.auth.signOut).toHaveBeenCalledWith({ scope: 'local' }))
    expect(screen.getByRole('button', { name: 'Entrar con Google' })).toBeInTheDocument()
  })

  it('cuenta que administración no ha dado de alta (registro desactivado): el mismo mensaje', async () => {
    volverDeGoogle('/?error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed+for+this+instance')
    const f = clienteFalso({ perfil: OFICINA })
    montar(f)
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.sinPerfil)
    expect(f.auth.exchangeCodeForSession).not.toHaveBeenCalled()
    expect(window.location.search).toBe('')
  })

  it('el error también puede volver en el fragmento (#error=…)', async () => {
    volverDeGoogle('/#error=server_error&error_description=Unable+to+exchange+external+code')
    montar(clienteFalso({ perfil: OFICINA }))
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.googleSinTerminar)
    expect(window.location.hash).toBe('')
  })

  it('el canje falla (p. ej. se abrió la vuelta en otro navegador): lo dice y no entra', async () => {
    volverDeGoogle('/?code=codigo-ficticio')
    const f = clienteFalso({ perfil: OFICINA, canje: { name: 'AuthPKCEGrantCodeExchangeError', message: 'invalid flow state, no valid flow state found' } })
    montar(f)
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.googleSinTerminar)
    expect(screen.queryByText('Oficina ficticia · Oficina')).toBeNull()
  })

  it('textos de la vuelta de Google', () => {
    expect(mensajeDeVueltaOAuth('access_denied', '', 'The user denied access')).toBe(MENSAJES.googleCancelado)
    expect(mensajeDeVueltaOAuth('access_denied', 'signup_disabled', '')).toBe(MENSAJES.sinPerfil)
    expect(mensajeDeVueltaOAuth('server_error', '', 'Signups not allowed for this instance')).toBe(MENSAJES.sinPerfil)
    expect(mensajeDeVueltaOAuth('server_error', '', 'algo')).toBe(MENSAJES.googleSinTerminar)
  })
})
