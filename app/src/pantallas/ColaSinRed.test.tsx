// Cola sin conexión (#32): al reabrir la app en modo avión con la sesión guardada, la cola sigue
// siendo del técnico (último perfil comprobado de ESA sesión) y no se cierra la sesión.
import { describe, expect, it } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import type { Anotacion } from '../lib/cola/tipos'
import { clienteFalso } from '../pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TECNICO = '00000000-0000-4000-8000-000000000001'      // el usuario de la sesión del cliente falso
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
const aplicada = { data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 }

const pendiente: Anotacion = {
  clave: '00000000-0000-4000-8000-000000000301', operacion: 'trabajo_recoger', args: { trabajo_id: 1, fecha: '2026-12-02' },
  hecho_en: '2026-12-02T09:00:00.000Z', usuario_id: TECNICO, descripcion: 'Recogida ficticia', orden: 1,
  estado: 'PENDIENTE', intentos: 0,
}

describe('Cola al reabrir sin cobertura', () => {
  it('con sesión guardada y perfil comprobado antes: dentro, la cola es suya y lo pendiente sigue; al volver la red se envía', async () => {
    localStorage.setItem('ko-mto-perfil', JSON.stringify({ id: TECNICO, nombre: 'Técnico ficticio', rol: 'tecnico' }))
    const almacen = new AlmacenMemoria()
    await almacen.guardar(pendiente)
    const opciones = {
      sesionInicial: true, sinRed: true, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
      rpc: async () => (opciones.sinRed ? sinRed : aplicada),
    }
    const f = clienteFalso(opciones)
    render(<MemoryRouter initialEntries={['/anotaciones']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)

    expect(await screen.findByText('Recogida ficticia')).toBeInTheDocument()      // la cola es del técnico
    expect(screen.getByRole('link', { name: '1 sin enviar' })).toBeInTheDocument()
    expect(f.auth.signOut).not.toHaveBeenCalled()

    opciones.sinRed = false
    act(() => { window.dispatchEvent(new Event('online')) })
    await waitFor(async () => expect((await almacen.todas())[0].estado).toBe('REGISTRADA'))
  })

  it('sin perfil comprobado antes: no se cierra la sesión y lo pendiente no se pierde', async () => {
    const almacen = new AlmacenMemoria()
    await almacen.guardar(pendiente)
    const f = clienteFalso({ sesionInicial: true, sinRed: true, rpc: async () => sinRed })
    render(<MemoryRouter><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión')
    expect(f.auth.signOut).not.toHaveBeenCalled()
    expect((await almacen.todas())[0].estado).toBe('PENDIENTE')
  })
})
