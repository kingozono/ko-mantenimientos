import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from './App'
import { MENSAJES } from './lib/errores'
import { clienteFalso } from './pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(f: ReturnType<typeof clienteFalso>, ruta = '/') {
  return render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
}

async function entrarCon(contrasena: string) {
  const u = userEvent.setup()
  await u.type(await screen.findByLabelText('Email'), 'oficina@example.com')
  await u.type(screen.getByLabelText('Contraseña', { selector: 'input' }), contrasena)
  await u.click(screen.getByRole('button', { name: 'Entrar' }))
  return u
}

describe('App', () => {
  it('sin configuración muestra el motivo y nada más', () => {
    render(<MemoryRouter><App config={{ ok: false, motivo: 'Faltan variables' }} cliente={null} /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'La app no está configurada' })).toBeInTheDocument()
    expect(screen.getByText('Faltan variables')).toBeInTheDocument()
  })

  it('sin sesión, cualquier dirección lleva a la pantalla de entrar', async () => {
    montar(clienteFalso(), '/cualquier-cosa')
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument()
    expect(screen.queryByText('Mantenimientos')).not.toBeInTheDocument()
  })

  it('contraseña mala: error claro, sigue fuera y se borra la contraseña', async () => {
    const f = clienteFalso()
    montar(f)
    await entrarCon('mala')
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.credenciales)
    expect(screen.getByLabelText('Contraseña', { selector: 'input' })).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).not.toBeInTheDocument()
  })

  it('campos vacíos: pide email y contraseña sin llamar a Supabase', async () => {
    const f = clienteFalso()
    montar(f)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Entrar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.faltanDatos)
    expect(f.auth.signInWithPassword).not.toHaveBeenCalled()
  })

  it('sin red: lo dice', async () => {
    montar(clienteFalso({ errorEntrar: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' } }))
    await entrarCon('buena')
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.sinConexion)
  })

  it('contraseña buena y perfil activo: entra y muestra nombre y rol', async () => {
    montar(clienteFalso())
    await entrarCon('buena')
    expect(await screen.findByRole('heading', { name: 'Mantenimientos' })).toBeInTheDocument()
    expect(screen.getByText('Persona ficticia · Administración')).toBeInTheDocument()
  })

  it('rol oficina: la cabecera dice Oficina', async () => {
    montar(clienteFalso({ sesionInicial: true, perfil: { nombre: 'Oficina ficticia', rol: 'oficina', activo: true } }))
    expect(await screen.findByText('Oficina ficticia · Oficina')).toBeInTheDocument()
  })

  it('cerrar sesión: solo en este dispositivo y vuelve a la pantalla de entrar', async () => {
    const f = clienteFalso()
    montar(f)
    const u = await entrarCon('buena')
    await u.click(await screen.findByRole('button', { name: 'Cerrar sesión' }))
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument()
    expect(f.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it.each([['devuelve error y conserva la sesión', 'conserva'], ['lanza un error', 'lanza']] as const)(
    'cerrar sesión que falla (%s): lo dice y sigue dentro, sin fingir que se cerró',
    async (_c, falloSalir) => {
      const f = clienteFalso({ falloSalir })
      montar(f)
      const u = await entrarCon('buena')
      await u.click(await screen.findByRole('button', { name: 'Cerrar sesión' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.noSeCerro)
      expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Entrar' })).not.toBeInTheDocument()
    })

  it('cerrar sesión sin red pero con la sesión local borrada: queda cerrada', async () => {
    const f = clienteFalso({ falloSalir: 'borra' })
    montar(f)
    const u = await entrarCon('buena')
    await u.click(await screen.findByRole('button', { name: 'Cerrar sesión' }))
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument()
  })

  it('sesión guardada (app reabierta): entra sin pedir contraseña', async () => {
    montar(clienteFalso({ sesionInicial: true, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } }))
    expect(await screen.findByText('Técnico ficticio · Técnico')).toBeInTheDocument()
  })

  it.each([
    ['sin fila en usuarios', null],
    ['con el perfil inactivo', { nombre: 'Baja ficticia', rol: 'tecnico', activo: false }],
  ])('cuenta %s: no entra, se cierra la sesión y lo explica', async (_c, perfil) => {
    const f = clienteFalso({ perfil })
    montar(f)
    await entrarCon('buena')
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.sinPerfil)
    await waitFor(() => expect(f.auth.signOut).toHaveBeenCalled())
    expect(screen.queryByText('Mantenimientos')).not.toBeInTheDocument()
  })

  it('una ruta desconocida con sesión muestra «Página no encontrada»', async () => {
    montar(clienteFalso({ sesionInicial: true }), '/no-existe')
    expect(await screen.findByRole('heading', { name: 'Página no encontrada' })).toBeInTheDocument()
  })
})
