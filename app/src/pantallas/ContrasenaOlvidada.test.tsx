// Contraseña olvidada (#206): pedir el enlace, volver con él y elegir la contraseña nueva.
// Cliente de Supabase simulado; sin datos reales.
import { afterEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { MENSAJES } from '../lib/errores'
import { clienteFalso } from '../pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const OFICINA = { nombre: 'Oficina ficticia', rol: 'oficina', activo: true }

function montar(f: ReturnType<typeof clienteFalso>) {
  render(<MemoryRouter><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
}
afterEach(() => window.history.replaceState(null, '', '/'))

describe('Pedir el enlace', () => {
  it('manda el correo con vuelta a la propia app y dice siempre lo mismo', async () => {
    const f = clienteFalso({ perfil: OFICINA })
    montar(f)
    await userEvent.click(await screen.findByRole('button', { name: 'He olvidado mi contraseña' }))
    await userEvent.type(screen.getByLabelText('Email'), ' persona@example.com ')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))
    expect(f.auth.resetPasswordForEmail).toHaveBeenCalledWith('persona@example.com', { redirectTo: window.location.origin })
    expect(await screen.findByRole('status')).toHaveTextContent(MENSAJES.recuperacionEnviada)
    expect(screen.getByRole('button', { name: 'Enviar de nuevo' })).toBeEnabled()
  })

  it('sin email, lo pide y no llama al servidor', async () => {
    const f = clienteFalso({ perfil: OFICINA })
    montar(f)
    await userEvent.click(await screen.findByRole('button', { name: 'He olvidado mi contraseña' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.faltaEmail)
    expect(f.auth.resetPasswordForEmail).not.toHaveBeenCalled()
  })

  it('sin conexión o con demasiados intentos, lo dice; con otro fallo, mensaje genérico', async () => {
    for (const [error, texto] of [
      [{ name: 'AuthRetryableFetchError', message: 'Failed to fetch' }, MENSAJES.sinConexion],
      [{ status: 429, code: 'over_email_send_rate_limit', message: 'rate' }, MENSAJES.demasiados],
      [{ status: 500, message: 'boom' }, MENSAJES.recuperacionFallida],
    ] as const) {
      const f = clienteFalso({ perfil: OFICINA, recuperacion: { errorPedir: error } })
      const { unmount } = render(<MemoryRouter><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
      await userEvent.click(await screen.findByRole('button', { name: 'He olvidado mi contraseña' }))
      await userEvent.type(screen.getByLabelText('Email'), 'persona@example.com')
      await userEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(texto)
      unmount()
    }
  })

  it('«Volver a entrar» regresa a la pantalla de entrar', async () => {
    montar(clienteFalso({ perfil: OFICINA }))
    await userEvent.click(await screen.findByRole('button', { name: 'He olvidado mi contraseña' }))
    await userEvent.click(screen.getByRole('button', { name: 'Volver a entrar' }))
    expect(await screen.findByRole('button', { name: 'Entrar con Google' })).toBeInTheDocument()
  })
})

describe('Elegir la contraseña nueva', () => {
  async function volverConEnlace(f: ReturnType<typeof clienteFalso>) {
    window.history.replaceState(null, '', '/?code=codigo-ficticio')
    montar(f)
    return screen.findByRole('heading', { name: 'Elige tu contraseña nueva' })
  }

  it('al volver del enlace se pide la contraseña nueva, no se entra en la app todavía', async () => {
    const f = clienteFalso({ perfil: OFICINA, recuperacion: { vuelta: true } })
    await volverConEnlace(f)
    expect(f.auth.exchangeCodeForSession).toHaveBeenCalledWith('codigo-ficticio')
    expect(screen.queryByText('Oficina ficticia · Oficina')).not.toBeInTheDocument()
    expect(window.location.search).toBe('')
  })

  it('valida longitud y coincidencia antes de llamar al servidor', async () => {
    const f = clienteFalso({ perfil: OFICINA, recuperacion: { vuelta: true } })
    await volverConEnlace(f)
    await userEvent.type(screen.getByLabelText('Contraseña nueva'), 'corta')
    await userEvent.type(screen.getByLabelText('Repite la contraseña'), 'corta')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar y entrar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.contrasenaCorta)
    await userEvent.clear(screen.getByLabelText('Contraseña nueva'))
    await userEvent.clear(screen.getByLabelText('Repite la contraseña'))
    await userEvent.type(screen.getByLabelText('Contraseña nueva'), 'una-contrasena-larga-1')
    await userEvent.type(screen.getByLabelText('Repite la contraseña'), 'una-contrasena-larga-2')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar y entrar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.contrasenasDistintas)
    expect(f.auth.updateUser).not.toHaveBeenCalled()
  })

  it('guarda la contraseña y entra en la app con el perfil de siempre', async () => {
    const f = clienteFalso({ perfil: OFICINA, recuperacion: { vuelta: true } })
    await volverConEnlace(f)
    await userEvent.type(screen.getByLabelText('Contraseña nueva'), 'una-contrasena-larga-1')
    await userEvent.type(screen.getByLabelText('Repite la contraseña'), 'una-contrasena-larga-1')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar y entrar' }))
    expect(await screen.findByText('Oficina ficticia · Oficina')).toBeInTheDocument()
    expect(f.auth.updateUser).toHaveBeenCalledWith({ password: 'una-contrasena-larga-1' })
  })

  it('si el servidor la rechaza, dice por qué y se queda en la pantalla', async () => {
    for (const [error, texto] of [
      [{ status: 422, code: 'same_password', message: 'same' }, MENSAJES.contrasenaIgual],
      [{ status: 422, code: 'weak_password', message: 'weak' }, MENSAJES.contrasenaDebil],
      [{ name: 'AuthSessionMissingError', status: 401, message: 'Auth session missing!' }, MENSAJES.enlaceCaducado],
    ] as const) {
      const f = clienteFalso({ perfil: OFICINA, recuperacion: { vuelta: true, errorGuardar: error } })
      window.history.replaceState(null, '', '/?code=codigo-ficticio')
      const { unmount } = render(<MemoryRouter><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
      await screen.findByRole('heading', { name: 'Elige tu contraseña nueva' })
      await userEvent.type(screen.getByLabelText('Contraseña nueva'), 'una-contrasena-larga-1')
      await userEvent.type(screen.getByLabelText('Repite la contraseña'), 'una-contrasena-larga-1')
      await userEvent.click(screen.getByRole('button', { name: 'Guardar y entrar' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(texto)
      expect(screen.getByRole('heading', { name: 'Elige tu contraseña nueva' })).toBeInTheDocument()
      unmount()
    }
  })

  it('«Cancelar y salir» cierra la sesión del enlace y vuelve a entrar', async () => {
    const f = clienteFalso({ perfil: OFICINA, recuperacion: { vuelta: true } })
    await volverConEnlace(f)
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar y salir' }))
    await waitFor(() => expect(f.auth.signOut).toHaveBeenCalledWith({ scope: 'local' }))
    expect(await screen.findByRole('button', { name: 'Entrar con Google' })).toBeInTheDocument()
  })

  it('un enlace caducado o de otro navegador no abre la pantalla: avisa en entrar', async () => {
    const f = clienteFalso({ perfil: OFICINA, canje: { name: 'AuthApiError', code: 'flow_state_not_found', status: 404, message: 'flow state not found' } })
    window.history.replaceState(null, '', '/?code=codigo-ficticio')
    montar(f)
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.googleSinTerminar)
    expect(screen.queryByRole('heading', { name: 'Elige tu contraseña nueva' })).not.toBeInTheDocument()
  })
})
