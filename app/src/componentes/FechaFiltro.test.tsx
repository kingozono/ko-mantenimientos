// Cuadro de fecha de los filtros (#394): el teclado no aplica a medias, el calendario sí al elegir. Datos ficticios.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { FechaFiltro } from './FechaFiltro'

function montar(valor = '9001-12-04') {
  const onAplicar = vi.fn()
  render(<FechaFiltro etiqueta="Desde" valor={valor} onAplicar={onAplicar} />)
  return { onAplicar, caja: screen.getByLabelText('Desde') as HTMLInputElement }
}
const teclear = (caja: HTMLElement, fechas: string[]) => {
  for (const f of fechas) { fireEvent.keyDown(caja, { key: '1' }); fireEvent.change(caja, { target: { value: f } }) }
}

describe('FechaFiltro', () => {
  it('escribir «11» en el mes no aplica el «01» intermedio y respeta lo escrito al salir', () => {
    const { onAplicar, caja } = montar()
    teclear(caja, ['9001-01-04', '9001-11-04'])   // lo que emite el navegador tras el primer y el segundo «1»
    expect(onAplicar).not.toHaveBeenCalled()
    expect(caja).toHaveValue('9001-11-04')
    fireEvent.blur(caja)
    expect(onAplicar).toHaveBeenCalledTimes(1)
    expect(onAplicar).toHaveBeenCalledWith('9001-11-04')
  })

  it('escribir «11» en el día pasa por 9001-12-01 sin aplicarlo', () => {
    const { onAplicar, caja } = montar()
    teclear(caja, ['9001-12-01', '9001-12-11'])
    expect(onAplicar).not.toHaveBeenCalled()
    fireEvent.keyDown(caja, { key: 'Enter' })
    expect(onAplicar).toHaveBeenCalledWith('9001-12-11')
  })

  it('el calendario aplica al elegir el día, sin teclas de por medio', () => {
    const { onAplicar, caja } = montar()
    fireEvent.change(caja, { target: { value: '9001-12-20' } })
    expect(onAplicar).toHaveBeenCalledTimes(1)
    expect(onAplicar).toHaveBeenCalledWith('9001-12-20')
  })

  it('si no cambia nada al salir, no aplica; si se vacía el cuadro, aplica vacío', () => {
    const { onAplicar, caja } = montar()
    fireEvent.keyDown(caja, { key: 'Tab' }); fireEvent.blur(caja)
    expect(onAplicar).not.toHaveBeenCalled()
    fireEvent.keyDown(caja, { key: 'Backspace' }); fireEvent.change(caja, { target: { value: '' } }); fireEvent.blur(caja)
    expect(onAplicar).toHaveBeenCalledWith('')
  })

  it('un valor nuevo desde fuera (atajos) se refleja en el cuadro', () => {
    const onAplicar = vi.fn()
    const { rerender } = render(<FechaFiltro etiqueta="Desde" valor="9001-12-04" onAplicar={onAplicar} />)
    rerender(<FechaFiltro etiqueta="Desde" valor="9001-11-20" onAplicar={onAplicar} />)
    expect(screen.getByLabelText('Desde')).toHaveValue('9001-11-20')
  })
})
