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
    expect(enlaces('Mi día')).toEqual([['Mi jornada', '/jornada'], ['Enviado', '/anotaciones']])
    expect(enlaces('Trabajo')).toEqual([['Taller', '/taller']])
    // 21/12 (encargo 3A): Equipos ya está en la barra, no aquí.
    expect(enlaces('Consultar')).toEqual([['Materiales y cargos', '/pedidos/borradores']])
    expect(screen.getByRole('link', { name: /Taller/ })).toHaveTextContent('Equipos en el taller: terminar, dejar pendiente o rectificar')
    // #541: «Mi jornada» en «Mi día» (decisión del 20/12); mientras el registro no esté en marcha, la pantalla dice «Próximamente».
    // En la barra, «Más» es la opción activa.
    expect(within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Más' })).toHaveClass('active')
  })

  it('21/12: «Clientes y centros» en Consultar, desactivada y «próximamente» (el técnico no tiene pantalla permitida)', async () => {
    montar('tecnico')
    const consultar = await screen.findByRole('region', { name: 'Consultar' })
    const fila = consultar.querySelector('[data-fila="clientes-y-centros"]') as HTMLElement
    expect(fila).toHaveAttribute('aria-disabled', 'true')
    expect(fila).toHaveTextContent('Clientes y centros')
    expect(fila).toHaveTextContent('Próximamente')
    expect(within(consultar).queryByRole('link', { name: /Clientes y centros/ })).toBeNull()
  })

  it('21/12: «Cerrar sesión» está solo dentro de «Más» en el móvil del técnico, y conserva el aviso de pendientes', async () => {
    montar('tecnico')
    await screen.findByRole('heading', { level: 1, name: 'Más' })
    const cabecera = document.querySelector('.cabecera') as HTMLElement
    expect(within(cabecera).queryByRole('button', { name: 'Cerrar sesión' })).toBeNull()
    const salir = within(document.querySelector('.mas-salir') as HTMLElement).getByRole('button', { name: 'Cerrar sesión' })
    expect(screen.getAllByRole('button', { name: 'Cerrar sesión' })).toEqual([salir])
  })

  it('21/12: en otras pantallas del técnico en el móvil no hay «Cerrar sesión»; la oficina lo sigue teniendo arriba', async () => {
    const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } })
    const { unmount } = render(<MemoryRouter initialEntries={['/mis-trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    expect(await screen.findByRole('heading', { level: 1, name: 'Mis trabajos' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull()
    unmount()
    montar('oficina')
    await screen.findByRole('heading', { name: 'Solo para el técnico' })
    expect(within(document.querySelector('.cabecera') as HTMLElement).getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument()
  })

  it('es del técnico: la oficina no la ve', async () => {
    montar('oficina')
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
  })
})
