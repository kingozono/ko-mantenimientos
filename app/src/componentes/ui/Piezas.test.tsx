// Componentes base de diseño: solo apariencia, pero con texto siempre (no solo color).
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Cifras, Destacado, Insignia, Tarjeta } from './Piezas'
import { TituloSeccion } from './Seccion'

describe('componentes base', () => {
  it('título de sección: etiqueta y título del nivel pedido', () => {
    render(<><TituloSeccion etiqueta="Oficina" titulo="Vencimientos" sub="Planes ficticios" /><TituloSeccion nivel={2} titulo="Trabajos" /></>)
    expect(screen.getByRole('heading', { level: 1, name: 'Vencimientos' })).toBeInTheDocument()
    expect(screen.getByText('Oficina')).toHaveClass('seccion-etiqueta')
    expect(screen.getByRole('heading', { level: 2, name: 'Trabajos' })).toBeInTheDocument()
  })

  it('insignia con texto e icono decorativo', () => {
    const { container } = render(<Insignia tono="aviso" icono="aviso">Pendiente</Insignia>)
    expect(screen.getByText('Pendiente')).toHaveClass('insignia', 'insignia-aviso')
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('cifras: cada número con su texto', () => {
    render(<Cifras etiqueta="Resumen" datos={[{ valor: 3, texto: 'Vencidos' }, { valor: 12, texto: 'Esta semana' }]} />)
    const lista = screen.getByLabelText('Resumen')
    expect(lista.querySelectorAll('.cifra')).toHaveLength(2)
    expect(screen.getByText('Vencidos').nextElementSibling).toHaveTextContent('3')
  })

  it('tarjeta y destacado', () => {
    render(<><Tarjeta icono="documento" titulo="Plan 9001-01-01" sub="Cliente ficticio" /><Destacado titulo="2 anotaciones sin enviar" /></>)
    expect(screen.getByRole('heading', { name: 'Plan 9001-01-01' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('2 anotaciones sin enviar')
  })
})
