import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { SelectorMultiple } from './SelectorMultiple'

function Prueba({ inicial = [] as string[] }) {
  const [v, setV] = useState(inicial)
  return (
    <>
      <SelectorMultiple etiqueta="Zona" unidad="zonas" textoTodos="Todas" valores={v} cambiar={setV}
        grupos={[{ titulo: '99 · Provincia ficticia', opciones: [
          { valor: '99', texto: '99 · Provincia ficticia (todas sus zonas)' },
          { valor: '99.01', texto: '99.01 · Sector ficticio uno' },
          { valor: '99.02', texto: '99.02 · Sector ficticio dos' }] },
          { opciones: [{ valor: 'sin', texto: 'Sin zona' }] }]} />
      <output data-testid="valor">{v.join(',')}</output>
      <p>fuera</p>
    </>
  )
}

describe('SelectorMultiple', () => {
  it('cerrado muestra el resumen; abierto, casillas agrupadas; marca varias en el orden de la lista', async () => {
    const u = userEvent.setup()
    render(<Prueba />)
    const boton = screen.getByRole('button', { name: 'Zona Todas' })
    expect(boton).toHaveAttribute('aria-expanded', 'false')
    await u.click(boton)
    expect(boton).toHaveAttribute('aria-expanded', 'true')
    const lista = screen.getByRole('group', { name: 'Zona' })
    expect(within(lista).getByRole('group', { name: '99 · Provincia ficticia' })).toBeInTheDocument()
    expect(within(lista).getAllByRole('checkbox')[0]).toHaveFocus()
    await u.click(within(lista).getByRole('checkbox', { name: '99.02 · Sector ficticio dos' }))
    await u.click(within(lista).getByRole('checkbox', { name: '99.01 · Sector ficticio uno' }))
    expect(screen.getByTestId('valor')).toHaveTextContent('99.01,99.02')
    expect(boton).toHaveTextContent('99.01, 99.02')
    await u.click(within(lista).getByRole('checkbox', { name: 'Sin zona' }))
    expect(boton).toHaveTextContent('3 zonas')
  })

  it('se cierra con Escape (el foco vuelve al botón), con «Listo» y al pulsar fuera', async () => {
    const u = userEvent.setup()
    render(<Prueba inicial={['99.01']} />)
    const boton = screen.getByRole('button', { name: /^Zona/ })
    await u.click(boton)
    await u.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: 'Zona' })).not.toBeInTheDocument()
    expect(boton).toHaveFocus()
    await u.click(boton)
    await u.click(screen.getByRole('button', { name: 'Listo' }))
    expect(screen.queryByRole('group', { name: 'Zona' })).not.toBeInTheDocument()
    await u.click(boton)
    await u.click(screen.getByText('fuera'))
    expect(screen.queryByRole('group', { name: 'Zona' })).not.toBeInTheDocument()
    expect(screen.getByTestId('valor')).toHaveTextContent('99.01')
  })

  it('«Todas (quitar este filtro)» vacía la selección; desactivado si no hay nada marcado', async () => {
    const u = userEvent.setup()
    render(<Prueba inicial={['99', 'sin']} />)
    await u.click(screen.getByRole('button', { name: /^Zona/ }))
    await u.click(screen.getByRole('button', { name: 'Todas (quitar este filtro)' }))
    expect(screen.getByTestId('valor')).toBeEmptyDOMElement()
    await u.click(screen.getByRole('button', { name: /^Zona/ }))
    expect(screen.getByRole('button', { name: 'Todas (quitar este filtro)' })).toBeDisabled()
  })
})
