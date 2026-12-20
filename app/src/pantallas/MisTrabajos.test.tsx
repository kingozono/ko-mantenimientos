// «Mis trabajos» (técnico): trabajos abiertos de los tipos que se terminan desde el móvil, también sin parada ni equipos en el taller. Datos ficticios.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(trabajos: Record<string, unknown>[], rol = 'tecnico', opciones: Parameters<typeof clienteFalso>[0] = {}) {
  const tablas = { trabajos, centros: [{ id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } }] } as Record<string, Record<string, unknown>[]>
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol, activo: true }, ...opciones })
  const { unmount } = render(<MemoryRouter initialEntries={['/mis-trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return { ...f, unmount }
}
beforeEach(() => { localStorage.clear(); vi.stubEnv('VITE_SUPABASE_URL', 'https://ejemplo.supabase.co') })
afterEach(() => { localStorage.clear(); vi.unstubAllEnvs() })

describe('Mis trabajos', () => {
  it('lista solo mis trabajos abiertos de tipos que se cierran desde el móvil, sin parada ni taller', async () => {
    const f = clienteFalso({ sesionInicial: true })
    const { data } = await f.cliente.auth.getSession()
    const yo = data.session!.user.id
    montar([
      { id: 71, tipo: 'FAB', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: yo },
      { id: 72, tipo: 'REM', estado: 'ABIERTO', plan_id: null, centro_id: null, tecnico_id: yo },
      { id: 73, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: yo },   // se termina con sus equipos
      { id: 74, tipo: 'INT', estado: 'CERRADO', plan_id: null, centro_id: 1, tecnico_id: yo },            // ya cerrado
      { id: 75, tipo: 'INC', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: 'otro-tecnico' }, // de otro
      { id: 76, tipo: 'DIA', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: null },          // sin técnico (P1-1)
    ])
    const a = await screen.findByRole('listitem', { name: 'Trabajo T-00071' })
    expect(within(a).getByRole('link', { name: 'Terminar trabajo' })).toHaveAttribute('href', '/trabajos/71/cerrar')
    expect(a).toHaveTextContent('Cliente ficticio 9001 · Centro ficticio 01')
    expect(screen.getByRole('listitem', { name: 'Trabajo T-00072' })).toBeInTheDocument()
    for (const n of [73, 74, 75]) expect(screen.queryByRole('listitem', { name: `Trabajo T-000${n}` })).toBeNull()
    // P1-1 del dictamen del 20/12: el trabajo sin técnico también sale, marcado, y después de los míos.
    const sin = screen.getByRole('listitem', { name: 'Trabajo T-00076' })
    expect(sin).toHaveTextContent('Sin técnico asignado')
    expect(within(sin).getByRole('link', { name: 'Terminar trabajo' })).toHaveAttribute('href', '/trabajos/76/cerrar')
    expect(screen.getAllByRole('listitem').map((l) => l.getAttribute('aria-label'))).toEqual(['Trabajo T-00071', 'Trabajo T-00072', 'Trabajo T-00076'])
    expect(a).not.toHaveTextContent('Sin técnico asignado')
    expect(Object.keys(localStorage).filter((k) => k.startsWith('komto:cierre:')).length).toBe(3)   // copia local para abrir sin red
  })

  it('sin trabajos: lo dice', async () => {
    montar([])
    expect(await screen.findByText('No tienes trabajos abiertos de estos tipos.')).toBeInTheDocument()
  })

  it('sin cobertura al leer la lista: lo dice sin inventar nada', async () => {
    montar([], 'tecnico', { errorTabla: 'TypeError: Failed to fetch' })
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin cobertura')
  })

  it('sin cobertura: enseña la última lista vista con cobertura, avisando de que puede no estar al día', async () => {
    const f = clienteFalso({ sesionInicial: true })
    const yo = (await f.cliente.auth.getSession()).data.session!.user.id
    const trabajos = [{ id: 71, tipo: 'FAB', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: yo }]
    const { unmount } = montar(trabajos)
    await screen.findByRole('listitem', { name: 'Trabajo T-00071' })
    unmount()
    montar(trabajos, 'tecnico', { errorTabla: 'TypeError: Failed to fetch' })
    expect(await screen.findByRole('listitem', { name: 'Trabajo T-00071' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('última lista guardada')
    expect(screen.getByRole('link', { name: 'Terminar trabajo' })).toHaveAttribute('href', '/trabajos/71/cerrar')
  })

  it('la lista guardada es de este entorno: con otra base no se enseña', async () => {
    const f = clienteFalso({ sesionInicial: true })
    const yo = (await f.cliente.auth.getSession()).data.session!.user.id
    const trabajos = [{ id: 71, tipo: 'FAB', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: yo }]
    const { unmount } = montar(trabajos)
    await screen.findByRole('listitem', { name: 'Trabajo T-00071' })
    unmount()
    const k = Object.keys(localStorage).find((x) => x.startsWith('komto:mis-trabajos:'))!
    localStorage.setItem(k.replace('ejemplo.supabase.co', 'otra-base.ficticia'), localStorage.getItem(k)!); localStorage.removeItem(k)
    montar(trabajos, 'tecnico', { errorTabla: 'TypeError: Failed to fetch' })
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin cobertura')
  })

  it('es del técnico: la oficina no ve la lista', async () => {
    montar([], 'oficina')
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
  })
})
