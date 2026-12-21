// «Más» del técnico (maqueta MovilMas del 20/12): lo que no va en la barra, por apartados, sin perder ninguna pantalla. Datos ficticios.
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
function montar(rol: string) {
  const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Técnico ficticio', rol, activo: true } })
  render(<MemoryRouter initialEntries={['/mas']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
}

describe('Más (técnico)', () => {
  it('accesos agrupados: Mi día, Trabajo y Consultar, cada uno a su pantalla, con su nota', async () => {
    montar('tecnico')
    expect(await screen.findByRole('heading', { level: 1, name: 'Más' })).toBeInTheDocument()
    const grupos = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(grupos).toEqual(['Mi día', 'Trabajo', 'Consultar'])
    const enlaces = (g: string) => within(screen.getByRole('region', { name: g })).getAllByRole('link')
      .map((a) => [a.querySelector('strong')?.textContent, a.getAttribute('href')])
    expect(enlaces('Mi día')).toEqual([['Enviado', '/anotaciones']])
    expect(enlaces('Trabajo')).toEqual([['Taller', '/taller']])
    expect(enlaces('Consultar')).toEqual([['Equipos', '/equipos'], ['Materiales y cargos', '/pedidos/borradores']])
    expect(screen.getByRole('link', { name: /Taller/ })).toHaveTextContent('Equipos en el taller: terminar, dejar pendiente o rectificar')
    // Sin «Mi jornada»: el fichaje aún no está en la app.
    expect(screen.queryByText(/Mi jornada/)).toBeNull()
    // En la barra, «Más» es la opción activa.
    expect(within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Más' })).toHaveClass('active')
  })

  it('es del técnico: la oficina no la ve', async () => {
    montar('oficina')
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
  })
})
