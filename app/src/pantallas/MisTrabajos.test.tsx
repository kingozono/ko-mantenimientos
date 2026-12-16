// «Mis trabajos» (técnico): trabajos abiertos de los tipos que se terminan desde el móvil, también sin parada ni equipos en el taller. Datos ficticios.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(trabajos: Record<string, unknown>[], rol = 'tecnico', opciones: Parameters<typeof clienteFalso>[0] = {}) {
  const tablas = { trabajos, centros: [{ id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } }] } as Record<string, Record<string, unknown>[]>
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol, activo: true }, ...opciones })
  render(<MemoryRouter initialEntries={['/mis-trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
beforeEach(() => { localStorage.clear() })
afterEach(() => { localStorage.clear() })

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
    ])
    const a = await screen.findByRole('listitem', { name: 'Trabajo T-00071' })
    expect(within(a).getByRole('link', { name: 'Terminar trabajo' })).toHaveAttribute('href', '/trabajos/71/cerrar')
    expect(a).toHaveTextContent('Cliente ficticio 9001 · Centro ficticio 01')
    expect(screen.getByRole('listitem', { name: 'Trabajo T-00072' })).toBeInTheDocument()
    for (const n of [73, 74, 75]) expect(screen.queryByRole('listitem', { name: `Trabajo T-000${n}` })).toBeNull()
    expect(Object.keys(localStorage).filter((k) => k.startsWith('komto:cierre:')).length).toBe(2)   // copia local para abrir sin red
  })

  it('sin trabajos: lo dice', async () => {
    montar([])
    expect(await screen.findByText('No tienes trabajos abiertos de estos tipos.')).toBeInTheDocument()
  })

  it('sin cobertura al leer la lista: lo dice sin inventar nada', async () => {
    montar([], 'tecnico', { errorTabla: 'TypeError: Failed to fetch' })
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin cobertura')
  })

  it('es del técnico: la oficina no ve la lista', async () => {
    montar([], 'oficina')
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
  })
})
