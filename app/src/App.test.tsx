import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from './App'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

describe('App', () => {
  it('sin configuración muestra el motivo y nada más', () => {
    render(<MemoryRouter><App config={{ ok: false, motivo: 'Faltan variables' }} /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'La app no está configurada' })).toBeInTheDocument()
    expect(screen.getByText('Faltan variables')).toBeInTheDocument()
  })
  it('con configuración muestra el marco y el inicio', () => {
    render(<MemoryRouter><App config={configOk} /></MemoryRouter>)
    expect(screen.getByText('KO-MTO')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Mantenimientos' })).toBeInTheDocument()
  })
  it('una ruta desconocida muestra «Página no encontrada»', () => {
    render(<MemoryRouter initialEntries={['/no-existe']}><App config={configOk} /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Página no encontrada' })).toBeInTheDocument()
  })
})
