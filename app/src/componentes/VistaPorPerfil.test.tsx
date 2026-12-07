// Vista por perfil de administración (#252, opción A): solo menú y pantallas; sin datos reales.
import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { perfilConVista } from '../lib/sesion'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
function montar(rol: string) {
  const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={['/']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
}
const menu = () => within(screen.getByRole('navigation', { name: 'Principal' })).getAllByRole('link').map((a) => a.textContent)

describe('Vista por perfil (#252)', () => {
  beforeEach(() => { localStorage.clear() })

  it('administración cambia a Técnico y a Oficina, ve su menú y vuelve a su vista', async () => {
    montar('administracion')
    const selector = await screen.findByRole('combobox', { name: 'Ver la app como' })
    expect(menu()).toContain('Datos')
    expect(menu()).toContain('Taller')

    await userEvent.selectOptions(selector, 'tecnico')
    expect(menu()).toEqual(['Ruta del día', 'Taller', 'Equipos', 'Pedidos', 'Enviado'])
    expect(screen.getByRole('status')).toHaveTextContent('Estás viendo la app como Técnico')
    expect(screen.getByText(/Persona ficticia · Administrador/)).toBeInTheDocument()     // el rol real no cambia

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Ver la app como' }), 'oficina')
    expect(menu()).not.toContain('Taller')
    expect(menu()).toContain('Datos')

    await userEvent.click(screen.getByRole('button', { name: 'Volver a mi vista' }))
    expect(menu()).toContain('Taller')
    expect(menu()).toContain('Datos')
    expect(screen.queryByText(/Estás viendo la app como/)).toBeNull()
  })

  it('la vista elegida se recuerda en este navegador', async () => {
    montar('administracion')
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Ver la app como' }), 'tecnico')
    document.body.innerHTML = ''
    montar('administracion')
    expect(await screen.findByText(/Estás viendo la app como/)).toBeInTheDocument()
  })

  it('oficina y técnico no ven el selector', async () => {
    montar('oficina')
    await screen.findByRole('navigation', { name: 'Principal' })
    expect(screen.queryByRole('combobox', { name: 'Ver la app como' })).toBeNull()
    document.body.innerHTML = ''
    montar('tecnico')
    await screen.findByRole('navigation', { name: 'Principal' })
    expect(screen.queryByRole('combobox', { name: 'Ver la app como' })).toBeNull()
  })

  it('perfilConVista: solo administración toma prestada una vista', () => {
    const p = { id: 'x', email: '', nombre: 'n', rol: 'administracion' as const }
    expect(perfilConVista(p, 'tecnico')).toMatchObject({ rol: 'tecnico', rolReal: 'administracion' })
    expect(perfilConVista(p, null)).toBe(p)
    expect(perfilConVista({ ...p, rol: 'oficina' }, 'tecnico')).toMatchObject({ rol: 'oficina' })
  })
})
