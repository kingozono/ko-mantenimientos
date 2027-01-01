// Configurar → Usuarios y Series (encargo 1 de la estructura): solo lectura, sin columnas inventadas. Datos ficticios.
import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Usuarios, nombrePapel } from './Usuarios'
import { Series } from './Series'

function cliente(resultado: { data: unknown; error: { message: string } | null }) {
  const order = vi.fn(() => Promise.resolve(resultado))
  const select = vi.fn(() => ({ order }))
  const from = vi.fn(() => ({ select }))
  return { c: { from } as unknown as SupabaseClient, from, select, order }
}

describe('Configurar · Usuarios y Series', () => {
  it('lista nombre, papel y estado, solo leyendo esas columnas', async () => {
    const f = cliente({ data: [
      { id: '9001-u1', nombre: 'Persona ficticia A', rol: 'tecnico', activo: true },
      { id: '9001-u2', nombre: 'Persona ficticia B', rol: 'oficina', activo: false },
    ], error: null })
    render(<Usuarios cliente={f.c} />)
    const filas = await screen.findAllByRole('row')
    expect(filas.slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent)))
      .toEqual([['Persona ficticia A', 'Técnico', 'Activo'], ['Persona ficticia B', 'Oficina', 'Inactivo']])
    expect(f.from).toHaveBeenCalledWith('usuarios')
    expect(f.select).toHaveBeenCalledWith('id, nombre, rol, activo')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('si la base no deja leer, lo dice', async () => {
    render(<Usuarios cliente={cliente({ data: null, error: { message: 'sin permiso' } }).c} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('sin permiso')
  })

  it('papeles con su nombre y Series pendiente de definir', () => {
    expect(['administracion', 'oficina', 'tecnico', 'otro'].map(nombrePapel)).toEqual(['Administración', 'Oficina', 'Técnico', 'otro'])
    render(<MemoryRouter><Series /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Series' })).toBeInTheDocument()
    expect(screen.getByText('Pendiente de definir.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Series' })).toHaveAttribute('href', '/datos/series')   // dentro de Datos (01/01/2027)
  })
})
