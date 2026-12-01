// Cambio de cuenta (p. ej. se entra con otra cuenta en otra pestaña) con la lectura del perfil nuevo
// todavía pendiente: no se muestra ni se usa nada de la cuenta anterior. Solo datos ficticios.
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { ProveedorCola, useCola } from '../lib/cola/ProveedorCola'
import type { Anotacion } from '../lib/cola/tipos'
import { clienteFalso } from '../pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const A = '00000000-0000-4000-8000-000000000001'      // el usuario de la sesión inicial del cliente falso
const B = '00000000-0000-4000-8000-000000000002'
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }

const deA: Anotacion = {
  clave: '00000000-0000-4000-8000-000000000401', operacion: 'trabajo_recoger', args: { trabajo_id: 1, fecha: '2026-12-02' },
  hecho_en: '2026-12-02T09:00:00.000Z', usuario_id: A, descripcion: 'Recogida ficticia de A', orden: 1,
  estado: 'PENDIENTE', intentos: 0,
}

describe('Cambio de cuenta con el perfil nuevo pendiente', () => {
  it('la cola y las pantallas de la cuenta anterior desaparecen al instante; luego, solo lo de la nueva', async () => {
    const almacen = new AlmacenMemoria()
    await almacen.guardar(deA)
    const f = clienteFalso({
      sesionInicial: true,
      perfil: { nombre: 'Técnico ficticio A', rol: 'tecnico', activo: true },
      tablas: { usuarios: [{ id: B, nombre: 'Técnico ficticio B', rol: 'tecnico', activo: true }] },
      rpc: async () => sinRed,
    })
    render(<MemoryRouter initialEntries={['/anotaciones']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    expect(await screen.findByText('Recogida ficticia de A')).toBeInTheDocument()

    const soltar = f.retenerPerfiles()
    act(() => f.cambiarCuenta(B))
    // Perfil de B aún sin leer: nada de A en pantalla (ni su cola ni su nombre).
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByText('Recogida ficticia de A')).toBeNull()
    expect(screen.queryByText(/Técnico ficticio A/)).toBeNull()

    soltar()
    expect(await screen.findByText(/Técnico ficticio B/)).toBeInTheDocument()
    expect(screen.queryByText('Recogida ficticia de A')).toBeNull()       // la cola de A no es de B
    expect((await almacen.todas()).map((a) => a.usuario_id)).toEqual([A])  // y sigue a nombre de A
  })
})

function Anotar() {
  const { anotar } = useCola()
  const [r, setR] = useState('')
  return (
    <>
      <button onClick={() => anotar('trabajo_recoger', { trabajo_id: 1, fecha: '2026-12-02' }, 'Recogida ficticia')
        .then(() => setR('ok'), (e: Error) => setR(e.message))}>Anotar</button>
      <output>{r}</output>
    </>
  )
}

describe('anotar comprueba la cuenta al guardar', () => {
  it('si la sesión guardada ya es de otra cuenta, no se guarda nada', async () => {
    const f = clienteFalso({ sesionInicial: true, rpc: async () => sinRed })
    const almacen = new AlmacenMemoria()
    render(<ProveedorCola cliente={f.cliente} usuarioId={A} almacen={almacen} intervaloMs={60_000}><Anotar /></ProveedorCola>)
    f.cambiarCuenta(B)               // otra pestaña cambia la sesión; esta aún cree que es A
    await userEvent.click(screen.getByRole('button', { name: 'Anotar' }))
    expect(await screen.findByText(/ha cambiado de cuenta/)).toBeInTheDocument()
    expect(await almacen.todas()).toEqual([])
  })

  it('con la misma cuenta se guarda (y sin poder leer la sesión, también)', async () => {
    const f = clienteFalso({ sesionInicial: true, rpc: async () => sinRed })
    const almacen = new AlmacenMemoria()
    render(<ProveedorCola cliente={f.cliente} usuarioId={A} almacen={almacen} intervaloMs={60_000}><Anotar /></ProveedorCola>)
    await userEvent.click(screen.getByRole('button', { name: 'Anotar' }))
    await waitFor(async () => expect((await almacen.todas()).map((a) => a.usuario_id)).toEqual([A]))
    f.auth.getSession.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await userEvent.click(screen.getByRole('button', { name: 'Anotar' }))
    await waitFor(async () => expect(await almacen.todas()).toHaveLength(2))
  })
})

function AnotarFoto({ archivo }: { archivo: File }) {
  const { anotarFoto } = useCola()
  const [r, setR] = useState('')
  return (
    <>
      <button onClick={() => anotarFoto('trabajo_equipos', 4, archivo, 'Foto ficticia').then(() => setR('ok'), (e: Error) => setR(e.message))}>Foto</button>
      <output>{r}</output>
    </>
  )
}

describe('anotarFoto con cambio de cuenta mientras se prepara la foto', () => {
  it('la foto no se guarda a nombre de la cuenta nueva (ni la anotación ni el fichero)', async () => {
    const f = clienteFalso({ sesionInicial: true, rpc: async () => sinRed })
    const almacen = new AlmacenMemoria()
    // Una foto cuya lectura tarda hasta que la prueba la suelte (como reducir una foto grande).
    let soltar!: (b: ArrayBuffer) => void
    const lenta = Object.assign(new File([new Uint8Array([0xff, 0xd8])], 'etiqueta.jpg', { type: 'image/jpeg' }),
      { arrayBuffer: () => new Promise<ArrayBuffer>((ok) => { soltar = ok }) })
    const { rerender } = render(<ProveedorCola cliente={f.cliente} usuarioId={A} almacen={almacen} intervaloMs={60_000}><AnotarFoto archivo={lenta} /></ProveedorCola>)
    await userEvent.click(screen.getByRole('button', { name: 'Foto' }))
    await waitFor(() => expect(soltar).toBeTypeOf('function'))

    // Mientras se prepara, la sesión pasa a ser de B (otra pestaña).
    f.cambiarCuenta(B)
    rerender(<ProveedorCola cliente={f.cliente} usuarioId={B} almacen={almacen} intervaloMs={60_000}><AnotarFoto archivo={lenta} /></ProveedorCola>)
    soltar(new Uint8Array([0xff, 0xd8]).buffer)

    expect(await screen.findByText(/ha cambiado de cuenta/)).toBeInTheDocument()
    expect(await almacen.todas()).toEqual([])
    expect(almacen.fotos.size).toBe(0)
  })

  it('sin cambio de cuenta, la foto entra en la cola a nombre de quien la hizo', async () => {
    const f = clienteFalso({ sesionInicial: true, rpc: async () => sinRed })
    const almacen = new AlmacenMemoria()
    const foto = new File([new Uint8Array([0xff, 0xd8])], 'etiqueta.jpg', { type: 'image/jpeg' })
    render(<ProveedorCola cliente={f.cliente} usuarioId={A} almacen={almacen} intervaloMs={60_000}><AnotarFoto archivo={foto} /></ProveedorCola>)
    await userEvent.click(screen.getByRole('button', { name: 'Foto' }))
    expect(await screen.findByText('ok')).toBeInTheDocument()
    const [a] = await almacen.todas()
    expect(a).toMatchObject({ operacion: 'foto_registrar', usuario_id: A, args: { tabla: 'trabajo_equipos', registro_id: 4 } })
    expect(almacen.fotos.has(a.clave)).toBe(true)
  })
})
