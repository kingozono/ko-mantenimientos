// Planos del centro (#153) con datos ficticios: vigentes, subir y activar, reintento sin duplicar,
// sustituir, retirar con motivo, historial y permisos.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasDatos } from '../pruebas/datosFicticios'
import { errorArchivo } from '../lib/planos'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const plano = (id: string, nombre: string, posicion: number | null, extra: Record<string, unknown> = {}) => ({
  id, centro_id: 1, nombre, posicion, creado_en: '2026-12-01T10:00:00Z', activado_en: '2026-12-01T10:05:00Z', retirado_en: null, ...extra,
})
const PLANOS = [
  plano('00000000-0000-4000-8000-0000000000a1', 'Planta baja', 1),
  plano('00000000-0000-4000-8000-0000000000b2', 'Sótano antiguo', 2, { retirado_en: '2026-12-02T09:00:00Z' }),
]

type Opciones = NonNullable<Parameters<typeof clienteFalso>[0]>
function montar(rol = 'administracion', extra: Partial<Opciones> = {}) {
  const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol, activo: true },
    tablas: { ...tablasDatos(), centros_planos: PLANOS.map((p) => ({ ...p })) },
    rpc: async () => ({ data: null, error: null, status: 200 }), ...extra })
  render(<MemoryRouter initialEntries={['/datos/centros/1']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const archivo = (nombre = 'plano-ficticio.pdf', tipo = 'application/pdf', tam = 1000) =>
  new File([new Uint8Array(tam)], nombre, { type: tipo })
const llamadas = (f: ReturnType<typeof clienteFalso>, fn: string) =>
  f.rpc.mock.calls.filter(([n]) => n === fn).map(([, a]) => a as Record<string, unknown>)

describe('Planos del centro', () => {
  it('cinco posiciones: la vigente con «Ver» (enlace firmado) y las libres; el retirado, en el historial', async () => {
    montar()
    const lista = await screen.findByRole('list', { name: 'Planos vigentes' })
    const filas = within(lista).getAllByRole('listitem')
    expect(filas).toHaveLength(5)
    expect(filas[0]).toHaveTextContent('Planta baja')
    expect(filas[1]).toHaveTextContent('Libre')
    await userEvent.click(within(filas[0]).getByRole('button', { name: 'Ver plano Planta baja' }))
    expect(await within(filas[0]).findByRole('link', { name: 'Abrir' }))
      .toHaveAttribute('href', `https://firmado.invalid/planos-centros/${PLANOS[0].id}`)
    expect(screen.getByText('Planos anteriores (1)')).toBeInTheDocument()
  })

  it('subir: reserva, archivo con el id como nombre y activación; tras un fallo, el reintento usa el mismo id', async () => {
    let fallos = 1
    const f = montar('administracion', {
      rpc: async (fn) => (fn === 'fn_plano_activar' && fallos-- > 0
        ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
        : { data: null, error: null, status: 200 }),
    })
    const form = await screen.findByRole('form', { name: 'Subir plano' })
    await userEvent.upload(within(form).getByLabelText(/Archivo/), archivo())
    expect(within(form).getByLabelText('Nombre')).toHaveValue('plano-ficticio')
    expect(within(form).getByLabelText('Posición')).toHaveValue('2')            // la primera libre
    await userEvent.click(within(form).getByRole('button', { name: 'Subir y activar' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('no se duplica')
    await userEvent.click(within(form).getByRole('button', { name: 'Subir y activar' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Plano «plano-ficticio» activado.')
    const [a, b] = llamadas(f, 'fn_plano_activar')
    expect(a).toMatchObject({ p_posicion: 2 })
    expect(b.p_id).toBe(a.p_id)
    expect(f.subidas.map((s) => [s.bucket, s.ruta])).toEqual([['planos-centros', a.p_id], ['planos-centros', a.p_id]])
    expect(f.subidas[0].opciones).toMatchObject({ contentType: 'application/pdf', upsert: false })
  })

  it('elegir una posición ocupada avisa de que el plano anterior pasa al historial', async () => {
    montar()
    const form = await screen.findByRole('form', { name: 'Subir plano' })
    await userEvent.upload(within(form).getByLabelText(/Archivo/), archivo('nuevo.png', 'image/png'))
    await userEvent.selectOptions(within(form).getByLabelText('Posición'), '1')
    expect(within(form).getByText('«Planta baja» pasará al historial: se puede seguir viendo.')).toBeInTheDocument()
  })

  it('solo PDF, PNG o JPEG de hasta 8 MB', () => {
    expect(errorArchivo(archivo('a.docx', 'application/msword'))).toBe('El plano tiene que ser PDF, PNG o JPEG.')
    expect(errorArchivo(archivo('a.pdf', 'application/pdf', 8 * 1024 * 1024 + 1))).toBe('El plano no puede pasar de 8 MB.')
    expect(errorArchivo(archivo('a.jpg', 'image/jpeg'))).toBeNull()
  })

  it('retirar pide motivo y llama a fn_plano_retirar', async () => {
    const f = montar()
    const lista = await screen.findByRole('list', { name: 'Planos vigentes' })
    await userEvent.click(within(lista).getByRole('button', { name: 'Retirar' }))
    const form = screen.getByRole('form', { name: 'Retirar Planta baja' })
    await userEvent.type(within(form).getByLabelText('Motivo'), 'Ya no corresponde')
    await userEvent.click(within(form).getByRole('button', { name: 'Retirar plano' }))
    await waitFor(() => expect(llamadas(f, 'fn_plano_retirar')).toHaveLength(1))
    expect(llamadas(f, 'fn_plano_retirar')[0]).toMatchObject({ p_id: PLANOS[0].id, p_motivo: 'Ya no corresponde' })
    expect(await screen.findByRole('status')).toHaveTextContent('Plano «Planta baja» retirado.')
  })

  it('oficina también gestiona planos (sube y retira)', async () => {
    montar('oficina')
    expect(await screen.findByRole('form', { name: 'Subir plano' })).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Planos vigentes' })).getByRole('button', { name: 'Retirar' })).toBeInTheDocument()
  })
})
