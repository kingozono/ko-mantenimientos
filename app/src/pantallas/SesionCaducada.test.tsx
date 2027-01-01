// Sesión caducada con anotaciones pendientes (#33): nada se pierde al caducar y se envía al volver a entrar.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import type { Anotacion } from '../lib/cola/tipos'
import { MENSAJES } from '../lib/errores'
import { clienteFalso } from '../pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TECNICO = '00000000-0000-4000-8000-000000000001'      // el usuario de la sesión del cliente falso
const CLAVE = '00000000-0000-4000-8000-000000000331'
const caducada = { data: null, error: { message: 'JWT expired', code: 'PGRST303' }, status: 401 }
const aplicada = { data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 }

const pendiente: Anotacion = {
  clave: CLAVE, operacion: 'trabajo_recoger', args: { trabajo_id: 1, fecha: '2026-12-02' },
  hecho_en: '2026-12-02T09:00:00.000Z', usuario_id: TECNICO, descripcion: 'Recogida ficticia 9001-01-01', orden: 1,
  estado: 'PENDIENTE', intentos: 0,
}

type Opciones = NonNullable<Parameters<typeof clienteFalso>[0]>
async function montar(opciones: Opciones & { respuestas?: (typeof aplicada | typeof caducada)[] }) {
  const almacen = new AlmacenMemoria()
  await almacen.guardar({ ...pendiente })
  const respuestas = opciones.respuestas ?? []
  const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
    rpc: async () => respuestas.shift() ?? aplicada, ...opciones })
  render(<MemoryRouter initialEntries={['/anotaciones']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  const estado = async () => (await almacen.todas())[0].estado
  const enviosConClave = () => f.rpc.mock.calls.filter(([fn, a]) => fn === 'fn_movil_enviar' && a.p_clave === CLAVE).length
  return { f, almacen, estado, enviosConClave }
}

async function entrarDeNuevo() {
  await userEvent.type(screen.getByLabelText('Email'), 'tecnico@example.com')
  await userEvent.type(screen.getByLabelText('Contraseña'), 'buena')
  await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
}

describe('Sesión caducada con anotaciones pendientes', () => {
  it('el servidor dice «caducada»: se renueva una vez y se reenvía con la misma clave, sin pedir entrar', async () => {
    const { f, estado, enviosConClave } = await montar({ respuestas: [caducada, aplicada] })
    await waitFor(async () => expect(await estado()).toBe('REGISTRADA'))
    expect(f.auth.refreshSession).toHaveBeenCalledTimes(1)
    expect(f.auth.signOut).not.toHaveBeenCalled()
    expect(enviosConClave()).toBe(2)
    expect(screen.queryByRole('button', { name: 'Entrar' })).toBeNull()
  })

  it('no se puede renovar: se sale de este dispositivo avisando; al volver a entrar se envía (misma clave)', async () => {
    const { f, estado, enviosConClave } = await montar({ renovar: 'caducada', respuestas: [caducada, aplicada] })
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.caducada)
    expect(f.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    // Nada se pierde: sigue en el móvil y la pantalla de entrar lo dice.
    expect(await estado()).toBe('PENDIENTE')
    expect(screen.getByRole('status')).toHaveTextContent('Hay 1 anotación guardada en este dispositivo sin enviar')
    await entrarDeNuevo()
    await waitFor(async () => expect(await estado()).toBe('REGISTRADA'))
    expect(enviosConClave()).toBe(2)
  })

  it('si el cierre local falla y la sesión se queda, al volver a entrar con la misma cuenta se entra y se envía', async () => {
    const { f, estado, enviosConClave } = await montar({ renovar: 'caducada', falloSalir: 'conserva', respuestas: [caducada, aplicada] })
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.caducada)
    expect(f.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(await estado()).toBe('PENDIENTE')
    await entrarDeNuevo()
    expect(await screen.findByRole('link', { name: 'Más' })).toBeInTheDocument()
    await waitFor(async () => expect(await estado()).toBe('REGISTRADA'))
    expect(enviosConClave()).toBe(2)
  })

  it('si tras renovar vuelve a decir «caducada», no se renueva otra vez: se pide entrar', async () => {
    const { f, estado } = await montar({ respuestas: [caducada, caducada, aplicada] })
    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJES.caducada)
    expect(f.auth.refreshSession).toHaveBeenCalledTimes(1)
    expect(await estado()).toBe('PENDIENTE')
  })

  it('sin red para renovar: no se cierra la sesión y se reintenta más tarde', async () => {
    const { f, estado } = await montar({ renovar: 'sin_red', respuestas: [caducada] })
    await waitFor(() => expect(f.auth.refreshSession).toHaveBeenCalled())
    expect(f.auth.signOut).not.toHaveBeenCalled()
    expect(await screen.findByRole('link', { name: '1 sin enviar' })).toBeInTheDocument()
    expect(await estado()).toBe('PENDIENTE')
  })

  it('Supabase pierde la sesión por su cuenta: la pantalla de entrar dice que caducó y lo pendiente espera', async () => {
    const { f, almacen, estado, enviosConClave } = await montar({ respuestas: [{ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } as never] })
    await screen.findByText('Recogida ficticia 9001-01-01', undefined, { timeout: 10000 })
    // El primer envío tiene que haber fallado YA (sin red): si la sesión se corta antes, el «sin red» le tocaría al envío de después de
    // volver a entrar y el reintento no llega hasta 20 s más tarde. Era la causa de que esta prueba fallara a ratos.
    await waitFor(() => expect(enviosConClave()).toBe(1))
    await waitFor(async () => expect((await almacen.todas())[0].intentos).toBe(1))
    f.perderSesion()
    expect(await screen.findByRole('alert', undefined, { timeout: 10000 })).toHaveTextContent(MENSAJES.caducada)
    expect(await estado()).toBe('PENDIENTE')
    await entrarDeNuevo()
    await waitFor(async () => expect(await estado()).toBe('REGISTRADA'), { timeout: 10000 })
    expect(enviosConClave()).toBe(2)
  })

  it('cerrar sesión con anotaciones sin enviar pide confirmación; no se pierden y no se dice «caducada»', async () => {
    const { f, estado } = await montar({ respuestas: [{ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } as never] })
    await screen.findByRole('link', { name: '1 sin enviar' })
    // 21/12 (encargo 3A): en el móvil del técnico, «Cerrar sesión» está solo dentro de «Más».
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Más' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }))
    const d = screen.getByRole('alertdialog', { name: 'Cerrar sesión con anotaciones sin enviar' })
    expect(d).toHaveTextContent('Tienes 1 anotación sin enviar')
    await userEvent.click(within(d).getByRole('button', { name: 'Seguir dentro' }))
    expect(f.auth.signOut).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cerrar sesión' }))
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument()
    expect(screen.queryByText(MENSAJES.caducada)).toBeNull()
    expect(await estado()).toBe('PENDIENTE')
    expect(screen.getByRole('status')).toHaveTextContent('Hay 1 anotación guardada')
  })

  it('si en el móvil ya hay otra cuenta, no se le cierra la sesión: lo de la primera espera a que vuelva', async () => {
    let f!: ReturnType<typeof clienteFalso>
    const otra = '00000000-0000-4000-8000-000000000002'
    const r = await montar({ tablas: { usuarios: [{ id: otra, nombre: 'Otro técnico ficticio', rol: 'tecnico', activo: true }] },
      rpc: async () => { f.cambiarCuenta(otra); return caducada } })
    f = r.f
    await waitFor(() => expect(f.rpc).toHaveBeenCalled())
    await waitFor(async () => expect(await r.estado()).toBe('PENDIENTE'))
    expect(f.auth.refreshSession).not.toHaveBeenCalled()
    expect(f.auth.signOut).not.toHaveBeenCalled()
  })

  describe('otra pestaña cambia de cuenta mientras se renueva', () => {
    const OTRA = '00000000-0000-4000-8000-000000000002'
    const conOtra = { usuarios: [{ id: OTRA, nombre: 'Otro técnico ficticio', rol: 'tecnico', activo: true }] }

    it('la renovación trae la sesión de la otra cuenta: no se la cierra y lo pendiente espera', async () => {
      let f!: ReturnType<typeof clienteFalso>
      const r = await montar({ tablas: conOtra, respuestas: [caducada], alRenovar: () => f.cambiarCuenta(OTRA) })
      f = r.f
      await waitFor(() => expect(f.auth.refreshSession).toHaveBeenCalledTimes(1))
      await screen.findByText('Otro técnico ficticio', { exact: false })
      expect(f.auth.signOut).not.toHaveBeenCalled()
      expect(screen.queryByText(MENSAJES.caducada)).toBeNull()
      expect(await r.estado()).toBe('PENDIENTE')
      expect(r.enviosConClave()).toBe(1)                           // no se envía con la cuenta nueva
    })

    it('la renovación falla pero ya hay otra cuenta en el dispositivo: tampoco se cierra', async () => {
      let f!: ReturnType<typeof clienteFalso>
      const r = await montar({ tablas: conOtra, renovar: 'caducada', respuestas: [caducada], alRenovar: () => f.cambiarCuenta(OTRA) })
      f = r.f
      await waitFor(() => expect(f.auth.refreshSession).toHaveBeenCalledTimes(1))
      await screen.findByText('Otro técnico ficticio', { exact: false })
      expect(f.auth.signOut).not.toHaveBeenCalled()
      expect(await r.estado()).toBe('PENDIENTE')
      expect(r.enviosConClave()).toBe(1)
    })
  })
})
